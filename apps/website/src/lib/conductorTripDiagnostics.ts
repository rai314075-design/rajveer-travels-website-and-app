import { createHash } from "node:crypto";

/** Emit trip counts only when performance diagnostics are explicitly enabled. */
export function logConductorTripCounts(route: string, conductorId: string, counts: Record<string, number>): void {
  if (process.env.LOG_PERF_TIMING !== "true") return;

  const conductorIdHash = createHash("sha256").update(conductorId).digest("hex").slice(0, 12);
  const groupCounts = Object.entries(counts).map(([group, count]) => `${group}=${count}`).join(" ");
  console.info(`[perf-timing] route=${route} conductorIdHash=${conductorIdHash} ${groupCounts}`);
}
