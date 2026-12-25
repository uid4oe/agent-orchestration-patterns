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
import { SplitterAgent } from "../agents/splitter.js";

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

function createSplitter(provider: LLMProvider): SplitterAgent {
  return new SplitterAgent({
    name: "splitter",
    role: "splitter",
    provider,
  });
}

describe("SplitterAgent", () => {
  describe("split()", () => {
    it("parses valid JSON subtasks array", async () => {
      const json = JSON.stringify({
        subtasks: ["Analyze X", "Analyze Y", "Analyze Z"],
      });
      const provider = createMockProvider(json);
      const splitter = createSplitter(provider);
      const { emitter } = createEmitter();

      const result = await splitter.split("Research topic", emitter);

      expect(result.subtasks).toHaveLength(3);
      expect(result.subtasks[0]).toBe("Analyze X");
      expect(result.subtasks[1]).toBe("Analyze Y");
      expect(result.subtasks[2]).toBe("Analyze Z");
    });

    it("handles JSON wrapped in markdown code fences", async () => {
      const json =
        "```json\n" +
        JSON.stringify({ subtasks: ["Task A", "Task B"] }) +
        "\n```";
      const provider = createMockProvider(json);
      const splitter = createSplitter(provider);
      const { emitter } = createEmitter();

      const result = await splitter.split("Research topic", emitter);

      expect(result.subtasks).toHaveLength(2);
      expect(result.subtasks[0]).toBe("Task A");
      expect(result.subtasks[1]).toBe("Task B");
    });

    it("throws OutputParseError carrying provider usage on invalid JSON", async () => {
      const provider = createMockProvider("not json at all");
      const splitter = createSplitter(provider);
      const { emitter, events } = createEmitter();

      let caught: unknown;
      try {
        await splitter.split("Research topic", emitter);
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

    it("throws on non-array subtasks", async () => {
      const json = JSON.stringify({ subtasks: "not an array" });
      const provider = createMockProvider(json);
      const splitter = createSplitter(provider);
      const { emitter } = createEmitter();

      await expect(
        splitter.split("Research topic", emitter),
      ).rejects.toThrow("Invalid subtasks format");
    });

    it("emits correct event sequence: agent_start, chunk, agent_end", async () => {
      const json = JSON.stringify({
        subtasks: ["Task A", "Task B"],
      });
      const provider = createMockProvider(json);
      const splitter = createSplitter(provider);
      const { emitter, events } = createEmitter();

      await splitter.split("Research topic", emitter);

      expect(events[0]).toMatchObject({
        type: "agent_start",
        agent: "splitter",
        role: "splitter",
      });

      const chunkEvent = events.find((e) => e.type === "chunk");
      expect(chunkEvent).toMatchObject({
        type: "chunk",
        agent: "splitter",
        content: expect.stringContaining("2 subtasks") as string,
      });

      const endEvent = events.find((e) => e.type === "agent_end");
      expect(endEvent).toMatchObject({
        type: "agent_end",
        agent: "splitter",
        usage: DEFAULT_USAGE,
      });
    });

    it("returns usage from the provider", async () => {
      const json = JSON.stringify({
        subtasks: ["Task A"],
      });
      const provider = createMockProvider(json);
      const splitter = createSplitter(provider);
      const { emitter } = createEmitter();

      const result = await splitter.split("Research topic", emitter);

      expect(result.usage).toEqual(DEFAULT_USAGE);
    });

    it("parses prose-wrapped JSON subtasks", async () => {
      const prose = `Here are the subtasks:\n${JSON.stringify({
        subtasks: ["  Analyze market  ", "Analyze tech"],
      })}\nReady to proceed.`;
      const provider = createMockProvider(prose);
      const splitter = createSplitter(provider);
      const { emitter } = createEmitter();

      const result = await splitter.split("Research topic", emitter);
      expect(result.subtasks).toEqual(["Analyze market", "Analyze tech"]);
    });

    it("rejects empty subtasks array", async () => {
      const provider = createMockProvider(JSON.stringify({ subtasks: [] }));
      const splitter = createSplitter(provider);
      const { emitter } = createEmitter();

      await expect(splitter.split("Research topic", emitter)).rejects.toThrow(
        "Invalid subtasks format",
      );
    });

    it("rejects blank subtask strings", async () => {
      const provider = createMockProvider(
        JSON.stringify({ subtasks: ["Valid task", "   "] }),
      );
      const splitter = createSplitter(provider);
      const { emitter } = createEmitter();

      await expect(splitter.split("Research topic", emitter)).rejects.toThrow(
        "Invalid subtasks format",
      );
    });

    it("rejects oversized subtasks arrays exceeding 6 items", async () => {
      const subtasks = Array.from({ length: 7 }, (_, i) => `Subtask ${i + 1}`);
      const provider = createMockProvider(JSON.stringify({ subtasks }));
      const splitter = createSplitter(provider);
      const { emitter } = createEmitter();

      await expect(splitter.split("Research topic", emitter)).rejects.toThrow(
        "Invalid subtasks format",
      );
    });

    it("forwards abortSignal to provider.chat and marks emitted errors", async () => {
      const controller = new AbortController();
      const provider = createMockProvider("invalid");
      const splitter = createSplitter(provider);
      const { emitter } = createEmitter(controller.signal);

      let caught: unknown;
      try {
        await splitter.split("Research topic", emitter);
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
      const provider = createMockProvider(JSON.stringify({ subtasks: ["Task A"] }));
      const splitter = createSplitter(provider);
      const { emitter, events } = createEmitter(controller.signal);

      await expect(splitter.split("Research topic", emitter)).rejects.toThrow("cancelled");
      expect(events).toHaveLength(0);
      expect(provider.chat).not.toHaveBeenCalled();
    });
  });
});
