import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

interface RecordedGenerationPayload {
  name?: string;
  model?: string;
  startTime?: Date;
  endTime?: Date;
  level?: string;
  statusMessage?: string;
  [key: string]: unknown;
}

const mockGeneration = vi.fn<(payload: RecordedGenerationPayload) => void>();
const mockScore = vi.fn();
const mockFlushAsync = vi.fn().mockResolvedValue(undefined);
const mockTrace = vi.fn(() => ({
  id: "trace-1",
  generation: mockGeneration,
  score: mockScore,
}));
const mockLangfuseConstructor = vi.fn();

vi.mock("langfuse", () => ({
  Langfuse: class MockLangfuse {
    constructor(opts: Record<string, unknown>) {
      mockLangfuseConstructor(opts);
    }
    trace = mockTrace;
    flushAsync = mockFlushAsync;
  },
}));

describe("langfuse integration", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    delete process.env["LANGFUSE_SECRET_KEY"];
    delete process.env["LANGFUSE_PUBLIC_KEY"];
    delete process.env["LANGFUSE_BASEURL"];
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it("is a no-op when API keys are not configured", async () => {
    const lf = await import("../eval/langfuse.js");

    const trace = await lf.createTrace("test-trace");
    expect(trace).toBeNull();
    expect(mockLangfuseConstructor).not.toHaveBeenCalled();

    lf.logGeneration({
      trace: null,
      name: "gen",
      model: "gpt-4o-mini",
      input: [],
      output: "out",
      usage: { inputTokens: 1, outputTokens: 1 },
      latencyMs: 10,
    });
    lf.score({ trace: null, name: "relevance", value: 0.9 });
    await lf.flushLangfuse();

    expect(mockFlushAsync).not.toHaveBeenCalled();
  });

  it("returns null when only one key is set or keys are whitespace-only", async () => {
    process.env["LANGFUSE_SECRET_KEY"] = "sk-test";
    const lf = await import("../eval/langfuse.js");

    expect(await lf.createTrace("partial")).toBeNull();

    process.env["LANGFUSE_PUBLIC_KEY"] = "   ";
    expect(await lf.createTrace("blank-public")).toBeNull();

    process.env["LANGFUSE_SECRET_KEY"] = "  ";
    process.env["LANGFUSE_PUBLIC_KEY"] = "pk-test";
    expect(await lf.createTrace("blank-secret")).toBeNull();

    expect(mockLangfuseConstructor).not.toHaveBeenCalled();
  });

  it("deduplicates concurrent initialization and forwards LANGFUSE_BASEURL", async () => {
    process.env["LANGFUSE_SECRET_KEY"] = "sk-test";
    process.env["LANGFUSE_PUBLIC_KEY"] = "pk-test";
    process.env["LANGFUSE_BASEURL"] = "https://langfuse.example.com";

    const lf = await import("../eval/langfuse.js");

    const [traceA, traceB] = await Promise.all([
      lf.createTrace("trace-a"),
      lf.createTrace("trace-b"),
    ]);

    expect(traceA).not.toBeNull();
    expect(traceB).not.toBeNull();
    expect(mockLangfuseConstructor).toHaveBeenCalledTimes(1);
    expect(mockLangfuseConstructor).toHaveBeenCalledWith({
      secretKey: "sk-test",
      publicKey: "pk-test",
      baseUrl: "https://langfuse.example.com",
    });
    expect(mockTrace).toHaveBeenCalledWith({ name: "trace-a" });
    expect(mockTrace).toHaveBeenCalledWith({ name: "trace-b" });
  });

  it("logs generations, records scores, and flushes cleanly", async () => {
    process.env["LANGFUSE_SECRET_KEY"] = "sk-test";
    process.env["LANGFUSE_PUBLIC_KEY"] = "pk-test";

    const lf = await import("../eval/langfuse.js");
    const trace = await lf.createTrace("eval:router");

    lf.logGeneration({
      trace,
      name: "eval-item",
      model: "gpt-4o-mini",
      input: [{ role: "user", content: "hello" }],
      output: "world",
      usage: { inputTokens: 10, outputTokens: 20 },
      latencyMs: 150,
    });

    lf.score({
      trace,
      name: "relevance",
      value: 0.9,
      comment: "great",
    });

    await lf.flushLangfuse();

    expect(mockLangfuseConstructor).toHaveBeenCalledWith({
      secretKey: "sk-test",
      publicKey: "pk-test",
      baseUrl: undefined,
    });
    expect(mockGeneration).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "eval-item",
        model: "gpt-4o-mini",
        output: "world",
        usage: { input: 10, output: 20 },
      }),
    );
    expect(mockScore).toHaveBeenCalledWith({
      name: "relevance",
      value: 0.9,
      comment: "great",
    });
    expect(mockFlushAsync).toHaveBeenCalledTimes(1);
  });

  it("retries initialization after a transient constructor failure", async () => {
    process.env["LANGFUSE_SECRET_KEY"] = "sk-test";
    process.env["LANGFUSE_PUBLIC_KEY"] = "pk-test";

    mockLangfuseConstructor.mockImplementationOnce(() => {
      throw new Error("Transient init failure");
    });

    const lf = await import("../eval/langfuse.js");

    await expect(lf.createTrace("first")).rejects.toThrow("Transient init failure");

    const trace = await lf.createTrace("second");
    expect(trace).not.toBeNull();
    expect(mockLangfuseConstructor).toHaveBeenCalledTimes(2);
  });

  it("derives startTime and endTime from a single clock snapshot and clamps invalid latencyMs", async () => {
    process.env["LANGFUSE_SECRET_KEY"] = "sk-test";
    process.env["LANGFUSE_PUBLIC_KEY"] = "pk-test";

    const nowSpy = vi
      .spyOn(Date, "now")
      .mockReturnValueOnce(1_700_000_001_000)
      .mockReturnValueOnce(1_700_000_002_000)
      .mockReturnValueOnce(1_700_000_003_000);

    try {
      const lf = await import("../eval/langfuse.js");
      const trace = await lf.createTrace("eval:bounds");

      lf.logGeneration({
        trace,
        name: "positive-latency",
        model: "gpt-4o-mini",
        input: [],
        output: "ok",
        usage: { inputTokens: 1, outputTokens: 1 },
        latencyMs: 250,
      });

      lf.logGeneration({
        trace,
        name: "negative-latency",
        model: "gpt-4o-mini",
        input: [],
        output: "ok",
        usage: { inputTokens: 1, outputTokens: 1 },
        latencyMs: -500,
      });

      lf.logGeneration({
        trace,
        name: "nan-latency",
        model: "gpt-4o-mini",
        input: [],
        output: "ok",
        usage: { inputTokens: 1, outputTokens: 1 },
        latencyMs: Number.NaN,
      });

      expect(nowSpy).toHaveBeenCalledTimes(3);

      const first = mockGeneration.mock.calls[0]?.[0];
      expect(first?.endTime?.getTime()).toBe(1_700_000_001_000);
      expect(first?.startTime?.getTime()).toBe(1_700_000_000_750);
      expect(first?.startTime?.getTime()).toBeLessThanOrEqual(
        first?.endTime?.getTime() ?? 0,
      );

      const second = mockGeneration.mock.calls[1]?.[0];
      expect(second?.startTime?.getTime()).toBe(1_700_000_002_000);
      expect(second?.endTime?.getTime()).toBe(1_700_000_002_000);

      const third = mockGeneration.mock.calls[2]?.[0];
      expect(third?.startTime?.getTime()).toBe(1_700_000_003_000);
      expect(third?.endTime?.getTime()).toBe(1_700_000_003_000);
    } finally {
      nowSpy.mockRestore();
    }
  });

  it("forwards optional error level and statusMessage only when provided", async () => {
    process.env["LANGFUSE_SECRET_KEY"] = "sk-test";
    process.env["LANGFUSE_PUBLIC_KEY"] = "pk-test";

    const lf = await import("../eval/langfuse.js");
    const trace = await lf.createTrace("eval:error-level");

    lf.logGeneration({
      trace,
      name: "ok-item",
      model: "gpt-4o",
      input: [],
      output: "answer",
      usage: { inputTokens: 10, outputTokens: 5 },
      latencyMs: 50,
    });

    lf.logGeneration({
      trace,
      name: "failed-item",
      model: "gpt-4o",
      input: [],
      output: "",
      usage: { inputTokens: 10, outputTokens: 0 },
      latencyMs: 50,
      level: "ERROR",
      statusMessage: "Worker timed out",
    });

    const okBody = mockGeneration.mock.calls[0]?.[0];
    expect(okBody).toBeDefined();
    expect(Object.hasOwn(okBody ?? {}, "level")).toBe(false);
    expect(Object.hasOwn(okBody ?? {}, "statusMessage")).toBe(false);

    expect(mockGeneration.mock.calls[1]?.[0]).toMatchObject({
      name: "failed-item",
      level: "ERROR",
      statusMessage: "Worker timed out",
    });
  });
});
