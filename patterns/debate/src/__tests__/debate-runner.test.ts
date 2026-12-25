import { describe, it, expect, vi, beforeEach } from "vitest";
import type { StreamEmitter, StreamEvent, TokenUsage } from "@agent-patterns/core";

vi.mock("@ai-sdk/openai", () => ({
  openai: vi.fn().mockReturnValue("mock-model"),
}));

vi.mock("ai", () => ({
  streamText: vi.fn(),
  generateText: vi.fn(),
}));

import { streamText } from "ai";
import { createRunner, name, description } from "../index.js";

const mockStreamText = vi.mocked(streamText);

function createEmitter(signal?: AbortSignal): { emitter: StreamEmitter; events: StreamEvent[] } {
  const events: StreamEvent[] = [];
  const emitter: StreamEmitter = {
    signal,
    emit: (event: StreamEvent) => events.push(event),
  };
  return { emitter, events };
}

function mockStreamResponse(text: string, usage: TokenUsage): void {
  mockStreamText.mockReturnValueOnce({
    textStream: (async function* () {
      yield text;
    })(),
    usage: Promise.resolve({
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      totalTokens: usage.inputTokens + usage.outputTokens,
    }),
  } as unknown as ReturnType<typeof streamText>);
}

describe("Debate pattern module exports", () => {
  it("exports name, description, and createRunner", () => {
    expect(name).toBe("debate");
    expect(description).toBe("Adversarial debate with bull, bear, and judge");
    const runner = createRunner({ providerName: "openai", modelName: "gpt-4o-mini" });
    expect(typeof runner.run).toBe("function");
  });
});

describe("Debate pattern runner", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("runs 2 debate rounds and judge verdict with aggregated usage", async () => {
    const usage: TokenUsage = { inputTokens: 40, outputTokens: 20 };
    mockStreamResponse("Bull 1", usage);
    mockStreamResponse("Bear 1", usage);
    mockStreamResponse("Bull 2", usage);
    mockStreamResponse("Bear 2", usage);
    mockStreamResponse("Judge verdict: Bull wins", usage);

    const runner = createRunner({ providerName: "openai", modelName: "gpt-4o-mini" });
    const { emitter, events } = createEmitter();

    const result = await runner.run("Buy index funds", emitter);

    expect(result.output).toBe("Judge verdict: Bull wins");
    expect(result.totalUsage).toEqual({ inputTokens: 200, outputTokens: 100 });
    expect(events[events.length - 1]).toEqual({
      type: "done",
      totalUsage: { inputTokens: 200, outputTokens: 100 },
    });

    const starts = events
      .filter(
        (e): e is Extract<StreamEvent, { type: "agent_start" }> =>
          e.type === "agent_start",
      )
      .map((e) => ({ agent: e.agent, meta: e.meta }));
    const ends = events
      .filter(
        (e): e is Extract<StreamEvent, { type: "agent_end" }> =>
          e.type === "agent_end",
      )
      .map((e) => ({ agent: e.agent, meta: e.meta }));

    const expectedAgentMeta = [
      { agent: "bull", meta: { round: 1 } },
      { agent: "bear", meta: { round: 1 } },
      { agent: "bull", meta: { round: 2 } },
      { agent: "bear", meta: { round: 2 } },
      { agent: "judge", meta: undefined },
    ];
    expect(starts).toEqual(expectedAgentMeta);
    expect(ends).toEqual(expectedAgentMeta);
  });

  it("preserves partial usage and emits exactly one error when bear fails mid-debate", async () => {
    const bullUsage: TokenUsage = { inputTokens: 75, outputTokens: 35 };
    mockStreamResponse("Bull 1", bullUsage);
    mockStreamText.mockReturnValueOnce({
      textStream: (async function* () {
        await Promise.reject(new Error("Bear failed"));
        yield "";
      })(),
      usage: Promise.resolve({ inputTokens: 0, outputTokens: 0, totalTokens: 0 }),
    } as unknown as ReturnType<typeof streamText>);

    const runner = createRunner({ providerName: "openai", modelName: "gpt-4o-mini" });
    const { emitter, events } = createEmitter();

    const result = await runner.run("Buy index funds", emitter);

    const errorEvents = events.filter((e) => e.type === "error");
    expect(errorEvents).toHaveLength(1);
    expect(errorEvents[0]).toEqual({
      type: "error",
      agent: "bear",
      message: "Bear failed",
    });

    expect(events[events.length - 1]).toEqual({
      type: "done",
      totalUsage: bullUsage,
    });
    expect(result.output).toBe("");
    expect(result.totalUsage).toEqual(bullUsage);
  });

  it("preserves round usage and emits single error when judge fails", async () => {
    const turnUsage: TokenUsage = { inputTokens: 30, outputTokens: 15 };
    mockStreamResponse("Bull 1", turnUsage);
    mockStreamResponse("Bear 1", turnUsage);
    mockStreamResponse("Bull 2", turnUsage);
    mockStreamResponse("Bear 2", turnUsage);
    mockStreamText.mockReturnValueOnce({
      textStream: (async function* () {
        await Promise.reject(new Error("Judge failed"));
        yield "";
      })(),
      usage: Promise.resolve({ inputTokens: 0, outputTokens: 0, totalTokens: 0 }),
    } as unknown as ReturnType<typeof streamText>);

    const runner = createRunner({ providerName: "openai", modelName: "gpt-4o-mini" });
    const { emitter, events } = createEmitter();

    const result = await runner.run("Buy index funds", emitter);

    const errorEvents = events.filter((e) => e.type === "error");
    expect(errorEvents).toHaveLength(1);
    expect(errorEvents[0]).toEqual({
      type: "error",
      agent: "judge",
      message: "Judge failed",
    });

    const expectedUsage: TokenUsage = { inputTokens: 120, outputTokens: 60 };
    expect(events[events.length - 1]).toEqual({
      type: "done",
      totalUsage: expectedUsage,
    });
    expect(result.totalUsage).toEqual(expectedUsage);
  });

  it("does not emit error or done when aborted mid-debate", async () => {
    const controller = new AbortController();
    const bullUsage: TokenUsage = { inputTokens: 50, outputTokens: 25 };
    mockStreamResponse("Bull 1", bullUsage);

    const events: StreamEvent[] = [];
    const emitter: StreamEmitter = {
      signal: controller.signal,
      emit: (event: StreamEvent) => {
        events.push(event);
        if (event.type === "agent_end" && event.agent === "bull") {
          controller.abort();
        }
      },
    };

    const runner = createRunner({ providerName: "openai", modelName: "gpt-4o-mini" });
    const result = await runner.run("Buy index funds", emitter);

    expect(events.some((e) => e.type === "error")).toBe(false);
    expect(events.some((e) => e.type === "done")).toBe(false);
    expect(mockStreamText).toHaveBeenCalledTimes(1);
    expect(result.totalUsage).toEqual(bullUsage);
  });

  it("suppresses all events and skips LLM calls when already aborted before starting", async () => {
    const controller = new AbortController();
    controller.abort();

    const runner = createRunner({ providerName: "openai", modelName: "gpt-4o-mini" });
    const { emitter, events } = createEmitter(controller.signal);

    const result = await runner.run("Buy index funds", emitter);

    expect(events).toHaveLength(0);
    expect(mockStreamText).not.toHaveBeenCalled();
    expect(result.output).toBe("");
    expect(result.totalUsage).toEqual({ inputTokens: 0, outputTokens: 0 });
  });
});
