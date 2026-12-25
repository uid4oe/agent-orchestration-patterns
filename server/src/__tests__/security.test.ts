import { describe, it, expect, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "node:http";
import type { Server } from "node:http";
import type express from "express";
import type { PatternEntry, PatternMap } from "../routes/patterns.js";
import {
  configureServerTimeouts,
  createApp,
  parseCorsOrigins,
  parseTrustProxy,
  SERVER_HEADERS_TIMEOUT_MS,
  SERVER_KEEP_ALIVE_TIMEOUT_MS,
} from "../index.js";
import {
  sanitizeClientError,
  sanitizeLogValue,
} from "../utils/error-sanitizer.js";

const CURRENT_DIR = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = resolve(CURRENT_DIR, "..", "..", "..");

async function sendRequest(
  app: express.Express,
  method: string,
  path: string,
  options?: { headers?: Record<string, string>; body?: string },
): Promise<{ status: number; headers: Record<string, string>; body: string }> {
  return new Promise((resolvePromise, reject) => {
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
          resolvePromise({ status: res.status, headers, body: text });
          server.close();
        })
        .catch((err: unknown) => {
          server.close();
          reject(err);
        });
    });
  });
}

function makeTestPatterns(extra?: Array<[string, PatternEntry]>): PatternMap {
  const map = new Map<string, PatternEntry>([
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
  for (const [key, entry] of extra ?? []) {
    map.set(key, entry);
  }
  return map;
}

function assertBaseSecurityHeaders(
  headers: Record<string, string>,
  options?: { sse?: boolean },
): void {
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["x-frame-options"]).toBe("DENY");
  expect(headers["referrer-policy"]).toBe("no-referrer");
  expect(headers["permissions-policy"]).toBe(
    "camera=(), microphone=(), geolocation=()",
  );
  expect(headers["content-security-policy"]).toBe(
    "default-src 'none'; frame-ancestors 'none'",
  );
  expect(headers["x-powered-by"]).toBeUndefined();
  if (options?.sse) {
    expect(headers["content-type"]).toBe("text/event-stream; charset=utf-8");
    expect(headers["cache-control"]).toBe("no-cache, no-transform");
  } else {
    expect(headers["cache-control"]).toBe("no-store");
  }
}

describe("error-sanitizer utilities", () => {
  it("redacts API keys, bearer tokens, absolute paths, ANSI codes, control chars, and stack traces", () => {
    const raw = [
      "\x1b[31mAuth failed\x1b[0m for key sk-proj-secret_123 and AIzaSyFakeKey987",
      "with Bearer top.secret.token reading /srv/app/secret.key",
      "and /var/run/config.json and C:\\app\\creds.txt\x00\u2028\u2029",
      "    at loadSecret (/app/server/src/index.ts:42:10)",
      "    at async main (/opt/service/server/index.ts:10:2)",
    ].join("\n");

    const sanitized = sanitizeClientError(new Error(raw), "Request failed");

    expect(sanitized).not.toContain("sk-proj-secret_123");
    expect(sanitized).not.toContain("AIzaSyFakeKey987");
    expect(sanitized).not.toContain("Bearer");
    expect(sanitized).not.toContain("top.secret.token");
    expect(sanitized).not.toContain("/srv/app/secret.key");
    expect(sanitized).not.toContain("/var/run/config.json");
    expect(sanitized).not.toContain("C:\\app\\creds.txt");
    expect(sanitized).not.toContain("loadSecret");
    expect(sanitized).not.toContain("\x1b");
    expect(sanitized).not.toContain("\x00");
    expect(sanitized).not.toContain("\u2028");
    expect(sanitized).not.toContain("\u2029");
    expect(sanitized).toContain("Auth failed");
    expect(sanitized).toContain("[REDACTED]");
  });

  it("does not falsely redact benign words containing sk- like task-123", () => {
    expect(sanitizeClientError(new Error("task-123 failed"), "Fallback")).toBe(
      "task-123 failed",
    );
  });

  it("falls back when input is non-string/non-Error, empty, control-only, or redacted to noise", () => {
    expect(sanitizeClientError(null, "Fallback")).toBe("Fallback");
    expect(sanitizeClientError({ raw: true }, "Fallback")).toBe("Fallback");
    expect(sanitizeClientError("", "Fallback")).toBe("Fallback");
    expect(sanitizeClientError("\x1b[31m\x00\r\n\t\x7f\x1b[0m", "Fallback")).toBe(
      "Fallback",
    );
    expect(sanitizeClientError("sk-secret-token-value", "Fallback")).toBe(
      "Fallback",
    );
    expect(sanitizeClientError("Bearer secret-jwt", "Fallback")).toBe(
      "Fallback",
    );
    expect(sanitizeClientError("/etc/passwd", "Fallback")).toBe("Fallback");
  });

  it("caps sanitized client error messages at 200 characters", () => {
    const longMsg = "Upstream failure: " + "a".repeat(300);
    const sanitized = sanitizeClientError(new Error(longMsg), "Fallback");
    expect(sanitized.length).toBeLessThanOrEqual(200);
    expect(sanitized.endsWith("...")).toBe(true);
  });

  it("sanitizes log values by removing ANSI CSI, control chars, line separators, and capping length", () => {
    const raw =
      "/api/test\x1b[31mRED\x1b[0m\r\n[12:00:00] GET /forged\x00\u2028\u2029" +
      "x".repeat(600);
    const sanitized = sanitizeLogValue(raw);

    expect(sanitized.length).toBeLessThanOrEqual(512);
    expect(sanitized).not.toContain("\r");
    expect(sanitized).not.toContain("\n");
    expect(sanitized).not.toContain("\x1b");
    expect(sanitized).not.toContain("[31m");
    expect(sanitized).not.toContain("\x00");
    expect(sanitized).not.toContain("\u2028");
    expect(sanitized).not.toContain("\u2029");
    expect(sanitized).toContain("/api/testRED");
  });
});

describe("Security headers across all response statuses", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("sets all required security headers on 200, 400, 404, 413, 429, 500, and SSE responses", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const shutdown = new AbortController();
    const app = createApp(makeTestPatterns(), {
      rateLimitMax: 2,
      rateLimitWindowMs: 60_000,
      shutdownSignal: shutdown.signal,
    });

    try {
      // 200 JSON
      const res200 = await sendRequest(app, "GET", "/api/health");
      expect(res200.status).toBe(200);
      assertBaseSecurityHeaders(res200.headers);

      // 404 unmatched route
      const res404Route = await sendRequest(app, "GET", "/api/unknown-route");
      expect(res404Route.status).toBe(404);
      assertBaseSecurityHeaders(res404Route.headers);

      // 400 malformed JSON (consumes 1st rate limit slot)
      const res400 = await sendRequest(app, "POST", "/api/patterns/echo/run", {
        headers: { "Content-Type": "application/json" },
        body: "{bad",
      });
      expect(res400.status).toBe(400);
      assertBaseSecurityHeaders(res400.headers);

      // 413 payload too large (consumes 2nd rate limit slot)
      const res413 = await sendRequest(app, "POST", "/api/patterns/echo/run", {
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ input: "x".repeat(70_000) }),
      });
      expect(res413.status).toBe(413);
      assertBaseSecurityHeaders(res413.headers);

      // 429 rate limited
      const res429 = await sendRequest(app, "POST", "/api/patterns/echo/run", {
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ input: "hi" }),
      });
      expect(res429.status).toBe(429);
      assertBaseSecurityHeaders(res429.headers);
    } finally {
      shutdown.abort();
    }

    // SSE response
    const sseShutdown = new AbortController();
    const sseApp = createApp(makeTestPatterns(), {
      shutdownSignal: sseShutdown.signal,
    });
    try {
      const resSse = await sendRequest(sseApp, "POST", "/api/patterns/echo/run", {
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ input: "hello" }),
      });
      expect(resSse.status).toBe(200);
      assertBaseSecurityHeaders(resSse.headers, { sse: true });
    } finally {
      sseShutdown.abort();
    }

    // 500 unhandled error
    const errShutdown = new AbortController();
    const throwingPatterns: PatternMap = {
      get: () => {
        throw new Error("boom with /etc/secret and sk-leak-123");
      },
      has: () => false,
      size: 0,
      entries: () => [][Symbol.iterator](),
      keys: () => [][Symbol.iterator](),
      values: () => [][Symbol.iterator](),
      forEach: () => {},
      [Symbol.iterator]: () => [][Symbol.iterator](),
    };
    const errApp = createApp(throwingPatterns, {
      shutdownSignal: errShutdown.signal,
    });
    try {
      const res500 = await sendRequest(errApp, "POST", "/api/patterns/echo/run", {
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ input: "hi" }),
      });
      expect(res500.status).toBe(500);
      assertBaseSecurityHeaders(res500.headers);
      expect(JSON.parse(res500.body)).toEqual({
        error: "Internal server error",
      });
    } finally {
      errShutdown.abort();
    }
  });
});

