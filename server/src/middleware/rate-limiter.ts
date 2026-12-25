import type { Request, Response, NextFunction } from "express";

const DEFAULT_MAX_ENTRIES = 10_000;

export type RateLimiterMiddleware = ((
  req: Request,
  res: Response,
  next: NextFunction,
) => void) & {
  dispose(): void;
};

export function createRateLimiter(
  maxRequests: number,
  windowMs: number,
  maxEntries = DEFAULT_MAX_ENTRIES,
): RateLimiterMiddleware {
  if (!Number.isInteger(maxRequests) || maxRequests < 0) {
    throw new RangeError(
      `Invalid maxRequests (${maxRequests}): must be an integer >= 0`,
    );
  }
  if (!Number.isFinite(windowMs) || windowMs <= 0) {
    throw new RangeError(
      `Invalid windowMs (${windowMs}): must be a finite number > 0`,
    );
  }
  if (!Number.isInteger(maxEntries) || maxEntries < 1) {
    throw new RangeError(
      `Invalid maxEntries (${maxEntries}): must be an integer >= 1`,
    );
  }

  const requests = new Map<string, number[]>();

  const cleanup = setInterval(() => {
    const cutoff = Date.now() - windowMs;
    for (const [ip, timestamps] of requests) {
      const recent = timestamps.filter((t) => t > cutoff);
      if (recent.length === 0) {
        requests.delete(ip);
      } else {
        requests.set(ip, recent);
      }
    }
  }, windowMs);
  cleanup.unref();

  const middleware = (req: Request, res: Response, next: NextFunction): void => {
    const ip = req.ip ?? req.socket.remoteAddress ?? "unknown";
    const now = Date.now();
    const windowStart = now - windowMs;

    const timestamps = requests.get(ip) ?? [];
    const recent = timestamps.filter((t) => t > windowStart);

    if (recent.length >= maxRequests) {
      const oldestInWindow = recent[0] ?? now;
      const resetMs = oldestInWindow + windowMs;
      const resetEpochSeconds = Math.ceil(resetMs / 1000);
      const retryAfterSeconds = Math.max(1, Math.ceil((resetMs - now) / 1000));

      if (recent.length > 0) {
        // Keep actively rate-limited clients hot so they are not evicted before idle entries.
        requests.delete(ip);
        requests.set(ip, recent);
      }
      res.setHeader("X-RateLimit-Limit", String(maxRequests));
      res.setHeader("X-RateLimit-Remaining", "0");
      res.setHeader("X-RateLimit-Reset", String(resetEpochSeconds));
      res.setHeader("Retry-After", String(retryAfterSeconds));
      res.status(429).json({ error: "Too many requests" });
      return;
    }

    if (requests.has(ip)) {
      // Refresh key order so oldest-key eviction targets idle entries first.
      requests.delete(ip);
    } else if (requests.size >= maxEntries) {
      const oldestKey = requests.keys().next().value;
      if (oldestKey !== undefined) {
        requests.delete(oldestKey);
      }
    }

    recent.push(now);
    requests.set(ip, recent);

    const remaining = Math.max(0, maxRequests - recent.length);
    const oldestInWindow = recent[0] ?? now;
    const resetEpochSeconds = Math.ceil((oldestInWindow + windowMs) / 1000);

    res.setHeader("X-RateLimit-Limit", String(maxRequests));
    res.setHeader("X-RateLimit-Remaining", String(remaining));
    res.setHeader("X-RateLimit-Reset", String(resetEpochSeconds));

    next();
  };

  return Object.assign(middleware, {
    dispose(): void {
      clearInterval(cleanup);
      requests.clear();
    },
  });
}
