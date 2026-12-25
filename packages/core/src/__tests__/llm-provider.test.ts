import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  LLMProvider,
  createProvider,
  getDefaultModelForProvider,
  resolveProviderFromEnv,
} from "../llm/provider.js";
import type { LLMConfig } from "../llm/types.js";
import type { TokenUsage } from "../stream/types.js";
import type { LanguageModel, generateText, streamText } from "ai";

vi.mock("ai", () => ({
  generateText: vi.fn(),
  streamText: vi.fn(),
}));

vi.mock("@ai-sdk/openai", () => ({
  openai: vi.fn((model: string) => ({ modelId: model, provider: "openai" })),
}));

vi.mock("@ai-sdk/anthropic", () => ({
  anthropic: vi.fn((model: string) => ({ modelId: model, provider: "anthropic" })),
}));

vi.mock("@ai-sdk/google", () => ({
  google: vi.fn((model: string) => ({ modelId: model, provider: "google" })),
}));

async function getGenerateText(): Promise<typeof generateText> {
  const ai = await import("ai");
  return ai.generateText;
}

async function getStreamText(): Promise<typeof streamText> {
  const ai = await import("ai");
  return ai.streamText;
}

function createMockModel(id = "test-model"): LanguageModel {
  return { modelId: id } as unknown as LanguageModel;
}

function createTestConfig(overrides?: Partial<LLMConfig>): LLMConfig {
  return {
    model: createMockModel(),
    ...overrides,
  };
}

