import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { connectMongo } from "@/lib/mongodb";
import { getRedis } from "@/lib/redis";

export const dynamic = "force-dynamic";

const CHECK_TIMEOUT_MS = 3_000;

async function withTimeout<T>(promise: Promise<T>, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} health check timed out`)), CHECK_TIMEOUT_MS);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function GET() {
  const [postgres, mongodb, redis] = await Promise.all([
    withTimeout(prisma.$queryRaw`SELECT 1`, "postgres").then(() => true).catch(() => false),
    withTimeout(
      connectMongo().then((mongoose) => {
        const db = mongoose.connection?.db;
        if (!db) throw new Error("MongoDB handle unavailable");
        return db.admin().ping();
      }),
      "mongodb",
    ).then(() => true).catch(() => false),
    (async () => {
      const client = getRedis();
      if (!client) return false;
      await withTimeout(client.ping(), "redis");
      return true;
    })().catch(() => false),
  ]);

  const ok = postgres && mongodb && redis;
  return NextResponse.json(
    { status: ok ? "ok" : "degraded", checks: { postgres, mongodb, redis } },
    { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}
