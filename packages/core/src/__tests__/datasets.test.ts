import { describe, it, expect, vi } from "vitest";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  DatasetValidationError,
  loadDataset,
  MAX_DATASET_BYTES,
  MAX_DATASET_ITEMS,
  runEval,
} from "../eval/datasets.js";
import type { PatternRunner, Dataset } from "../eval/datasets.js";
import type { StreamEmitter } from "../stream/types.js";
import { OutputParseError } from "../stream/types.js";
import type { LLMProvider } from "../llm/provider.js";
import type { LLMResponse } from "../llm/types.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const FIXTURE_DIR = resolve(__dirname, "fixtures");

describe("loadDataset", () => {
  it("loads and parses a valid dataset file", async () => {
    const dataset = await loadDataset(resolve(FIXTURE_DIR, "test-dataset.json"));
    expect(dataset.name).toBe("test");
    expect(dataset.items).toHaveLength(2);
    expect(dataset.items[0]!.input).toBe("What is 2+2?");
    expect(dataset.items[1]!.input).toBe("Explain gravity");
  });

  it("throws ENOENT for missing file", async () => {
    await expect(loadDataset("/nonexistent/path.json")).rejects.toThrow();
  });

  it("throws on invalid JSON", async () => {
    await expect(loadDataset(resolve(FIXTURE_DIR, "invalid.json"))).rejects.toThrow();
  });

  it("throws on dataset missing items array", async () => {
    await expect(
      loadDataset(resolve(FIXTURE_DIR, "missing-items.json")),
    ).rejects.toThrow("Invalid dataset format");
  });

  it("throws on dataset missing name", async () => {
    await expect(
      loadDataset(resolve(FIXTURE_DIR, "missing-name.json")),
    ).rejects.toThrow("Invalid dataset format");
  });

  it("validates item fields and optional properties strictly", async () => {
    const tempDir = await mkdtemp(resolve(tmpdir(), "dataset-test-"));
    try {
      const writeTemp = async (file: string, data: unknown): Promise<string> => {
        const p = resolve(tempDir, file);
        await writeFile(p, JSON.stringify(data), "utf-8");
        return p;
      };

      const validPath = await writeTemp("valid.json", {
        name: "full-dataset",
        items: [
          {
            input: "Prompt 1",
            expectedOutput: "Expected 1",
            metadata: { difficulty: "easy" },
          },
        ],
      });
      const valid = await loadDataset(validPath);
      expect(valid).toEqual({
        name: "full-dataset",
        items: [
          {
            input: "Prompt 1",
            expectedOutput: "Expected 1",
            metadata: { difficulty: "easy" },
          },
        ],
      });

      const blankName = await writeTemp("blank-name.json", {
        name: "   ",
        items: [],
      });
      await expect(loadDataset(blankName)).rejects.toThrow("Invalid dataset format");

      const nonObjectItem = await writeTemp("non-object-item.json", {
        name: "bad",
        items: ["not an object"],
      });
      await expect(loadDataset(nonObjectItem)).rejects.toThrow("index 0");

      const blankInput = await writeTemp("blank-input.json", {
        name: "bad",
        items: [{ input: "  " }],
      });
      await expect(loadDataset(blankInput)).rejects.toThrow('"input" must be a non-empty string');

      const badExpected = await writeTemp("bad-expected.json", {
        name: "bad",
        items: [{ input: "ok", expectedOutput: 123 }],
      });
      await expect(loadDataset(badExpected)).rejects.toThrow('"expectedOutput" must be a string');

      const badMetadata = await writeTemp("bad-metadata.json", {
        name: "bad",
        items: [{ input: "ok", metadata: ["not", "record"] }],
      });
      await expect(loadDataset(badMetadata)).rejects.toThrow('"metadata" must be an object');
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  it("throws DatasetValidationError on invalid JSON and non-dataset schema files", async () => {
    await expect(
      loadDataset(resolve(FIXTURE_DIR, "invalid.json")),
    ).rejects.toBeInstanceOf(DatasetValidationError);

    const routerPackageJson = resolve(
      __dirname,
      "../../../../patterns/router/package.json",
    );
    await expect(loadDataset(routerPackageJson)).rejects.toBeInstanceOf(
      DatasetValidationError,
    );
  });

  it("rejects dataset files exceeding MAX_DATASET_BYTES or MAX_DATASET_ITEMS", async () => {
    const tempDir = await mkdtemp(resolve(tmpdir(), "dataset-bounds-"));
    try {
      const oversizedPath = resolve(tempDir, "oversized.json");
      const oversizedContent = JSON.stringify({
        name: "huge",
        items: [{ input: "x".repeat(MAX_DATASET_BYTES + 10) }],
      });
      await writeFile(oversizedPath, oversizedContent, "utf-8");
      await expect(loadDataset(oversizedPath)).rejects.toBeInstanceOf(
        DatasetValidationError,
      );
      await expect(loadDataset(oversizedPath)).rejects.toThrow(
        `Dataset file exceeds maximum size of ${MAX_DATASET_BYTES} bytes`,
      );

      const tooManyItemsPath = resolve(tempDir, "too-many.json");
      const tooManyItems = Array.from(
        { length: MAX_DATASET_ITEMS + 1 },
        (_, i) => ({ input: `prompt-${i}` }),
      );
      await writeFile(
        tooManyItemsPath,
        JSON.stringify({ name: "many", items: tooManyItems }),
        "utf-8",
      );
      await expect(loadDataset(tooManyItemsPath)).rejects.toBeInstanceOf(
        DatasetValidationError,
      );
      await expect(loadDataset(tooManyItemsPath)).rejects.toThrow(
        `Dataset exceeds maximum of ${MAX_DATASET_ITEMS} items`,
      );
    } finally {
      await rm(tempDir, { recursive: true, force: true });
    }
  });
});

describe("runEval", () => {
  function createMockRunner(output: string): PatternRunner {
    return {
      async run(_input: string, emitter: StreamEmitter) {
        emitter.emit({ type: "chunk", agent: "test", content: output });
        return { output, totalUsage: { inputTokens: 10, outputTokens: 5 } };
      },
    };
  }

  function createMockProvider(score: number, reasoning: string): LLMProvider {
    return {
      lastUsage: { inputTokens: 20, outputTokens: 10 },
      chatStream: vi.fn(),
      chat: vi.fn().mockResolvedValue({
        content: JSON.stringify({ score, reasoning }),
        usage: { inputTokens: 20, outputTokens: 10 },
        model: "test",
        latencyMs: 0,
      } satisfies LLMResponse),
    } as unknown as LLMProvider;
  }

  const testDataset: Dataset = {
    name: "test",
    items: [
      { input: "What is 2+2?" },
      { input: "Explain gravity" },
    ],
  };

  it("runs eval over dataset and returns results with scores", async () => {
    const runner = createMockRunner("answer");
    const provider = createMockProvider(0.8, "Good");

    const result = await runEval({
      pattern: runner,
      dataset: testDataset,
      provider,
      criteria: ["relevance"],
    });

    expect(result.results).toHaveLength(2);
    expect(result.results[0]!.input).toBe("What is 2+2?");
    expect(result.results[0]!.output).toBe("answer");
    expect(result.results[0]!.scores["relevance"]!.score).toBe(0.8);
  });

  it("computes correct averages across items", async () => {
    const runner = createMockRunner("answer");
    const provider = createMockProvider(0.6, "OK");

    const result = await runEval({
      pattern: runner,
      dataset: testDataset,
      provider,
      criteria: ["relevance"],
    });

    expect(result.averages["relevance"]).toBe(0.6);
  });

  it("handles multiple criteria", async () => {
    const runner = createMockRunner("answer");
    const provider = createMockProvider(0.7, "Decent");

    const result = await runEval({
      pattern: runner,
      dataset: testDataset,
      provider,
      criteria: ["relevance", "accuracy"],
    });

    expect(result.results[0]!.scores["relevance"]).toBeDefined();
    expect(result.results[0]!.scores["accuracy"]).toBeDefined();
    expect(result.averages["relevance"]).toBe(0.7);
    expect(result.averages["accuracy"]).toBe(0.7);
  });

  it("returns empty results for empty dataset", async () => {
    const runner = createMockRunner("answer");
    const provider = createMockProvider(0.5, "OK");

    const result = await runEval({
      pattern: runner,
      dataset: { name: "empty", items: [] },
      provider,
      criteria: ["relevance"],
    });

    expect(result.results).toHaveLength(0);
    expect(result.averages["relevance"]).toBe(0);
  });

  it("evaluates pattern.run returned output rather than raw intermediate chunks and records usage and latencyMs", async () => {
    const multiStageRunner: PatternRunner = {
      async run(_input: string, emitter: StreamEmitter) {
        emitter.emit({ type: "chunk", agent: "planner", content: "PLAN: step 1. " });
        emitter.emit({ type: "chunk", agent: "critic", content: "CRITIQUE: fix tone. " });
        emitter.emit({ type: "chunk", agent: "writer", content: "Final polished answer." });
        return {
          output: "Final polished answer.",
          totalUsage: { inputTokens: 120, outputTokens: 45 },
        };
      },
    };
    const provider = createMockProvider(0.9, "Polished");

    const result = await runEval({
      pattern: multiStageRunner,
      dataset: {
        name: "multi-stage",
        items: [{ input: "Write copy", expectedOutput: "Polished copy" }],
      },
      provider,
      criteria: ["quality"],
    });

    expect(result.results[0]?.output).toBe("Final polished answer.");
    expect(result.results[0]?.usage).toEqual({ inputTokens: 120, outputTokens: 45 });
    expect(result.results[0]?.latencyMs).toBeGreaterThanOrEqual(0);

    const judgeMessages = vi.mocked(provider.chat).mock.calls[0]?.[0];
    expect(judgeMessages?.[1]?.content).toContain("AI output: Final polished answer.");
    expect(judgeMessages?.[1]?.content).not.toContain("PLAN:");
    expect(judgeMessages?.[1]?.content).toContain("Expected output: Polished copy");
  });

  it("falls back to collected chunks when pattern.run returns an empty output string", async () => {
    const chunkOnlyRunner: PatternRunner = {
      async run(_input: string, emitter: StreamEmitter) {
        emitter.emit({ type: "chunk", agent: "agent", content: "streamed fallback" });
        return { output: "", totalUsage: { inputTokens: 5, outputTokens: 3 } };
      },
    };
    const provider = createMockProvider(0.7, "OK");

    const result = await runEval({
      pattern: chunkOnlyRunner,
      dataset: { name: "fallback", items: [{ input: "hello" }] },
      provider,
      criteria: ["relevance"],
    });

    expect(result.results[0]?.output).toBe("streamed fallback");
  });

  it("isolates per-item runner and scoring errors and computes averages over valid scores", async () => {
    const runner: PatternRunner = {
      async run(input: string, emitter: StreamEmitter) {
        if (input === "bad-runner") {
          throw new Error("runner crashed");
        }
        emitter.emit({ type: "chunk", agent: "test", content: `out:${input}` });
        return {
          output: `out:${input}`,
          totalUsage: { inputTokens: 10, outputTokens: 5 },
        };
      },
    };

    const provider = {
      lastUsage: { inputTokens: 10, outputTokens: 5 },
      chatStream: vi.fn(),
      chat: vi
        .fn()
        .mockResolvedValueOnce({
          content: JSON.stringify({ score: 0.8, reasoning: "Good" }),
          usage: { inputTokens: 10, outputTokens: 5 },
          model: "test",
          latencyMs: 0,
        } satisfies LLMResponse)
        .mockRejectedValueOnce(new Error("judge timeout"))
        .mockResolvedValueOnce({
          content: JSON.stringify({ score: 0.4, reasoning: "Fair" }),
          usage: { inputTokens: 10, outputTokens: 5 },
          model: "test",
          latencyMs: 0,
        } satisfies LLMResponse),
    } as unknown as LLMProvider;

    const result = await runEval({
      pattern: runner,
      dataset: {
        name: "mixed",
        items: [
          { input: "good-1" },
          { input: "bad-runner" },
          { input: "bad-judge" },
          { input: "good-2" },
        ],
      },
      provider,
      criteria: ["relevance"],
    });

    expect(result.results).toHaveLength(4);
    expect(result.results[0]?.scores["relevance"]?.score).toBe(0.8);
    expect(result.results[1]).toMatchObject({
      input: "bad-runner",
      output: "",
      scores: {},
      error: "runner crashed",
    });
    expect(result.results[1]?.latencyMs).toBeGreaterThanOrEqual(0);
    expect(result.results[2]).toMatchObject({
      input: "bad-judge",
      output: "out:bad-judge",
      usage: { inputTokens: 10, outputTokens: 5 },
      scores: {},
      error: "judge timeout",
    });
    expect(result.results[3]?.scores["relevance"]?.score).toBe(0.4);
    expect(result.averages["relevance"]).toBeCloseTo(0.6, 5);
  });

  it("marks item as failed and skips scoring when runner emits an error event instead of throwing", async () => {
    const partialUsage = { inputTokens: 45, outputTokens: 12 };
    const failingRunner: PatternRunner = {
      async run(input: string, emitter: StreamEmitter) {
        if (input === "emitted-error") {
          emitter.emit({ type: "chunk", agent: "planner", content: "PLAN: step 1" });
          emitter.emit({
            type: "error",
            agent: "worker",
            message: "Worker rate limit exceeded",
          });
          emitter.emit({ type: "done", totalUsage: partialUsage });
          return { output: "", totalUsage: partialUsage };
        }
        emitter.emit({ type: "chunk", agent: "worker", content: "valid answer" });
        return {
          output: "valid answer",
          totalUsage: { inputTokens: 10, outputTokens: 5 },
        };
      },
    };
    const provider = createMockProvider(0.85, "Good");

    const result = await runEval({
      pattern: failingRunner,
      dataset: {
        name: "runner-errors",
        items: [{ input: "emitted-error" }, { input: "healthy" }],
      },
      provider,
      criteria: ["relevance"],
    });

    expect(result.results[0]).toMatchObject({
      input: "emitted-error",
      output: "",
      scores: {},
      usage: partialUsage,
      error: "Worker rate limit exceeded",
    });
    expect(result.results[0]?.latencyMs).toBeGreaterThanOrEqual(0);
    expect(result.results[1]?.scores["relevance"]?.score).toBe(0.85);
    expect(provider.chat).toHaveBeenCalledTimes(1);
    expect(result.averages["relevance"]).toBe(0.85);
  });

  it("preserves output, usage, latencyMs, and earlier criterion scores when a later criterion throws", async () => {
    const runner: PatternRunner = {
      async run(input: string) {
        return {
          output: `final:${input}`,
          totalUsage: { inputTokens: 60, outputTokens: 25 },
        };
      },
    };
    const provider = {
      lastUsage: { inputTokens: 10, outputTokens: 5 },
      chatStream: vi.fn(),
      chat: vi
        .fn()
        .mockResolvedValueOnce({
          content: JSON.stringify({ score: 0.9, reasoning: "Relevant" }),
          usage: { inputTokens: 10, outputTokens: 5 },
          model: "test",
          latencyMs: 0,
        } satisfies LLMResponse)
        .mockRejectedValueOnce(new Error("accuracy judge unavailable"))
        .mockResolvedValueOnce({
          content: JSON.stringify({ score: 0.5, reasoning: "Somewhat relevant" }),
          usage: { inputTokens: 10, outputTokens: 5 },
          model: "test",
          latencyMs: 0,
        } satisfies LLMResponse)
        .mockResolvedValueOnce({
          content: JSON.stringify({ score: 0.7, reasoning: "Accurate" }),
          usage: { inputTokens: 10, outputTokens: 5 },
          model: "test",
          latencyMs: 0,
        } satisfies LLMResponse),
    } as unknown as LLMProvider;

    const result = await runEval({
      pattern: runner,
      dataset: {
        name: "partial-scores",
        items: [{ input: "item-1" }, { input: "item-2" }],
      },
      provider,
      criteria: ["relevance", "accuracy"],
    });

    expect(result.results[0]).toMatchObject({
      input: "item-1",
      output: "final:item-1",
      usage: { inputTokens: 60, outputTokens: 25 },
      scores: {
        relevance: { score: 0.9, reasoning: "Relevant" },
      },
      error: "accuracy judge unavailable",
    });
    expect(result.results[0]?.latencyMs).toBeGreaterThanOrEqual(0);
    expect(Object.hasOwn(result.results[0]?.scores ?? {}, "accuracy")).toBe(false);
    expect(result.averages["relevance"]).toBeCloseTo(0.7, 5);
    expect(result.averages["accuracy"]).toBeCloseTo(0.7, 5);
  });

  it("deduplicates criteria preserving order, strips control characters, and ignores blank entries", async () => {
    const runner = createMockRunner("answer");
    const provider = createMockProvider(0.8, "Solid");

    const result = await runEval({
      pattern: runner,
      dataset: { name: "dedup", items: [{ input: "hello" }] },
      provider,
      criteria: [
        " accuracy ",
        "",
        "   ",
        "\x00\x07\x1b\r\n",
        "rel\r\nevance\x7f",
        "accuracy",
        " relevance ",
      ],
    });

    expect(provider.chat).toHaveBeenCalledTimes(2);
    expect(Object.keys(result.averages)).toEqual(["accuracy", "relevance"]);
    expect(Object.keys(result.results[0]?.scores ?? {})).toEqual([
      "accuracy",
      "relevance",
    ]);
  });

  it("stops processing remaining dataset items when AbortSignal aborts mid-batch", async () => {
    const controller = new AbortController();
    const seenInputs: string[] = [];
    const seenSignals: Array<AbortSignal | undefined> = [];

    const runner: PatternRunner = {
      async run(input: string, emitter: StreamEmitter) {
        seenInputs.push(input);
        seenSignals.push(emitter.signal);
        return {
          output: `out:${input}`,
          totalUsage: { inputTokens: 5, outputTokens: 5 },
        };
      },
    };
    const provider = {
      lastUsage: { inputTokens: 5, outputTokens: 5 },
      chatStream: vi.fn(),
      chat: vi.fn().mockImplementation(async () => {
        controller.abort(new Error("cancelled"));
        return {
          content: JSON.stringify({ score: 0.9, reasoning: "Good" }),
          usage: { inputTokens: 5, outputTokens: 5 },
          model: "test",
          latencyMs: 0,
        } satisfies LLMResponse;
      }),
    } as unknown as LLMProvider;

    const result = await runEval({
      pattern: runner,
      dataset: {
        name: "abortable",
        items: [{ input: "item-1" }, { input: "item-2" }, { input: "item-3" }],
      },
      provider,
      criteria: ["relevance"],
      signal: controller.signal,
    });

    expect(seenInputs).toEqual(["item-1"]);
    expect(seenSignals).toEqual([controller.signal]);
    expect(result.results).toHaveLength(0);
    expect(provider.chat).toHaveBeenCalledWith(expect.any(Array), {
      abortSignal: controller.signal,
    });
  });

  it("handles prototype-property criterion names without prototype pollution or inherited lookup", async () => {
    const runner: PatternRunner = {
      async run(input: string) {
        if (input === "fail") {
          throw new Error("boom");
        }
        return { output: "ok", totalUsage: { inputTokens: 1, outputTokens: 1 } };
      },
    };
    const provider = createMockProvider(0.8, "OK");

    const result = await runEval({
      pattern: runner,
      dataset: { name: "proto", items: [{ input: "fail" }, { input: "pass" }] },
      provider,
      criteria: ["toString", "__proto__"],
    });

    expect(Object.getPrototypeOf(result.results[1]?.scores)).toBe(Object.prototype);
    expect(Object.hasOwn(result.results[1]?.scores ?? {}, "__proto__")).toBe(true);
    expect(result.averages["toString"]).toBe(0.8);
    expect(result.averages["__proto__"]).toBe(0.8);
  });

  it("preserves OutputParseError usage when thrown directly by a custom runner", async () => {
    const parseUsage = { inputTokens: 85, outputTokens: 32 };
    const runner: PatternRunner = {
      async run(input: string) {
        if (input === "malformed") {
          throw new OutputParseError("Malformed JSON output", parseUsage);
        }
        return {
          output: "valid answer",
          totalUsage: { inputTokens: 12, outputTokens: 6 },
        };
      },
    };
    const provider = createMockProvider(0.9, "Accurate");

    const result = await runEval({
      pattern: runner,
      dataset: {
        name: "parse-error-usage",
        items: [{ input: "malformed" }, { input: "healthy" }],
      },
      provider,
      criteria: ["relevance"],
    });

    expect(result.results).toHaveLength(2);
    expect(result.results[0]).toMatchObject({
      input: "malformed",
      output: "",
      scores: {},
      usage: parseUsage,
      error: "Malformed JSON output",
    });
    expect(result.results[0]?.latencyMs).toBeGreaterThanOrEqual(0);
    expect(result.results[1]?.scores["relevance"]?.score).toBe(0.9);
    expect(provider.chat).toHaveBeenCalledTimes(1);
    expect(result.averages["relevance"]).toBe(0.9);
  });
});
