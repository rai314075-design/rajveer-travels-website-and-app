/** @type {import('next').NextConfig} */
const path = require("node:path");

const nextConfig = {
  output: "standalone",
  experimental: {
    outputFileTracingRoot: path.join(__dirname, "../.."),
  },
  // Keep the dev webpack cache separate from production builds, especially on
  // synced folders where simultaneous writes can race while renaming pack files.
  distDir: process.env.NODE_ENV === "development" ? ".next-dev" : ".next",
  reactStrictMode: true,
  transpilePackages: ["@rajveer/shared"],
  images: { remotePatterns: [{ protocol: "https", hostname: "**" }] },
};
module.exports = nextConfig;
