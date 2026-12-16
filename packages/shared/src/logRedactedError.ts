export function logRedactedError(message: string, error: unknown, context?: { eventId?: string }): void {
  const metadata: { name?: string; code?: string; status?: number } = {};
  if (error && typeof error === "object") {
    const candidate = error as { name?: unknown; code?: unknown; status?: unknown; statusCode?: unknown };
    if (typeof candidate.name === "string" && /^[A-Za-z][A-Za-z0-9]{0,39}$/.test(candidate.name)) metadata.name = candidate.name;
    if (typeof candidate.code === "string" && /^(?:P\d{4}|E[A-Z0-9_]{1,30})$/.test(candidate.code)) metadata.code = candidate.code;
    const status = typeof candidate.status === "number" ? candidate.status : candidate.statusCode;
    if (typeof status === "number" && Number.isInteger(status) && status >= 100 && status <= 599) metadata.status = status;
  }
  console.error(message, { ...(context?.eventId ? { eventId: context.eventId } : {}), error: metadata });
}
