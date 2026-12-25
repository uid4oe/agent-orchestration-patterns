import { describe, it, expect } from "vitest";
import express from "express";
import type { Server } from "node:http";
import type { PatternRunner, StreamEmitter, TokenUsage } from "@agent-patterns/core";
import { markErrorEmitted } from "@agent-patterns/core";
import { createPatternRoutes, MAX_INPUT_LENGTH } from "../routes/patterns.js";
import type { PatternEntry, PatternMap } from "../routes/patterns.js";

function createTestRunner(
  handler?: (input: string, emitter: StreamEmitter) => Promise<{ output: string; totalUsage: TokenUsage }>,
): PatternRunner {
  return {
    run: handler ?? (async (_input: string, emitter: StreamEmitter) => {
      emitter.emit({ type: "agent_start", agent: "test", role: "worker" });
      emitter.emit({ type: "chunk", agent: "test", content: "response" });
      emitter.emit({ type: "agent_end", agent: "test", durationMs: 50, usage: { inputTokens: 10, outputTokens: 5 } });
      emitter.emit({ type: "done", totalUsage: { inputTokens: 10, outputTokens: 5 } });
      return { output: "response", totalUsage: { inputTokens: 10, outputTokens: 5 } };
    }),
  };
}

function createTestPatterns(): PatternMap {
  return new Map<string, PatternEntry>([
    ["echo", { name: "echo", description: "Echo pattern", runner: createTestRunner() }],
  ]);
}

