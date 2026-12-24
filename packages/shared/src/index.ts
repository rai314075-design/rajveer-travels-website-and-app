import { z } from "zod";
export { formatCheckingTime, getCheckingWindow, getCheckingWindowMessage, getCheckingWindowState } from "./checkingWindow";
export type { CheckingWindow, CheckingWindowState } from "./checkingWindow";
export { ROLES } from "./roles";
export type { Role } from "./roles";

/**
 * Minimal structural shim for Prisma client shapes consumed by this package.
 * Defining this here (rather than importing @prisma/client) keeps the shared
 * package decoupled from Prisma internals — both apps need it but only the
 * server app has a generated Prisma client, and pulling the client into the
 * mobile React Native bundle breaks `Unable to resolve "@prisma/client"` errors
 * during Android bundling. Callers type-check against this interface and the
 * real types at the consuming package boundary.
 */
export interface PrismaClientLike {
  $disconnect(): Promise<void>;
  $transaction<T>(fn: (tx: PrismaClientLike) => Promise<T>): Promise<T>;

  user: { findUnique(args: unknown): Promise<unknown>; findMany(args: unknown): Promise<unknown[]>; [k: string]: unknown };
  booking: { findMany(args: unknown): Promise<unknown[]>; [k: string]: unknown };
  trip: { findUnique(args: unknown): Promise<unknown>; findMany(args: unknown): Promise<unknown[]>; [k: string]: unknown };
  bus: { findUnique(args: unknown): Promise<unknown>; [k: string]: unknown };
  seat: { findMany(args: unknown): Promise<unknown[]>; count(args: unknown): Promise<number>; updateMany(args: unknown): Promise<unknown>; [k: string]: unknown };
  payment: { [k: string]: unknown };
  complaint: { deleteMany(args: unknown): Promise<unknown> };
  refundRequest: { deleteMany(args: unknown): Promise<unknown> };
  seatReservation: { updateMany(args: unknown): Promise<unknown>; [k: string]: unknown };

  route: { findMany(args: unknown): Promise<unknown[]>; [k: string]: unknown };
  vehicle: { findMany(args: unknown): Promise<unknown[]>; findUnique?(args: unknown): Promise<unknown>; [k: string]: unknown };
  [k: string]: unknown;
}

/**
 * Prisma returns native JS values that are not plain JSON-native: `Date` objects
 * for timestamp columns and `Decimal` objects for `@db.Decimal(10, 2)` columns.
 * When `JSON.stringify` runs over them, Dates become `{}`-ish objects,
 * breaking Zod unions of `string | number` exactly like this 500 report does.
 * Normalize every scalar to a JSON-safe primitive before schema validation.
 */
export const toJsonRow = <T>(row: T): T => {
  const walk = (value: unknown): unknown => {
    if (value instanceof Date) return value.toISOString();
    // Prisma Decimal is an object with a `toJSON()` method that returns a string
    // like "99.99". Fall back to calling it explicitly so we never rely on its
    // prototype being preserved through the recursion below.
    if (typeof value === "object" && value !== null && "toJSON" in value && typeof (value as any).toJSON === "function") {
      return (value as any).toJSON();
    }
    if (Array.isArray(value)) return value.map(walk);
    if (value && typeof value === "object") {
      const out: Record<string, unknown> = {};
      for (const key of Object.keys(value as Record<string, unknown>)) {
        out[key] = walk((value as Record<string, unknown>)[key]);
      }
      return out;
    }
    return value;
  };
  return walk(row) as T;
};

export const LanguageSchema = z.enum(["ENGLISH", "HINDI"]);
export type Language = z.infer<typeof LanguageSchema>;

export function buildApiUrl(baseUrl: string, path: string): string {
  return `${baseUrl.replace(/\/+$/, "")}/${path.replace(/^\/+/, "")}`;
}

export function parseApiData<T>(data: unknown, schema: { parse(data: unknown): T }): T {
  return schema.parse(data);
}

/**
 * Global database connection pool for serverless environments
 * Uses a singleton pattern to maintain connections across cold starts.
 * The website app registers a real Prisma client; the shared package itself
 * stays free of @prisma/client so it can be consumed by the mobile bundle.
 */
export class GlobalPrismaPool {
  private static instance: GlobalPrismaPool | undefined;
  private clients: Map<string, PrismaClientLike> = new Map();
  private readonly DEFAULT_POOL_SIZE = 5;

  private constructor() {}

  public static getInstance(): GlobalPrismaPool {
    if (!GlobalPrismaPool.instance) {
      GlobalPrismaPool.instance = new GlobalPrismaPool();
    }
    return GlobalPrismaPool.instance;
  }

  public registerClient(poolId: string, client: PrismaClientLike): void {
    this.clients.set(poolId, client);
  }

  public getClient(poolId: string = "default"): PrismaClientLike {
    if (!this.clients.has(poolId)) {
      throw new Error(`No Prisma client registered for pool "${poolId}". Call globalPrismaPool.registerClient("${poolId}", client) first.`);
    }
    return this.clients.get(poolId)!;
  }

  public async reset(poolId: string = "default"): Promise<void> {
    const client = this.clients.get(poolId);
    if (client) {
      await client.$disconnect();
      this.clients.delete(poolId);
    }
  }

  public async cleanup(): Promise<void> {
    await Promise.all(Array.from(this.clients.values()).map((client) => client.$disconnect()));
    this.clients.clear();
  }
}

export const globalPrismaPool = GlobalPrismaPool.getInstance();

// Default export for easy importing. NOT eagerly assigned — the website app
// must call globalPrismaPool.registerClient("default", client) itself so that
// the "default" pool is available on first use. Exported here as a getter
// via Proxy to mirror the original direct-import API while remaining lazy.
export const prisma = new Proxy(globalPrismaPool, {
  get: () => globalPrismaPool.getClient("default"),
}) as unknown as PrismaClientLike;

// Re-export all typed API response schemas from api-types.ts
export * from "./api-types";
export * from "./bus-images";
export * from "./seatLock";
export * from "./store";
export * from "./logRedactedError";
