import { describe, it, expect, vi, beforeEach } from "vitest";
import type { StreamEmitter, StreamEvent, TokenUsage } from "@agent-patterns/core";

// Mock the AI SDK providers before importing anything that uses them
vi.mock("@ai-sdk/openai", () => ({
  openai: vi.fn().mockReturnValue("mock-model"),
}));

vi.mock("ai", () => ({
  streamText: vi.fn(),
  generateText: vi.fn(),
}));

import { generateText, streamText } from "ai";
import { createRunner, name, description } from "../index.js";

const mockGenerateText = vi.mocked(generateText);
const mockStreamText = vi.mocked(streamText);

function createEmitter(signal?: AbortSignal): { emitter: StreamEmitter; events: StreamEvent[] } {
  const events: StreamEvent[] = [];
  const emitter: StreamEmitter = {
    signal,
    emit: (event: StreamEvent) => events.push(event),
  };
  return { emitter, events };
}

function mockSplitterResponse(subtasks: ReadonlyArray<string>, usage: TokenUsage): void {
  mockGenerateText.mockResolvedValueOnce({
    text: JSON.stringify({ subtasks }),
    usage: {
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      totalTokens: usage.inputTokens + usage.outputTokens,
    },
    response: { modelId: "test" },
  } as unknown as Awaited<ReturnType<typeof generateText>>);
}

function mockStreamResponse(text: string, usage: TokenUsage): void {
  const chunks = text.split("");
  mockStreamText.mockReturnValueOnce({
    textStream: (async function* () {
      for (const ch of chunks) {
        yield ch;
      }
    })(),
    usage: Promise.resolve({
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      totalTokens: usage.inputTokens + usage.outputTokens,
    }),
  } as unknown as ReturnType<typeof streamText>);
}

describe("Map-Reduce pattern module exports", () => {
  it("exports the correct name", () => {
    expect(name).toBe("map-reduce");
  });

  it("exports a description", () => {
    expect(description).toBe("Parallel fan-out to mappers with merged reduction");
  });

  it("createRunner returns a runner with a run method", () => {
    const runner = createRunner({ providerName: "openai", modelName: "gpt-4o-mini" });
    expect(typeof runner.run).toBe("function");
  });
});

