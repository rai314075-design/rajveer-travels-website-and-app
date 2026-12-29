const dns = require("node:dns");

const customDnsServers = process.env.DNS_SERVERS?.split(",").map((server) => server.trim()).filter(Boolean);
if (customDnsServers?.length) {
  dns.setServers(customDnsServers);
}
const http = require("node:http");
const { createClient } = require("redis");
const { Server } = require("socket.io");
const { createAdapter } = require("@socket.io/redis-adapter");

const port = Number(process.env.PORT || 4300);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("PORT must be an integer between 1 and 65535.");
}

const redisUrl = process.env.REDIS_URL;
if (!redisUrl) {
  const message = "REDIS_URL is required to run the realtime service.";
  if (process.env.NODE_ENV === "production") {
    console.error(message);
    process.exit(1);
  }
  console.info(`${message} Service disabled outside production.`);
  process.exit(0);
}

const parsedRedisUrl = new URL(redisUrl);
if (!["redis:", "rediss:"].includes(parsedRedisUrl.protocol)) {
  throw new Error("REDIS_URL must use the redis:// or rediss:// protocol.");
}

function parseWebsiteOrigins(value) {
  const origins = value.split(",").map((item) => item.trim()).filter(Boolean);
  return [...new Set(origins.map((value) => {
    const url = new URL(value);
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.pathname !== "/" ||
      url.search ||
      url.hash
    ) {
      throw new Error(`WEBSITE_ORIGIN must contain only HTTP(S) origins: ${value}`);
    }
    return url.origin;
  }))];
}

const websiteOrigins = parseWebsiteOrigins(process.env.WEBSITE_ORIGIN || "");
if (process.env.NODE_ENV === "production" && websiteOrigins.length === 0) {
  throw new Error("WEBSITE_ORIGIN must be set in production.");
}

const server = http.createServer((req, res) => {
  if (req.method === "GET" && req.url?.split("?")[0] === "/healthz") {
    const healthy = redisClients.length === 3 && redisClients.every((client) => client.isReady);
    res.writeHead(healthy ? 200 : 503, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: healthy }));
    return;
  }
  res.writeHead(404);
  res.end();
});

const io = new Server(server, {
  cors: { origin: websiteOrigins.length ? websiteOrigins : false, methods: ["GET", "POST"] },
  allowRequest: (req, callback) => {
    const origin = req.headers.origin;
    callback(null, !origin || websiteOrigins.includes(origin));
  },
  transports: ["websocket"],
  maxHttpBufferSize: 16 * 1024,
});

const redisClients = [];

async function start() {
  const adapterPub = createClient({ url: redisUrl });
  const adapterSub = adapterPub.duplicate();
  const eventSub = adapterPub.duplicate();
  redisClients.push(adapterPub, adapterSub, eventSub);
  for (const client of redisClients) {
    client.on("error", (error) => console.error("Socket.IO Redis error", error));
  }
  await Promise.all([adapterPub.connect(), adapterSub.connect(), eventSub.connect()]);
  io.adapter(createAdapter(adapterPub, adapterSub));
  await eventSub.subscribe("rajveer:booking-events", (message) => {
    try {
      const event = JSON.parse(message);
      if (event && typeof event.tripId === "string" && typeof event.type === "string") {
        // Every replica receives this Redis message; only emit to its local sockets.
        io.local.to(`trip:${event.tripId}`).emit(event.type, event.payload ?? {});
      }
    } catch (error) { console.error("Invalid booking realtime event", error); }
  });
  io.on("connection", (socket) => {
    const joined = new Set();
    socket.on("trip:join", (tripId) => {
      if (typeof tripId !== "string" || !/^[a-zA-Z0-9_-]{1,100}$/.test(tripId)) return;
      if (!joined.has(tripId) && joined.size >= 4) return;
      joined.add(tripId);
      socket.join(`trip:${tripId}`);
    });
    socket.on("trip:leave", (tripId) => {
      if (typeof tripId !== "string") return;
      joined.delete(tripId);
      socket.leave(`trip:${tripId}`);
    });
  });
  await new Promise((resolve, reject) => {
    const onError = (error) => {
      server.off("listening", onListening);
      reject(error);
    };
    const onListening = () => {
      server.off("error", onError);
      resolve();
    };
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(port, "0.0.0.0");
  });
  console.info(`Realtime service listening on ${port}`);
}

async function shutdown(signal) {
  console.info(`Shutting down realtime service (${signal}).`);
  await new Promise((resolve) => io.close(resolve));
  await Promise.allSettled(redisClients.map((client) => client.quit()));
}

start().then(() => {
  for (const signal of ["SIGTERM", "SIGINT"]) {
    process.once(signal, () => {
      shutdown(signal).catch((error) => {
        console.error("Could not shut down realtime service cleanly", error);
        process.exitCode = 1;
      });
    });
  }
}).catch((error) => {
  console.error("Could not start realtime service", error);
  for (const client of redisClients) client.destroy();
  process.exit(1);
});
