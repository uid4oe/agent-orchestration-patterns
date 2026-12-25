import { describe, it, expect, vi } from "vitest";
import { BaseAgent } from "../agent/base-agent.js";
import type { AgentConfig, AgentResult } from "../agent/types.js";
import type { StreamEmitter, StreamEvent, TokenUsage } from "../stream/types.js";
import { isErrorEmitted, markErrorEmitted } from "../stream/types.js";
import type { ChatMessage, LLMCallOptions } from "../llm/types.js";
import type { LLMProvider } from "../llm/provider.js";

function createMockProvider(streamChunks: string[], usage: TokenUsage): LLMProvider {
  const provider = {
    lastUsage: usage,
    chatStream: vi.fn().mockImplementation(async function* (_messages: ReadonlyArray<ChatMessage>) {
      for (const chunk of streamChunks) {
        yield chunk;
      }
    }),
    chat: vi.fn(),
  } as unknown as LLMProvider;
  return provider;
}

function createEmitter(): { emitter: StreamEmitter; events: StreamEvent[] } {
  const events: StreamEvent[] = [];
  const emitter: StreamEmitter = {
    emit: (event: StreamEvent) => events.push(event),
  };
  return { emitter, events };
}

class TestAgent extends BaseAgent {
  protected async execute(input: string, emitter: StreamEmitter): Promise<AgentResult> {
    const messages: ReadonlyArray<ChatMessage> = [
      { role: "system", content: this.config.systemPrompt },
      { role: "user", content: input },
    ];
    const { output, usage } = await this.chatStream(messages, emitter);
    return { output, usage };
  }
}

class FailingAgent extends BaseAgent {
  protected async execute(_input: string, _emitter: StreamEmitter): Promise<AgentResult> {
    throw new Error("agent failure");
  }
}

