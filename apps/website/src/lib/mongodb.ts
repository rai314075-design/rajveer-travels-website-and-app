import mongoose from "mongoose";
import dns from "dns";

const customDnsServers = process.env.DNS_SERVERS?.split(",").map((server) => server.trim()).filter(Boolean);
if (customDnsServers?.length) {
  dns.setServers(customDnsServers);
  dns.promises.setServers(customDnsServers);
}

const rawMongoUri = process.env.MONGODB_URI;
const MONGODB_URI = rawMongoUri?.replace(
  /^(mongodb(?:\+srv)?:\/\/[^/]+)\/{2,}/,
  "$1/"
) || "";

if (!MONGODB_URI) {
  throw new Error("Please define MONGODB_URI in your .env file");
}

// Cache the connection across hot reloads in dev, and across invocations in serverless
let cached = (global as any).mongoose;
if (!cached) {
  cached = (global as any).mongoose = { conn: null, promise: null };
}

export async function connectMongo() {
  if (cached.conn) return cached.conn;

  if (!cached.promise) {
    cached.promise = mongoose.connect(MONGODB_URI).catch((error) => {
      // Clear failed promise so subsequent requests can retry connecting.
      cached.promise = null;
      throw error;
    });
  }
  cached.conn = await cached.promise;
  return cached.conn;
}