describe("Map-Reduce pattern runner", () => {
  beforeEach(() => {
    mockStreamText.mockReset();
    mockGenerateText.mockReset();
  });

  it("runs full flow: splitter -> 3 mappers -> reducer", async () => {
    const splitterUsage: TokenUsage = { inputTokens: 50, outputTokens: 30 };
    const mapperUsage: TokenUsage = { inputTokens: 100, outputTokens: 80 };
    const reducerUsage: TokenUsage = { inputTokens: 200, outputTokens: 150 };

    mockSplitterResponse(["Analyze X", "Analyze Y", "Analyze Z"], splitterUsage);
    mockStreamResponse("Analysis of X", mapperUsage);
    mockStreamResponse("Analysis of Y", mapperUsage);
    mockStreamResponse("Analysis of Z", mapperUsage);
    mockStreamResponse("Synthesized result", reducerUsage);

    const runner = createRunner({ providerName: "openai", modelName: "gpt-4o-mini" });
    const { emitter, events } = createEmitter();

    const result = await runner.run("Analyze topic from three angles", emitter);

    // Verify splitter events
    const agentStarts = events.filter((e) => e.type === "agent_start");
    expect(agentStarts[0]).toMatchObject({ agent: "splitter", role: "splitter" });

    // Verify mapper agent starts and ends carry parallelGroup metadata
    const mapperStarts = agentStarts.filter(
      (e) => e.type === "agent_start" && e.agent.startsWith("mapper-"),
    );
    expect(mapperStarts).toHaveLength(3);
    for (const startEvent of mapperStarts) {
      expect(startEvent).toMatchObject({
        role: "mapper",
        meta: { parallelGroup: "mappers" },
      });
    }

    const mapperEnds = events.filter(
      (e) => e.type === "agent_end" && e.agent.startsWith("mapper-"),
    );
    expect(mapperEnds).toHaveLength(3);
    for (const endEvent of mapperEnds) {
      expect(endEvent).toMatchObject({
        meta: { parallelGroup: "mappers" },
      });
    }

    // Verify reducer
    const reducerStart = agentStarts.find(
      (e) => e.type === "agent_start" && e.agent === "reducer",
    );
    expect(reducerStart).toMatchObject({ agent: "reducer", role: "reducer" });

    // Verify done is last event
    const lastEvent = events[events.length - 1];
    expect(lastEvent?.type).toBe("done");

    // Verify output is the reducer output
    expect(result.output).toBe("Synthesized result");
  });

  it("emits fan-out handoffs from splitter to each mapper", async () => {
    const usage: TokenUsage = { inputTokens: 10, outputTokens: 5 };

    mockSplitterResponse(["Task A", "Task B", "Task C"], usage);
    mockStreamResponse("Result A", usage);
    mockStreamResponse("Result B", usage);
    mockStreamResponse("Result C", usage);
    mockStreamResponse("Final", usage);

    const runner = createRunner({ providerName: "openai", modelName: "gpt-4o-mini" });
    const { emitter, events } = createEmitter();

    await runner.run("Test input", emitter);

    const handoffs = events.filter(
      (e): e is Extract<StreamEvent, { type: "handoff" }> => e.type === "handoff",
    );

    // Fan-out: splitter -> mapper-1, splitter -> mapper-2, splitter -> mapper-3
    const fanOutHandoffs = handoffs.filter((h) => h.from === "splitter");
    expect(fanOutHandoffs).toHaveLength(3);
    expect(fanOutHandoffs[0]).toMatchObject({
      from: "splitter",
      to: "mapper-1",
      reason: "subtask 1 of 3",
      meta: { parallelGroup: "mappers" },
    });
    expect(fanOutHandoffs[1]).toMatchObject({
      from: "splitter",
      to: "mapper-2",
      reason: "subtask 2 of 3",
      meta: { parallelGroup: "mappers" },
    });
    expect(fanOutHandoffs[2]).toMatchObject({
      from: "splitter",
      to: "mapper-3",
      reason: "subtask 3 of 3",
      meta: { parallelGroup: "mappers" },
    });
  });

  it("emits fan-in handoff from mappers to reducer", async () => {
    const usage: TokenUsage = { inputTokens: 10, outputTokens: 5 };

    mockSplitterResponse(["Task A", "Task B"], usage);
    mockStreamResponse("Result A", usage);
    mockStreamResponse("Result B", usage);
    mockStreamResponse("Final", usage);

    const runner = createRunner({ providerName: "openai", modelName: "gpt-4o-mini" });
    const { emitter, events } = createEmitter();

    await runner.run("Test input", emitter);

    const handoffs = events.filter(
      (e): e is Extract<StreamEvent, { type: "handoff" }> => e.type === "handoff",
    );

    // Fan-in: mappers -> reducer
    const fanInHandoff = handoffs.find((h) => h.to === "reducer");
    expect(fanInHandoff).toMatchObject({
      from: "mappers",
      to: "reducer",
      reason: "2 analyses complete",
      meta: { parallelGroup: "mappers" },
    });
  });

  it("aggregates usage across all phases", async () => {
    const splitterUsage: TokenUsage = { inputTokens: 50, outputTokens: 30 };
    const mapperUsage: TokenUsage = { inputTokens: 100, outputTokens: 80 };
    const reducerUsage: TokenUsage = { inputTokens: 200, outputTokens: 150 };

    mockSplitterResponse(["Task A", "Task B"], splitterUsage);
    mockStreamResponse("Result A", mapperUsage);
    mockStreamResponse("Result B", mapperUsage);
    mockStreamResponse("Final", reducerUsage);

    const runner = createRunner({ providerName: "openai", modelName: "gpt-4o-mini" });
    const { emitter } = createEmitter();

    const result = await runner.run("Test input", emitter);

    // splitter(50+30) + mapper1(100+80) + mapper2(100+80) + reducer(200+150)
    expect(result.totalUsage).toEqual({
      inputTokens: 450,
      outputTokens: 340,
    });
  });

  it("emits exactly one error and done when splitter fails", async () => {
    mockGenerateText.mockRejectedValueOnce(new Error("LLM unavailable"));

    const runner = createRunner({ providerName: "openai", modelName: "gpt-4o-mini" });
    const { emitter, events } = createEmitter();

    const result = await runner.run("Test input", emitter);

    const errorEvents = events.filter((e) => e.type === "error");
    expect(errorEvents).toHaveLength(1);
    expect(errorEvents[0]).toEqual({
      type: "error",
      agent: "splitter",
      message: "LLM unavailable",
    });

    const doneEvent = events[events.length - 1];
    expect(doneEvent).toMatchObject({ type: "done" });

    expect(result.output).toBe("");
  });

  it("settles sibling mappers, preserves partial usage, and emits single error when one mapper fails", async () => {
    const splitterUsage: TokenUsage = { inputTokens: 40, outputTokens: 20 };
    const mapper1Usage: TokenUsage = { inputTokens: 70, outputTokens: 30 };

    mockSplitterResponse(["Task 1", "Task 2", "Task 3"], splitterUsage);

    let resolveMapper1Done!: () => void;
    const mapper1Done = new Promise<void>((resolve) => {
      resolveMapper1Done = resolve;
    });
    let siblingAborted = false;
    let siblingSettled = false;

    // mapper-1 succeeds cleanly
    mockStreamResponse("Done 1", mapper1Usage);

    // mapper-2 fails deterministically after mapper-1 finishes
    mockStreamText.mockImplementationOnce(() => ({
      textStream: (async function* () {
        await mapper1Done;
        await Promise.reject(new Error("Mapper 2 crashed"));
        yield "";
      })(),
      usage: Promise.resolve({ inputTokens: 0, outputTokens: 0, totalTokens: 0 }),
    }) as unknown as ReturnType<typeof streamText>);

    // mapper-3 waits until its abortSignal fires
    mockStreamText.mockImplementationOnce((options) => ({
      textStream: (async function* () {
        const signal = options.abortSignal;
        try {
          await new Promise<void>((_, reject) => {
            if (signal?.aborted) {
              siblingAborted = true;
              reject(new Error("aborted"));
              return;
            }
            signal?.addEventListener("abort", () => {
              siblingAborted = true;
              reject(new Error("aborted"));
            }, { once: true });
          });
          yield "never";
        } finally {
          siblingSettled = true;
        }
      })(),
      usage: Promise.resolve({ inputTokens: 0, outputTokens: 0, totalTokens: 0 }),
    }) as unknown as ReturnType<typeof streamText>);

    const events: StreamEvent[] = [];
    const emitter: StreamEmitter = {
      emit: (event: StreamEvent) => {
        events.push(event);
        if (event.type === "agent_end" && event.agent === "mapper-1") {
          resolveMapper1Done();
        }
      },
    };

    const runner = createRunner({ providerName: "openai", modelName: "gpt-4o-mini" });
    const result = await runner.run("Parallel topic", emitter);

    // Sibling mapper was aborted and settled BEFORE run() completed
    expect(siblingAborted).toBe(true);
    expect(siblingSettled).toBe(true);

    // Exactly 1 error event
    const errorEvents = events.filter((e) => e.type === "error");
    expect(errorEvents).toHaveLength(1);
    expect(errorEvents[0]).toEqual({
      type: "error",
      agent: "mapper-2",
      message: "Mapper 2 crashed",
    });

    // Done is the very last event and preserves splitter + succeeded mapper-1 usage
    const expectedUsage: TokenUsage = {
      inputTokens: splitterUsage.inputTokens + mapper1Usage.inputTokens,
      outputTokens: splitterUsage.outputTokens + mapper1Usage.outputTokens,
    };
    expect(events[events.length - 1]).toEqual({
      type: "done",
      totalUsage: expectedUsage,
    });
    expect(result.output).toBe("");
    expect(result.totalUsage).toEqual(expectedUsage);
  });

  it("preserves splitter and mapper usage and emits single error when reducer fails", async () => {
    const splitterUsage: TokenUsage = { inputTokens: 50, outputTokens: 25 };
    const mapperUsage: TokenUsage = { inputTokens: 80, outputTokens: 40 };

    mockSplitterResponse(["Task A", "Task B"], splitterUsage);
    mockStreamResponse("Result A", mapperUsage);
    mockStreamResponse("Result B", mapperUsage);
    mockStreamText.mockReturnValueOnce({
      textStream: (async function* () {
        await Promise.reject(new Error("Reducer failed"));
        yield "";
      })(),
      usage: Promise.resolve({ inputTokens: 0, outputTokens: 0, totalTokens: 0 }),
    } as unknown as ReturnType<typeof streamText>);

    const runner = createRunner({ providerName: "openai", modelName: "gpt-4o-mini" });
    const { emitter, events } = createEmitter();

    const result = await runner.run("Test input", emitter);

    const errorEvents = events.filter((e) => e.type === "error");
    expect(errorEvents).toHaveLength(1);
    expect(errorEvents[0]).toEqual({
      type: "error",
      agent: "reducer",
      message: "Reducer failed",
    });

    const expectedUsage: TokenUsage = {
      inputTokens: 210,
      outputTokens: 105,
    };
    expect(events[events.length - 1]).toEqual({
      type: "done",
      totalUsage: expectedUsage,
    });
    expect(result.output).toBe("");
    expect(result.totalUsage).toEqual(expectedUsage);
  });

  it("propagates parent abort to active mappers and suppresses error and done", async () => {
    const controller = new AbortController();
    const splitterUsage: TokenUsage = { inputTokens: 30, outputTokens: 10 };
    mockSplitterResponse(["Task A", "Task B"], splitterUsage);

    let activeMappers = 0;
    let abortedCount = 0;
    const makeAbortableMapper = () =>
      mockStreamText.mockImplementationOnce((options) => ({
        textStream: (async function* () {
          const signal = options.abortSignal;
          await new Promise<void>((_, reject) => {
            if (signal?.aborted) {
              abortedCount++;
              reject(new Error("parent aborted"));
              return;
            }
            signal?.addEventListener("abort", () => {
              abortedCount++;
              reject(new Error("parent aborted"));
            }, { once: true });
            activeMappers++;
            if (activeMappers === 2) {
              queueMicrotask(() => controller.abort());
            }
          });
          yield "";
        })(),
        usage: Promise.resolve({ inputTokens: 0, outputTokens: 0, totalTokens: 0 }),
      }) as unknown as ReturnType<typeof streamText>);

    makeAbortableMapper();
    makeAbortableMapper();

    const { emitter, events } = createEmitter(controller.signal);

    const runner = createRunner({ providerName: "openai", modelName: "gpt-4o-mini" });
    const result = await runner.run("Test input", emitter);

    expect(abortedCount).toBe(2);
    expect(events.some((e) => e.type === "error")).toBe(false);
    expect(events.some((e) => e.type === "done")).toBe(false);
    expect(result.output).toBe("");
    expect(result.totalUsage).toEqual(splitterUsage);
  });

  it("runs only one mapper for a single subtask", async () => {
    const usage: TokenUsage = { inputTokens: 10, outputTokens: 5 };

    mockSplitterResponse(["Only one task"], usage);
    mockStreamResponse("Single result", usage);
    mockStreamResponse("Final synthesis", usage);

    const runner = createRunner({ providerName: "openai", modelName: "gpt-4o-mini" });
    const { emitter, events } = createEmitter();

    await runner.run("Simple topic", emitter);

    // Only one fan-out handoff
    const fanOutHandoffs = events.filter(
      (e): e is Extract<StreamEvent, { type: "handoff" }> =>
        e.type === "handoff" && e.from === "splitter",
    );
    expect(fanOutHandoffs).toHaveLength(1);
    expect(fanOutHandoffs[0]).toMatchObject({
      from: "splitter",
      to: "mapper-1",
    });

    // Only one mapper agent_start
    const mapperStarts = events.filter(
      (e) => e.type === "agent_start" && e.agent.startsWith("mapper-"),
    );
    expect(mapperStarts).toHaveLength(1);

    // Fan-in says "1 analysis complete"
    const fanInHandoff = events.find(
      (e): e is Extract<StreamEvent, { type: "handoff" }> =>
        e.type === "handoff" && e.to === "reducer",
    );
    expect(fanInHandoff).toMatchObject({
      reason: "1 analysis complete",
    });
  });

  it("always emits done as the last event", async () => {
    const usage: TokenUsage = { inputTokens: 10, outputTokens: 5 };

    mockSplitterResponse(["Task A"], usage);
    mockStreamResponse("Result", usage);
    mockStreamResponse("Final", usage);

    const runner = createRunner({ providerName: "openai", modelName: "gpt-4o-mini" });
    const { emitter, events } = createEmitter();

    await runner.run("Test input", emitter);

    const lastEvent = events[events.length - 1];
    expect(lastEvent?.type).toBe("done");

    const doneEvents = events.filter((e) => e.type === "done");
    expect(doneEvents).toHaveLength(1);
  });

  it("emits only a single error event when multiple mappers fail simultaneously", async () => {
    const splitterUsage: TokenUsage = { inputTokens: 30, outputTokens: 15 };
    mockSplitterResponse(["Task 1", "Task 2", "Task 3"], splitterUsage);

    const makeImmediateFailingMapper = (reason: unknown) =>
      mockStreamText.mockImplementationOnce(() => ({
        textStream: (async function* () {
          await Promise.reject(reason);
          yield "";
        })(),
        usage: Promise.resolve({ inputTokens: 0, outputTokens: 0, totalTokens: 0 }),
      }) as unknown as ReturnType<typeof streamText>);

    makeImmediateFailingMapper(new Error("Mapper 1 failed"));
    makeImmediateFailingMapper("Mapper 2 primitive failure");
    makeImmediateFailingMapper(new Error("Mapper 3 failed"));

    const runner = createRunner({ providerName: "openai", modelName: "gpt-4o-mini" });
    const { emitter, events } = createEmitter();

    const result = await runner.run("Parallel failure", emitter);

    const errorEvents = events.filter((e) => e.type === "error");
    expect(errorEvents).toHaveLength(1);
    expect(events[events.length - 1]).toEqual({
      type: "done",
      totalUsage: splitterUsage,
    });
    expect(result.output).toBe("");
    expect(result.totalUsage).toEqual(splitterUsage);
  });

  it("removes parent AbortSignal listener after map phase completes", async () => {
    const usage: TokenUsage = { inputTokens: 10, outputTokens: 5 };
    mockSplitterResponse(["Task A", "Task B"], usage);
    mockStreamResponse("Result A", usage);
    mockStreamResponse("Result B", usage);
    mockStreamResponse("Final", usage);

    const controller = new AbortController();
    const addSpy = vi.spyOn(controller.signal, "addEventListener");
    const removeSpy = vi.spyOn(controller.signal, "removeEventListener");

    const runner = createRunner({ providerName: "openai", modelName: "gpt-4o-mini" });
    const { emitter } = createEmitter(controller.signal);

    await runner.run("Test input", emitter);

    const abortAddCalls = addSpy.mock.calls.filter(([eventName]) => eventName === "abort");
    const abortRemoveCalls = removeSpy.mock.calls.filter(([eventName]) => eventName === "abort");
    expect(abortAddCalls).toHaveLength(1);
    expect(abortRemoveCalls).toHaveLength(1);
    expect(abortRemoveCalls[0]?.[1]).toBe(abortAddCalls[0]?.[1]);
  });

  it("retains splitter LLM usage in done.totalUsage when splitter returns unparseable JSON", async () => {
    const splitterUsage: TokenUsage = { inputTokens: 45, outputTokens: 25 };
    mockGenerateText.mockResolvedValueOnce({
      text: "not valid json",
      usage: {
        inputTokens: splitterUsage.inputTokens,
        outputTokens: splitterUsage.outputTokens,
        totalTokens: splitterUsage.inputTokens + splitterUsage.outputTokens,
      },
      response: { modelId: "test" },
    } as unknown as Awaited<ReturnType<typeof generateText>>);

    const runner = createRunner({ providerName: "openai", modelName: "gpt-4o-mini" });
    const { emitter, events } = createEmitter();

    const result = await runner.run("Test input", emitter);

    expect(events.filter((e) => e.type === "error")).toEqual([
      {
        type: "error",
        agent: "splitter",
        message: "Invalid subtasks format from splitter",
      },
    ]);
    expect(events[events.length - 1]).toEqual({
      type: "done",
      totalUsage: splitterUsage,
    });
    expect(result.output).toBe("");
    expect(result.totalUsage).toEqual(splitterUsage);
  });

  it("preserves ## Analysis 1..N subtask order in reducer input when mappers complete out of order", async () => {
    const usage: TokenUsage = { inputTokens: 10, outputTokens: 5 };
    mockSplitterResponse(["Task 1", "Task 2", "Task 3"], usage);

    let releaseMapper1!: () => void;
    const mapper1Gate = new Promise<void>((resolve) => {
      releaseMapper1 = resolve;
    });
    let releaseMapper2!: () => void;
    const mapper2Gate = new Promise<void>((resolve) => {
      releaseMapper2 = resolve;
    });

    const completionOrder: string[] = [];

    // mapper-1 waits for mapper-3 to finish
    mockStreamText.mockImplementationOnce(() => ({
      textStream: (async function* () {
        await mapper1Gate;
        yield "Output from mapper one";
      })(),
      usage: Promise.resolve({ inputTokens: 10, outputTokens: 5, totalTokens: 15 }),
    }) as unknown as ReturnType<typeof streamText>);

    // mapper-2 waits for mapper-1 to finish
    mockStreamText.mockImplementationOnce(() => ({
      textStream: (async function* () {
        await mapper2Gate;
        yield "Output from mapper two";
      })(),
      usage: Promise.resolve({ inputTokens: 10, outputTokens: 5, totalTokens: 15 }),
    }) as unknown as ReturnType<typeof streamText>);

    // mapper-3 finishes immediately first
    mockStreamText.mockImplementationOnce(() => ({
      textStream: (async function* () {
        yield "Output from mapper three";
      })(),
      usage: Promise.resolve({ inputTokens: 10, outputTokens: 5, totalTokens: 15 }),
    }) as unknown as ReturnType<typeof streamText>);

    // reducer
    mockStreamResponse("Final merged synthesis", usage);

    const events: StreamEvent[] = [];
    const emitter: StreamEmitter = {
      emit: (event: StreamEvent) => {
        events.push(event);
        if (event.type === "agent_end" && event.agent.startsWith("mapper-")) {
          completionOrder.push(event.agent);
          if (event.agent === "mapper-3") {
            releaseMapper1();
          } else if (event.agent === "mapper-1") {
            releaseMapper2();
          }
        }
      },
    };

    const runner = createRunner({ providerName: "openai", modelName: "gpt-4o-mini" });
    const result = await runner.run("Out of order topic", emitter);

    expect(completionOrder).toEqual(["mapper-3", "mapper-1", "mapper-2"]);
    expect(result.output).toBe("Final merged synthesis");

    const reducerCall = mockStreamText.mock.calls[3]?.[0];
    const messages = reducerCall?.messages;
    const userMessage = Array.isArray(messages)
      ? messages.find((m) => m.role === "user")
      : undefined;
    const reducerContent = typeof userMessage?.content === "string" ? userMessage.content : "";

    expect(reducerContent).toContain(
      "## Analysis 1\nOutput from mapper one\n\n## Analysis 2\nOutput from mapper two\n\n## Analysis 3\nOutput from mapper three",
    );
  });

  it("reconciles done.totalUsage with emitted agent_end events when a mapper fulfills after map-phase error drops its agent_end", async () => {
    const splitterUsage: TokenUsage = { inputTokens: 40, outputTokens: 20 };
    const mapper1Usage: TokenUsage = { inputTokens: 99, outputTokens: 44 };
    mockSplitterResponse(["Task 1", "Task 2"], splitterUsage);

    let resolveMapper1Usage!: (usage: {
      inputTokens: number;
      outputTokens: number;
      totalTokens: number;
    }) => void;
    const mapper1UsagePromise = new Promise<{
      inputTokens: number;
      outputTokens: number;
      totalTokens: number;
    }>((resolve) => {
      resolveMapper1Usage = resolve;
    });

    let signalMapper1Ready!: () => void;
    const mapper1Ready = new Promise<void>((resolve) => {
      signalMapper1Ready = resolve;
    });

    // mapper-1 finishes yielding text and pauses on usage resolution
    mockStreamText.mockImplementationOnce(() => ({
      textStream: (async function* () {
        yield "Mapper 1 output";
        signalMapper1Ready();
      })(),
      usage: mapper1UsagePromise,
    }) as unknown as ReturnType<typeof streamText>);

    // mapper-2 fails once mapper-1 is awaiting usage
    mockStreamText.mockImplementationOnce(() => ({
      textStream: (async function* () {
        await mapper1Ready;
        await Promise.reject(new Error("Mapper 2 exploded"));
        yield "";
      })(),
      usage: Promise.resolve({ inputTokens: 0, outputTokens: 0, totalTokens: 0 }),
    }) as unknown as ReturnType<typeof streamText>);

    const events: StreamEvent[] = [];
    const emitter: StreamEmitter = {
      emit: (event: StreamEvent) => {
        events.push(event);
        if (event.type === "error" && event.agent === "mapper-2") {
          // Resolve mapper-1's usage synchronously inside error emission, before mapper-2's catch aborts mapperAbort
          resolveMapper1Usage({
            inputTokens: mapper1Usage.inputTokens,
            outputTokens: mapper1Usage.outputTokens,
            totalTokens: mapper1Usage.inputTokens + mapper1Usage.outputTokens,
          });
        }
      },
    };

    const runner = createRunner({ providerName: "openai", modelName: "gpt-4o-mini" });
    const result = await runner.run("Concurrent race", emitter);

    const emittedEndUsage = events
      .filter(
        (e): e is Extract<StreamEvent, { type: "agent_end" }> =>
          e.type === "agent_end",
      )
      .reduce<TokenUsage>(
        (acc, e) => ({
          inputTokens: acc.inputTokens + e.usage.inputTokens,
          outputTokens: acc.outputTokens + e.usage.outputTokens,
        }),
        { inputTokens: 0, outputTokens: 0 },
      );

    expect(events.some((e) => e.type === "agent_end" && e.agent === "mapper-1")).toBe(
      false,
    );
    expect(emittedEndUsage).toEqual(splitterUsage);
    expect(events[events.length - 1]).toEqual({
      type: "done",
      totalUsage: emittedEndUsage,
    });
    expect(result.totalUsage).toEqual(emittedEndUsage);
  });
});