describe("BaseAgent", () => {
  const defaultUsage: TokenUsage = { inputTokens: 10, outputTokens: 5 };

  function createConfig(overrides?: Partial<AgentConfig>): AgentConfig {
    return {
      name: "test-agent",
      role: "tester",
      systemPrompt: "You are a test agent.",
      provider: createMockProvider(["Hello", " world"], defaultUsage),
      ...overrides,
    };
  }

  describe("event emission", () => {
    it("emits agent_start as the first event", async () => {
      const config = createConfig();
      const agent = new TestAgent(config);
      const { emitter, events } = createEmitter();

      await agent.run("test input", emitter);

      expect(events[0]).toEqual({
        type: "agent_start",
        agent: "test-agent",
        role: "tester",
      });
    });

    it("emits chunk events for each LLM chunk", async () => {
      const config = createConfig();
      const agent = new TestAgent(config);
      const { emitter, events } = createEmitter();

      await agent.run("test input", emitter);

      const chunkEvents = events.filter((e) => e.type === "chunk");
      expect(chunkEvents).toEqual([
        { type: "chunk", agent: "test-agent", content: "Hello" },
        { type: "chunk", agent: "test-agent", content: " world" },
      ]);
    });

    it("emits agent_end as the last event with usage and duration", async () => {
      const config = createConfig();
      const agent = new TestAgent(config);
      const { emitter, events } = createEmitter();

      await agent.run("test input", emitter);

      const lastEvent = events[events.length - 1];
      expect(lastEvent).toMatchObject({
        type: "agent_end",
        agent: "test-agent",
        usage: defaultUsage,
      });
      if (lastEvent?.type === "agent_end") {
        expect(lastEvent.durationMs).toBeGreaterThanOrEqual(0);
      }
    });

    it("emits events in correct order: start, chunks, end", async () => {
      const config = createConfig();
      const agent = new TestAgent(config);
      const { emitter, events } = createEmitter();

      await agent.run("test input", emitter);

      const types = events.map((e) => e.type);
      expect(types).toEqual(["agent_start", "chunk", "chunk", "agent_end"]);
    });

    it("forwards optional meta onto agent_start and agent_end events", async () => {
      const config = createConfig();
      const agent = new TestAgent(config);
      const { emitter, events } = createEmitter();

      await agent.run("test input", emitter, { round: 2 });

      expect(events[0]).toEqual({
        type: "agent_start",
        agent: "test-agent",
        role: "tester",
        meta: { round: 2 },
      });
      expect(events[events.length - 1]).toMatchObject({
        type: "agent_end",
        agent: "test-agent",
        usage: defaultUsage,
        meta: { round: 2 },
      });
    });

    it("omits meta property from agent_start and agent_end when not provided", async () => {
      const config = createConfig();
      const agent = new TestAgent(config);
      const { emitter, events } = createEmitter();

      await agent.run("test input", emitter);

      expect("meta" in events[0]!).toBe(false);
      expect("meta" in events[events.length - 1]!).toBe(false);
    });
  });

  describe("result", () => {
    it("returns concatenated output from chunks", async () => {
      const config = createConfig();
      const agent = new TestAgent(config);
      const { emitter } = createEmitter();

      const result = await agent.run("test input", emitter);
      expect(result.output).toBe("Hello world");
    });

    it("includes usage from the provider", async () => {
      const config = createConfig();
      const agent = new TestAgent(config);
      const { emitter } = createEmitter();

      const result = await agent.run("test input", emitter);
      expect(result.usage).toEqual(defaultUsage);
    });

    it("includes duration in result", async () => {
      const config = createConfig();
      const agent = new TestAgent(config);
      const { emitter } = createEmitter();

      const result = await agent.run("test input", emitter);
      expect(result.durationMs).toBeGreaterThanOrEqual(0);
    });
  });

  describe("error handling", () => {
    it("emits error event when execute throws", async () => {
      const config = createConfig();
      const agent = new FailingAgent(config);
      const { emitter, events } = createEmitter();

      await expect(agent.run("test input", emitter)).rejects.toThrow("agent failure");

      const errorEvents = events.filter((e) => e.type === "error");
      expect(errorEvents).toHaveLength(1);
      expect(errorEvents[0]).toMatchObject({
        type: "error",
        agent: "test-agent",
        message: expect.stringContaining("agent failure") as string,
      });
    });

    it("re-throws the error after emitting", async () => {
      const config = createConfig();
      const agent = new FailingAgent(config);
      const { emitter } = createEmitter();

      await expect(agent.run("test input", emitter)).rejects.toThrow("agent failure");
    });

    it("still emits agent_start before error", async () => {
      const config = createConfig();
      const agent = new FailingAgent(config);
      const { emitter, events } = createEmitter();

      await expect(agent.run("test input", emitter)).rejects.toThrow();

      expect(events[0]).toEqual({
        type: "agent_start",
        agent: "test-agent",
        role: "tester",
      });
    });

    it("marks emitted errors and does not emit duplicate error events for already-emitted errors", async () => {
      const sharedError = new Error("already handled");
      let caughtError: unknown;
      const agent = new FailingAgent(createConfig());
      const { emitter, events } = createEmitter();

      try {
        await agent.run("test input", emitter);
      } catch (err) {
        caughtError = err;
      }
      expect(isErrorEmitted(caughtError)).toBe(true);

      markErrorEmitted(sharedError);
      class PreEmittedFailingAgent extends BaseAgent {
        protected async execute(): Promise<AgentResult> {
          throw sharedError;
        }
      }

      const dedupAgent = new PreEmittedFailingAgent(createConfig());
      const second = createEmitter();

      await expect(dedupAgent.run("test input", second.emitter)).rejects.toBe(
        sharedError,
      );
      expect(second.events.filter((e) => e.type === "error")).toHaveLength(0);
      expect(events.filter((e) => e.type === "error")).toHaveLength(1);
    });
  });

  describe("abort signal handling", () => {
    it("throws immediately without starting when signal is already aborted", async () => {
      const controller = new AbortController();
      const abortReason = new Error("client disconnected");
      controller.abort(abortReason);

      const agent = new TestAgent(createConfig());
      const events: StreamEvent[] = [];
      const emitter: StreamEmitter = {
        signal: controller.signal,
        emit: (event) => events.push(event),
      };

      await expect(agent.run("test", emitter)).rejects.toBe(abortReason);
      expect(events).toHaveLength(0);
    });

    it("suppresses error event and stops streaming when signal aborts mid-stream", async () => {
      const controller = new AbortController();
      const provider = {
        lastUsage: defaultUsage,
        chat: vi.fn(),
        chatStream: vi.fn().mockImplementation(
          async function* (_messages: ReadonlyArray<ChatMessage>, options?: LLMCallOptions) {
            expect(options?.abortSignal).toBe(controller.signal);
            yield "part1";
            controller.abort(new Error("stream cancelled"));
            yield "part2";
            return defaultUsage;
          },
        ),
      } as unknown as LLMProvider;

      const agent = new TestAgent(createConfig({ provider }));
      const events: StreamEvent[] = [];
      const emitter: StreamEmitter = {
        signal: controller.signal,
        emit: (event) => events.push(event),
      };

      await expect(agent.run("test", emitter)).rejects.toThrow("stream cancelled");
      expect(events.filter((e) => e.type === "error")).toHaveLength(0);
      expect(events.filter((e) => e.type === "chunk")).toEqual([
        { type: "chunk", agent: "test-agent", content: "part1" },
      ]);
    });

    it("suppresses agent_end when signal aborts during execute before returning", async () => {
      const controller = new AbortController();
      const abortReason = new Error("aborted before finish");

      class AbortingExecuteAgent extends BaseAgent {
        protected async execute(): Promise<AgentResult> {
          controller.abort(abortReason);
          return { output: "partial", usage: defaultUsage };
        }
      }

      const agent = new AbortingExecuteAgent(createConfig());
      const events: StreamEvent[] = [];
      const emitter: StreamEmitter = {
        signal: controller.signal,
        emit: (event) => events.push(event),
      };

      await expect(agent.run("test", emitter)).rejects.toBe(abortReason);
      expect(events.map((e) => e.type)).toEqual(["agent_start"]);
    });

    it("closes underlying chatStream generator if emitter.emit throws mid-stream", async () => {
      let generatorClosed = false;
      const provider = {
        lastUsage: defaultUsage,
        chat: vi.fn(),
        chatStream: vi.fn().mockImplementation(async function* () {
          try {
            yield "first";
            yield "second";
            return defaultUsage;
          } finally {
            generatorClosed = true;
          }
        }),
      } as unknown as LLMProvider;

      const agent = new TestAgent(createConfig({ provider }));
      const emitter: StreamEmitter = {
        emit: (event) => {
          if (event.type === "chunk") {
            throw new Error("emitter failure");
          }
        },
      };

      await expect(agent.run("test", emitter)).rejects.toThrow("emitter failure");
      expect(generatorClosed).toBe(true);
    });
  });

  describe("per-call usage isolation", () => {
    it("uses TokenUsage returned by chatStream generator instead of shared lastUsage", async () => {
      const sharedProvider = {
        lastUsage: { inputTokens: 999, outputTokens: 999 },
        chat: vi.fn(),
        chatStream: vi.fn()
          .mockImplementationOnce(async function* () {
            yield "alpha";
            return { inputTokens: 11, outputTokens: 22 };
          })
          .mockImplementationOnce(async function* () {
            yield "beta";
            return { inputTokens: 33, outputTokens: 44 };
          }),
      } as unknown as LLMProvider;

      const agentA = new TestAgent({
        name: "a",
        role: "worker",
        provider: sharedProvider,
      });
      const agentB = new TestAgent({
        name: "b",
        role: "worker",
        provider: sharedProvider,
      });

      const [resA, resB] = await Promise.all([
        agentA.run("in-a", createEmitter().emitter),
        agentB.run("in-b", createEmitter().emitter),
      ]);

      expect(resA.usage).toEqual({ inputTokens: 11, outputTokens: 22 });
      expect(resB.usage).toEqual({ inputTokens: 33, outputTokens: 44 });
    });
  });

  describe("runStep", () => {
    class MultiStepAgent extends BaseAgent {
      protected async execute(input: string, emitter: StreamEmitter): Promise<AgentResult> {
        const { output, usage } = await this.chatStream(
          [{ role: "user", content: input }],
          emitter,
        );
        return { output, usage };
      }

      async customPlan(
        input: string,
        emitter: StreamEmitter,
        meta?: { attempt?: number },
      ): Promise<{ steps: string[]; usage: TokenUsage; durationMs: number }> {
        const { value, usage, durationMs } = await this.runStep(
          "planner",
          emitter,
          async () => ({
            value: [input, "step-2"],
            usage: { inputTokens: 15, outputTokens: 7 },
          }),
          meta,
        );
        return { steps: value, usage, durationMs };
      }
    }

    it("emits agent_start with custom role, agent_end with usage and duration, and returns structured value", async () => {
      const agent = new MultiStepAgent(createConfig());
      const { emitter, events } = createEmitter();

      const res = await agent.customPlan("step-1", emitter);

      expect(res.steps).toEqual(["step-1", "step-2"]);
      expect(res.usage).toEqual({ inputTokens: 15, outputTokens: 7 });
      expect(res.durationMs).toBeGreaterThanOrEqual(0);
      expect(events).toEqual([
        { type: "agent_start", agent: "test-agent", role: "planner" },
        {
          type: "agent_end",
          agent: "test-agent",
          durationMs: res.durationMs,
          usage: { inputTokens: 15, outputTokens: 7 },
        },
      ]);
    });

    it("forwards optional meta from runStep onto agent_start and agent_end", async () => {
      const agent = new MultiStepAgent(createConfig());
      const { emitter, events } = createEmitter();

      const res = await agent.customPlan("step-1", emitter, { attempt: 3 });

      expect(events).toEqual([
        {
          type: "agent_start",
          agent: "test-agent",
          role: "planner",
          meta: { attempt: 3 },
        },
        {
          type: "agent_end",
          agent: "test-agent",
          durationMs: res.durationMs,
          usage: { inputTokens: 15, outputTokens: 7 },
          meta: { attempt: 3 },
        },
      ]);
    });
  });
});
