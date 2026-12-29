import { Redis } from "@upstash/redis";
import { logRedactedError } from "@rajveer/shared";

let client: Redis | null | undefined;

export function getRedis(): Redis | null {
  if (client !== undefined) return client;
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) {
    client = null;
    if (process.env.NODE_ENV === "production") {
      console.warn("UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN are not configured.");
    }
    return client;
  }
  client = new Redis({ url, token });
  return client;
}

export function seatLockKey(tripId: string, seatTemplateId: string): string {
  return `seat:${tripId}:${seatTemplateId}`;
}

export async function acquireSeatLocks(
  tripId: string,
  seatTemplateIds: string[],
  owner: string,
  ttlMs: number,
): Promise<{ acquired: boolean; keys: string[] }> {
  const redis = getRedis();
  if (!redis) return { acquired: true, keys: [] };

  const keys = seatTemplateIds.map((id) => seatLockKey(tripId, id));
  const acquired: string[] = [];
  for (const key of keys) {
    const result = await redis.set(key, owner, { nx: true, px: ttlMs });
    if (result !== "OK") {
      await Promise.all(acquired.map((acquiredKey) => releaseSeatLock(acquiredKey, owner)));
      return { acquired: false, keys: [] };
    }
    acquired.push(key);
  }
  return { acquired: true, keys };
}

const releaseScript = `
if redis.call("GET", KEYS[1]) == ARGV[1] then
  return redis.call("DEL", KEYS[1])
end
return 0
`;

export async function releaseSeatLock(key: string, owner: string): Promise<boolean> {
  const redis = getRedis();
  if (!redis) return true;
  const result = await redis.eval(releaseScript, [key], [owner]);
  return Number(result) === 1;
}

export async function releaseSeatLocks(keys: string[], owner: string): Promise<void> {
  await Promise.all(keys.map((key) => releaseSeatLock(key, owner)));
}

export async function getSeatLocks(tripId: string, seatTemplateIds: string[]) {
  const entries = new Map<string, { owner: string; expiresAt: string }>();
  if (!seatTemplateIds.length) return entries;
  const redis = getRedis();
  if (!redis) return entries;

  const keys = seatTemplateIds.map((id) => seatLockKey(tripId, id));
  const values = await redis.mget<string[]>(...keys);
  const activeIndices: number[] = [];
  for (let index = 0; index < values.length; index++) {
    if (values[index]) activeIndices.push(index);
  }
  if (!activeIndices.length) return entries;

  const pipeline = redis.pipeline();
  for (const index of activeIndices) {
    pipeline.pttl(keys[index]);
  }
  const ttls = await pipeline.exec<number[]>();
  const now = Date.now();
  for (let i = 0; i < activeIndices.length; i++) {
    const index = activeIndices[i];
    const owner = values[index];
    const ttl = Number(ttls[i]);
    if (owner && Number.isFinite(ttl) && ttl > 0) {
      entries.set(seatTemplateIds[index], {
        owner,
        expiresAt: new Date(now + ttl).toISOString(),
      });
    }
  }
  return entries;
}

export async function invalidateSeatCache(tripId: string): Promise<void> {
  const redis = getRedis();
  if (redis) await redis.del(`seat-map:${tripId}`);
}

export async function getCachedSeatMap<T>(tripId: string): Promise<T | null> {
  const redis = getRedis();
  if (!redis) return null;
  const key = `seat-map:${tripId}`;
  const value: unknown = await redis.get(key);
  if (value === null || value === undefined) return null;
  // Upstash's Redis client automatically decodes JSON values. Older values or
  // non-JSON Redis strings still need parsing, but an already decoded object
  // must be returned as-is (JSON.parse(object) coerces it to "[object Object]").
  if (typeof value !== "string") return value as T;
  try {
    return JSON.parse(value) as T;
  } catch (error) {
    logRedactedError("Discarding malformed cached seat map", error);
    await redis.del(key).catch((deleteError) => {
      logRedactedError("Could not remove malformed seat map cache", deleteError);
    });
    return null;
  }
}

export async function cacheSeatMap<T>(tripId: string, value: T, ttlSeconds = 5): Promise<void> {
  const redis = getRedis();
  if (redis) await redis.set(`seat-map:${tripId}`, JSON.stringify(value), { ex: ttlSeconds });
}

/** Release all seats attached to a booking after the ticket validity check fails. */
export async function updateSeatStatus(bookingId: string, status: "EXPIRED", release: boolean): Promise<void> {
  const { prisma } = await import("@/lib/prisma");
  const booking = await prisma.booking.findUnique({ where: { id: bookingId }, select: { tripId: true } });
  if (!booking) return;
  if (release) {
    await prisma.$transaction(async (tx) => {
      await tx.seat.updateMany({ where: { bookingId, status: "BOOKED" }, data: { status: "AVAILABLE", bookingId: null } });
      await tx.seatReservation.updateMany({ where: { bookingId, status: "BOOKED" }, data: { status: "AVAILABLE", bookingId: null, lockedByUserId: null, lockedAt: null, lockedUntil: null } });
      await tx.booking.update({ where: { id: bookingId }, data: { status } });
    }, { isolationLevel: "Serializable" });
  }
  await invalidateSeatCache(booking.tripId);
}
