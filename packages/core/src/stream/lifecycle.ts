import type { StreamEmitter, TokenUsage } from "./types.js";
import {
  addUsage,
  isErrorEmitted,
  markErrorEmitted,
  OutputParseError,
  throwIfAborted,
} from "./types.js";

export interface PatternLifecycleOptions {
  getErrorAgent?: () => string;
}

export interface PatternLifecycleResult {
  output: string;
  totalUsage: TokenUsage;
}

export async function runPatternLifecycle(
  emitter: StreamEmitter,
  fn: (totalUsage: TokenUsage) => Promise<string>,
  options?: PatternLifecycleOptions,
): Promise<PatternLifecycleResult> {
  const totalUsage: TokenUsage = { inputTokens: 0, outputTokens: 0 };
  let output = "";

  try {
    throwIfAborted(emitter.signal);
    output = await fn(totalUsage);
  } catch (err) {
    if (err instanceof OutputParseError) {
      addUsage(totalUsage, err.usage);
    }
    if (!emitter.signal?.aborted && !isErrorEmitted(err)) {
      emitter.emit({
        type: "error",
        agent: options?.getErrorAgent?.() ?? "system",
        message: err instanceof Error ? err.message : String(err),
      });
      markErrorEmitted(err);
    }
  } finally {
    if (!emitter.signal?.aborted) {
      emitter.emit({ type: "done", totalUsage });
    }
  }

  return { output, totalUsage };
}
