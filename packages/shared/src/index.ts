import { z } from "zod";

export { formatCheckingTime, getCheckingWindow, getCheckingWindowMessage, getCheckingWindowState } from "./checkingWindow";
export type { CheckingWindow, CheckingWindowState } from "./checkingWindow";
export { ROLES } from "./roles";
export type { Role } from "./roles";

/**
 * Prisma returns native JS values that are not plain JSON-native: `Date` objects
 * for timestamp columns and `Decimal` objects for `@db.Decimal(10, 2)` columns.
 * Normalize every scalar to a JSON-safe primitive before schema validation.
 */
export const toJsonRow = <T>(row: T): T => {
  const walk = (value: unknown): unknown => {
    if (value instanceof Date) return value.toISOString();
    if (typeof value === "object" && value !== null && "toJSON" in value && typeof (value as { toJSON: unknown }).toJSON === "function") {
      return (value as { toJSON(): unknown }).toJSON();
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

// Re-export all typed API response schemas and shared client helpers.
export * from "./api-types";
export * from "./bus-images";
export * from "./seatLock";
export * from "./store";
export * from "./logRedactedError";
