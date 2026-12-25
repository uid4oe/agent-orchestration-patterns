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

describe("Reflection pattern module exports", () => {
  it("exports name, description, and createRunner", () => {
    expect(name).toBe("reflection");
    expect(description).toBe("Iterative generate-critique-revise loop");
    const runner = createRunner({ providerName: "openai", modelName: "gpt-4o-mini" });
    expect(typeof runner.run).toBe("function");
  });
});

describe("Reflection pattern runner", () => {
  beforeEach(() => {
    mockStreamText.mockReset();
  });

  it("runs generate -> critique -> revise -> pass flow and emits done", async () => {
    const gen1Usage: TokenUsage = { inputTokens: 50, outputTokens: 25 };
    const crit1Usage: TokenUsage = { inputTokens: 60, outputTokens: 20 };
    const gen2Usage: TokenUsage = { inputTokens: 70, outputTokens: 35 };
    const crit2Usage: TokenUsage = { inputTokens: 80, outputTokens: 15 };

    mockStreamResponse("Initial draft", gen1Usage);
    mockStreamResponse('{"verdict":"revise","feedback":"Add concrete metrics"}', crit1Usage);
    mockStreamResponse("Revised draft with metrics", gen2Usage);
    mockStreamResponse('{"verdict":"pass","feedback":"Clear and well-supported"}', crit2Usage);

    const runner = createRunner({ providerName: "openai", modelName: "gpt-4o-mini" });
    const { emitter, events } = createEmitter();

    const result = await runner.run("Pitch renewable energy", emitter);

    expect(result.output).toBe("Revised draft with metrics");
    expect(result.totalUsage).toEqual({ inputTokens: 260, outputTokens: 95 });
    expect(events[events.length - 1]).toEqual({
      type: "done",
      totalUsage: { inputTokens: 260, outputTokens: 95 },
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
      { agent: "generator", meta: { iteration: 1 } },
      { agent: "critic", meta: { iteration: 1 } },
      { agent: "generator", meta: { iteration: 2 } },
      { agent: "critic", meta: { iteration: 2 } },
    ];
    expect(starts).toEqual(expectedAgentMeta);
    expect(ends).toEqual(expectedAgentMeta);
  });

  it("preserves generator usage and emits single error when critic fails", async () => {
    const gen1Usage: TokenUsage = { inputTokens: 90, outputTokens: 40 };
    mockStreamResponse("Initial draft", gen1Usage);
    mockStreamText.mockReturnValueOnce({
      textStream: (async function* () {
        await Promise.reject(new Error("Critic failed"));
        yield "";
      })(),
      usage: Promise.resolve({ inputTokens: 0, outputTokens: 0, totalTokens: 0 }),
    } as unknown as ReturnType<typeof streamText>);

    const runner = createRunner({ providerName: "openai", modelName: "gpt-4o-mini" });
    const { emitter, events } = createEmitter();

    const result = await runner.run("Pitch renewable energy", emitter);

    const errorEvents = events.filter((e) => e.type === "error");
    expect(errorEvents).toHaveLength(1);
    expect(errorEvents[0]).toEqual({
      type: "error",
      agent: "critic",
      message: "Critic failed",
    });

    expect(events[events.length - 1]).toEqual({
      type: "done",
      totalUsage: gen1Usage,
    });
    expect(result.output).toBe("");
    expect(result.totalUsage).toEqual(gen1Usage);
  });

  it("preserves iteration 1 usage and emits single error when iteration 2 generator fails", async () => {
    const gen1Usage: TokenUsage = { inputTokens: 50, outputTokens: 25 };
    const crit1Usage: TokenUsage = { inputTokens: 60, outputTokens: 20 };

    mockStreamResponse("Initial draft", gen1Usage);
    mockStreamResponse('{"verdict":"revise","feedback":"Needs examples"}', crit1Usage);
    mockStreamText.mockReturnValueOnce({
      textStream: (async function* () {
        await Promise.reject(new Error("Revision failed"));
        yield "";
      })(),
      usage: Promise.resolve({ inputTokens: 0, outputTokens: 0, totalTokens: 0 }),
    } as unknown as ReturnType<typeof streamText>);

    const runner = createRunner({ providerName: "openai", modelName: "gpt-4o-mini" });
    const { emitter, events } = createEmitter();

    const result = await runner.run("Pitch renewable energy", emitter);

    const errorEvents = events.filter((e) => e.type === "error");
    expect(errorEvents).toHaveLength(1);
    expect(errorEvents[0]).toEqual({
      type: "error",
      agent: "generator",
      message: "Revision failed",
    });

    const expectedUsage: TokenUsage = { inputTokens: 110, outputTokens: 45 };
    expect(events[events.length - 1]).toEqual({
      type: "done",
      totalUsage: expectedUsage,
    });
    expect(result.output).toBe("");
    expect(result.totalUsage).toEqual(expectedUsage);
  });

  it("suppresses error and done events when aborted", async () => {
    const controller = new AbortController();
    const gen1Usage: TokenUsage = { inputTokens: 45, outputTokens: 20 };
    mockStreamResponse("Initial draft", gen1Usage);

    const events: StreamEvent[] = [];
    const emitter: StreamEmitter = {
      signal: controller.signal,
      emit: (event: StreamEvent) => {
        events.push(event);
        if (event.type === "agent_end" && event.agent === "generator") {
          controller.abort();
        }
      },
    };

    const runner = createRunner({ providerName: "openai", modelName: "gpt-4o-mini" });
    const result = await runner.run("Pitch renewable energy", emitter);

    expect(events.some((e) => e.type === "error")).toBe(false);
    expect(events.some((e) => e.type === "done")).toBe(false);
    expect(mockStreamText).toHaveBeenCalledTimes(1);
    expect(result.totalUsage).toEqual(gen1Usage);
  });
});