describe("CORS hardening and origin validation", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("rejects wildcard, path, query, hash, non-http, and malformed origins in parseCorsOrigins", () => {
    const invalid = [
      "*",
      "https://example.com/",
      "https://example.com/path",
      "https://example.com?query=1",
      "https://example.com#hash",
      "javascript:alert(1)",
      "file:///etc/passwd",
      "ftp://example.com",
      "https://user:pass@example.com",
      "not-a-url",
      "http://localhost:3000, *",
    ];
    for (const bad of invalid) {
      expect(() => parseCorsOrigins(bad)).toThrow(/Invalid CORS origin/);
    }
  });

  it("omits CORS headers for disallowed origins and enforces preflight and exposed headers", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const shutdown = new AbortController();
    const app = createApp(makeTestPatterns(), {
      corsOrigin: "https://allowed.example.com",
      shutdownSignal: shutdown.signal,
    });

    try {
      const disallowed = await sendRequest(app, "GET", "/api/health", {
        headers: { Origin: "https://evil.example.com" },
      });
      expect(disallowed.status).toBe(200);
      expect(disallowed.headers["access-control-allow-origin"]).toBeUndefined();

      const preflight = await sendRequest(app, "OPTIONS", "/api/patterns/echo/run", {
        headers: {
          Origin: "https://allowed.example.com",
          "Access-Control-Request-Method": "POST",
          "Access-Control-Request-Headers": "Content-Type",
        },
      });
      expect(preflight.status).toBe(204);
      expect(preflight.headers["access-control-allow-origin"]).toBe(
        "https://allowed.example.com",
      );
      expect(preflight.headers["access-control-allow-methods"]).toBe(
        "GET,POST,OPTIONS",
      );
      expect(preflight.headers["access-control-allow-headers"]).toBe(
        "Content-Type",
      );

      const allowed = await sendRequest(app, "POST", "/api/patterns/echo/run", {
        headers: {
          Origin: "https://allowed.example.com",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ input: "hello" }),
      });
      expect(allowed.status).toBe(200);
      expect(allowed.headers["access-control-allow-origin"]).toBe(
        "https://allowed.example.com",
      );
      expect(allowed.headers["access-control-expose-headers"]).toBe(
        "Retry-After,X-RateLimit-Limit,X-RateLimit-Remaining,X-RateLimit-Reset",
      );
    } finally {
      shutdown.abort();
    }
  });
});

