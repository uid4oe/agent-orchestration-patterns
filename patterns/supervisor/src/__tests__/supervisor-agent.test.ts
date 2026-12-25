import { describe, it, expect, vi } from "vitest";
import { isErrorEmitted, OutputParseError } from "@agent-patterns/core";
import type {
  StreamEmitter,
  StreamEvent,
  TokenUsage,
  LLMProvider,
  ChatMessage,
  LLMCallOptions,
  LLMResponse,
} from "@agent-patterns/core";
import { SupervisorAgent } from "../supervisor-agent.js";

const DEFAULT_USAGE: TokenUsage = { inputTokens: 50, outputTokens: 30 };

function createMockProvider(chatResponse: string): LLMProvider {
  const response: LLMResponse = {
    content: chatResponse,
    usage: DEFAULT_USAGE,
    model: "test-model",
    latencyMs: 100,
  };
  return {
    lastUsage: DEFAULT_USAGE,
    chat: vi
      .fn<(messages: ReadonlyArray<ChatMessage>, options?: LLMCallOptions) => Promise<LLMResponse>>()
      .mockResolvedValue(response),
    chatStream: vi.fn(),
  } as unknown as LLMProvider;
}

function createEmitter(signal?: AbortSignal): { emitter: StreamEmitter; events: StreamEvent[] } {
  const events: StreamEvent[] = [];
  return {
    emitter: { signal, emit: (event: StreamEvent) => events.push(event) },
    events,
  };
}

function createSupervisor(provider: LLMProvider): SupervisorAgent {
  return new SupervisorAgent({
    name: "supervisor",
    role: "supervisor",
    provider,
  });
}

