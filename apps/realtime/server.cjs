const http = require("node:http");
const { createClient } = require("redis");
const { Server } = require("socket.io");
const { createAdapter } = require("@socket.io/redis-adapter");

const port = Number(process.env.PORT || 4300);
const redisUrl = process.env.REDIS_URL;
if (!redisUrl) {
  console.info("Realtime service disabled: set REDIS_URL to enable Socket.IO updates.");
  process.exit(0);
}

const server = http.createServer((req, res) => {
  if (req.url === "/healthz") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true }));
    return;
  }
  res.writeHead(404);
  res.end();
});

const io = new Server(server, {
  cors: { origin: process.env.WEBSITE_ORIGIN ? process.env.WEBSITE_ORIGIN.split(",").map((origin) => origin.trim()) : false, methods: ["GET", "POST"] },
  transports: ["websocket", "polling"],
  maxHttpBufferSize: 16 * 1024,
});

async function start() {
  const adapterPub = createClient({ url: redisUrl });
  const adapterSub = adapterPub.duplicate();
  const eventSub = adapterPub.duplicate();
  for (const client of [adapterPub, adapterSub, eventSub]) client.on("error", (error) => console.error("Socket.IO Redis error", error));
  await Promise.all([adapterPub.connect(), adapterSub.connect(), eventSub.connect()]);
  io.adapter(createAdapter(adapterPub, adapterSub));
  await eventSub.subscribe("rajveer:booking-events", (message) => {
    try {
      const event = JSON.parse(message);
      if (event && typeof event.tripId === "string" && typeof event.type === "string") io.to(`trip:${event.tripId}`).emit(event.type, event.payload ?? {});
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
  server.listen(port, "0.0.0.0", () => console.info(`Realtime service listening on ${port}`));
}

start().catch((error) => { console.error("Could not start realtime service", error); process.exitCode = 1; });