describe("trustProxy, eval rate limiting, and server timeouts", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("parses TRUST_PROXY values safely with false as default", () => {
    expect(parseTrustProxy(undefined)).toBe(false);
    expect(parseTrustProxy("")).toBe(false);
    expect(parseTrustProxy("false")).toBe(false);
    expect(parseTrustProxy("FALSE")).toBe(false);
    expect(parseTrustProxy("true")).toBe(true);
    expect(parseTrustProxy("TRUE")).toBe(true);
    expect(parseTrustProxy("0")).toBe(0);
    expect(parseTrustProxy("1")).toBe(1);
    expect(parseTrustProxy("2")).toBe(2);
    expect(parseTrustProxy("loopback")).toBe("loopback");
    expect(parseTrustProxy("uniquelocal")).toBe("uniquelocal");
    expect(parseTrustProxy("127.0.0.1, 10.0.0.0/8")).toBe(
      "127.0.0.1, 10.0.0.0/8",
    );
  });

  it("prevents X-Forwarded-For rate-limit spoofing when trustProxy is false and separates IPs when trustProxy is 1", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});

    // Default trustProxy: false -> X-Forwarded-For must be ignored
    const untrustedShutdown = new AbortController();
    const untrustedApp = createApp(makeTestPatterns(), {
      rateLimitMax: 1,
      rateLimitWindowMs: 60_000,
      trustProxy: false,
      shutdownSignal: untrustedShutdown.signal,
    });
    try {
      const first = await sendRequest(
        untrustedApp,
        "POST",
        "/api/patterns/echo/run",
        {
          headers: {
            "Content-Type": "application/json",
            "X-Forwarded-For": "203.0.113.10",
          },
          body: JSON.stringify({ input: "req 1" }),
        },
      );
      expect(first.status).toBe(200);

      const spoofed = await sendRequest(
        untrustedApp,
        "POST",
        "/api/patterns/echo/run",
        {
          headers: {
            "Content-Type": "application/json",
            "X-Forwarded-For": "203.0.113.99",
          },
          body: JSON.stringify({ input: "req 2" }),
        },
      );
      expect(spoofed.status).toBe(429);
    } finally {
      untrustedShutdown.abort();
    }

    // trustProxy: 1 -> distinct X-Forwarded-For clients have distinct buckets
    const trustedShutdown = new AbortController();
    const trustedApp = createApp(makeTestPatterns(), {
      rateLimitMax: 1,
      rateLimitWindowMs: 60_000,
      trustProxy: 1,
      shutdownSignal: trustedShutdown.signal,
    });
    try {
      const clientA = await sendRequest(
        trustedApp,
        "POST",
        "/api/patterns/echo/run",
        {
          headers: {
            "Content-Type": "application/json",
            "X-Forwarded-For": "203.0.113.10",
          },
          body: JSON.stringify({ input: "req A" }),
        },
      );
      expect(clientA.status).toBe(200);

      const clientB = await sendRequest(
        trustedApp,
        "POST",
        "/api/patterns/echo/run",
        {
          headers: {
            "Content-Type": "application/json",
            "X-Forwarded-For": "203.0.113.20",
          },
          body: JSON.stringify({ input: "req B" }),
        },
      );
      expect(clientB.status).toBe(200);

      const clientA2 = await sendRequest(
        trustedApp,
        "POST",
        "/api/patterns/echo/run",
        {
          headers: {
            "Content-Type": "application/json",
            "X-Forwarded-For": "203.0.113.10",
          },
          body: JSON.stringify({ input: "req A2" }),
        },
      );
      expect(clientA2.status).toBe(429);
    } finally {
      trustedShutdown.abort();
    }
  });

  it("enforces stricter default rate limit of 5 on POST /api/evals/:name/run", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const shutdown = new AbortController();
    const app = createApp(makeTestPatterns(), {
      rateLimitMax: 20,
      rateLimitWindowMs: 60_000,
      shutdownSignal: shutdown.signal,
    });

    try {
      for (let i = 0; i < 5; i++) {
        const res = await sendRequest(app, "POST", "/api/evals/nonexistent/run", {
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({}),
        });
        expect(res.status).toBe(404);
        expect(res.headers["x-ratelimit-limit"]).toBe("5");
      }

      const sixth = await sendRequest(app, "POST", "/api/evals/nonexistent/run", {
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      expect(sixth.status).toBe(429);
      expect(sixth.headers["x-ratelimit-limit"]).toBe("5");
    } finally {
      shutdown.abort();
    }
  });

  it("configures explicit headersTimeout and keepAliveTimeout on HTTP servers", () => {
    const server = createServer();
    configureServerTimeouts(server);
    expect(server.headersTimeout).toBe(SERVER_HEADERS_TIMEOUT_MS);
    expect(server.keepAliveTimeout).toBe(SERVER_KEEP_ALIVE_TIMEOUT_MS);
    expect(server.headersTimeout).toBe(15_000);
    expect(server.keepAliveTimeout).toBe(65_000);
  });
});

