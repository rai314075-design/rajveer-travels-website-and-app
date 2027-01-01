/** @type {import('next').NextConfig} */
const path = require("node:path");
const withBundleAnalyzer = require("@next/bundle-analyzer")({ enabled: process.env.ANALYZE === "true" });
const { withSentryConfig } = require("@sentry/nextjs/config");

const nextConfig = {
  // Render runs Linux and uses standalone output. Windows local builds cannot
  // always copy/symlink packages from pnpm's virtual store into that output.
  output: process.platform === "win32" ? undefined : "standalone",
  experimental: {
    outputFileTracingRoot: path.join(__dirname, "../.."),
  },
  // Keep the dev webpack cache separate from production builds, especially on
  // synced folders where simultaneous writes can race while renaming pack files.
  distDir: process.env.NODE_ENV === "development" ? ".next-dev" : ".next",
  reactStrictMode: true,
  transpilePackages: ["@rajveer/shared"],
  images: { unoptimized: true },
  async headers() {
    const auth0Origin = process.env.AUTH0_ISSUER_BASE_URL
      ? new URL(process.env.AUTH0_ISSUER_BASE_URL).origin
      : "https://*.auth0.com";
    const csp = [
      "default-src 'self'",
      "base-uri 'self'",
      "object-src 'none'",
      "frame-ancestors 'self'",
      "form-action 'self' https://*.auth0.com https://checkout.razorpay.com",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://checkout.razorpay.com https://*.auth0.com",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https:",
      "font-src 'self' data: https:",
      `connect-src 'self' ${auth0Origin} https://*.auth0.com https://api.razorpay.com https://checkout.razorpay.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com wss:`,
      `frame-src 'self' ${auth0Origin} https://*.auth0.com https://checkout.razorpay.com`,
      "worker-src 'self' blob:",
    ].join("; ");
    const headers = [
      { key: "Content-Security-Policy-Report-Only", value: csp },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    ];
    if (process.env.NODE_ENV === "production") {
      headers.push({ key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" });
    }
    return [{ source: "/:path*", headers }];
  },
};
module.exports = withSentryConfig(withBundleAnalyzer(nextConfig), {
  silent: true,
  // Only upload source maps when auth token, org, and project are explicitly configured.
  org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT,
  authToken: process.env.SENTRY_AUTH_TOKEN,
  sourcemaps: { disable: !process.env.SENTRY_AUTH_TOKEN },
});
