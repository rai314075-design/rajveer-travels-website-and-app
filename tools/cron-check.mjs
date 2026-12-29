const { SITE_URL, CRON_SECRET } = process.env;

if (!SITE_URL || !CRON_SECRET) {
  console.error(`Missing required environment variable(s): ${[!SITE_URL && "SITE_URL", !CRON_SECRET && "CRON_SECRET"].filter(Boolean).join(", ")}`);
  process.exit(2);
}

let baseUrl;
try {
  baseUrl = new URL(SITE_URL);
  if (baseUrl.protocol !== "https:" && baseUrl.hostname !== "localhost") throw new Error();
} catch {
  console.error("SITE_URL must be a valid HTTPS URL (localhost is allowed for local checks).");
  process.exit(2);
}

let failed = false;
for (const { path, method } of [
  { path: "/api/cron/expire-seat-holds", method: "GET" },
  { path: "/api/cron/reconcile-payments", method: "GET" },
  { path: "/api/cron/cancellation-reminders", method: "POST" },
]) {
  try {
    const response = await fetch(new URL(path, baseUrl), {
      method,
      headers: { Authorization: `Bearer ${CRON_SECRET}` },
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
    console.log(`${path} ${response.status}`);
    if (!response.ok) failed = true;
  } catch {
    console.log(`${path} request-failed`);
    failed = true;
  }
}
if (failed) process.exitCode = 1;