describe("SupervisorAgent", () => {
  describe("plan()", () => {
    it("parses a valid plan from the LLM response", async () => {
      const planJson = JSON.stringify({
        subtasks: [
          { worker: "search", instruction: "Find info about AI" },
          { worker: "analysis", instruction: "Analyze the findings" },
          { worker: "summary", instruction: "Summarize the report" },
        ],
      });
      const provider = createMockProvider(planJson);
      const supervisor = createSupervisor(provider);
      const { emitter } = createEmitter();

      const result = await supervisor.plan("Research AI", emitter);

      expect(result.plan.subtasks).toHaveLength(3);
      expect(result.plan.subtasks[0]?.worker).toBe("search");
      expect(result.plan.subtasks[1]?.worker).toBe("analysis");
      expect(result.plan.subtasks[2]?.worker).toBe("summary");
    });

    it("handles JSON wrapped in markdown code fences", async () => {
      const planJson = "```json\n" + JSON.stringify({
        subtasks: [{ worker: "search", instruction: "Find data" }],
      }) + "\n```";
      const provider = createMockProvider(planJson);
      const supervisor = createSupervisor(provider);
      const { emitter } = createEmitter();

      const result = await supervisor.plan("Research topic", emitter);

      expect(result.plan.subtasks).toHaveLength(1);
      expect(result.plan.subtasks[0]?.worker).toBe("search");
    });

    it("emits agent_start with planner role and agent_end", async () => {
      const planJson = JSON.stringify({
        subtasks: [{ worker: "search", instruction: "Find info" }],
      });
      const provider = createMockProvider(planJson);
      const supervisor = createSupervisor(provider);
      const { emitter, events } = createEmitter();

      await supervisor.plan("Research topic", emitter);

      expect(events[0]).toMatchObject({
        type: "agent_start",
        agent: "supervisor",
        role: "planner",
      });
      const endEvent = events.find((e) => e.type === "agent_end");
      expect(endEvent).toMatchObject({
        type: "agent_end",
        agent: "supervisor",
        usage: DEFAULT_USAGE,
      });
    });

    it("emits a chunk describing the plan", async () => {
      const planJson = JSON.stringify({
        subtasks: [
          { worker: "search", instruction: "Find info" },
          { worker: "analysis", instruction: "Analyze" },
        ],
      });
      const provider = createMockProvider(planJson);
      const supervisor = createSupervisor(provider);
      const { emitter, events } = createEmitter();

      await supervisor.plan("Research topic", emitter);

      const chunkEvent = events.find((e) => e.type === "chunk");
      expect(chunkEvent).toMatchObject({
        type: "chunk",
        agent: "supervisor",
        content: expect.stringContaining("search") as string,
      });
    });

    it("throws OutputParseError carrying provider usage on invalid plan format", async () => {
      const provider = createMockProvider("not json");
      const supervisor = createSupervisor(provider);
      const { emitter, events } = createEmitter();

      let caught: unknown;
      try {
        await supervisor.plan("Research topic", emitter);
      } catch (err) {
        caught = err;
      }

      expect(caught).toBeInstanceOf(OutputParseError);
      if (caught instanceof OutputParseError) {
        expect(caught.usage).toEqual(DEFAULT_USAGE);
      }

      const errorEvent = events.find((e) => e.type === "error");
      expect(errorEvent).toBeDefined();
    });

    it("rejects plans with invalid worker names", async () => {
      const planJson = JSON.stringify({
        subtasks: [{ worker: "invalid-worker", instruction: "Do something" }],
      });
      const provider = createMockProvider(planJson);
      const supervisor = createSupervisor(provider);
      const { emitter } = createEmitter();

      await expect(supervisor.plan("Research topic", emitter)).rejects.toThrow(
        "Invalid plan format",
      );
    });

    it("returns usage from the provider", async () => {
      const planJson = JSON.stringify({
        subtasks: [{ worker: "search", instruction: "Find info" }],
      });
      const provider = createMockProvider(planJson);
      const supervisor = createSupervisor(provider);
      const { emitter } = createEmitter();

      const result = await supervisor.plan("Research topic", emitter);

      expect(result.usage).toEqual(DEFAULT_USAGE);
    });

    it("parses prose-wrapped JSON plan", async () => {
      const prosePlan = `Here is the research plan:\n${JSON.stringify({
        subtasks: [
          { worker: "search", instruction: "Find stats" },
          { worker: "summary", instruction: "Write summary" },
        ],
      })}\nLet me know if you need changes.`;
      const provider = createMockProvider(prosePlan);
      const supervisor = createSupervisor(provider);
      const { emitter } = createEmitter();

      const result = await supervisor.plan("Research topic", emitter);
      expect(result.plan.subtasks).toHaveLength(2);
      expect(result.plan.subtasks[0]?.instruction).toBe("Find stats");
    });

    it("rejects empty subtasks array", async () => {
      const provider = createMockProvider(JSON.stringify({ subtasks: [] }));
      const supervisor = createSupervisor(provider);
      const { emitter } = createEmitter();

      await expect(supervisor.plan("Research topic", emitter)).rejects.toThrow(
        "Invalid plan format",
      );
    });

    it("rejects oversized plans with more than 6 subtasks", async () => {
      const subtasks = Array.from({ length: 7 }, (_, idx) => ({
        worker: "search",
        instruction: `Step ${idx + 1}`,
      }));
      const provider = createMockProvider(JSON.stringify({ subtasks }));
      const supervisor = createSupervisor(provider);
      const { emitter } = createEmitter();

      await expect(supervisor.plan("Research topic", emitter)).rejects.toThrow(
        "Invalid plan format",
      );
    });

    it("rejects subtasks with blank instructions", async () => {
      const provider = createMockProvider(
        JSON.stringify({
          subtasks: [{ worker: "search", instruction: "   " }],
        }),
      );
      const supervisor = createSupervisor(provider);
      const { emitter } = createEmitter();

      await expect(supervisor.plan("Research topic", emitter)).rejects.toThrow(
        "Invalid plan format",
      );
    });

    it("forwards abortSignal to provider.chat and marks emitted errors", async () => {
      const controller = new AbortController();
      const provider = createMockProvider("not json");
      const supervisor = createSupervisor(provider);
      const { emitter } = createEmitter(controller.signal);

      let caught: unknown;
      try {
        await supervisor.plan("Research topic", emitter);
      } catch (err) {
        caught = err;
      }

      expect(caught).toBeInstanceOf(Error);
      expect(isErrorEmitted(caught)).toBe(true);
      expect(provider.chat).toHaveBeenCalledWith(expect.any(Array), {
        abortSignal: controller.signal,
      });
    });

    it("aborts cleanly without emitting error when signal is already aborted", async () => {
      const controller = new AbortController();
      controller.abort(new Error("cancelled"));
      const provider = createMockProvider(
        JSON.stringify({ subtasks: [{ worker: "search", instruction: "Find info" }] }),
      );
      const supervisor = createSupervisor(provider);
      const { emitter, events } = createEmitter(controller.signal);

      await expect(supervisor.plan("Research topic", emitter)).rejects.toThrow("cancelled");
      expect(events).toHaveLength(0);
      expect(provider.chat).not.toHaveBeenCalled();
    });
  });

  describe("run()", () => {
    it("emits formatted plan summary instead of raw JSON", async () => {
      const planJson = JSON.stringify({
        subtasks: [
          { worker: "search", instruction: "Find info" },
          { worker: "summary", instruction: "Summarize" },
        ],
      });
      const provider = createMockProvider(planJson);
      const supervisor = createSupervisor(provider);
      const { emitter, events } = createEmitter();

      const result = await supervisor.run("Research topic", emitter);

      expect(result.output).toBe("Plan: search → summary");
      const chunks = events.filter(
        (e): e is Extract<StreamEvent, { type: "chunk" }> => e.type === "chunk",
      );
      expect(chunks).toHaveLength(1);
      expect(chunks[0]?.content).toBe("Plan: search → summary");
    });
  });

  describe("review()", () => {
    it("parses an adequate review", async () => {
      const reviewJson = JSON.stringify({
        adequate: true,
        feedback: "Good coverage of the topic",
      });
      const provider = createMockProvider(reviewJson);
      const supervisor = createSupervisor(provider);
      const { emitter } = createEmitter();

      const result = await supervisor.review(
        "search",
        "Find info about AI",
        "Here is the info about AI...",
        emitter,
      );

      expect(result.result.adequate).toBe(true);
      expect(result.result.feedback).toBe("Good coverage of the topic");
    });

    it("parses an inadequate review", async () => {
      const reviewJson = JSON.stringify({
        adequate: false,
        feedback: "Missing key details about recent breakthroughs",
      });
      const provider = createMockProvider(reviewJson);
      const supervisor = createSupervisor(provider);
      const { emitter } = createEmitter();

      const result = await supervisor.review(
        "search",
        "Find info about AI",
        "Brief info...",
        emitter,
      );

      expect(result.result.adequate).toBe(false);
      expect(result.result.feedback).toContain("Missing key details");
    });

    it("emits agent_start with reviewer role and agent_end", async () => {
      const reviewJson = JSON.stringify({
        adequate: true,
        feedback: "Looks good",
      });
      const provider = createMockProvider(reviewJson);
      const supervisor = createSupervisor(provider);
      const { emitter, events } = createEmitter();

      await supervisor.review("search", "instruction", "output", emitter);

      expect(events[0]).toMatchObject({
        type: "agent_start",
        agent: "supervisor",
        role: "reviewer",
      });
      const endEvent = events.find((e) => e.type === "agent_end");
      expect(endEvent).toMatchObject({
        type: "agent_end",
        agent: "supervisor",
      });
    });

    it("throws OutputParseError carrying provider usage on invalid review format", async () => {
      const provider = createMockProvider("invalid json");
      const supervisor = createSupervisor(provider);
      const { emitter } = createEmitter();

      let caught: unknown;
      try {
        await supervisor.review("search", "instruction", "output", emitter);
      } catch (err) {
        caught = err;
      }

      expect(caught).toBeInstanceOf(OutputParseError);
      if (caught instanceof OutputParseError) {
        expect(caught.usage).toEqual(DEFAULT_USAGE);
      }
    });

    it("parses prose-wrapped JSON review", async () => {
      const proseReview = `After evaluating the output:\n${JSON.stringify({
        adequate: false,
        feedback: "Add concrete numbers {e.g. 2026 benchmarks}",
      })}\nEnd of review.`;
      const provider = createMockProvider(proseReview);
      const supervisor = createSupervisor(provider);
      const { emitter } = createEmitter();

      const result = await supervisor.review("search", "instruction", "output", emitter);
      expect(result.result).toEqual({
        adequate: false,
        feedback: "Add concrete numbers {e.g. 2026 benchmarks}",
      });
    });

    it("forwards abortSignal to provider.chat and marks review errors emitted", async () => {
      const controller = new AbortController();
      const provider = createMockProvider("not json");
      const supervisor = createSupervisor(provider);
      const { emitter } = createEmitter(controller.signal);

      let caught: unknown;
      try {
        await supervisor.review("search", "instruction", "output", emitter);
      } catch (err) {
        caught = err;
      }

      expect(caught).toBeInstanceOf(Error);
      expect(isErrorEmitted(caught)).toBe(true);
      expect(provider.chat).toHaveBeenCalledWith(expect.any(Array), {
        abortSignal: controller.signal,
      });
    });
  });
});
