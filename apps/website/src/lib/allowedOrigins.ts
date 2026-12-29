const PROD_WEBSITE_ORIGINS = [
  "https://rajveer-travels.vercel.app",
];
const DEV_WEBSITE_ORIGINS = [
  "http://localhost:3000",
  "http://127.0.0.1:3000",
  "http://localhost:5000",
  "http://127.0.0.1:5000",
];

export function getAllowedWebsiteOrigins(): Set<string> {
  const configured = (process.env.WEBSITE_ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
  const auth0Base = process.env.AUTH0_BASE_URL;
  const defaults = process.env.NODE_ENV === "production"
    ? PROD_WEBSITE_ORIGINS
    : [...PROD_WEBSITE_ORIGINS, ...DEV_WEBSITE_ORIGINS];
  const origins = [...defaults, ...configured];
  if (auth0Base) {
    try { origins.push(new URL(auth0Base).origin); } catch { /* invalid config is ignored */ }
  }
  return new Set(origins.map((origin) => {
    try { return new URL(origin).origin; } catch { return ""; }
  }).filter(Boolean));
}
