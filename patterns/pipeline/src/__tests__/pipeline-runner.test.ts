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

describe("Pipeline pattern module exports", () => {
  it("exports name, description, and createRunner", () => {
    expect(name).toBe("pipeline");
    expect(description).toBe("Sequential content creation pipeline");
    const runner = createRunner({ providerName: "openai", modelName: "gpt-4o-mini" });
    expect(typeof runner.run).toBe("function");
  });
});

describe("Pipeline pattern runner", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("runs researcher -> writer -> editor and aggregates usage", async () => {
    const usage1: TokenUsage = { inputTokens: 100, outputTokens: 50 };
    const usage2: TokenUsage = { inputTokens: 150, outputTokens: 80 };
    const usage3: TokenUsage = { inputTokens: 200, outputTokens: 90 };

    mockStreamResponse("Research notes", usage1);
    mockStreamResponse("Draft post", usage2);
    mockStreamResponse("Polished post", usage3);

    const runner = createRunner({ providerName: "openai", modelName: "gpt-4o-mini" });
    const { emitter, events } = createEmitter();

    const result = await runner.run("WebAssembly", emitter);

    expect(result.output).toBe("Polished post");
    expect(result.totalUsage).toEqual({ inputTokens: 450, outputTokens: 220 });

    const doneEvent = events[events.length - 1];
    expect(doneEvent).toEqual({
      type: "done",
      totalUsage: { inputTokens: 450, outputTokens: 220 },
    });
  });

  it("preserves stage 1 usage and emits exactly one error on stage 2 failure", async () => {
    const stage1Usage: TokenUsage = { inputTokens: 120, outputTokens: 45 };
    mockStreamResponse("Research notes", stage1Usage);
    mockStreamText.mockReturnValueOnce({
      textStream: (async function* () {
        await Promise.reject(new Error("Writer failed"));
        yield "";
      })(),
      usage: Promise.resolve({ inputTokens: 0, outputTokens: 0, totalTokens: 0 }),
    } as unknown as ReturnType<typeof streamText>);

    const runner = createRunner({ providerName: "openai", modelName: "gpt-4o-mini" });
    const { emitter, events } = createEmitter();

    const result = await runner.run("WebAssembly", emitter);

    const errorEvents = events.filter((e) => e.type === "error");
    expect(errorEvents).toHaveLength(1);
    expect(errorEvents[0]).toEqual({
      type: "error",
      agent: "writer",
      message: "Writer failed",
    });

    const doneEvent = events[events.length - 1];
    expect(doneEvent).toEqual({
      type: "done",
      totalUsage: stage1Usage,
    });
    expect(result.output).toBe("");
    expect(result.totalUsage).toEqual(stage1Usage);
  });

  it("does not emit error or done when aborted mid-pipeline", async () => {
    const controller = new AbortController();
    const stage1Usage: TokenUsage = { inputTokens: 60, outputTokens: 30 };
    mockStreamResponse("Research notes", stage1Usage);

    const events: StreamEvent[] = [];
    const emitter: StreamEmitter = {
      signal: controller.signal,
      emit: (event: StreamEvent) => {
        events.push(event);
        if (event.type === "agent_end" && event.agent === "researcher") {
          controller.abort();
        }
      },
    };

    const runner = createRunner({ providerName: "openai", modelName: "gpt-4o-mini" });
    const result = await runner.run("WebAssembly", emitter);

    expect(events.some((e) => e.type === "error")).toBe(false);
    expect(events.some((e) => e.type === "done")).toBe(false);
    expect(mockStreamText).toHaveBeenCalledTimes(1);
    expect(result.totalUsage).toEqual(stage1Usage);
  });
});