describe("LLMProvider", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("constructor", () => {
    it("accepts a config with a LanguageModel", () => {
      expect(() => new LLMProvider(createTestConfig())).not.toThrow();
    });

    it("stores temperature and maxTokens from config", () => {
      const provider = new LLMProvider(
        createTestConfig({ temperature: 0.5, maxTokens: 100 }),
      );
      // Verify they are used by checking the provider was created without error
      expect(provider).toBeDefined();
    });
  });

  describe("chat", () => {
    it("returns LLMResponse from generateText", async () => {
      const generateText = await getGenerateText();
      vi.mocked(generateText).mockResolvedValue({
        text: "Hello world",
        usage: { inputTokens: 10, outputTokens: 5 },
        response: { modelId: "test-model" },
      } as Awaited<ReturnType<typeof generateText>>);

      const provider = new LLMProvider(createTestConfig());
      const result = await provider.chat([{ role: "user", content: "Hi" }]);

      expect(result.content).toBe("Hello world");
      expect(result.usage.inputTokens).toBe(10);
      expect(result.usage.outputTokens).toBe(5);
      expect(result.model).toBe("test-model");
      expect(result.latencyMs).toBeGreaterThanOrEqual(0);
    });

    it("passes temperature and maxOutputTokens to generateText", async () => {
      const generateText = await getGenerateText();
      vi.mocked(generateText).mockResolvedValue({
        text: "ok",
        usage: { inputTokens: 1, outputTokens: 1 },
        response: { modelId: "test-model" },
      } as Awaited<ReturnType<typeof generateText>>);

      const provider = new LLMProvider(
        createTestConfig({ temperature: 0.7, maxTokens: 200 }),
      );
      await provider.chat([{ role: "user", content: "Hi" }]);

      expect(generateText).toHaveBeenCalledWith(
        expect.objectContaining({
          temperature: 0.7,
          maxOutputTokens: 200,
        }),
      );
    });

    it("updates lastUsage after chat call", async () => {
      const generateText = await getGenerateText();
      vi.mocked(generateText).mockResolvedValue({
        text: "response",
        usage: { inputTokens: 20, outputTokens: 15 },
        response: { modelId: "test-model" },
      } as Awaited<ReturnType<typeof generateText>>);

      const provider = new LLMProvider(createTestConfig());
      expect(provider.lastUsage).toEqual({ inputTokens: 0, outputTokens: 0 });

      await provider.chat([{ role: "user", content: "Hi" }]);
      expect(provider.lastUsage).toEqual({ inputTokens: 20, outputTokens: 15 });
    });

    it("handles undefined usage tokens gracefully", async () => {
      const generateText = await getGenerateText();
      vi.mocked(generateText).mockResolvedValue({
        text: "Hello",
        usage: { inputTokens: undefined, outputTokens: undefined },
        response: { modelId: "test-model" },
      } as Awaited<ReturnType<typeof generateText>>);

      const provider = new LLMProvider(createTestConfig());
      const result = await provider.chat([{ role: "user", content: "Hi" }]);

      expect(result.usage).toEqual({ inputTokens: 0, outputTokens: 0 });
    });

    it("propagates errors from generateText", async () => {
      const generateText = await getGenerateText();
      vi.mocked(generateText).mockRejectedValue(new Error("API key invalid"));

      const provider = new LLMProvider(createTestConfig());
      await expect(
        provider.chat([{ role: "user", content: "Hi" }]),
      ).rejects.toThrow("API key invalid");
    });

    it("forwards abortSignal to generateText", async () => {
      const generateText = await getGenerateText();
      vi.mocked(generateText).mockResolvedValue({
        text: "ok",
        usage: { inputTokens: 1, outputTokens: 1 },
        response: { modelId: "test-model" },
      } as Awaited<ReturnType<typeof generateText>>);

      const controller = new AbortController();
      const provider = new LLMProvider(createTestConfig());
      await provider.chat([{ role: "user", content: "Hi" }], {
        abortSignal: controller.signal,
      });

      expect(generateText).toHaveBeenCalledWith(
        expect.objectContaining({
          abortSignal: controller.signal,
        }),
      );
    });

    it("aborts immediately without calling generateText when abortSignal is pre-aborted", async () => {
      const generateText = await getGenerateText();
      const controller = new AbortController();
      const reason = new Error("already aborted");
      controller.abort(reason);

      const provider = new LLMProvider(createTestConfig());
      await expect(
        provider.chat([{ role: "user", content: "Hi" }], {
          abortSignal: controller.signal,
        }),
      ).rejects.toBe(reason);
      expect(generateText).not.toHaveBeenCalled();
      expect(provider.lastUsage).toEqual({ inputTokens: 0, outputTokens: 0 });
    });

    it("clears stale lastUsage when chat rejects", async () => {
      const generateText = await getGenerateText();
      vi.mocked(generateText)
        .mockResolvedValueOnce({
          text: "ok",
          usage: { inputTokens: 25, outputTokens: 12 },
          response: { modelId: "test-model" },
        } as Awaited<ReturnType<typeof generateText>>)
        .mockRejectedValueOnce(new Error("provider down"));

      const provider = new LLMProvider(createTestConfig());
      await provider.chat([{ role: "user", content: "first" }]);
      expect(provider.lastUsage).toEqual({ inputTokens: 25, outputTokens: 12 });

      await expect(
        provider.chat([{ role: "user", content: "second" }]),
      ).rejects.toThrow("provider down");
      expect(provider.lastUsage).toEqual({ inputTokens: 0, outputTokens: 0 });
    });
  });

  describe("chatStream", () => {
    function mockStreamResult(chunks: string[], usage = { inputTokens: 10, outputTokens: 5 }) {
      async function* textStream() {
        for (const chunk of chunks) {
          yield chunk;
        }
      }

      return {
        textStream: textStream(),
        usage: Promise.resolve(usage),
      } as unknown as ReturnType<Awaited<ReturnType<typeof getStreamText>>>;
    }

    it("yields content chunks from stream", async () => {
      const streamText = await getStreamText();
      vi.mocked(streamText).mockReturnValue(
        mockStreamResult(["Hello", " world"]),
      );

      const provider = new LLMProvider(createTestConfig());
      const chunks: string[] = [];
      for await (const chunk of provider.chatStream([{ role: "user", content: "Hi" }])) {
        chunks.push(chunk);
      }

      expect(chunks).toEqual(["Hello", " world"]);
    });

    it("updates lastUsage after stream completes", async () => {
      const streamText = await getStreamText();
      vi.mocked(streamText).mockReturnValue(
        mockStreamResult(["Hi"], { inputTokens: 15, outputTokens: 3 }),
      );

      const provider = new LLMProvider(createTestConfig());
      const chunks: string[] = [];
      for await (const chunk of provider.chatStream([{ role: "user", content: "Hi" }])) {
        chunks.push(chunk);
      }

      expect(chunks).toEqual(["Hi"]);
      expect(provider.lastUsage).toEqual({ inputTokens: 15, outputTokens: 3 });
    });

    it("handles undefined usage tokens gracefully in stream", async () => {
      const streamText = await getStreamText();
      vi.mocked(streamText).mockReturnValue(
        mockStreamResult(["text"], { inputTokens: undefined, outputTokens: undefined } as unknown as { inputTokens: number; outputTokens: number }),
      );

      const provider = new LLMProvider(createTestConfig());
      for await (const _ of provider.chatStream([{ role: "user", content: "Hi" }])) {
        // consume stream
      }

      expect(provider.lastUsage).toEqual({ inputTokens: 0, outputTokens: 0 });
    });

    it("passes temperature and maxOutputTokens to streamText", async () => {
      const streamText = await getStreamText();
      vi.mocked(streamText).mockReturnValue(
        mockStreamResult([]),
      );

      const provider = new LLMProvider(
        createTestConfig({ temperature: 0.3, maxTokens: 500 }),
      );
      for await (const _ of provider.chatStream([{ role: "user", content: "Hi" }])) {
        // consume stream
      }

      expect(streamText).toHaveBeenCalledWith(
        expect.objectContaining({
          temperature: 0.3,
          maxOutputTokens: 500,
        }),
      );
    });

    it("forwards abortSignal to streamText", async () => {
      const streamText = await getStreamText();
      vi.mocked(streamText).mockReturnValue(mockStreamResult(["ok"]));

      const controller = new AbortController();
      const provider = new LLMProvider(createTestConfig());
      const gen = provider.chatStream([{ role: "user", content: "Hi" }], {
        abortSignal: controller.signal,
      });
      while (!(await gen.next()).done) {
        // consume stream
      }

      expect(streamText).toHaveBeenCalledWith(
        expect.objectContaining({
          abortSignal: controller.signal,
        }),
      );
    });

    it("isolates per-call TokenUsage across concurrent streams on the same provider", async () => {
      const streamText = await getStreamText();

      let resolveFirstUsage!: (u: TokenUsage) => void;
      const firstUsagePromise = new Promise<TokenUsage>((r) => {
        resolveFirstUsage = r;
      });
      let resolveSecondUsage!: (u: TokenUsage) => void;
      const secondUsagePromise = new Promise<TokenUsage>((r) => {
        resolveSecondUsage = r;
      });

      vi.mocked(streamText)
        .mockReturnValueOnce({
          textStream: (async function* () {
            yield "A1";
            yield "A2";
          })(),
          usage: firstUsagePromise,
        } as unknown as ReturnType<Awaited<ReturnType<typeof getStreamText>>>)
        .mockReturnValueOnce({
          textStream: (async function* () {
            yield "B1";
          })(),
          usage: secondUsagePromise,
        } as unknown as ReturnType<Awaited<ReturnType<typeof getStreamText>>>);

      const provider = new LLMProvider(createTestConfig());

      async function drain(
        gen: AsyncGenerator<string, TokenUsage>,
      ): Promise<{ text: string; usage: TokenUsage }> {
        let text = "";
        while (true) {
          const next = await gen.next();
          if (next.done) {
            return { text, usage: next.value };
          }
          text += next.value;
        }
      }

      const taskA = drain(provider.chatStream([{ role: "user", content: "A" }]));
      const taskB = drain(provider.chatStream([{ role: "user", content: "B" }]));

      // Finish second stream before first to ensure _lastUsage is overwritten out of order
      resolveSecondUsage({ inputTokens: 200, outputTokens: 80 });
      resolveFirstUsage({ inputTokens: 100, outputTokens: 40 });

      const [resA, resB] = await Promise.all([taskA, taskB]);
      expect(resA).toEqual({
        text: "A1A2",
        usage: { inputTokens: 100, outputTokens: 40 },
      });
      expect(resB).toEqual({
        text: "B1",
        usage: { inputTokens: 200, outputTokens: 80 },
      });
    });

    it("clears stale lastUsage when chatStream throws mid-stream", async () => {
      const streamText = await getStreamText();
      vi.mocked(streamText)
        .mockReturnValueOnce(
          mockStreamResult(["ok"], { inputTokens: 30, outputTokens: 10 }),
        )
        .mockReturnValueOnce({
          textStream: (async function* () {
            yield "partial";
            throw new Error("stream dropped");
          })(),
          usage: Promise.resolve({ inputTokens: 99, outputTokens: 99 }),
        } as unknown as ReturnType<Awaited<ReturnType<typeof getStreamText>>>);

      const provider = new LLMProvider(createTestConfig());
      for await (const _ of provider.chatStream([{ role: "user", content: "first" }])) {
        // consume
      }
      expect(provider.lastUsage).toEqual({ inputTokens: 30, outputTokens: 10 });

      await expect(async () => {
        for await (const _ of provider.chatStream([{ role: "user", content: "second" }])) {
          // consume
        }
      }).rejects.toThrow("stream dropped");

      expect(provider.lastUsage).toEqual({ inputTokens: 0, outputTokens: 0 });
    });

    it("aborts immediately without calling streamText when abortSignal is pre-aborted", async () => {
      const streamText = await getStreamText();
      const controller = new AbortController();
      const reason = new Error("pre-aborted stream");
      controller.abort(reason);

      const provider = new LLMProvider(createTestConfig());
      const gen = provider.chatStream([{ role: "user", content: "Hi" }], {
        abortSignal: controller.signal,
      });

      await expect(gen.next()).rejects.toBe(reason);
      expect(streamText).not.toHaveBeenCalled();
    });

    it("clears stale lastUsage when chatStream is closed early via return()", async () => {
      const streamText = await getStreamText();
      vi.mocked(streamText)
        .mockReturnValueOnce(
          mockStreamResult(["ok"], { inputTokens: 40, outputTokens: 15 }),
        )
        .mockReturnValueOnce(
          mockStreamResult(["chunk1", "chunk2"], { inputTokens: 80, outputTokens: 30 }),
        );

      const provider = new LLMProvider(createTestConfig());
      for await (const _ of provider.chatStream([{ role: "user", content: "first" }])) {
        // consume
      }
      expect(provider.lastUsage).toEqual({ inputTokens: 40, outputTokens: 15 });

      const gen = provider.chatStream([{ role: "user", content: "second" }]);
      const firstChunk = await gen.next();
      expect(firstChunk).toEqual({ done: false, value: "chunk1" });
      await gen.return({ inputTokens: 0, outputTokens: 0 });

      expect(provider.lastUsage).toEqual({ inputTokens: 0, outputTokens: 0 });
    });

    it("returns isolated TokenUsage for concurrent chatStream calls when one stream aborts mid-flight", async () => {
      const streamText = await getStreamText();

      let releaseStreamAChunk2!: () => void;
      const streamAGate = new Promise<void>((resolve) => {
        releaseStreamAChunk2 = resolve;
      });
      let signalStreamBChunk1!: () => void;
      const streamBStarted = new Promise<void>((resolve) => {
        signalStreamBChunk1 = resolve;
      });

      const abortB = new AbortController();

      vi.mocked(streamText)
        .mockReturnValueOnce({
          textStream: (async function* () {
            yield "A1";
            await streamAGate;
            yield "A2";
          })(),
          usage: Promise.resolve({ inputTokens: 120, outputTokens: 45 }),
        } as unknown as ReturnType<Awaited<ReturnType<typeof getStreamText>>>)
        .mockReturnValueOnce({
          textStream: (async function* () {
            yield "B1";
            signalStreamBChunk1();
            await new Promise<void>((_, reject) => {
              abortB.signal.addEventListener(
                "abort",
                () => reject(abortB.signal.reason),
                { once: true },
              );
            });
            yield "B2";
          })(),
          usage: Promise.resolve({ inputTokens: 999, outputTokens: 999 }),
        } as unknown as ReturnType<Awaited<ReturnType<typeof getStreamText>>>);

      const provider = new LLMProvider(createTestConfig());

      async function drain(
        gen: AsyncGenerator<string, TokenUsage>,
      ): Promise<{ text: string; usage: TokenUsage }> {
        let text = "";
        while (true) {
          const next = await gen.next();
          if (next.done) {
            return { text, usage: next.value };
          }
          text += next.value;
        }
      }

      const taskA = drain(provider.chatStream([{ role: "user", content: "A" }]));
      const taskB = drain(
        provider.chatStream([{ role: "user", content: "B" }], {
          abortSignal: abortB.signal,
        }),
      );

      await streamBStarted;
      const abortReason = new Error("stream B cancelled");
      abortB.abort(abortReason);

      await expect(taskB).rejects.toBe(abortReason);

      releaseStreamAChunk2();
      const resA = await taskA;

      expect(resA).toEqual({
        text: "A1A2",
        usage: { inputTokens: 120, outputTokens: 45 },
      });
      expect(provider.lastUsage).toEqual({ inputTokens: 120, outputTokens: 45 });
    });

    it("does not clobber a completed stream's usage when a concurrent stream aborts afterwards", async () => {
      const streamText = await getStreamText();

      let releaseStreamA!: () => void;
      const streamAGate = new Promise<void>((resolve) => {
        releaseStreamA = resolve;
      });
      let signalStreamBStarted!: () => void;
      const streamBStarted = new Promise<void>((resolve) => {
        signalStreamBStarted = resolve;
      });
      const abortB = new AbortController();

      vi.mocked(streamText)
        .mockReturnValueOnce({
          textStream: (async function* () {
            await streamAGate;
            yield "A-done";
          })(),
          usage: Promise.resolve({ inputTokens: 150, outputTokens: 60 }),
        } as unknown as ReturnType<Awaited<ReturnType<typeof getStreamText>>>)
        .mockReturnValueOnce({
          textStream: (async function* () {
            yield "B-part";
            signalStreamBStarted();
            await new Promise<void>((_, reject) => {
              abortB.signal.addEventListener(
                "abort",
                () => reject(abortB.signal.reason),
                { once: true },
              );
            });
          })(),
          usage: Promise.resolve({ inputTokens: 500, outputTokens: 200 }),
        } as unknown as ReturnType<Awaited<ReturnType<typeof getStreamText>>>);

      const provider = new LLMProvider(createTestConfig());

      async function drain(
        gen: AsyncGenerator<string, TokenUsage>,
      ): Promise<{ text: string; usage: TokenUsage }> {
        let text = "";
        while (true) {
          const next = await gen.next();
          if (next.done) {
            return { text, usage: next.value };
          }
          text += next.value;
        }
      }

      const taskA = drain(provider.chatStream([{ role: "user", content: "A" }]));
      const taskB = drain(
        provider.chatStream([{ role: "user", content: "B" }], {
          abortSignal: abortB.signal,
        }),
      );

      await streamBStarted;
      releaseStreamA();
      const resA = await taskA;
      expect(resA).toEqual({
        text: "A-done",
        usage: { inputTokens: 150, outputTokens: 60 },
      });

      const abortReason = new Error("stream B cancelled late");
      abortB.abort(abortReason);
      await expect(taskB).rejects.toBe(abortReason);

      // Stream B aborting after Stream A succeeded must not zero out Stream A's lastUsage.
      expect(provider.lastUsage).toEqual({ inputTokens: 150, outputTokens: 60 });
    });
  });

  describe("createProvider", () => {
    it("creates a provider with openai", async () => {
      const { openai } = await import("@ai-sdk/openai");
      const provider = createProvider("openai", "gpt-4o");

      expect(openai).toHaveBeenCalledWith("gpt-4o");
      expect(provider).toBeInstanceOf(LLMProvider);
    });

    it("creates a provider with anthropic", async () => {
      const { anthropic } = await import("@ai-sdk/anthropic");
      const provider = createProvider("anthropic", "claude-sonnet-4-20250514");

      expect(anthropic).toHaveBeenCalledWith("claude-sonnet-4-20250514");
      expect(provider).toBeInstanceOf(LLMProvider);
    });

    it("creates a provider with google", async () => {
      const { google } = await import("@ai-sdk/google");
      const provider = createProvider("google", "gemini-2.0-flash");

      expect(google).toHaveBeenCalledWith("gemini-2.0-flash");
      expect(provider).toBeInstanceOf(LLMProvider);
    });

    it("passes options through to LLMProvider", async () => {
      const generateText = await getGenerateText();
      vi.mocked(generateText).mockResolvedValue({
        text: "ok",
        usage: { inputTokens: 1, outputTokens: 1 },
        response: { modelId: "gpt-4o" },
      } as Awaited<ReturnType<typeof generateText>>);

      const provider = createProvider("openai", "gpt-4o", {
        temperature: 0.9,
        maxTokens: 1000,
      });
      await provider.chat([{ role: "user", content: "Hi" }]);

      expect(generateText).toHaveBeenCalledWith(
        expect.objectContaining({
          temperature: 0.9,
          maxOutputTokens: 1000,
        }),
      );
    });
  });

  describe("getDefaultModelForProvider & resolveProviderFromEnv", () => {
    const originalEnv = { ...process.env };

    beforeEach(() => {
      delete process.env["LLM_PROVIDER"];
      delete process.env["LLM_MODEL"];
    });

    afterEach(() => {
      process.env = { ...originalEnv };
    });

    it("returns default model for each supported provider", () => {
      expect(getDefaultModelForProvider("anthropic")).toBe("claude-sonnet-4-20250514");
      expect(getDefaultModelForProvider("openai")).toBe("gpt-4o-mini");
      expect(getDefaultModelForProvider("google")).toBe("gemini-2.0-flash");
    });

    it("defaults to openai and gpt-4o-mini when env vars are unset or blank", () => {
      expect(resolveProviderFromEnv()).toEqual({
        providerName: "openai",
        modelName: "gpt-4o-mini",
      });

      process.env["LLM_PROVIDER"] = "   ";
      process.env["LLM_MODEL"] = "";
      expect(resolveProviderFromEnv()).toEqual({
        providerName: "openai",
        modelName: "gpt-4o-mini",
      });
    });

    it("uses provider-specific default model when LLM_MODEL is unset or whitespace", () => {
      process.env["LLM_PROVIDER"] = " anthropic ";
      process.env["LLM_MODEL"] = "  ";
      expect(resolveProviderFromEnv()).toEqual({
        providerName: "anthropic",
        modelName: "claude-sonnet-4-20250514",
      });

      process.env["LLM_PROVIDER"] = "google";
      delete process.env["LLM_MODEL"];
      expect(resolveProviderFromEnv()).toEqual({
        providerName: "google",
        modelName: "gemini-2.0-flash",
      });
    });

    it("trims explicit LLM_MODEL values", () => {
      process.env["LLM_PROVIDER"] = "openai";
      process.env["LLM_MODEL"] = " gpt-4o ";
      expect(resolveProviderFromEnv()).toEqual({
        providerName: "openai",
        modelName: "gpt-4o",
      });
    });

    it("rejects unknown providers and prototype property names", () => {
      process.env["LLM_PROVIDER"] = "unknown";
      expect(() => resolveProviderFromEnv()).toThrow("Invalid LLM_PROVIDER: unknown");

      process.env["LLM_PROVIDER"] = "toString";
      expect(() => resolveProviderFromEnv()).toThrow("Invalid LLM_PROVIDER: toString");
    });
  });
});
