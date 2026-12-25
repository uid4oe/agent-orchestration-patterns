import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import express from "express";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import type { Server } from "node:http";
import type * as CoreModule from "@agent-patterns/core";
import type { PatternRunner, StreamEmitter } from "@agent-patterns/core";
import {
  createEvalRoutes,
  resolveDatasetPathInRoot,
  resolveSafeDatasetPath,
} from "../routes/evals.js";
import type { PatternEntry, PatternMap } from "../routes/patterns.js";

vi.mock("@agent-patterns/core", async (importOriginal) => {
  const actual = await importOriginal<typeof CoreModule>();
  return {
    ...actual,
    loadDataset: vi.fn(),
    runEval: vi.fn(),
    createTrace: vi.fn().mockResolvedValue(null),
    logGeneration: vi.fn(),
    score: vi.fn(),
    flushLangfuse: vi.fn().mockResolvedValue(undefined),
    createProvider: vi.fn(),
  };
});

import {
  createProvider,
  createTrace,
  DatasetValidationError,
  flushLangfuse,
  loadDataset,
  logGeneration,
  runEval,
} from "@agent-patterns/core";

function createTestRunner(): PatternRunner {
  return {
    run: async (_input: string, emitter: StreamEmitter) => {
      emitter.emit({ type: "chunk", agent: "test", content: "response" });
      return { output: "response", totalUsage: { inputTokens: 10, outputTokens: 5 } };
    },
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
): Promise<{ status: number; body: string }> {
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
          resolve({ status: res.status, body: text });
          server.close();
        })
        .catch((err: unknown) => {
          server.close();
          reject(err);
        });
    });
  });
}

