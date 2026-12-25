import { describe, it, expect, vi, beforeEach } from "vitest";
import type * as CoreModule from "@agent-patterns/core";
import type { StreamEmitter, StreamEvent, TokenUsage } from "@agent-patterns/core";
import type { LLMResponse } from "@agent-patterns/core";

// We test the runner indirectly by mocking the provider
// and verifying event sequences and retry behavior.

const DEFAULT_USAGE: TokenUsage = { inputTokens: 10, outputTokens: 5 };

function createEmitter(signal?: AbortSignal): { emitter: StreamEmitter; events: StreamEvent[] } {
  const events: StreamEvent[] = [];
  return {
    emitter: { signal, emit: (event: StreamEvent) => events.push(event) },
    events,
  };
}

function makeResponse(content: string): LLMResponse {
  return {
    content,
    usage: DEFAULT_USAGE,
    model: "test-model",
    latencyMs: 100,
  };
}

// Mock the core module
vi.mock("@agent-patterns/core", async () => {
  const actual = await vi.importActual<typeof CoreModule>("@agent-patterns/core");
  return {
    ...actual,
    createProvider: vi.fn(),
  };
});

describe("Supervisor Runner", () => {
  let chatMock: ReturnType<typeof vi.fn>;
  let chatStreamMock: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    chatMock = vi.fn();
    chatStreamMock = vi.fn();

    const { createProvider } = await import("@agent-patterns/core");
    const mockedCreateProvider = vi.mocked(createProvider);
    mockedCreateProvider.mockReturnValue({
      lastUsage: DEFAULT_USAGE,
      chat: chatMock,
      chatStream: chatStreamMock,
    } as unknown as ReturnType<typeof createProvider>);
  });

  async function importRunner() {
    // Re-import to pick up the mock
    const mod = await import("../index.js");
    return mod.createRunner({ providerName: "openai", modelName: "gpt-4o-mini" });
  }

  it("exports correct module shape", async () => {
    const mod = await import("../index.js");
    expect(mod.name).toBe("supervisor");
    expect(mod.description).toBe("Supervised research with quality review and retry");
    expect(typeof mod.createRunner).toBe("function");
    // Verify it accepts config
    const runner = mod.createRunner({ providerName: "openai", modelName: "gpt-4o-mini" });
    expect(typeof runner.run).toBe("function");
  });

  it("emits done as the final event", async () => {
    // Plan response
    chatMock.mockResolvedValueOnce(
      makeResponse(JSON.stringify({
        subtasks: [{ worker: "search", instruction: "Find info" }],
      })),
    );

    // Worker streams
    chatStreamMock.mockImplementation(async function* () {
      yield "search results";
    });

    // Review response (adequate)
    chatMock.mockResolvedValueOnce(
      makeResponse(JSON.stringify({ adequate: true, feedback: "Good" })),
    );

    const runner = await importRunner();
    const { emitter, events } = createEmitter();

    await runner.run("Test query", emitter);

    const lastEvent = events[events.length - 1];
    expect(lastEvent?.type).toBe("done");
  });

  it("emits handoff events when dispatching to workers", async () => {
    chatMock.mockResolvedValueOnce(
      makeResponse(JSON.stringify({
        subtasks: [{ worker: "search", instruction: "Find info" }],
      })),
    );

    chatStreamMock.mockImplementation(async function* () {
      yield "results";
    });

    chatMock.mockResolvedValueOnce(
      makeResponse(JSON.stringify({ adequate: true, feedback: "Good" })),
    );

    const runner = await importRunner();
    const { emitter, events } = createEmitter();

    await runner.run("Test query", emitter);

    const handoffs = events.filter((e) => e.type === "handoff");
    // Should have at least: supervisor->search, search->supervisor (for review)
    expect(handoffs.length).toBeGreaterThanOrEqual(2);

    const firstHandoff = handoffs[0];
    if (firstHandoff?.type === "handoff") {
      expect(firstHandoff.from).toBe("supervisor");
      expect(firstHandoff.to).toBe("search");
    }
  });

  it("retries a worker when review is inadequate", async () => {
    // Plan
    chatMock.mockResolvedValueOnce(
      makeResponse(JSON.stringify({
        subtasks: [{ worker: "search", instruction: "Find info" }],
      })),
    );

    // Worker streams (called twice due to retry)
    chatStreamMock.mockImplementation(async function* () {
      yield "results";
    });

    // First review: inadequate
    chatMock.mockResolvedValueOnce(
      makeResponse(JSON.stringify({
        adequate: false,
        feedback: "Needs more detail",
      })),
    );

    // Second review: adequate
    chatMock.mockResolvedValueOnce(
      makeResponse(JSON.stringify({ adequate: true, feedback: "Good now" })),
    );

    const runner = await importRunner();
    const { emitter, events } = createEmitter();

    await runner.run("Test query", emitter);

    // Worker should have been called twice (chatStream called twice)
    expect(chatStreamMock).toHaveBeenCalledTimes(2);

    // Should see retry handoff
    const handoffs = events.filter((e) => e.type === "handoff");
    const retryHandoff = handoffs.find(
      (e) => e.type === "handoff" && e.reason.includes("Retry"),
    );
    expect(retryHandoff).toBeDefined();
  });

  it("enforces max 3 iterations per subtask", async () => {
    // Plan
    chatMock.mockResolvedValueOnce(
      makeResponse(JSON.stringify({
        subtasks: [{ worker: "search", instruction: "Find info" }],
      })),
    );

    chatStreamMock.mockImplementation(async function* () {
      yield "results";
    });

    // All reviews: inadequate
    chatMock.mockResolvedValue(
      makeResponse(JSON.stringify({
        adequate: false,
        feedback: "Still not good enough",
      })),
    );

    const runner = await importRunner();
    const { emitter, events } = createEmitter();

    await runner.run("Test query", emitter);

    // Worker should be called exactly 3 times (max iterations)
    expect(chatStreamMock).toHaveBeenCalledTimes(3);

    // Should still emit done
    const doneEvent = events.find((e) => e.type === "done");
    expect(doneEvent).toBeDefined();
  });

  it("accumulates token usage across all agents", async () => {
    chatMock.mockResolvedValueOnce(
      makeResponse(JSON.stringify({
        subtasks: [{ worker: "search", instruction: "Find info" }],
      })),
    );

    chatStreamMock.mockImplementation(async function* () {
      yield "results";
    });

    chatMock.mockResolvedValueOnce(
      makeResponse(JSON.stringify({ adequate: true, feedback: "Good" })),
    );

    const runner = await importRunner();
    const { emitter } = createEmitter();

    const result = await runner.run("Test query", emitter);

    // Plan (10+5) + worker (10+5) + review (10+5) = 30+15
    expect(result.totalUsage.inputTokens).toBeGreaterThan(0);
    expect(result.totalUsage.outputTokens).toBeGreaterThan(0);
  });

  it("handles errors gracefully with a single error event and still emits done", async () => {
    chatMock.mockRejectedValueOnce(new Error("LLM error"));

    const runner = await importRunner();
    const { emitter, events } = createEmitter();

    const result = await runner.run("Test query", emitter);

    const errorEvents = events.filter((e) => e.type === "error");
    expect(errorEvents).toHaveLength(1);
    expect(errorEvents[0]).toEqual({
      type: "error",
      agent: "supervisor",
      message: "LLM error",
    });

    const doneEvent = events.find((e) => e.type === "done");
    expect(doneEvent).toBeDefined();

    expect(result.output).toBe("");
  });

  it("accumulates findings across 3 workers so summary sees both search and analysis", async () => {
    chatMock.mockResolvedValueOnce(
      makeResponse(JSON.stringify({
        subtasks: [
          { worker: "search", instruction: "Find info" },
          { worker: "analysis", instruction: "Analyze findings" },
          { worker: "summary", instruction: "Summarize report" },
        ],
      })),
    );

    chatStreamMock
      .mockImplementationOnce(async function* () {
        yield "search results about AI";
      })
      .mockImplementationOnce(async function* () {
        yield "analysis of AI trends";
      })
      .mockImplementationOnce(async function* () {
        yield "final executive summary";
      });

    chatMock
      .mockResolvedValueOnce(
        makeResponse(JSON.stringify({ adequate: true, feedback: "Good search" })),
      )
      .mockResolvedValueOnce(
        makeResponse(JSON.stringify({ adequate: true, feedback: "Good analysis" })),
      )
      .mockResolvedValueOnce(
        makeResponse(JSON.stringify({ adequate: true, feedback: "Good summary" })),
      );

    const runner = await importRunner();
    const { emitter, events } = createEmitter();

    const result = await runner.run("Test query", emitter);

    expect(result.output).toBe("final executive summary");
    expect(chatStreamMock).toHaveBeenCalledTimes(3);

    const secondCall = chatStreamMock.mock.calls[1];
    const analysisUserMessage = secondCall?.[0]?.find(
      (m: { role: string; content: string }) => m.role === "user",
    );
    expect(analysisUserMessage?.content).toContain("search results about AI");

    const thirdCall = chatStreamMock.mock.calls[2];
    const summaryUserMessage = thirdCall?.[0]?.find(
      (m: { role: string; content: string }) => m.role === "user",
    );
    expect(summaryUserMessage?.content).toContain("search results about AI");
    expect(summaryUserMessage?.content).toContain("analysis of AI trends");

    const handoffs = events.filter(
      (e): e is Extract<StreamEvent, { type: "handoff" }> => e.type === "handoff",
    );
    expect(handoffs.every((h) => h.meta?.attempt === 1)).toBe(true);
  });

  it("emits attempt metadata on dispatch, review, and retry handoffs", async () => {
    chatMock.mockResolvedValueOnce(
      makeResponse(JSON.stringify({
        subtasks: [{ worker: "search", instruction: "Find info" }],
      })),
    );
    chatStreamMock.mockImplementation(async function* () {
      yield "results";
    });
    chatMock
      .mockResolvedValueOnce(
        makeResponse(JSON.stringify({ adequate: false, feedback: "Need more" })),
      )
      .mockResolvedValueOnce(
        makeResponse(JSON.stringify({ adequate: true, feedback: "Good" })),
      );

    const runner = await importRunner();
    const { emitter, events } = createEmitter();

    await runner.run("Test query", emitter);

    const handoffs = events.filter(
      (e): e is Extract<StreamEvent, { type: "handoff" }> => e.type === "handoff",
    );
    expect(handoffs.map((h) => ({ from: h.from, to: h.to, meta: h.meta }))).toEqual([
      { from: "supervisor", to: "search", meta: { attempt: 1 } },
      { from: "search", to: "supervisor", meta: { attempt: 1 } },
      { from: "supervisor", to: "search", meta: { attempt: 2 } },
      { from: "search", to: "supervisor", meta: { attempt: 2 } },
    ]);

    const starts = events
      .filter(
        (e): e is Extract<StreamEvent, { type: "agent_start" }> =>
          e.type === "agent_start",
      )
      .map((e) => ({ agent: e.agent, role: e.role, meta: e.meta }));
    const ends = events
      .filter(
        (e): e is Extract<StreamEvent, { type: "agent_end" }> =>
          e.type === "agent_end",
      )
      .map((e) => ({ agent: e.agent, meta: e.meta }));

    expect(starts).toEqual([
      { agent: "supervisor", role: "planner", meta: undefined },
      { agent: "search", role: "information gatherer", meta: { attempt: 1 } },
      { agent: "supervisor", role: "reviewer", meta: undefined },
      { agent: "search", role: "information gatherer", meta: { attempt: 2 } },
      { agent: "supervisor", role: "reviewer", meta: undefined },
    ]);
    expect(ends).toEqual([
      { agent: "supervisor", meta: undefined },
      { agent: "search", meta: { attempt: 1 } },
      { agent: "supervisor", meta: undefined },
      { agent: "search", meta: { attempt: 2 } },
      { agent: "supervisor", meta: undefined },
    ]);
  });

  it("preserves partial usage and emits single error on worker failure", async () => {
    chatMock.mockResolvedValueOnce(
      makeResponse(JSON.stringify({
        subtasks: [{ worker: "search", instruction: "Find info" }],
      })),
    );
    chatStreamMock.mockImplementationOnce(async function* () {
      await Promise.reject(new Error("Search worker crashed"));
      yield "";
    });

    const runner = await importRunner();
    const { emitter, events } = createEmitter();

    const result = await runner.run("Test query", emitter);

    const errorEvents = events.filter((e) => e.type === "error");
    expect(errorEvents).toHaveLength(1);
    expect(errorEvents[0]).toEqual({
      type: "error",
      agent: "search",
      message: "Search worker crashed",
    });

    const doneEvent = events[events.length - 1];
    expect(doneEvent).toEqual({
      type: "done",
      totalUsage: DEFAULT_USAGE,
    });
    expect(result.output).toBe("");
    expect(result.totalUsage).toEqual(DEFAULT_USAGE);
  });

  it("preserves plan and worker usage and emits single error on review failure", async () => {
    chatMock
      .mockResolvedValueOnce(
        makeResponse(JSON.stringify({
          subtasks: [{ worker: "search", instruction: "Find info" }],
        })),
      )
      .mockRejectedValueOnce(new Error("Reviewer failed"));

    chatStreamMock.mockImplementationOnce(async function* () {
      yield "search results";
    });

    const runner = await importRunner();
    const { emitter, events } = createEmitter();

    const result = await runner.run("Test query", emitter);

    const errorEvents = events.filter((e) => e.type === "error");
    expect(errorEvents).toHaveLength(1);
    expect(errorEvents[0]).toEqual({
      type: "error",
      agent: "supervisor",
      message: "Reviewer failed",
    });

    const expectedUsage: TokenUsage = {
      inputTokens: DEFAULT_USAGE.inputTokens * 2,
      outputTokens: DEFAULT_USAGE.outputTokens * 2,
    };
    expect(events[events.length - 1]).toEqual({
      type: "done",
      totalUsage: expectedUsage,
    });
    expect(result.totalUsage).toEqual(expectedUsage);
  });

  it("suppresses error and done events when aborted", async () => {
    const controller = new AbortController();
    chatMock.mockResolvedValueOnce(
      makeResponse(JSON.stringify({
        subtasks: [{ worker: "search", instruction: "Find info" }],
      })),
    );

    const events: StreamEvent[] = [];
    const emitter: StreamEmitter = {
      signal: controller.signal,
      emit: (event: StreamEvent) => {
        events.push(event);
        if (event.type === "agent_end" && event.agent === "supervisor") {
          controller.abort();
        }
      },
    };

    const runner = await importRunner();
    const result = await runner.run("Test query", emitter);

    expect(events.some((e) => e.type === "handoff")).toBe(false);
    expect(events.some((e) => e.type === "error")).toBe(false);
    expect(events.some((e) => e.type === "done")).toBe(false);
    expect(chatStreamMock).not.toHaveBeenCalled();
    expect(result.totalUsage).toEqual(DEFAULT_USAGE);
  });

  it("does not duplicate prior findings or feedback across retries", async () => {
    chatMock.mockResolvedValueOnce(
      makeResponse(JSON.stringify({
        subtasks: [
          { worker: "search", instruction: "Find facts" },
          { worker: "analysis", instruction: "Analyze facts" },
        ],
      })),
    );

    chatStreamMock
      .mockImplementationOnce(async function* () {
        yield "search facts payload";
      })
      .mockImplementationOnce(async function* () {
        yield "analysis attempt 1";
      })
      .mockImplementationOnce(async function* () {
        yield "analysis attempt 2";
      })
      .mockImplementationOnce(async function* () {
        yield "analysis attempt 3";
      });

    chatMock
      .mockResolvedValueOnce(
        makeResponse(JSON.stringify({ adequate: true, feedback: "Good search" })),
      )
      .mockResolvedValueOnce(
        makeResponse(JSON.stringify({ adequate: false, feedback: "Feedback round 1" })),
      )
      .mockResolvedValueOnce(
        makeResponse(JSON.stringify({ adequate: false, feedback: "Feedback round 2" })),
      )
      .mockResolvedValueOnce(
        makeResponse(JSON.stringify({ adequate: true, feedback: "Good analysis" })),
      );

    const runner = await importRunner();
    const { emitter } = createEmitter();

    const result = await runner.run("Test query", emitter);
    expect(result.output).toBe("analysis attempt 3");

    const retry3Call = chatStreamMock.mock.calls[3];
    const retry3UserMsg = retry3Call?.[0]?.find(
      (m: { role: string; content: string }) => m.role === "user",
    );
    const content: string = retry3UserMsg?.content ?? "";

    expect(content.match(/Context from previous research:/g)).toHaveLength(1);
    expect(content.match(/search facts payload/g)).toHaveLength(1);
    expect(content.match(/Previous attempt feedback:/g)).toHaveLength(1);
    expect(content).toContain("Feedback round 2");
    expect(content).not.toContain("Feedback round 1");
  });

  it("returns empty output while preserving partial usage when a later subtask fails", async () => {
    chatMock
      .mockResolvedValueOnce(
        makeResponse(JSON.stringify({
          subtasks: [
            { worker: "search", instruction: "Find facts" },
            { worker: "analysis", instruction: "Analyze facts" },
          ],
        })),
      )
      .mockResolvedValueOnce(
        makeResponse(JSON.stringify({ adequate: true, feedback: "Good search" })),
      );

    chatStreamMock
      .mockImplementationOnce(async function* () {
        yield "search facts payload";
      })
      .mockImplementationOnce(async function* () {
        await Promise.reject(new Error("Analysis worker crashed"));
        yield "";
      });

    const runner = await importRunner();
    const { emitter, events } = createEmitter();

    const result = await runner.run("Test query", emitter);

    expect(result.output).toBe("");
    expect(result.totalUsage).toEqual({
      inputTokens: DEFAULT_USAGE.inputTokens * 3,
      outputTokens: DEFAULT_USAGE.outputTokens * 3,
    });
    const errorEvents = events.filter((e) => e.type === "error");
    expect(errorEvents).toHaveLength(1);
    expect(errorEvents[0]).toEqual({
      type: "error",
      agent: "analysis",
      message: "Analysis worker crashed",
    });
  });

  it("retains LLM usage in done.totalUsage when plan() fails JSON parsing", async () => {
    chatMock.mockResolvedValueOnce(makeResponse("not valid plan json"));

    const runner = await importRunner();
    const { emitter, events } = createEmitter();

    const result = await runner.run("Test query", emitter);

    expect(events.filter((e) => e.type === "error")).toEqual([
      {
        type: "error",
        agent: "supervisor",
        message: "Invalid plan format from supervisor",
      },
    ]);
    expect(events[events.length - 1]).toEqual({
      type: "done",
      totalUsage: DEFAULT_USAGE,
    });
    expect(result.output).toBe("");
    expect(result.totalUsage).toEqual(DEFAULT_USAGE);
  });

  it("retains LLM usage in done.totalUsage when review() fails JSON parsing", async () => {
    chatMock
      .mockResolvedValueOnce(
        makeResponse(
          JSON.stringify({
            subtasks: [{ worker: "search", instruction: "Find info" }],
          }),
        ),
      )
      .mockResolvedValueOnce(makeResponse("not valid review json"));

    chatStreamMock.mockImplementationOnce(async function* () {
      yield "search results";
    });

    const runner = await importRunner();
    const { emitter, events } = createEmitter();

    const result = await runner.run("Test query", emitter);

    expect(events.filter((e) => e.type === "error")).toEqual([
      {
        type: "error",
        agent: "supervisor",
        message: "Invalid review format from supervisor",
      },
    ]);
    const expectedUsage: TokenUsage = {
      inputTokens: DEFAULT_USAGE.inputTokens * 3,
      outputTokens: DEFAULT_USAGE.outputTokens * 3,
    };
    expect(events[events.length - 1]).toEqual({
      type: "done",
      totalUsage: expectedUsage,
    });
    expect(result.output).toBe("");
    expect(result.totalUsage).toEqual(expectedUsage);
  });

  it("completes retries on subtask #1 before starting subtask #2 and forwards only accepted output", async () => {
    chatMock.mockResolvedValueOnce(
      makeResponse(
        JSON.stringify({
          subtasks: [
            { worker: "search", instruction: "Find data" },
            { worker: "analysis", instruction: "Analyze data" },
          ],
        }),
      ),
    );

    chatStreamMock
      .mockImplementationOnce(async function* () {
        yield "weak search attempt 1";
      })
      .mockImplementationOnce(async function* () {
        yield "strong search attempt 2";
      })
      .mockImplementationOnce(async function* () {
        yield "final analysis output";
      });

    chatMock
      .mockResolvedValueOnce(
        makeResponse(JSON.stringify({ adequate: false, feedback: "Add metrics" })),
      )
      .mockResolvedValueOnce(
        makeResponse(JSON.stringify({ adequate: true, feedback: "Search passed" })),
      )
      .mockResolvedValueOnce(
        makeResponse(JSON.stringify({ adequate: true, feedback: "Analysis passed" })),
      );

    const runner = await importRunner();
    const { emitter, events } = createEmitter();

    const result = await runner.run("Research market", emitter);

    expect(result.output).toBe("final analysis output");

    const workerStarts = events
      .filter(
        (e): e is Extract<StreamEvent, { type: "agent_start" }> =>
          e.type === "agent_start" && e.agent !== "supervisor",
      )
      .map((e) => e.agent);
    expect(workerStarts).toEqual(["search", "search", "analysis"]);

    const analysisCall = chatStreamMock.mock.calls[2];
    const analysisUserMsg = analysisCall?.[0]?.find(
      (m: { role: string; content: string }) => m.role === "user",
    );
    expect(analysisUserMsg?.content).toContain("strong search attempt 2");
    expect(analysisUserMsg?.content).not.toContain("weak search attempt 1");
  });
});
