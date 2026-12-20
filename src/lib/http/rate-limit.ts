import { getRateLimiter } from "@/lib/do/rate-limiter-binding";
import type { Duration } from "@/lib/duration";
import { rateLimitKeyFromIp } from "./rate-limit-key";

function tooManyRequests(retryAfterMs: number): Response {
  return Response.json(
    {
      code: "RATE_LIMITED",
      message: "Too Many Requests",
      retryAfterMs,
    },
    {
      status: 429,
      headers: {
        "Retry-After": String(Math.max(1, Math.ceil(retryAfterMs / 1000))),
      },
    },
  );
}

/**
 * Rate limit on an exact bucket key. Authenticated endpoints key by
 * user id (`ai-chat-minute:<userId>`) so rotating IPs cannot reset the
 * limit; the IP variant below is only a generous secondary cap.
 */
export async function enforceRateLimit(options: {
  capacity: number;
  interval: Duration;
  key: string;
}): Promise<Response | null> {
  const rateLimiter = await getRateLimiter(options.key);
  const result = await rateLimiter.checkLimit({
    capacity: options.capacity,
    interval: options.interval,
  });
  return result.allowed ? null : tooManyRequests(result.retryAfterMs);
}

export async function enforceIpRateLimit(
  request: Request,
  options: { capacity: number; interval: Duration; key: string },
): Promise<Response | null> {
  const ip = rateLimitKeyFromIp(request.headers.get("cf-connecting-ip"));
  return enforceRateLimit({ ...options, key: `${ip}:${options.key}` });
}