describe("Input validation and prototype pollution defense", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("rejects non-object JSON bodies, prototype params, control-char/NUL prompts, and unsafe eval criteria", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const shutdown = new AbortController();
    const app = createApp(makeTestPatterns(), {
      rateLimitMax: 50,
      evalRateLimitMax: 50,
      shutdownSignal: shutdown.signal,
    });

    try {
      // Non-object JSON bodies
      for (const body of ["null", "[]", '"str"', "123"]) {
        const res = await sendRequest(app, "POST", "/api/patterns/echo/run", {
          headers: { "Content-Type": "application/json" },
          body,
        });
        expect(res.status).toBe(400);
      }

      // Prototype-pollution pattern names return 404
      for (const protoName of ["__proto__", "constructor", "prototype"]) {
        const patternRes = await sendRequest(
          app,
          "POST",
          `/api/patterns/${protoName}/run`,
          {
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ input: "hello" }),
          },
        );
        expect(patternRes.status).toBe(404);

        const evalRes = await sendRequest(
          app,
          "POST",
          `/api/evals/${protoName}/run`,
          {
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({}),
          },
        );
        expect(evalRes.status).toBe(404);
      }

      // Control-char-only and NUL-byte prompt inputs return 400
      for (const badInput of [
        "\x00",
        "hello\x00world",
        "\x07\x1b\x08\x7f",
        " \x07 \x1b ",
      ]) {
        const res = await sendRequest(app, "POST", "/api/patterns/echo/run", {
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ input: badInput }),
        });
        expect(res.status).toBe(400);
      }

      // CRLF / control chars / unsafe chars in eval criteria return 400
      for (const badCriteria of [
        ["relevance\r\nInjected"],
        ["relevance\n"],
        ["rel\x00evance"],
        ["rel\x1b[31mevance"],
        ["<script>alert(1)</script>"],
        ["relevance; drop table"],
      ]) {
        const res = await sendRequest(app, "POST", "/api/evals/echo/run", {
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ criteria: badCriteria }),
        });
        expect(res.status).toBe(400);
      }
    } finally {
      shutdown.abort();
    }
  });
});

