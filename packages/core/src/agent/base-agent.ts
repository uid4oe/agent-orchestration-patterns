import type { ChatMessage } from "../llm/types.js";
import type {
  StreamEmitter,
  StreamEventMeta,
  TokenUsage,
} from "../stream/types.js";
import {
  isErrorEmitted,
  markErrorEmitted,
  throwIfAborted,
} from "../stream/types.js";
import type { AgentConfig, AgentResult } from "./types.js";

export abstract class BaseAgent {
  protected readonly config: AgentConfig & { systemPrompt: string };

  constructor(config: AgentConfig) {
    this.config = { ...config, systemPrompt: config.systemPrompt ?? "" };
  }

  async run(
    input: string,
    emitter: StreamEmitter,
    meta?: StreamEventMeta,
  ): Promise<AgentResult> {
    const { value, durationMs } = await this.runStep(
      this.config.role,
      emitter,
      async () => {
        const result = await this.execute(input, emitter);
        return { value: result, usage: result.usage };
      },
      meta,
    );
    return { ...value, durationMs };
  }

  protected async runStep<T>(
    role: string,
    emitter: StreamEmitter,
    fn: () => Promise<{ value: T; usage: TokenUsage }>,
    meta?: StreamEventMeta,
  ): Promise<{ value: T; usage: TokenUsage; durationMs: number }> {
    throwIfAborted(emitter.signal);

    const start = Date.now();
    emitter.emit({
      type: "agent_start",
      agent: this.config.name,
      role,
      ...(meta ? { meta } : {}),
    });

    try {
      const { value, usage } = await fn();
      throwIfAborted(emitter.signal);

      const durationMs = Date.now() - start;
      emitter.emit({
        type: "agent_end",
        agent: this.config.name,
        durationMs,
        usage,
        ...(meta ? { meta } : {}),
      });
      return { value, usage, durationMs };
    } catch (err) {
      if (emitter.signal?.aborted) {
        throw err;
      }
      if (!isErrorEmitted(err)) {
        emitter.emit({
          type: "error",
          agent: this.config.name,
          message: err instanceof Error ? err.message : String(err),
        });
        markErrorEmitted(err);
      }
      throw err;
    }
  }

  protected abstract execute(
    input: string,
    emitter: StreamEmitter,
  ): Promise<AgentResult>;

  protected async chatStream(
    messages: ReadonlyArray<ChatMessage>,
    emitter: StreamEmitter,
  ): Promise<{ output: string; usage: TokenUsage }> {
    let output = "";
    const stream = this.config.provider.chatStream(messages, {
      abortSignal: emitter.signal,
    });

    let completed = false;
    try {
      while (true) {
        throwIfAborted(emitter.signal);
        const next = await stream.next();
        throwIfAborted(emitter.signal);
        if (next.done) {
          completed = true;
          // Fall back to lastUsage for test mocks whose generator returns undefined.
          const usage = next.value ?? this.config.provider.lastUsage;
          return { output, usage };
        }
        output += next.value;
        emitter.emit({
          type: "chunk",
          agent: this.config.name,
          content: next.value,
        });
      }
    } finally {
      if (!completed) {
        try {
          await stream.return?.({ inputTokens: 0, outputTokens: 0 });
        } catch {
          // Ignore secondary generator cleanup errors while unwinding.
        }
      }
    }
  }
}
