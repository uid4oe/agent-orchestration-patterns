import { describe, it, expect, vi } from "vitest";
import { SimpleAgent } from "../agent/simple-agent.js";
import type { ChatMessage, LLMCallOptions } from "../llm/types.js";
import type { LLMProvider } from "../llm/provider.js";
import type { StreamEmitter, StreamEvent, TokenUsage } from "../stream/types.js";

function createMockProvider(
  chunks: string[],
  usage: TokenUsage,
): { provider: LLMProvider; chatStreamMock: ReturnType<typeof vi.fn> } {
  const chatStreamMock = vi.fn().mockImplementation(
    async function* (_messages: ReadonlyArray<ChatMessage>, _options?: LLMCallOptions) {
      for (const chunk of chunks) {
        yield chunk;
      }
      return usage;
    },
  );
  const provider = {
    lastUsage: usage,
    chatStream: chatStreamMock,
    chat: vi.fn(),
  } as unknown as LLMProvider;
  return { provider, chatStreamMock };
}

class BasicSimpleAgent extends SimpleAgent {
  protected getSystemPrompt(): string {
    return "You are a concise assistant.";
  }
}

class FormattingSimpleAgent extends SimpleAgent {
  protected getSystemPrompt(): string {
    return "You are a translator.";
  }

  protected override formatInput(input: string): string {
    return `Translate to French: ${input}`;
  }
}

describe("SimpleAgent", () => {
  it("constructs without requiring systemPrompt in AgentConfig", async () => {
    const usage: TokenUsage = { inputTokens: 12, outputTokens: 8 };
    const { provider, chatStreamMock } = createMockProvider(["Hi", " there"], usage);
    const agent = new BasicSimpleAgent({
      name: "helper",
      role: "assistant",
      provider,
    });

    const events: StreamEvent[] = [];
    const emitter: StreamEmitter = {
      emit: (event) => events.push(event),
    };

    const result = await agent.run("Hello", emitter);

    expect(result.output).toBe("Hi there");
    expect(result.usage).toEqual(usage);
    expect(result.durationMs).toBeGreaterThanOrEqual(0);
    expect(events.map((e) => e.type)).toEqual([
      "agent_start",
      "chunk",
      "chunk",
      "agent_end",
    ]);

    const sentMessages = chatStreamMock.mock.calls[0]?.[0] as ReadonlyArray<ChatMessage>;
    expect(sentMessages).toEqual([
      { role: "system", content: "You are a concise assistant." },
      { role: "user", content: "Hello" },
    ]);
  });

  it("applies overridden formatInput before calling LLM", async () => {
    const usage: TokenUsage = { inputTokens: 15, outputTokens: 6 };
    const { provider, chatStreamMock } = createMockProvider(["Bonjour"], usage);
    const agent = new FormattingSimpleAgent({
      name: "translator",
      role: "translator",
      provider,
    });

    const emitter: StreamEmitter = { emit: vi.fn() };
    const result = await agent.run("Good morning", emitter);

    expect(result.output).toBe("Bonjour");
    const sentMessages = chatStreamMock.mock.calls[0]?.[0] as ReadonlyArray<ChatMessage>;
    expect(sentMessages).toEqual([
      { role: "system", content: "You are a translator." },
      { role: "user", content: "Translate to French: Good morning" },
    ]);
  });

  it("forwards emitter.signal and aborts immediately when pre-aborted", async () => {
    const usage: TokenUsage = { inputTokens: 5, outputTokens: 2 };
    const { provider, chatStreamMock } = createMockProvider(["ok"], usage);
    const agent = new BasicSimpleAgent({
      name: "helper",
      role: "assistant",
      provider,
    });

    const controller = new AbortController();
    controller.abort(new Error("Client gone"));

    const events: StreamEvent[] = [];
    const emitter: StreamEmitter = {
      signal: controller.signal,
      emit: (event) => events.push(event),
    };

    await expect(agent.run("Hello", emitter)).rejects.toThrow("Client gone");
    expect(chatStreamMock).not.toHaveBeenCalled();
    expect(events).toHaveLength(0);
  });
});
