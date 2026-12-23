type ErrorLike = {
  name?: unknown;
  message?: unknown;
  code?: unknown;
  status?: unknown;
  statusCode?: unknown;
  stack?: unknown;
  description?: unknown;
  reason?: unknown;
  error?: unknown;
  response?: unknown;
  data?: unknown;
};

function safeText(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  return value
    .replace(/\bBasic\s+[A-Za-z0-9+/=]+/gi, "Basic [REDACTED]")
    .replace(/\bBearer\s+\S+/gi, "Bearer [REDACTED]")
    .replace(/\b(?:rzp_(?:test|live)_)[A-Za-z0-9]+/gi, "[REDACTED_KEY]")
    .replace(/((?:secret|token|password|authorization|card|cvv|otp|phone|mobile|email)\s*[=:]\s*)[^\s,;]+/gi, "$1[REDACTED]")
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[REDACTED_EMAIL]")
    .replace(/\b(?:\d[ -]?){13,19}\b/g, "[REDACTED_CARD]")
    .replace(/\b\d{12,19}\b/g, "[REDACTED_NUMBER]");
}

function object(value: unknown): ErrorLike | undefined {
  return value && typeof value === "object" ? value as ErrorLike : undefined;
}

export function formatError(error: unknown) {
  const top = object(error);
  const gateway = object(top?.error);
  const response = object(top?.response);
  const responseData = object(response?.data);
  const nestedResponseError = object(responseData?.error);
  const details = gateway ?? nestedResponseError ?? responseData;
  const status = top?.statusCode ?? top?.status ?? response?.status;
  return {
    name: safeText(top?.name) ?? "UnknownError",
    message: safeText(top?.message) ?? safeText(error) ?? "Unknown error",
    ...(typeof top?.code === "string" ? { code: safeText(top.code) } : {}),
    ...(typeof status === "number" || typeof status === "string" ? { statusCode: status } : {}),
    ...(safeText(details?.description) ? { gatewayDescription: safeText(details?.description) } : {}),
    ...(safeText(details?.reason) ? { gatewayReason: safeText(details?.reason) } : {}),
    ...(safeText(details?.code) ? { gatewayCode: safeText(details?.code) } : {}),
    ...(safeText(top?.stack) ? { stack: safeText(top?.stack) } : {}),
  };
}
