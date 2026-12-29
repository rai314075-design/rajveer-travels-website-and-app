import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { globalPrismaPool, type PrismaClientLike } from "@/lib/prismaPool";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

const rawConnectionString = process.env.DATABASE_URL ?? "";
const connectionString = (() => {
  if (!rawConnectionString) return rawConnectionString;
  const url = new URL(rawConnectionString);
  const sslMode = url.searchParams.get("sslmode")?.toLowerCase();
  // node-postgres currently treats these as verify-full and warns that its
  // behavior will change in pg 9. Keep today's secure behavior explicit.
  if (sslMode && ["prefer", "require", "verify-ca"].includes(sslMode)) {
    url.searchParams.set("sslmode", "verify-full");
  }
  return url.toString();
})();
const adapter = new PrismaPg({ connectionString });

// Reuse the adapter-backed client across hot reloads in development.
export const prisma = globalForPrisma.prisma ?? new PrismaClient({ adapter });

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;

// Register the real Prisma client with the global pool so that API routes using
// globalPrismaPool.getClient("search") / getClient("bookings") / etc. receive a
// real client with findMany/findUnique etc. instead of an empty placeholder object.
// These pool names must match the poolId used in each route handler.
globalPrismaPool.registerClient("default", prisma as unknown as PrismaClientLike);
globalPrismaPool.registerClient("search", prisma as unknown as PrismaClientLike);
globalPrismaPool.registerClient("bookings", prisma as unknown as PrismaClientLike);
globalPrismaPool.registerClient("admin", prisma as unknown as PrismaClientLike);
