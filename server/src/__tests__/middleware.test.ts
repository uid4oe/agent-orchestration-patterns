import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { Request, Response, NextFunction } from "express";
import { createRateLimiter } from "../middleware/rate-limiter.js";
import { requestLogger } from "../middleware/request-logger.js";

function createMockReq(overrides?: {
  ip?: string;
  hasIp?: boolean;
  remoteAddress?: string;
  hasRemoteAddress?: boolean;
  method?: string;
  path?: string;
  originalUrl?: string;
}): Request {
  const ip =
    overrides?.hasIp === false ? undefined : (overrides?.ip ?? "127.0.0.1");
  const remoteAddress =
    overrides?.hasRemoteAddress === false
      ? undefined
      : (overrides?.remoteAddress ?? overrides?.ip ?? "127.0.0.1");
  return {
    ip,
    method: overrides?.method ?? "GET",
    path: overrides?.path ?? "/test",
    originalUrl: overrides?.originalUrl ?? "/test",
    socket: { remoteAddress },
  } as unknown as Request;
}

function createMockRes(): Response & {
  headers: Record<string, string>;
  statusCode: number;
  jsonBody: unknown;
  writableEnded: boolean;
  emitEvent(event: string): void;
} {
  const listeners = new Map<string, Array<() => void>>();
  const mock = {
    headers: {} as Record<string, string>,
    statusCode: 200,
    jsonBody: undefined as unknown,
    writableEnded: false,
    setHeader(name: string, value: string) {
      mock.headers[name] = value;
      return mock;
    },
    status(code: number) {
      mock.statusCode = code;
      return mock;
    },
    json(body: unknown) {
      mock.jsonBody = body;
      mock.writableEnded = true;
      return mock;
    },
    on(event: string, handler: () => void) {
      const list = listeners.get(event) ?? [];
      list.push(handler);
      listeners.set(event, list);
      return mock;
    },
    emitEvent(event: string) {
      for (const handler of listeners.get(event) ?? []) {
        handler();
      }
    },
  };
  return mock as unknown as Response & typeof mock;
}

