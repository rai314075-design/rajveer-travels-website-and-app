import { headers } from "next/headers";
import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";

interface RateLimitConfig {
  requests: number;
  windowMs: number;
  prefix?: string;
}

interface RateLimitResult {
  success: boolean;
  limit: number;
  remaining: number;
  resetAt: number;
  retryAfterMs?: number;
}

export class RateLimiter {
  private readonly config: RateLimitConfig;
  private readonly ratelimit: Ratelimit | null;
  private readonly memoryStore = new Map<string, { count: number; resetAt: number }>();

  constructor(config: RateLimitConfig) {
    this.config = config;
    const url = process.env.UPSTASH_REDIS_REST_URL;
    const token = process.env.UPSTASH_REDIS_REST_TOKEN;
    this.ratelimit = url && token
      ? new Ratelimit({
          redis: new Redis({ url, token }),
          limiter: Ratelimit.slidingWindow(config.requests, `${config.windowMs / 1000}s`),
          prefix: config.prefix ?? "rl",
        })
      : null;
    if (!this.ratelimit && process.env.NODE_ENV === "production") {
      console.warn("[RateLimiter] Upstash Redis is not configured; using process-local fallback.");
    }
  }

  private async getClientId(): Promise<string> {
    const requestHeaders = await headers();
    const ip = requestHeaders.get("x-forwarded-for")?.split(",")[0]?.trim()
      || requestHeaders.get("x-real-ip")
      || "unknown";
    return `${ip}:${requestHeaders.get("user-agent")?.substring(0, 50) ?? ""}`;
  }

  async limit(): Promise<RateLimitResult & { headers: Record<string, string> }> {
    const clientId = await this.getClientId();
    if (this.ratelimit) {
      const result = await this.ratelimit.limit(clientId);
      return {
        success: result.success,
        limit: result.limit,
        remaining: result.remaining,
        resetAt: result.reset,
        retryAfterMs: result.success ? undefined : Math.max(0, result.reset - Date.now()),
        headers: {
          "X-RateLimit-Limit": String(result.limit),
          "X-RateLimit-Remaining": String(result.remaining),
          "X-RateLimit-Reset": String(Math.ceil(result.reset / 1000)),
          ...(!result.success ? { "Retry-After": String(Math.ceil((result.reset - Date.now()) / 1000)) } : {}),
        },
      };
    }

    const now = Date.now();
    const entry = this.memoryStore.get(clientId);
    if (!entry || now >= entry.resetAt) {
      const resetAt = now + this.config.windowMs;
      this.memoryStore.set(clientId, { count: 1, resetAt });
      return this.result(true, 1, resetAt);
    }
    entry.count += 1;
    return this.result(entry.count <= this.config.requests, entry.count, entry.resetAt);
  }

  private result(success: boolean, count: number, resetAt: number) {
    const remaining = success ? Math.max(0, this.config.requests - count) : 0;
    const retryAfterMs = success ? undefined : Math.max(0, resetAt - Date.now());
    return {
      success,
      limit: this.config.requests,
      remaining,
      resetAt,
      retryAfterMs,
      headers: {
        "X-RateLimit-Limit": String(this.config.requests),
        "X-RateLimit-Remaining": String(remaining),
        "X-RateLimit-Reset": String(Math.ceil(resetAt / 1000)),
        ...(retryAfterMs !== undefined ? { "Retry-After": String(Math.ceil(retryAfterMs / 1000)) } : {}),
      },
    };
  }

  static createRateLimitResponse(result: RateLimitResult): Response {
    return new Response(JSON.stringify({
      error: "Too many requests. Please try again later.",
      retryAfter: result.retryAfterMs ? Math.ceil(result.retryAfterMs / 1000) : undefined,
    }), {
      status: 429,
      headers: {
        "Content-Type": "application/json",
        "X-RateLimit-Limit": String(result.limit),
        "X-RateLimit-Remaining": String(result.remaining),
        "X-RateLimit-Reset": String(Math.ceil(result.resetAt / 1000)),
        ...(result.retryAfterMs ? { "Retry-After": String(Math.ceil(result.retryAfterMs / 1000)) } : {}),
      },
    });
  }
}

export const bookingCreateLimiter = new RateLimiter({ requests: 20, windowMs: 60_000, prefix: "rl:booking:create" });
export const searchLimiter = new RateLimiter({ requests: 100, windowMs: 60_000, prefix: "rl:search" });
export const authLimiter = new RateLimiter({ requests: 10, windowMs: 60_000, prefix: "rl:auth" });
export const paymentLimiter = new RateLimiter({ requests: 30, windowMs: 60_000, prefix: "rl:payment" });
export const adminLimiter = new RateLimiter({ requests: 200, windowMs: 60_000, prefix: "rl:admin" });

export async function withRateLimit(limiter: RateLimiter, handler: () => Promise<Response>): Promise<Response> {
  const result = await limiter.limit();
  if (!result.success) return RateLimiter.createRateLimitResponse(result);
  const response = await handler();
  Object.entries(result.headers).forEach(([key, value]) => response.headers.set(key, value));
  return response;
}
