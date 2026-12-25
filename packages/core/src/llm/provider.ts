import { generateText, streamText } from "ai";
import { anthropic } from "@ai-sdk/anthropic";
import { openai } from "@ai-sdk/openai";
import { google } from "@ai-sdk/google";
import type { LanguageModel } from "ai";
import type {
  ChatMessage,
  LLMCallOptions,
  LLMConfig,
  LLMResponse,
} from "./types.js";
import type { TokenUsage } from "../stream/types.js";
import { throwIfAborted } from "../stream/types.js";

export type ProviderName = "anthropic" | "openai" | "google";

const PROVIDERS: Record<ProviderName, (model: string) => LanguageModel> = {
  anthropic: (model: string) => anthropic(model),
  openai: (model: string) => openai(model),
  google: (model: string) => google(model),
};

const DEFAULT_MODELS: Record<ProviderName, string> = {
  anthropic: "claude-sonnet-4-20250514",
  openai: "gpt-4o-mini",
  google: "gemini-2.0-flash",
};

export interface ProviderConfig {
  providerName: ProviderName;
  modelName: string;
}

export class LLMProvider {
  private readonly model: LanguageModel;
  private readonly temperature: number | undefined;
  private readonly maxTokens: number | undefined;

  private _lastUsage: TokenUsage = { inputTokens: 0, outputTokens: 0 };
  private inFlightCalls = 0;
  private completionEpoch = 0;

  constructor(config: LLMConfig) {
    this.model = config.model;
    this.temperature = config.temperature;
    this.maxTokens = config.maxTokens;
  }

  get lastUsage(): TokenUsage {
    return { ...this._lastUsage };
  }

  private recordUsage(usage: TokenUsage): void {
    this._lastUsage = {
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
    };
    this.completionEpoch += 1;
  }

  private clearLastUsageIfUncontested(startEpoch: number): void {
    // Only reset shared lastUsage when no concurrent call is active or succeeded after start.
    if (this.inFlightCalls === 0 && this.completionEpoch === startEpoch) {
      this._lastUsage = { inputTokens: 0, outputTokens: 0 };
    }
  }

  async chat(
    messages: ReadonlyArray<ChatMessage>,
    options?: LLMCallOptions,
  ): Promise<LLMResponse> {
    const start = Date.now();
    const startEpoch = this.completionEpoch;
    this.inFlightCalls += 1;
    let completed = false;
    try {
      throwIfAborted(options?.abortSignal);

      const result = await generateText({
        model: this.model,
        messages: messages.map((m) => ({ role: m.role, content: m.content })),
        temperature: this.temperature,
        maxOutputTokens: this.maxTokens,
        abortSignal: options?.abortSignal,
      });

      const latencyMs = Date.now() - start;
      const usage: TokenUsage = {
        inputTokens: result.usage.inputTokens ?? 0,
        outputTokens: result.usage.outputTokens ?? 0,
      };
      this.recordUsage(usage);
      completed = true;

      return {
        content: result.text,
        usage,
        model: result.response.modelId,
        latencyMs,
      };
    } finally {
      this.inFlightCalls -= 1;
      if (!completed) {
        this.clearLastUsageIfUncontested(startEpoch);
      }
    }
  }

  async *chatStream(
    messages: ReadonlyArray<ChatMessage>,
    options?: LLMCallOptions,
  ): AsyncGenerator<string, TokenUsage> {
    const startEpoch = this.completionEpoch;
    this.inFlightCalls += 1;
    let completed = false;
    try {
      throwIfAborted(options?.abortSignal);

      const result = streamText({
        model: this.model,
        messages: messages.map((m) => ({ role: m.role, content: m.content })),
        temperature: this.temperature,
        maxOutputTokens: this.maxTokens,
        abortSignal: options?.abortSignal,
      });

      for await (const chunk of result.textStream) {
        throwIfAborted(options?.abortSignal);
        yield chunk;
      }

      throwIfAborted(options?.abortSignal);
      const finalUsage = await result.usage;
      throwIfAborted(options?.abortSignal);

      const usage: TokenUsage = {
        inputTokens: finalUsage.inputTokens ?? 0,
        outputTokens: finalUsage.outputTokens ?? 0,
      };
      this.recordUsage(usage);
      completed = true;
      return usage;
    } finally {
      this.inFlightCalls -= 1;
      if (!completed) {
        this.clearLastUsageIfUncontested(startEpoch);
      }
    }
  }
}

function isProviderName(value: string): value is ProviderName {
  return Object.hasOwn(PROVIDERS, value);
}

export function getDefaultModelForProvider(provider: ProviderName): string {
  return DEFAULT_MODELS[provider];
}

export function resolveProviderFromEnv(): ProviderConfig {
  const rawProvider = process.env["LLM_PROVIDER"]?.trim();
  const providerName = rawProvider && rawProvider.length > 0 ? rawProvider : "openai";
  if (!isProviderName(providerName)) {
    throw new Error(
      `Invalid LLM_PROVIDER: ${providerName}. Must be one of: ${Object.keys(PROVIDERS).join(", ")}`,
    );
  }

  const rawModel = process.env["LLM_MODEL"]?.trim();
  const modelName =
    rawModel && rawModel.length > 0
      ? rawModel
      : getDefaultModelForProvider(providerName);

  return {
    providerName,
    modelName,
  };
}

export function createProvider(
  provider: ProviderName,
  model: string,
  options?: { temperature?: number; maxTokens?: number },
): LLMProvider {
  const languageModel = PROVIDERS[provider](model);
  return new LLMProvider({
    model: languageModel,
    temperature: options?.temperature,
    maxTokens: options?.maxTokens,
  });
}
