const { spawn } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");

const appDir = path.resolve(__dirname, "..");
const projectSlug = "rajveer-travels";

function readPackagerHost() {
  if (process.env.REACT_NATIVE_PACKAGER_HOSTNAME) {
    return process.env.REACT_NATIVE_PACKAGER_HOSTNAME.trim();
  }

  for (const filename of [".env.local", ".env"]) {
    try {
      const contents = fs.readFileSync(path.join(appDir, filename), "utf8");
      const match = contents.match(/^\s*REACT_NATIVE_PACKAGER_HOSTNAME\s*=\s*["']?([^"'\s#]+)["']?/m);
      if (match?.[1]) return match[1].trim();
    } catch {
      // Continue with the other env file or let Expo select the host.
    }
  }
  return "";
}

function getManifest(port) {
  return new Promise((resolve) => {
    const request = http.get({
      host: "127.0.0.1",
      port,
      path: "/manifest?platform=android&dev=true&minify=false",
      timeout: 900,
    }, (response) => {
      const chunks = [];
      response.on("data", (chunk) => chunks.push(chunk));
      response.on("end", () => {
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
        } catch {
          resolve(null);
        }
      });
    });
    request.on("timeout", () => request.destroy());
    request.on("error", () => resolve(null));
  });
}

function canBind(port) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once("error", () => resolve(false));
    server.listen(port, () => server.close(() => resolve(true)));
  });
}

function delay(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function acquireLock(port) {
  const lockPath = path.join(os.tmpdir(), `${projectSlug}-metro-${port}.lock`);
  try {
    const descriptor = fs.openSync(lockPath, "wx");
    fs.writeFileSync(descriptor, String(process.pid));
    fs.closeSync(descriptor);
    return () => {
      try {
        if (fs.readFileSync(lockPath, "utf8") === String(process.pid)) fs.unlinkSync(lockPath);
      } catch {
        // The lock may already have been removed during shutdown.
      }
    };
  } catch (error) {
    if (error.code === "EEXIST") {
      try {
        const lockAge = Date.now() - fs.statSync(lockPath).mtimeMs;
        const ownerPid = Number(fs.readFileSync(lockPath, "utf8"));
        let ownerAlive = false;
        try {
          process.kill(ownerPid, 0);
          ownerAlive = true;
        } catch (processError) {
          ownerAlive = processError.code !== "ESRCH";
        }
        if (!ownerAlive && lockAge > 5_000) {
          fs.unlinkSync(lockPath);
          return acquireLock(port);
        }
      } catch {
        // If the lock disappeared while inspecting it, the caller can retry.
      }
      return null;
    }
    throw error;
  }
}

function manifestHost(manifest) {
  const hostUri = manifest?.extra?.expoClient?.hostUri;
  if (!hostUri) return "";
  try {
    return new URL(`http://${hostUri}`).hostname;
  } catch {
    return "";
  }
}

async function choosePort(args) {
  // --clear explicitly asks for a fresh Metro process. Reusing a same-slug
  // server here would silently ignore both the cache clear and updated app code.
  const forceFresh = args.includes("--clear");
  const portIndex = args.findIndex((arg) => arg === "--port" || arg === "-p");
  const explicitPort = portIndex >= 0 ? Number(args[portIndex + 1]) : null;
  const firstPort = Number.isInteger(explicitPort) && explicitPort > 0 ? explicitPort : 8081;
  const lastPort = explicitPort ? firstPort : firstPort + 19;
  const expectedHost = readPackagerHost().toLowerCase();

  for (let port = firstPort; port <= lastPort; port += 1) {
    const manifest = await getManifest(port);
    if (!forceFresh && manifest?.extra?.expoClient?.slug === projectSlug) {
      const runningHost = manifestHost(manifest).toLowerCase();
      if (!expectedHost || runningHost === expectedHost) {
        const hostUri = manifest.extra.expoClient.hostUri || `port ${port}`;
        console.log(`[Expo] Rajveer Travels is already running at ${hostUri}; reusing that Metro server.`);
        return null;
      }
    }

    let releaseLock = acquireLock(port);
    if (!releaseLock) {
      // A sibling `pnpm dev` or `pnpm expo start` may be bringing Metro up.
      // Wait for its manifest before deciding to use another port.
      for (let attempt = 0; attempt < 40; attempt += 1) {
        const startingManifest = await getManifest(port);
        if (!forceFresh && startingManifest?.extra?.expoClient?.slug === projectSlug) {
          const runningHost = manifestHost(startingManifest).toLowerCase();
          if (!expectedHost || runningHost === expectedHost) {
            const hostUri = startingManifest.extra.expoClient.hostUri || `port ${port}`;
            console.log(`[Expo] Rajveer Travels is already running at ${hostUri}; reusing that Metro server.`);
            return null;
          }
        }
        releaseLock = acquireLock(port);
        if (releaseLock) break;
        await delay(250);
      }
    }

    if (releaseLock) {
      // Recheck after acquiring the lock so two startup commands cannot both
      // pass the free-port check and race Metro's actual bind.
      const currentManifest = await getManifest(port);
      if (!forceFresh && currentManifest?.extra?.expoClient?.slug === projectSlug) {
        const runningHost = manifestHost(currentManifest).toLowerCase();
        if (!expectedHost || runningHost === expectedHost) {
          releaseLock();
          const hostUri = currentManifest.extra.expoClient.hostUri || `port ${port}`;
          console.log(`[Expo] Rajveer Travels is already running at ${hostUri}; reusing that Metro server.`);
          return null;
        }
      }
      if (await canBind(port)) return { port, releaseLock };
      releaseLock();
    }
  }

  throw new Error(`No free Expo Metro port was found between ${firstPort} and ${lastPort}. Stop the old Expo server or choose another port.`);
}

async function main() {
  const args = process.argv.slice(2);
  if (args[0] !== "start") {
    return runExpo(args);
  }

  if (!args.includes("--go") && !args.includes("--dev-client")) args.push("--dev-client");
  if (!args.includes("--host") && !args.includes("--lan") && !args.includes("--localhost") && !args.includes("--tunnel")) {
    args.push("--host", "lan");
  }

  const port = await choosePort(args);
  if (port === null) return;
  if (!args.includes("--port") && !args.includes("-p")) args.push("--port", String(port.port));
  return runExpo(args, port.releaseLock);
}

function runExpo(args, releaseLock) {
  const expoCli = require.resolve("expo/bin/cli", { paths: [appDir] });
  const child = spawn(process.execPath, [expoCli, ...args], {
    cwd: appDir,
    stdio: "inherit",
  });

  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.on(signal, () => child.kill(signal));
  }

  child.on("error", (error) => {
    releaseLock?.();
    console.error(`[Expo] Could not start Expo CLI: ${error.message}`);
    process.exitCode = 1;
  });
  child.on("exit", (code) => {
    releaseLock?.();
    process.exitCode = code ?? 1;
  });
}

main().catch((error) => {
  console.error(`[Expo] ${error.message}`);
  process.exitCode = 1;
});
