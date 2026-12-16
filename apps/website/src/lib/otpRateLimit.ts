import { RateLimiter } from "@/lib/rate-limiter";

export async function enforceUserAndIpRateLimits(userId: string, userLimiter: RateLimiter, ipLimiter: RateLimiter) {
  const results = await Promise.all([userLimiter.limit(userId), ipLimiter.limit()]);
  const rejected = results.find((result) => !result.success);
  return rejected ? RateLimiter.createRateLimitResponse(rejected) : null;
}
