import { describe, it, expect, vi, afterEach } from "vitest";
import type express from "express";
import type { Server } from "node:http";
import type { PatternEntry, PatternMap } from "../routes/patterns.js";
import {
  createApp,
  createGracefulShutdown,
  parseCorsOrigins,
  parsePort,
} from "../index.js";

async function sendRawRequest(
  app: express.Express,
  method: string,
  path: string,
  options?: { headers?: Record<string, string>; body?: string },
): Promise<{ status: number; headers: Record<string, string>; body: string }> {
  return new Promise((resolve, reject) => {
    const server: Server = app.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (!addr || typeof addr === "string") {
        server.close();
        reject(new Error("Failed to bind ephemeral port"));
        return;
      }
      fetch(`http://127.0.0.1:${addr.port}${path}`, {
        method,
        headers: options?.headers,
        body: options?.body,
      })
        .then(async (res) => {
          const text = await res.text();
          const headers: Record<string, string> = {};
          res.headers.forEach((value, key) => {
            headers[key] = value;
          });
          resolve({ status: res.status, headers, body: text });
          server.close();
        })
        .catch((err: unknown) => {
          server.close();
          reject(err);
        });
    });
  });
}

describe("parsePort", () => {
  it("defaults to 3001 when unset or blank", () => {
    expect(parsePort(undefined)).toBe(3001);
    expect(parsePort("")).toBe(3001);
    expect(parsePort("   ")).toBe(3001);
  });

  it("parses valid port integers in 1..65535", () => {
    expect(parsePort("1")).toBe(1);
    expect(parsePort("3001")).toBe(3001);
    expect(parsePort(" 8080 ")).toBe(8080);
    expect(parsePort("65535")).toBe(65535);
  });

  it("throws on invalid or out-of-range port strings", () => {
    for (const bad of ["0", "65536", "-1", "abc", "3001px", "3.14", "NaN", "Infinity"]) {
      expect(() => parsePort(bad)).toThrow("Invalid port");
    }
  });
});

describe("parseCorsOrigins", () => {
  it("defaults to http://localhost:3000 when unset or blank", () => {
    expect(parseCorsOrigins(undefined)).toBe("http://localhost:3000");
    expect(parseCorsOrigins("")).toBe("http://localhost:3000");
    expect(parseCorsOrigins("   ")).toBe("http://localhost:3000");
    expect(parseCorsOrigins(" , , ")).toBe("http://localhost:3000");
  });

  it("returns a single trimmed string for one origin", () => {
    expect(parseCorsOrigins(" https://app.example.com ")).toBe(
      "https://app.example.com",
    );
  });

  it("returns an array of trimmed strings for comma-separated origins", () => {
    expect(
      parseCorsOrigins("http://localhost:3000, https://app.example.com , "),
    ).toEqual(["http://localhost:3000", "https://app.example.com"]);
  });
});

