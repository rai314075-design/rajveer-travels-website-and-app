import { headers } from "next/headers";
import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";
import { logRedactedError } from "@rajveer/shared";

interface RateLimitConfig {
  requests: number;
  windowMs: number;
  prefix?: string;
  failureMode?: "closed" | "open";
}

interface RateLimitResult {
  success: boolean;
  limit: number;
  remaining: number;
  resetAt: number;
  retryAfterMs?: number;
  unavailable?: boolean;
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
          timeout: 1000,
        })
      : null;
    if (!this.ratelimit && process.env.NODE_ENV === "production") {
      console.warn("[RateLimiter] Upstash Redis is not configured; production rate-limited requests will fail closed with 503.");
    }
  }

  private async getClientId(): Promise<string> {
    const requestHeaders = await headers();
    const ip = requestHeaders.get("x-forwarded-for")?.split(",")[0]?.trim()
      || requestHeaders.get("x-real-ip")
      || "unknown";
    return ip;
  }

  async limit(identity?: string): Promise<RateLimitResult & { headers: Record<string, string> }> {
    const clientId = identity ?? await this.getClientId();
    if (this.ratelimit) {
      const debugTiming = process.env.DEBUG_RATE_LIMIT === "true";
      const startedAt = debugTiming ? performance.now() : 0;
      const route = debugTiming
        ? (new Error().stack ?? "").match(/(?:src[\\/])?app[\\/]api[\\/].*?[\\/]route\.(?:ts|js)/)?.[0]?.replace(/\\/g, "/") ?? "unknown-api-route"
        : "";
      try {
        const result = await this.ratelimit.limit(clientId);
        if (result.reason === "timeout") return this.unavailableResult(new Error("Upstash rate limiter timed out"));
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
      } catch (error) {
        return this.unavailableResult(error);
      } finally {
        if (debugTiming) {
          console.info(`[rate-limit-timing] route=${route} elapsedMs=${(performance.now() - startedAt).toFixed(1)}`);
        }
      }
    }

    if (process.env.NODE_ENV === "production") {
      return this.unavailableResult(new Error("Upstash rate limiter is not configured"));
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

  private unavailableResult(error: unknown): RateLimitResult & { headers: Record<string, string> } {
    const resetAt = Date.now() + 60_000;
    if (this.config.failureMode === "open") {
      logRedactedError("Upstash rate limiter unavailable; allowing fail-open request", error);
      return {
        success: true,
        limit: this.config.requests,
        remaining: 0,
        resetAt,
        headers: { "X-RateLimit-Limit": String(this.config.requests), "X-RateLimit-Remaining": "0", "X-RateLimit-Reset": String(Math.ceil(resetAt / 1000)) },
      };
    }
    return {
      success: false,
      limit: this.config.requests,
      remaining: 0,
      resetAt,
      retryAfterMs: 60_000,
      unavailable: true,
      headers: { "Retry-After": "60" },
    };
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
    const retryAfter = Math.max(1, Math.ceil((result.retryAfterMs ?? 1000) / 1000));
    return new Response(JSON.stringify({
      success: false,
      message: result.unavailable ? "Rate limiting is temporarily unavailable. Please retry shortly." : "Too many requests. Try again later.",
      retryAfter,
    }), {
      status: result.unavailable ? 503 : 429,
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
export const seatHoldUserLimiter = new RateLimiter({ requests: 10, windowMs: 60_000, prefix: "rl:seat:user" });
export const seatHoldIpLimiter = new RateLimiter({ requests: 20, windowMs: 60_000, prefix: "rl:seat:ip" });
export const seatUnlockUserLimiter = new RateLimiter({ requests: 30, windowMs: 60_000, prefix: "rl:seat:unlock:user" });
export const searchLimiter = new RateLimiter({ requests: 100, windowMs: 60_000, prefix: "rl:search:user" });
export const searchIpLimiter = new RateLimiter({ requests: 300, windowMs: 60_000, prefix: "rl:search:ip" });
export const placeSuggestLimiter = new RateLimiter({ requests: 90, windowMs: 60_000, prefix: "rl:places:suggest" });
export const routeResolveLimiter = new RateLimiter({ requests: 90, windowMs: 60_000, prefix: "rl:routes:resolve" });
export const bookingJourneyLimiter = new RateLimiter({ requests: 60, windowMs: 60_000, prefix: "rl:booking:journey" });
export const tripInfoLimiter = new RateLimiter({ requests: 300, windowMs: 60_000, prefix: "rl:trip:info" });
export const authLimiter = new RateLimiter({ requests: 5, windowMs: 60_000, prefix: "rl:auth:ip" });
export const authUserHourlyLimiter = new RateLimiter({ requests: 10, windowMs: 60 * 60_000, prefix: "rl:auth:user" });
export const paymentLimiter = new RateLimiter({ requests: 5, windowMs: 60_000, prefix: "rl:payment:booking" });
export const paymentUserHourlyLimiter = new RateLimiter({ requests: 10, windowMs: 60 * 60_000, prefix: "rl:payment:user" });
export const paymentConfirmLimiter = new RateLimiter({ requests: 3, windowMs: 60_000, prefix: "rl:payment:confirm" });
export const couponLimiter = new RateLimiter({ requests: 20, windowMs: 60_000, prefix: "rl:coupon" });
export const adminLimiter = new RateLimiter({ requests: 200, windowMs: 60_000, prefix: "rl:admin" });
export const cancellationUserLimiter = new RateLimiter({ requests: 5, windowMs: 60 * 60_000, prefix: "rl:cancellation:user" });
export const cancellationIpLimiter = new RateLimiter({ requests: 20, windowMs: 60 * 60_000, prefix: "rl:cancellation:ip" });
export const cancellationApprovalLimiter = new RateLimiter({ requests: 20, windowMs: 60 * 60_000, prefix: "rl:cancellation:admin" });
export const emailOtpSendUserLimiter = new RateLimiter({ requests: 3, windowMs: 60 * 60_000, prefix: "rl:otp:email:send:user" });
export const emailOtpSendIpLimiter = new RateLimiter({ requests: 10, windowMs: 60 * 60_000, prefix: "rl:otp:email:send:ip" });
export const emailOtpVerifyUserLimiter = new RateLimiter({ requests: 10, windowMs: 60 * 60_000, prefix: "rl:otp:email:verify:user" });
export const emailOtpVerifyIpLimiter = new RateLimiter({ requests: 30, windowMs: 60 * 60_000, prefix: "rl:otp:email:verify:ip" });
export const phoneOtpSendUserLimiter = new RateLimiter({ requests: 3, windowMs: 60 * 60_000, prefix: "rl:otp:phone:send:user" });
export const phoneOtpSendIpLimiter = new RateLimiter({ requests: 10, windowMs: 60 * 60_000, prefix: "rl:otp:phone:send:ip" });
export const phoneOtpVerifyUserLimiter = new RateLimiter({ requests: 10, windowMs: 60 * 60_000, prefix: "rl:otp:phone:verify:user" });
export const phoneOtpVerifyIpLimiter = new RateLimiter({ requests: 30, windowMs: 60 * 60_000, prefix: "rl:otp:phone:verify:ip" });
export const ticketScanIpLimiter = new RateLimiter({ requests: 60, windowMs: 60_000, prefix: "rl:ticket:scan:ip", failureMode: "open" });
export const ticketScanUserLimiter = new RateLimiter({ requests: 120, windowMs: 60_000, prefix: "rl:ticket:scan:user", failureMode: "open" });
export const checkoutGetIpLimiter = new RateLimiter({ requests: 30, windowMs: 60_000, prefix: "rl:checkout:get:ip" });
export const checkoutGetUserLimiter = new RateLimiter({ requests: 20, windowMs: 60_000, prefix: "rl:checkout:get:user" });
export const paymentCancelLimiter = new RateLimiter({ requests: 10, windowMs: 60_000, prefix: "rl:payment:cancel:user" });
export const paymentCancelIpLimiter = new RateLimiter({ requests: 30, windowMs: 60_000, prefix: "rl:payment:cancel:ip" });
export const refundRequestLimiter = new RateLimiter({ requests: 5, windowMs: 60 * 60_000, prefix: "rl:refund:request:user" });
export const refundRequestIpLimiter = new RateLimiter({ requests: 20, windowMs: 60 * 60_000, prefix: "rl:refund:request:ip" });
export const refundReconcileLimiter = new RateLimiter({ requests: 30, windowMs: 60 * 60_000, prefix: "rl:refund:admin" });
export const passengerAdminListLimiter = new RateLimiter({ requests: 60, windowMs: 60_000, prefix: "rl:passengers:admin" });
export const passengerExportLimiter = new RateLimiter({ requests: 10, windowMs: 60 * 60_000, prefix: "rl:passengers:export" });
export const passengerConductorListLimiter = new RateLimiter({ requests: 120, windowMs: 60_000, prefix: "rl:passengers:conductor", failureMode: "open" });
export const bookingHistoryHideLimiter = new RateLimiter({ requests: 20, windowMs: 60_000, prefix: "rl:booking:history-hide" });
export const notificationLimiter = new RateLimiter({ requests: 60, windowMs: 60_000, prefix: "rl:notifications:user" });
export const profileUpdateLimiter = new RateLimiter({ requests: 20, windowMs: 60_000, prefix: "rl:profile:update:user" });

export async function withRateLimit(limiter: RateLimiter, handler: () => Promise<Response>): Promise<Response> {
  const result = await limiter.limit();
  if (!result.success) return RateLimiter.createRateLimitResponse(result);
  const response = await handler();
  Object.entries(result.headers).forEach(([key, value]) => response.headers.set(key, value));
  return response;
}