describe("End-to-end error redaction over SSE and HTTP", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("never leaks API keys, bearer tokens, filesystem paths, or stack traces over SSE error events", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const leakingRunner: PatternEntry = {
      name: "leaky",
      description: "Leaks sensitive info in errors",
      runner: {
        run: async (_input, emitter) => {
          emitter.emit({
            type: "error",
            agent: "worker",
            message:
              "Upstream 401 with sk-secret-key-999 and Bearer secret-jwt at /var/secrets/app.key\n    at internalCall (/app/server/src/secret.ts:12:4)",
          });
          throw new Error(
            "Secondary failure AIzaSyLeakedKey12345 in /opt/service/config.json\n    at runner (/app/index.ts:99:1)",
          );
        },
      },
    };

    const shutdown = new AbortController();
    const app = createApp(makeTestPatterns([["leaky", leakingRunner]]), {
      shutdownSignal: shutdown.signal,
    });

    try {
      const res = await sendRequest(app, "POST", "/api/patterns/leaky/run", {
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ input: "trigger" }),
      });

      expect(res.status).toBe(200);
      expect(res.body).not.toContain("sk-secret-key-999");
      expect(res.body).not.toContain("AIzaSyLeakedKey12345");
      expect(res.body).not.toContain("Bearer");
      expect(res.body).not.toContain("secret-jwt");
      expect(res.body).not.toContain("/var/secrets/app.key");
      expect(res.body).not.toContain("/opt/service/config.json");
      expect(res.body).not.toContain("internalCall");
      expect(res.body).not.toContain("/app/server/src/secret.ts");
    } finally {
      shutdown.abort();
    }
  });

  it("never leaks secrets, paths, or stack traces from HTTP 500 eval responses", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const originalProvider = process.env["LLM_PROVIDER"];
    process.env["LLM_PROVIDER"] = "bad\r\nsk-secret-123-/etc/passwd";

    const shutdown = new AbortController();
    const app = createApp(makeTestPatterns(), {
      shutdownSignal: shutdown.signal,
    });

    try {
      const res = await sendRequest(app, "POST", "/api/evals/echo/run", {
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });

      expect(res.status).toBe(500);
      expect(JSON.parse(res.body)).toEqual({ error: "Evaluation failed" });
      expect(res.body).not.toContain("sk-secret-123");
      expect(res.body).not.toContain("/etc/passwd");
      expect(res.body).not.toContain("LLM_PROVIDER");
      expect(warnSpy).toHaveBeenCalled();
      const loggedLine = String(warnSpy.mock.calls[0]?.[0] ?? "");
      expect(loggedLine).not.toContain("\r");
      expect(loggedLine).not.toContain("\n");
    } finally {
      if (originalProvider === undefined) {
        delete process.env["LLM_PROVIDER"];
      } else {
        process.env["LLM_PROVIDER"] = originalProvider;
      }
      shutdown.abort();
    }
  });

  it("sanitizes generic 4xx Express error messages without leaking secrets or paths", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const shutdown = new AbortController();
    const clientErrPatterns: PatternMap = {
      get: () => {
        throw Object.assign(
          new Error(
            "Invalid auth sk-leaked-4xx reading /var/secrets/key.pem\n    at check (/app/auth.ts:7:2)",
          ),
          { status: 422 },
        );
      },
      has: () => false,
      size: 0,
      entries: () => [][Symbol.iterator](),
      keys: () => [][Symbol.iterator](),
      values: () => [][Symbol.iterator](),
      forEach: () => {},
      [Symbol.iterator]: () => [][Symbol.iterator](),
    };
    const app = createApp(clientErrPatterns, {
      shutdownSignal: shutdown.signal,
    });

    try {
      const res = await sendRequest(app, "POST", "/api/patterns/echo/run", {
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ input: "hi" }),
      });

      expect(res.status).toBe(422);
      assertBaseSecurityHeaders(res.headers);
      expect(res.body).not.toContain("sk-leaked-4xx");
      expect(res.body).not.toContain("/var/secrets/key.pem");
      expect(res.body).not.toContain("/app/auth.ts");
      expect(JSON.parse(res.body)).toMatchObject({
        error: expect.stringContaining("[REDACTED]") as string,
      });
    } finally {
      shutdown.abort();
    }
  });
});