describe("createRateLimiter", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("sets X-RateLimit headers on allowed requests and Retry-After on 429", () => {
    const limiter = createRateLimiter(2, 10_000);
    const next: NextFunction = vi.fn();

    const res1 = createMockRes();
    limiter(createMockReq({ ip: "10.0.0.1" }), res1, next);
    expect(next).toHaveBeenCalledTimes(1);
    expect(res1.headers["X-RateLimit-Limit"]).toBe("2");
    expect(res1.headers["X-RateLimit-Remaining"]).toBe("1");
    expect(Number(res1.headers["X-RateLimit-Reset"])).toBeGreaterThan(0);

    const res2 = createMockRes();
    limiter(createMockReq({ ip: "10.0.0.1" }), res2, next);
    expect(next).toHaveBeenCalledTimes(2);
    expect(res2.headers["X-RateLimit-Remaining"]).toBe("0");

    const res3 = createMockRes();
    limiter(createMockReq({ ip: "10.0.0.1" }), res3, next);
    expect(next).toHaveBeenCalledTimes(2);
    expect(res3.statusCode).toBe(429);
    expect(res3.jsonBody).toEqual({ error: "Too many requests" });
    expect(res3.headers["X-RateLimit-Limit"]).toBe("2");
    expect(res3.headers["X-RateLimit-Remaining"]).toBe("0");
    expect(Number(res3.headers["Retry-After"])).toBeGreaterThanOrEqual(1);
  });

  it("allows requests again after the window elapses", () => {
    const limiter = createRateLimiter(1, 5_000);
    const next: NextFunction = vi.fn();

    limiter(createMockReq({ ip: "10.0.0.2" }), createMockRes(), next);
    expect(next).toHaveBeenCalledTimes(1);

    const blocked = createMockRes();
    limiter(createMockReq({ ip: "10.0.0.2" }), blocked, next);
    expect(blocked.statusCode).toBe(429);

    vi.advanceTimersByTime(5_001);

    const allowed = createMockRes();
    limiter(createMockReq({ ip: "10.0.0.2" }), allowed, next);
    expect(next).toHaveBeenCalledTimes(2);
    expect(allowed.headers["X-RateLimit-Remaining"]).toBe("0");
  });

  it("evicts oldest IP entry when maxEntries cap is reached", () => {
    const limiter = createRateLimiter(1, 60_000, 2);
    const next: NextFunction = vi.fn();

    // Fill IP1 and IP2 (map at capacity 2)
    limiter(createMockReq({ ip: "10.0.0.1" }), createMockRes(), next);
    limiter(createMockReq({ ip: "10.0.0.2" }), createMockRes(), next);
    expect(next).toHaveBeenCalledTimes(2);

    // IP3 evicts IP1 (oldest)
    limiter(createMockReq({ ip: "10.0.0.3" }), createMockRes(), next);
    expect(next).toHaveBeenCalledTimes(3);

    // IP2 is still tracked and rate-limited
    const resIp2 = createMockRes();
    limiter(createMockReq({ ip: "10.0.0.2" }), resIp2, next);
    expect(resIp2.statusCode).toBe(429);

    // IP1 was evicted, so its counter starts fresh
    const resIp1 = createMockRes();
    limiter(createMockReq({ ip: "10.0.0.1" }), resIp1, next);
    expect(next).toHaveBeenCalledTimes(4);
    expect(resIp1.statusCode).toBe(200);
  });

  it("keeps actively rate-limited IPs hot so idle entries are evicted first", () => {
    const limiter = createRateLimiter(1, 60_000, 2);
    const next: NextFunction = vi.fn();

    limiter(createMockReq({ ip: "10.0.0.1" }), createMockRes(), next);
    limiter(createMockReq({ ip: "10.0.0.2" }), createMockRes(), next);

    // IP1 hits 429 and refreshes its recency ahead of idle IP2
    const blockedIp1 = createMockRes();
    limiter(createMockReq({ ip: "10.0.0.1" }), blockedIp1, next);
    expect(blockedIp1.statusCode).toBe(429);

    // IP3 arrives and evicts idle IP2 instead of actively rate-limited IP1
    limiter(createMockReq({ ip: "10.0.0.3" }), createMockRes(), next);

    const stillBlockedIp1 = createMockRes();
    limiter(createMockReq({ ip: "10.0.0.1" }), stillBlockedIp1, next);
    expect(stillBlockedIp1.statusCode).toBe(429);
  });

  it("falls back to socket.remoteAddress and then 'unknown' when req.ip is absent", () => {
    const limiter = createRateLimiter(1, 10_000);
    const next: NextFunction = vi.fn();

    const socketReq1 = createMockReq({
      hasIp: false,
      remoteAddress: "192.168.1.50",
    });
    limiter(socketReq1, createMockRes(), next);
    expect(next).toHaveBeenCalledTimes(1);

    const blockedSocketRes = createMockRes();
    limiter(
      createMockReq({ hasIp: false, remoteAddress: "192.168.1.50" }),
      blockedSocketRes,
      next,
    );
    expect(blockedSocketRes.statusCode).toBe(429);

    const unknownReq1 = createMockReq({
      hasIp: false,
      hasRemoteAddress: false,
    });
    limiter(unknownReq1, createMockRes(), next);
    expect(next).toHaveBeenCalledTimes(2);

    const blockedUnknownRes = createMockRes();
    limiter(
      createMockReq({ hasIp: false, hasRemoteAddress: false }),
      blockedUnknownRes,
      next,
    );
    expect(blockedUnknownRes.statusCode).toBe(429);
  });

  it("prunes expired entries on the cleanup interval so stale IPs do not evict active ones", () => {
    const limiter = createRateLimiter(1, 5_000, 2);
    const next: NextFunction = vi.fn();

    // t = 0: IP1 records a request
    limiter(createMockReq({ ip: "10.0.0.1" }), createMockRes(), next);

    // t = 3s: IP2 records a request
    vi.advanceTimersByTime(3_000);
    limiter(createMockReq({ ip: "10.0.0.2" }), createMockRes(), next);

    // t = 4s: IP1 hits 429 and refreshes its map recency behind IP2 while keeping timestamp t = 0
    vi.advanceTimersByTime(1_000);
    const blockedIp1 = createMockRes();
    limiter(createMockReq({ ip: "10.0.0.1" }), blockedIp1, next);
    expect(blockedIp1.statusCode).toBe(429);

    // t = 5.001s: cleanup interval ran at t = 5s and pruned expired IP1, freeing capacity
    vi.advanceTimersByTime(1_001);

    // IP3 arrives — because cleanup deleted IP1, active IP2 is NOT evicted
    limiter(createMockReq({ ip: "10.0.0.3" }), createMockRes(), next);

    const blockedIp2 = createMockRes();
    limiter(createMockReq({ ip: "10.0.0.2" }), blockedIp2, next);
    expect(blockedIp2.statusCode).toBe(429);
    limiter.dispose();
  });

  it("throws RangeError for invalid windowMs, maxRequests, or maxEntries", () => {
    for (const badWindow of [0, -1, -1000, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => createRateLimiter(10, badWindow)).toThrow(RangeError);
    }

    for (const badMax of [-1, -10, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => createRateLimiter(badMax, 1_000)).toThrow(RangeError);
    }

    for (const badEntries of [0, -1, 2.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => createRateLimiter(10, 1_000, badEntries)).toThrow(RangeError);
    }
  });

  it("allows maxRequests of 0 and rejects all requests with 429", () => {
    const limiter = createRateLimiter(0, 10_000);
    const next: NextFunction = vi.fn();

    const res = createMockRes();
    limiter(createMockReq({ ip: "10.0.0.9" }), res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(429);
    expect(res.headers["X-RateLimit-Limit"]).toBe("0");
    expect(res.headers["X-RateLimit-Remaining"]).toBe("0");
    limiter.dispose();
  });

  it("clears its cleanup interval cleanly when dispose() is called", () => {
    expect(vi.getTimerCount()).toBe(0);
    const limiter = createRateLimiter(5, 10_000);
    expect(vi.getTimerCount()).toBe(1);

    limiter.dispose();
    expect(vi.getTimerCount()).toBe(0);

    // Repeated dispose calls are safe no-ops
    expect(() => limiter.dispose()).not.toThrow();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("requestLogger", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("logs once on normal completion even when both finish and close fire", () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const req = createMockReq({
      method: "POST",
      path: "/run",
      originalUrl: "/api/patterns/router/run?verbose=1",
    });
    const res = createMockRes();
    res.statusCode = 200;
    const next: NextFunction = vi.fn();

    requestLogger(req, res, next);
    expect(next).toHaveBeenCalledOnce();

    res.writableEnded = true;
    res.emitEvent("finish");
    res.emitEvent("close");

    expect(logSpy).toHaveBeenCalledTimes(1);
    const message = String(logSpy.mock.calls[0]?.[0]);
    expect(message).toContain("POST /api/patterns/router/run?verbose=1 200");
    expect(message).not.toContain("(aborted)");
  });

  it("logs once with (aborted) when connection closes before response finishes", () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const req = createMockReq({
      method: "POST",
      path: "/run",
      originalUrl: "/api/patterns/debate/run",
    });
    const res = createMockRes();
    res.statusCode = 200;
    res.writableEnded = false;
    const next: NextFunction = vi.fn();

    requestLogger(req, res, next);
    res.emitEvent("close");
    res.emitEvent("finish");

    expect(logSpy).toHaveBeenCalledTimes(1);
    const message = String(logSpy.mock.calls[0]?.[0]);
    expect(message).toContain("POST /api/patterns/debate/run 200");
    expect(message).toContain("(aborted)");
  });

  it("sanitizes CRLF, ANSI escapes, NUL bytes, unicode line separators, and overlong URLs", () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const forgedUrl =
      "/api/patterns/echo/run\r\n[12:00:00] GET /admin 200\x1b[31mRED\x1b[0m\x00\u2028\u2029" +
      "a".repeat(800);
    const req = createMockReq({
      method: "POST\r\nINJECT",
      path: "/run",
      originalUrl: forgedUrl,
    });
    const res = createMockRes();
    res.statusCode = 400;
    const next: NextFunction = vi.fn();

    requestLogger(req, res, next);
    res.writableEnded = true;
    res.emitEvent("finish");

    expect(logSpy).toHaveBeenCalledTimes(1);
    const message = String(logSpy.mock.calls[0]?.[0]);
    expect(message).not.toContain("\r");
    expect(message).not.toContain("\n");
    expect(message).not.toContain("\x1b");
    expect(message).not.toContain("[31m");
    expect(message).not.toContain("\x00");
    expect(message).not.toContain("\u2028");
    expect(message).not.toContain("\u2029");
    expect(message.length).toBeLessThan(600);
  });
});
