export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
}

export interface StreamEventMeta {
  round?: number;
  iteration?: number;
  attempt?: number;
  parallelGroup?: string;
}

export type StreamEvent =
  | { type: "agent_start"; agent: string; role: string; meta?: StreamEventMeta }
  | { type: "chunk"; agent: string; content: string }
  | { type: "handoff"; from: string; to: string; reason: string; meta?: StreamEventMeta }
  | { type: "agent_end"; agent: string; durationMs: number; usage: TokenUsage; meta?: StreamEventMeta }
  | { type: "error"; agent: string; message: string }
  | { type: "done"; totalUsage: TokenUsage };

export interface StreamEmitter {
  readonly signal?: AbortSignal;
  emit(event: StreamEvent): void;
}

export function addUsage(total: TokenUsage, delta: TokenUsage): void {
  total.inputTokens += delta.inputTokens;
  total.outputTokens += delta.outputTokens;
}

export function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw signal.reason ?? new Error("Aborted");
  }
}

export class OutputParseError extends Error {
  readonly usage: TokenUsage;

  constructor(message: string, usage: TokenUsage) {
    super(message);
    this.name = "OutputParseError";
    this.usage = {
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
    };
  }
}

const emittedErrors = new WeakSet<object>();

export function markErrorEmitted(err: unknown): void {
  if (typeof err === "object" && err !== null) {
    emittedErrors.add(err);
  }
}

export function isErrorEmitted(err: unknown): boolean {
  return typeof err === "object" && err !== null && emittedErrors.has(err);
}