describe("Hosting security header parity (firebase.json & frontend/nginx.conf)", () => {
  const EXPECTED_CSP =
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";
  const EXPECTED_PERMISSIONS_POLICY =
    "camera=(), microphone=(), geolocation=()";

  it("enforces matching security headers in firebase.json and frontend/nginx.conf", () => {
    const firebaseRaw = readFileSync(
      resolve(PROJECT_ROOT, "firebase.json"),
      "utf-8",
    );
    const firebaseConfig = JSON.parse(firebaseRaw) as {
      hosting: {
        headers: Array<{
          source: string;
          headers: Array<{ key: string; value: string }>;
        }>;
      };
    };

    const globalRule = firebaseConfig.hosting.headers.find(
      (rule) => rule.source === "**",
    );
    expect(globalRule).toBeDefined();
    const firebaseHeaders = new Map(
      (globalRule?.headers ?? []).map((h) => [h.key, h.value]),
    );

    expect(firebaseHeaders.get("X-Content-Type-Options")).toBe("nosniff");
    expect(firebaseHeaders.get("X-Frame-Options")).toBe("DENY");
    expect(firebaseHeaders.get("Referrer-Policy")).toBe(
      "strict-origin-when-cross-origin",
    );
    expect(firebaseHeaders.get("Permissions-Policy")).toBe(
      EXPECTED_PERMISSIONS_POLICY,
    );
    expect(firebaseHeaders.get("Strict-Transport-Security")).toBe(
      "max-age=31536000; includeSubDomains",
    );
    expect(firebaseHeaders.get("Content-Security-Policy")).toBe(EXPECTED_CSP);
    expect(firebaseRaw).not.toContain("SAMEORIGIN");

    const assetsRule = firebaseConfig.hosting.headers.find(
      (rule) => rule.source === "/assets/**",
    );
    expect(assetsRule).toBeDefined();
    const firebaseAssetHeaders = new Map(
      (assetsRule?.headers ?? []).map((h) => [h.key, h.value]),
    );
    expect(firebaseAssetHeaders.get("Cache-Control")).toBe(
      "public, max-age=31536000, immutable",
    );

    const nginxConf = readFileSync(
      resolve(PROJECT_ROOT, "frontend/nginx.conf"),
      "utf-8",
    );
    expect(nginxConf).toContain("server_tokens off;");
    expect(nginxConf).not.toContain("SAMEORIGIN");
    expect(nginxConf).not.toContain("expires 1y;");

    const assetsMatch = /location \^~ \/assets\/ \{([\s\S]*?)\n {4}\}/.exec(
      nginxConf,
    );
    const rootMatch = /location \/ \{([\s\S]*?)\n {4}\}/.exec(nginxConf);
    expect(assetsMatch?.[1]).toBeDefined();
    expect(rootMatch?.[1]).toBeDefined();

    expect(assetsMatch![1]).toContain(
      'add_header Cache-Control "public, max-age=31536000, immutable";',
    );
    expect(assetsMatch![1]).not.toContain(
      'add_header Cache-Control "public, max-age=31536000, immutable" always;',
    );

    for (const block of [assetsMatch![1]!, rootMatch![1]!]) {
      expect(block).toContain(
        'add_header X-Content-Type-Options "nosniff" always;',
      );
      expect(block).toContain('add_header X-Frame-Options "DENY" always;');
      expect(block).toContain(
        'add_header Referrer-Policy "strict-origin-when-cross-origin" always;',
      );
      expect(block).toContain(
        `add_header Permissions-Policy "${EXPECTED_PERMISSIONS_POLICY}" always;`,
      );
      expect(block).toContain(
        `add_header Content-Security-Policy "${EXPECTED_CSP}" always;`,
      );
    }
  });
});