describe("Eval routes", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env["LLM_PROVIDER"];
    delete process.env["LLM_MODEL"];
    delete process.env["EVAL_MODEL"];
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  function createApp(
    patterns?: PatternMap,
    evalOptions?: { patternModel?: string },
  ): express.Express {
    const app = express();
    app.use(express.json());
    app.use(
      "/api/evals",
      createEvalRoutes(patterns ?? createTestPatterns(), evalOptions),
    );
    return app;
  }

  describe("resolveSafeDatasetPath", () => {
    it("resolves default dataset path inside patterns directory", () => {
      const resolved = resolveSafeDatasetPath("router");
      expect(resolved).toMatch(/patterns\/router\/src\/eval\/dataset\.json$/);
    });

    it("accepts a relative .json path inside patterns directory", () => {
      const resolved = resolveSafeDatasetPath(
        "router",
        "patterns/router/src/eval/dataset.json",
      );
      expect(resolved).toMatch(/patterns\/router\/src\/eval\/dataset\.json$/);
    });

    it("rejects traversal, absolute, prefix-collision, and non-json paths", () => {
      const invalidPaths = [
        "../../etc/passwd",
        "/etc/passwd",
        "/etc/passwd.json",
        "../patterns-evil/dataset.json",
        "patterns/router/src/index.ts",
        "patterns/router/../../package.json",
        "patterns/router/src/eval/dataset.json\0.txt",
        "   ",
      ];
      for (const bad of invalidPaths) {
        expect(() => resolveSafeDatasetPath("echo", bad)).toThrow(
          "Invalid datasetPath: must be a .json file inside the patterns directory",
        );
      }

      for (const badPattern of ["", ".", "..", "router/sub", "router\\sub", "a\0b"]) {
        expect(() => resolveSafeDatasetPath(badPattern)).toThrow(
          "Invalid datasetPath: must be a .json file inside the patterns directory",
        );
      }
    });

    it("blocks symlink escapes, dangling symlinks, non-json symlink targets, and .json directories", async () => {
      const tempRoot = await mkdtemp(resolve(tmpdir(), "eval-path-sec-"));
      try {
        const patternsDir = resolve(tempRoot, "patterns", "demo", "src", "eval");
        const outsideDir = resolve(tempRoot, "outside");
        await mkdir(patternsDir, { recursive: true });
        await mkdir(outsideDir, { recursive: true });

        const validDataset = resolve(patternsDir, "dataset.json");
        const tsFile = resolve(tempRoot, "patterns", "demo", "src", "index.ts");
        const outsideSecret = resolve(outsideDir, "secret.json");
        const jsonDir = resolve(patternsDir, "dir.json");

        await writeFile(validDataset, '{"name":"ok","items":[]}', "utf-8");
        await writeFile(tsFile, "export {};", "utf-8");
        await writeFile(outsideSecret, '{"secret":true}', "utf-8");
        await mkdir(jsonDir, { recursive: true });

        await symlink(outsideSecret, resolve(patternsDir, "escape-file.json"));
        await symlink(tsFile, resolve(patternsDir, "non-json-target.json"));
        await symlink(outsideDir, resolve(tempRoot, "patterns", "evil-dir"));
        await symlink(
          resolve(outsideDir, "does-not-exist.json"),
          resolve(patternsDir, "dangling.json"),
        );

        const resolvedValid = resolveDatasetPathInRoot(
          tempRoot,
          "demo",
          "patterns/demo/src/eval/dataset.json",
        );
        expect(resolvedValid).toMatch(/patterns\/demo\/src\/eval\/dataset\.json$/);

        const blocked = [
          "patterns/demo/src/eval/escape-file.json",
          "patterns/demo/src/eval/non-json-target.json",
          "patterns/evil-dir/secret.json",
          "patterns/evil-dir/missing.json",
          "patterns/demo/src/eval/dangling.json",
          "patterns/demo/src/eval/dir.json",
        ];
        for (const bad of blocked) {
          expect(() => resolveDatasetPathInRoot(tempRoot, "demo", bad)).toThrow(
            "Invalid datasetPath: must be a .json file inside the patterns directory",
          );
        }
      } finally {
        await rm(tempRoot, { recursive: true, force: true });
      }
    });
  });

  describe("POST /api/evals/:name/run", () => {
    it("returns 404 for unknown pattern", async () => {
      const app = createApp();
      const res = await makeRequest(app, "post", "/api/evals/nonexistent/run", {});
      expect(res.status).toBe(404);
      expect(JSON.parse(res.body)).toEqual({ error: "Pattern not found" });
    });

    it("returns eval results on success", async () => {
      const mockResult = {
        results: [
          {
            input: "test",
            output: "response",
            scores: { relevance: { score: 0.8, reasoning: "Good" } },
            usage: { inputTokens: 12, outputTokens: 8 },
            latencyMs: 42,
          },
        ],
        averages: { relevance: 0.8 },
      };

      vi.mocked(loadDataset).mockResolvedValue({
        name: "test",
        items: [{ input: "test" }],
      });
      vi.mocked(runEval).mockResolvedValue(mockResult);

      const app = createApp();
      const res = await makeRequest(app, "post", "/api/evals/echo/run", {});
      expect(res.status).toBe(200);

      const body = JSON.parse(res.body) as typeof mockResult;
      expect(body.results).toHaveLength(1);
      expect(body.averages.relevance).toBe(0.8);
    });

    it("returns generic 500 without leaking raw error details when dataset loading fails", async () => {
      vi.spyOn(console, "warn").mockImplementation(() => {});
      vi.mocked(loadDataset).mockRejectedValue(
        new Error("EACCES: open /var/secrets/data.json with sk-secret-123"),
      );

      const app = createApp();
      const res = await makeRequest(app, "post", "/api/evals/echo/run", {});
      expect(res.status).toBe(500);
      expect(JSON.parse(res.body)).toEqual({ error: "Evaluation failed" });
      expect(res.body).not.toContain("/var/secrets");
      expect(res.body).not.toContain("sk-secret-123");
    });

    it("returns 404 without leaking filesystem paths when dataset file does not exist", async () => {
      const enoent = Object.assign(
        new Error("ENOENT: no such file or directory, open '/abs/server/path/dataset.json'"),
        { code: "ENOENT" },
      );
      vi.mocked(loadDataset).mockRejectedValue(enoent);

      const app = createApp();
      const res = await makeRequest(app, "post", "/api/evals/echo/run", {});
      expect(res.status).toBe(404);
      expect(JSON.parse(res.body)).toEqual({ error: "Dataset file not found" });
      expect(res.body).not.toContain("/abs/server/path");
    });

    it("handles omitted request body using default criteria", async () => {
      vi.mocked(loadDataset).mockResolvedValue({
        name: "test",
        items: [{ input: "test" }],
      });
      vi.mocked(runEval).mockResolvedValue({ results: [], averages: {} });

      const app = createApp();
      const res = await makeRequest(app, "post", "/api/evals/echo/run");
      expect(res.status).toBe(200);
      expect(runEval).toHaveBeenCalledOnce();
      const callArgs = vi.mocked(runEval).mock.calls[0]![0];
      expect(callArgs.criteria).toEqual(["relevance"]);
    });

    it("uses default criteria when none provided", async () => {
      vi.mocked(loadDataset).mockResolvedValue({
        name: "test",
        items: [{ input: "test" }],
      });
      vi.mocked(runEval).mockResolvedValue({ results: [], averages: {} });

      const app = createApp();
      await makeRequest(app, "post", "/api/evals/echo/run", {});

      expect(runEval).toHaveBeenCalledOnce();
      const callArgs = vi.mocked(runEval).mock.calls[0]![0];
      expect(callArgs.criteria).toEqual(["relevance"]);
    });

    it("uses trimmed custom criteria when provided", async () => {
      vi.mocked(loadDataset).mockResolvedValue({
        name: "test",
        items: [{ input: "test" }],
      });
      vi.mocked(runEval).mockResolvedValue({ results: [], averages: {} });

      const app = createApp();
      await makeRequest(app, "post", "/api/evals/echo/run", {
        criteria: [" accuracy ", "completeness"],
      });

      expect(runEval).toHaveBeenCalledOnce();
      const callArgs = vi.mocked(runEval).mock.calls[0]![0];
      expect(callArgs.criteria).toEqual(["accuracy", "completeness"]);
    });

    it("rejects path traversal, absolute paths, and non-json datasetPath with 400", async () => {
      const app = createApp();
      const cases = [
        { datasetPath: "../../etc/passwd" },
        { datasetPath: "/etc/passwd" },
        { datasetPath: "patterns/router/src/index.ts" },
        { datasetPath: "patterns/router/../../package.json" },
        { datasetPath: 123 },
      ];

      for (const payload of cases) {
        const res = await makeRequest(app, "post", "/api/evals/echo/run", payload);
        expect(res.status).toBe(400);
        expect(JSON.parse(res.body)).toEqual({
          error:
            "Invalid datasetPath: must be a .json file inside the patterns directory",
        });
      }
      expect(loadDataset).not.toHaveBeenCalled();
    });

    it("rejects invalid criteria payloads with 400", async () => {
      const app = createApp();
      const invalidPayloads = [
        { criteria: [] },
        { criteria: "relevance" },
        { criteria: ["   "] },
        { criteria: [42] },
        { criteria: ["a".repeat(201)] },
        { criteria: ["__proto__"] },
        { criteria: ["constructor"] },
        { criteria: ["prototype"] },
        { criteria: ["relevance\r\ninjected"] },
        { criteria: ["rel\x00evance"] },
        { criteria: ["<script>"] },
        { criteria: Array.from({ length: 11 }, (_, i) => `c${i}`) },
      ];

      for (const payload of invalidPayloads) {
        const res = await makeRequest(app, "post", "/api/evals/echo/run", payload);
        expect(res.status).toBe(400);
      }
      expect(runEval).not.toHaveBeenCalled();
    });

    it("catches invalid LLM_PROVIDER configuration cleanly and returns generic 500", async () => {
      vi.spyOn(console, "warn").mockImplementation(() => {});
      process.env["LLM_PROVIDER"] = "invalid-provider";
      const app = createApp();
      const res = await makeRequest(app, "post", "/api/evals/echo/run", {});

      expect(res.status).toBe(500);
      expect(JSON.parse(res.body)).toEqual({ error: "Evaluation failed" });
      expect(res.body).not.toContain("invalid-provider");
    });

    it("uses provider default model when EVAL_MODEL is unset or empty", async () => {
      process.env["LLM_PROVIDER"] = "anthropic";
      process.env["EVAL_MODEL"] = "   ";

      vi.mocked(loadDataset).mockResolvedValue({
        name: "test",
        items: [{ input: "test" }],
      });
      vi.mocked(runEval).mockResolvedValue({ results: [], averages: {} });

      const app = createApp();
      const res = await makeRequest(app, "post", "/api/evals/echo/run", {});

      expect(res.status).toBe(200);
      expect(createProvider).toHaveBeenCalledWith(
        "anthropic",
        "claude-sonnet-4-20250514",
      );
    });

    it("isolates Langfuse failures and still returns HTTP 200 with eval results", async () => {
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      const mockResult = {
        results: [
          {
            input: "test",
            output: "response",
            scores: { relevance: { score: 0.9, reasoning: "Great" } },
            usage: { inputTokens: 25, outputTokens: 15 },
            latencyMs: 120,
          },
        ],
        averages: { relevance: 0.9 },
      };

      vi.mocked(loadDataset).mockResolvedValue({
        name: "test",
        items: [{ input: "test" }],
      });
      vi.mocked(runEval).mockResolvedValue(mockResult);
      vi.mocked(createTrace).mockRejectedValueOnce(new Error("Langfuse unreachable"));

      const app = createApp();
      const res = await makeRequest(app, "post", "/api/evals/echo/run", {});

      expect(res.status).toBe(200);
      expect(JSON.parse(res.body)).toEqual(mockResult);
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining("Langfuse unreachable"),
      );
    });

    it("forwards real usage and latencyMs to Langfuse logGeneration and flushes", async () => {
      const fakeTrace = {
        id: "t-1",
        generation: vi.fn(),
        score: vi.fn(),
      };
      vi.mocked(createTrace).mockResolvedValueOnce(fakeTrace);
      vi.mocked(loadDataset).mockResolvedValue({
        name: "test",
        items: [{ input: "hello" }],
      });
      vi.mocked(runEval).mockResolvedValue({
        results: [
          {
            input: "hello",
            output: "world",
            scores: { relevance: { score: 0.85, reasoning: "Solid" } },
            usage: { inputTokens: 40, outputTokens: 20 },
            latencyMs: 250,
          },
        ],
        averages: { relevance: 0.85 },
      });

      const app = createApp();
      const res = await makeRequest(app, "post", "/api/evals/echo/run", {});

      expect(res.status).toBe(200);
      expect(logGeneration).toHaveBeenCalledWith(
        expect.objectContaining({
          trace: fakeTrace,
          usage: { inputTokens: 40, outputTokens: 20 },
          latencyMs: 250,
        }),
      );
      expect(flushLangfuse).toHaveBeenCalledTimes(1);
    });

    it("deduplicates trimmed criteria preserving first-seen order", async () => {
      vi.mocked(loadDataset).mockResolvedValue({
        name: "test",
        items: [{ input: "test" }],
      });
      vi.mocked(runEval).mockResolvedValue({ results: [], averages: {} });

      const app = createApp();
      const res = await makeRequest(app, "post", "/api/evals/echo/run", {
        criteria: [" accuracy ", "relevance", "accuracy", " relevance "],
      });

      expect(res.status).toBe(200);
      expect(runEval).toHaveBeenCalledOnce();
      expect(vi.mocked(runEval).mock.calls[0]?.[0].criteria).toEqual([
        "accuracy",
        "relevance",
      ]);
    });

    it("returns 400 when loadDataset fails validation on a non-dataset JSON file or invalid JSON", async () => {
      const actualCore = await vi.importActual<typeof CoreModule>("@agent-patterns/core");
      vi.mocked(loadDataset).mockImplementationOnce(actualCore.loadDataset);

      const app = createApp();
      const pkgRes = await makeRequest(app, "post", "/api/evals/echo/run", {
        datasetPath: "patterns/router/package.json",
      });
      expect(pkgRes.status).toBe(400);
      expect(JSON.parse(pkgRes.body)).toEqual({
        error: "Invalid dataset format: expected { name: non-empty string, items: array }",
      });

      vi.mocked(loadDataset).mockRejectedValueOnce(
        new DatasetValidationError('Invalid dataset item at index 0: "input" must be a non-empty string'),
      );
      const schemaRes = await makeRequest(app, "post", "/api/evals/echo/run", {});
      expect(schemaRes.status).toBe(400);
      expect(JSON.parse(schemaRes.body)).toEqual({
        error: 'Invalid dataset item at index 0: "input" must be a non-empty string',
      });

      vi.mocked(loadDataset).mockRejectedValueOnce(new SyntaxError("Unexpected token"));
      const syntaxRes = await makeRequest(app, "post", "/api/evals/echo/run", {});
      expect(syntaxRes.status).toBe(400);
      expect(JSON.parse(syntaxRes.body)).toEqual({
        error: "Invalid dataset JSON: file must contain valid JSON",
      });
    });

    it("aborts remaining eval items when the HTTP client disconnects mid-batch", async () => {
      const actualCore = await vi.importActual<typeof CoreModule>("@agent-patterns/core");
      const seenInputs: string[] = [];
      let signalFirstItemStarted!: () => void;
      const firstItemStarted = new Promise<void>((resolve) => {
        signalFirstItemStarted = resolve;
      });
      let signalAbortObserved!: () => void;
      const abortObserved = new Promise<void>((resolve) => {
        signalAbortObserved = resolve;
      });

      const slowRunner: PatternRunner = {
        run: async (input: string, emitter: StreamEmitter) => {
          seenInputs.push(input);
          signalFirstItemStarted();
          await new Promise<void>((resolve) => {
            if (emitter.signal?.aborted) {
              signalAbortObserved();
              resolve();
              return;
            }
            emitter.signal?.addEventListener(
              "abort",
              () => {
                signalAbortObserved();
                resolve();
              },
              { once: true },
            );
          });
          return { output: "", totalUsage: { inputTokens: 0, outputTokens: 0 } };
        },
      };

      const patterns = new Map<string, PatternEntry>([
        ["slow", { name: "slow", description: "Slow pattern", runner: slowRunner }],
      ]);

      vi.mocked(loadDataset).mockResolvedValueOnce({
        name: "batch",
        items: [{ input: "item-1" }, { input: "item-2" }, { input: "item-3" }],
      });
      vi.mocked(runEval).mockImplementationOnce(actualCore.runEval);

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
        const requestPromise = fetch(`http://127.0.0.1:${addr.port}/api/evals/slow/run`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ criteria: ["relevance"] }),
          signal: clientAbort.signal,
        }).catch(() => undefined);

        await firstItemStarted;
        clientAbort.abort();
        await abortObserved;
        await requestPromise;

        expect(seenInputs).toEqual(["item-1"]);
        expect(createTrace).not.toHaveBeenCalled();
      } finally {
        await new Promise<void>((resolve) => server.close(() => resolve()));
      }
    });

    it("annotates failed items as ERROR in Langfuse and logs patternModel rather than EVAL_MODEL", async () => {
      process.env["LLM_PROVIDER"] = "openai";
      process.env["LLM_MODEL"] = "gpt-4o";
      process.env["EVAL_MODEL"] = "gpt-4o-mini";

      const fakeTrace = {
        id: "t-err",
        generation: vi.fn(),
        score: vi.fn(),
      };
      vi.mocked(createTrace).mockResolvedValueOnce(fakeTrace);
      vi.mocked(loadDataset).mockResolvedValueOnce({
        name: "mixed",
        items: [{ input: "ok" }, { input: "broken" }],
      });
      vi.mocked(runEval).mockResolvedValueOnce({
        results: [
          {
            input: "ok",
            output: "good answer",
            scores: { relevance: { score: 0.9, reasoning: "Strong" } },
            usage: { inputTokens: 30, outputTokens: 15 },
            latencyMs: 110,
          },
          {
            input: "broken",
            output: "",
            scores: {},
            usage: { inputTokens: 12, outputTokens: 0 },
            latencyMs: 40,
            error: "Specialist failed",
          },
        ],
        averages: { relevance: 0.9 },
      });

      const app = createApp(undefined, { patternModel: "gpt-4.1" });
      const res = await makeRequest(app, "post", "/api/evals/echo/run", {});

      expect(res.status).toBe(200);
      expect(createProvider).toHaveBeenCalledWith("openai", "gpt-4o-mini");

      const firstGen = vi.mocked(logGeneration).mock.calls[0]?.[0];
      expect(firstGen).toMatchObject({
        trace: fakeTrace,
        model: "gpt-4.1",
        output: "good answer",
      });
      expect(firstGen?.level).toBeUndefined();
      expect(firstGen?.statusMessage).toBeUndefined();

      expect(vi.mocked(logGeneration).mock.calls[1]?.[0]).toMatchObject({
        trace: fakeTrace,
        model: "gpt-4.1",
        output: "",
        level: "ERROR",
        statusMessage: "Specialist failed",
      });
    });

    it("falls back to LLM_MODEL when EVAL_MODEL is unset", async () => {
      process.env["LLM_PROVIDER"] = "google";
      process.env["LLM_MODEL"] = "gemini-2.5-flash";

      vi.mocked(loadDataset).mockResolvedValueOnce({
        name: "test",
        items: [{ input: "test" }],
      });
      vi.mocked(runEval).mockResolvedValueOnce({ results: [], averages: {} });

      const app = createApp();
      const res = await makeRequest(app, "post", "/api/evals/echo/run", {});

      expect(res.status).toBe(200);
      expect(createProvider).toHaveBeenCalledWith("google", "gemini-2.5-flash");
    });
  });
});