async function makeRequest(
  app: express.Express,
  method: "get" | "post",
  path: string,
  body?: Record<string, unknown>,
): Promise<{ status: number; headers: Record<string, string>; body: string }> {
  return new Promise((resolve, reject) => {
    const server: Server = app.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (!addr || typeof addr === "string") {
        reject(new Error("Failed to get server address"));
        return;
      }
      const url = `http://127.0.0.1:${addr.port}${path}`;
      const options: RequestInit = {
        method: method.toUpperCase(),
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      };

      fetch(url, options)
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

describe("Pattern routes", () => {
  function createApp(patterns?: PatternMap): express.Express {
    const app = express();
    app.use(express.json());
    app.use("/api/patterns", createPatternRoutes(patterns ?? createTestPatterns()));
    return app;
  }

  describe("GET /api/patterns", () => {
    it("returns empty list when no patterns registered", async () => {
      const app = createApp(new Map());
      const res = await makeRequest(app, "get", "/api/patterns");
      expect(res.status).toBe(200);
      expect(JSON.parse(res.body)).toEqual([]);
    });

    it("returns pattern names and descriptions", async () => {
      const app = createApp();
      const res = await makeRequest(app, "get", "/api/patterns");
      expect(res.status).toBe(200);
      const data = JSON.parse(res.body) as Array<{ name: string; description: string }>;
      expect(data).toHaveLength(1);
      expect(data[0]).toEqual({ name: "echo", description: "Echo pattern" });
    });
  });

  describe("POST /api/patterns/:name/run", () => {
    it("returns 404 for unknown pattern", async () => {
      const app = createApp();
      const res = await makeRequest(app, "post", "/api/patterns/nonexistent/run", { input: "test" });
      expect(res.status).toBe(404);
      expect(JSON.parse(res.body)).toEqual({ error: "Pattern not found" });
    });

    it("returns 400 when request body is omitted", async () => {
      const app = createApp();
      const res = await makeRequest(app, "post", "/api/patterns/echo/run");
      expect(res.status).toBe(400);
      expect(JSON.parse(res.body)).toEqual({ error: "Input must be a non-empty string" });
    });

    it("returns 400 when input is missing", async () => {
      const app = createApp();
      const res = await makeRequest(app, "post", "/api/patterns/echo/run", {});
      expect(res.status).toBe(400);
      expect(JSON.parse(res.body)).toEqual({ error: "Input must be a non-empty string" });
    });

    it("returns 400 when input is empty string", async () => {
      const app = createApp();
      const res = await makeRequest(app, "post", "/api/patterns/echo/run", { input: "  " });
      expect(res.status).toBe(400);
      expect(JSON.parse(res.body)).toEqual({ error: "Input must be a non-empty string" });
    });

    it("returns 400 when input is not a string", async () => {
      const app = createApp();
      const res = await makeRequest(app, "post", "/api/patterns/echo/run", { input: 123 });
      expect(res.status).toBe(400);
      expect(JSON.parse(res.body)).toEqual({ error: "Input must be a non-empty string" });
    });

    it("rejects NUL bytes and control-char-only inputs and strips remaining non-whitespace control chars", async () => {
      let receivedInput = "";
      const capturingRunner = createTestRunner(async (input, emitter) => {
        receivedInput = input;
        emitter.emit({ type: "chunk", agent: "echo", content: input });
        emitter.emit({ type: "done", totalUsage: { inputTokens: 1, outputTokens: 1 } });
        return { output: input, totalUsage: { inputTokens: 1, outputTokens: 1 } };
      });
      const patterns = new Map<string, PatternEntry>([
        ["echo", { name: "echo", description: "Echo pattern", runner: capturingRunner }],
      ]);
      const app = createApp(patterns);

      const nulRes = await makeRequest(app, "post", "/api/patterns/echo/run", {
        input: "hello\x00world",
      });
      expect(nulRes.status).toBe(400);

      const ctrlOnlyRes = await makeRequest(app, "post", "/api/patterns/echo/run", {
        input: "\x07\x1b\x08\x7f",
      });
      expect(ctrlOnlyRes.status).toBe(400);

      const cleanedRes = await makeRequest(app, "post", "/api/patterns/echo/run", {
        input: "Hello\x07\x1b\n\tworld",
      });
      expect(cleanedRes.status).toBe(200);
      expect(receivedInput).toBe("Hello\n\tworld");
    });

    it("streams SSE events for valid input", async () => {
      const app = createApp();
      const res = await makeRequest(app, "post", "/api/patterns/echo/run", { input: "hello" });
      expect(res.status).toBe(200);
      expect(res.headers["content-type"]).toContain("text/event-stream");

      const lines = res.body.split("\n\n").filter((l) => l.startsWith("data: "));
      expect(lines.length).toBeGreaterThanOrEqual(4);

      const events = lines.map((l) => JSON.parse(l.replace("data: ", "")) as { type: string });
      const types = events.map((e) => e.type);
      expect(types).toContain("agent_start");
      expect(types).toContain("chunk");
      expect(types).toContain("agent_end");
      expect(types).toContain("done");
    });

    it("emits error and done events when runner throws", async () => {
      const failRunner = createTestRunner(async () => {
        throw new Error("runner failed");
      });
      const patterns = new Map<string, PatternEntry>([
        ["fail", { name: "fail", description: "Failing pattern", runner: failRunner }],
      ]);
      const app = createApp(patterns);
      const res = await makeRequest(app, "post", "/api/patterns/fail/run", { input: "hello" });
      expect(res.status).toBe(200);

      const lines = res.body.split("\n\n").filter((l) => l.startsWith("data: "));
      const events = lines.map((l) => JSON.parse(l.replace("data: ", "")) as { type: string; message?: string });
      const types = events.map((e) => e.type);
      expect(types).toContain("error");
      expect(types).toContain("done");

      const errorEvent = events.find((e) => e.type === "error");
      expect(errorEvent?.message).toBe("runner failed");
    });

    it("returns 400 when input exceeds maximum allowed length", async () => {
      const app = createApp();
      const oversized = "a".repeat(MAX_INPUT_LENGTH + 1);
      const res = await makeRequest(app, "post", "/api/patterns/echo/run", {
        input: oversized,
      });

      expect(res.status).toBe(400);
      expect(JSON.parse(res.body)).toEqual({
        error: `Input exceeds maximum length of ${MAX_INPUT_LENGTH} characters`,
      });
    });

    it("accepts input at exact maximum allowed length", async () => {
      const app = createApp();
      const exactMax = "a".repeat(MAX_INPUT_LENGTH);
      const res = await makeRequest(app, "post", "/api/patterns/echo/run", {
        input: exactMax,
      });

      expect(res.status).toBe(200);
    });

    it("does not emit a duplicate error event when runner already marked the error emitted", async () => {
      const alreadyEmittedRunner = createTestRunner(async (_input, emitter) => {
        const err = new Error("agent blew up");
        emitter.emit({ type: "error", agent: "worker", message: err.message });
        markErrorEmitted(err);
        throw err;
      });
      const patterns = new Map<string, PatternEntry>([
        ["dedup", { name: "dedup", description: "Dedup pattern", runner: alreadyEmittedRunner }],
      ]);
      const app = createApp(patterns);

      const res = await makeRequest(app, "post", "/api/patterns/dedup/run", {
        input: "hello",
      });
      expect(res.status).toBe(200);

      const lines = res.body.split("\n\n").filter((l) => l.startsWith("data: "));
      const events = lines.map(
        (l) => JSON.parse(l.replace("data: ", "")) as { type: string; agent?: string; message?: string },
      );
      const errorEvents = events.filter((e) => e.type === "error");
      expect(errorEvents).toEqual([
        { type: "error", agent: "worker", message: "agent blew up" },
      ]);
      expect(events.filter((e) => e.type === "done")).toHaveLength(1);
    });

    it("ends the SSE stream cleanly when runner finishes without emitting done", async () => {
      const silentRunner = createTestRunner(async (_input, emitter) => {
        emitter.emit({ type: "chunk", agent: "test", content: "partial" });
        return { output: "partial", totalUsage: { inputTokens: 1, outputTokens: 1 } };
      });
      const patterns = new Map<string, PatternEntry>([
        ["silent", { name: "silent", description: "Silent finish", runner: silentRunner }],
      ]);
      const app = createApp(patterns);

      const res = await makeRequest(app, "post", "/api/patterns/silent/run", {
        input: "hello",
      });
      expect(res.status).toBe(200);
      expect(res.body).toContain('"partial"');
    });

    it("aborts the in-flight pattern runner AbortSignal when the HTTP client disconnects", async () => {
      let signalRunnerStarted!: () => void;
      const runnerStarted = new Promise<void>((resolve) => {
        signalRunnerStarted = resolve;
      });
      let signalRunnerAborted!: () => void;
      const runnerAborted = new Promise<void>((resolve) => {
        signalRunnerAborted = resolve;
      });
      let observedAborted = false;

      const streamingRunner = createTestRunner(async (_input, emitter) => {
        emitter.emit({ type: "agent_start", agent: "worker", role: "worker" });
        emitter.emit({ type: "chunk", agent: "worker", content: "starting..." });
        signalRunnerStarted();

        await new Promise<void>((resolve) => {
          if (emitter.signal?.aborted) {
            observedAborted = true;
            signalRunnerAborted();
            resolve();
            return;
          }
          emitter.signal?.addEventListener(
            "abort",
            () => {
              observedAborted = true;
              signalRunnerAborted();
              resolve();
            },
            { once: true },
          );
        });

        return { output: "", totalUsage: { inputTokens: 0, outputTokens: 0 } };
      });

      const patterns = new Map<string, PatternEntry>([
        ["slow", { name: "slow", description: "Slow streaming pattern", runner: streamingRunner }],
      ]);
      const app = createApp(patterns);
      const server: Server = await new Promise((resolve) => {
        const s = app.listen(0, "127.0.0.1", () => resolve(s));
      });

      try {
        const addr = server.address();
        if (!addr || typeof addr === "string") {
          throw new Error("Failed to bind ephemeral port");
        }

        const clientAbort = new AbortController();
        const response = await fetch(`http://127.0.0.1:${addr.port}/api/patterns/slow/run`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ input: "long task" }),
          signal: clientAbort.signal,
        });

        await runnerStarted;
        const reader = response.body?.getReader();
        if (reader) {
          await reader.read();
        }

        clientAbort.abort();
        await reader?.cancel().catch(() => undefined);

        await runnerAborted;
        expect(observedAborted).toBe(true);
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    });
  });
});