describe("createApp", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  function makePatterns(): PatternMap {
    return new Map<string, PatternEntry>([
      [
        "echo",
        {
          name: "echo",
          description: "Echo pattern",
          runner: {
            run: async (input, emitter) => {
              emitter.emit({ type: "chunk", agent: "echo", content: input });
              emitter.emit({
                type: "done",
                totalUsage: { inputTokens: 1, outputTokens: 1 },
              });
              return {
                output: input,
                totalUsage: { inputTokens: 1, outputTokens: 1 },
              };
            },
          },
        },
      ],
    ]);
  }

  it("responds to GET /api/health with 200 and security headers", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const app = createApp(makePatterns());

    const res = await sendRawRequest(app, "GET", "/api/health");
    expect(res.status).toBe(200);
    expect(JSON.parse(res.body)).toEqual({ status: "ok" });
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-frame-options"]).toBe("DENY");
    expect(res.headers["referrer-policy"]).toBe("no-referrer");
    expect(res.headers["x-powered-by"]).toBeUndefined();
  });

  it("returns JSON 400 error instead of HTML for malformed JSON payloads and logs the request", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const app = createApp(makePatterns());

    const res = await sendRawRequest(app, "POST", "/api/patterns/echo/run", {
      headers: { "Content-Type": "application/json" },
      body: '{"input": "broken',
    });

    expect(res.status).toBe(400);
    expect(res.headers["content-type"]).toContain("application/json");
    expect(JSON.parse(res.body)).toEqual({ error: "Invalid JSON payload" });
    expect(logSpy).toHaveBeenCalledWith(
      expect.stringContaining("POST /api/patterns/echo/run 400"),
    );
  });

  it("returns JSON 413 error when JSON payload exceeds 64kb limit and logs the request", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const app = createApp(makePatterns());

    const hugeBody = JSON.stringify({ input: "x".repeat(70_000) });
    const res = await sendRawRequest(app, "POST", "/api/patterns/echo/run", {
      headers: { "Content-Type": "application/json" },
      body: hugeBody,
    });

    expect(res.status).toBe(413);
    expect(res.headers["content-type"]).toContain("application/json");
    expect(JSON.parse(res.body)).toEqual({ error: "Payload too large" });
    expect(logSpy).toHaveBeenCalledWith(
      expect.stringContaining("POST /api/patterns/echo/run 413"),
    );
  });

  it("applies rate limiting before JSON parsing and returns JSON 500 for unhandled route errors", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const app = createApp(makePatterns(), {
      rateLimitMax: 1,
      rateLimitWindowMs: 60_000,
    });

    // Trigger rate limit on first request
    const first = await sendRawRequest(app, "POST", "/api/patterns/echo/run", {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ input: "ok" }),
    });
    expect(first.status).toBe(200);

    // Second request with malformed JSON should be rejected with 429 before JSON parsing
    const second = await sendRawRequest(app, "POST", "/api/patterns/echo/run", {
      headers: { "Content-Type": "application/json" },
      body: '{"broken',
    });
    expect(second.status).toBe(429);

    // Route mounted on app throwing synchronously/asynchronously returns JSON 500 instead of HTML
    const throwingPatterns: PatternMap = {
      get: () => {
        throw new Error("unexpected map failure");
      },
      has: () => false,
      size: 0,
      entries: () => [][Symbol.iterator](),
      keys: () => [][Symbol.iterator](),
      values: () => [][Symbol.iterator](),
      forEach: () => {},
      [Symbol.iterator]: () => [][Symbol.iterator](),
    };
    const errorApp = createApp(throwingPatterns);
    const errRes = await sendRawRequest(errorApp, "POST", "/api/patterns/echo/run", {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ input: "hi" }),
    });
    expect(errRes.status).toBe(500);
    expect(errRes.headers["content-type"]).toContain("application/json");
    expect(JSON.parse(errRes.body)).toEqual({ error: "Internal server error" });
  });

  it("applies configurable CORS origin and rate limit options", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const app = createApp(makePatterns(), {
      corsOrigin: "https://preview.example.com",
      rateLimitMax: 1,
      rateLimitWindowMs: 60_000,
    });

    const first = await sendRawRequest(app, "POST", "/api/patterns/echo/run", {
      headers: {
        "Content-Type": "application/json",
        Origin: "https://preview.example.com",
      },
      body: JSON.stringify({ input: "hi" }),
    });
    expect(first.status).toBe(200);
    expect(first.headers["access-control-allow-origin"]).toBe(
      "https://preview.example.com",
    );
    expect(first.headers["x-ratelimit-limit"]).toBe("1");

    const second = await sendRawRequest(app, "POST", "/api/patterns/echo/run", {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ input: "again" }),
    });
    expect(second.status).toBe(429);
    expect(second.headers["retry-after"]).toBeDefined();
  });

  it("aborts active SSE streams during graceful shutdown and resolves promptly without waiting for SHUTDOWN_TIMEOUT_MS", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});

    let signalStreamStarted!: () => void;
    const streamStarted = new Promise<void>((resolve) => {
      signalStreamStarted = resolve;
    });
    let runnerAborted = false;

    const patterns: PatternMap = new Map<string, PatternEntry>([
      [
        "slow",
        {
          name: "slow",
          description: "Long-running SSE pattern",
          runner: {
            run: async (_input, emitter) => {
              emitter.emit({ type: "agent_start", agent: "worker", role: "worker" });
              emitter.emit({ type: "chunk", agent: "worker", content: "working" });
              signalStreamStarted();
              await new Promise<void>((resolve) => {
                if (emitter.signal?.aborted) {
                  runnerAborted = true;
                  resolve();
                  return;
                }
                emitter.signal?.addEventListener(
                  "abort",
                  () => {
                    runnerAborted = true;
                    resolve();
                  },
                  { once: true },
                );
              });
              return { output: "", totalUsage: { inputTokens: 0, outputTokens: 0 } };
            },
          },
        },
      ],
    ]);

    const shutdownController = new AbortController();
    const app = createApp(patterns, {
      shutdownSignal: shutdownController.signal,
    });

    const server: Server = await new Promise((resolve) => {
      const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });
    const addr = server.address();
    if (!addr || typeof addr === "string") {
      server.close();
      throw new Error("Failed to bind ephemeral port");
    }

    const mockFlush = vi.fn().mockResolvedValue(undefined);
    const runShutdown = createGracefulShutdown({
      server,
      shutdownController,
      flush: mockFlush,
      timeoutMs: 10_000,
    });

    const res = await fetch(`http://127.0.0.1:${addr.port}/api/patterns/slow/run`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ input: "keep open" }),
    });
    expect(res.status).toBe(200);

    await streamStarted;

    // Client has read initial SSE data and is waiting on the open stream.
    const reader = res.body?.getReader();
    expect(reader).toBeDefined();
    await reader!.read();

    const shutdownStart = Date.now();
    const [graceful, duplicateResult] = await Promise.all([
      runShutdown(),
      runShutdown(),
    ]);
    const elapsedMs = Date.now() - shutdownStart;
    await reader!.cancel().catch(() => undefined);

    expect(runnerAborted).toBe(true);
    expect(graceful).toBe(true);
    expect(duplicateResult).toBe(true);
    expect(mockFlush).toHaveBeenCalledTimes(1);
    expect(elapsedMs).toBeLessThan(2_000);
  });
});
