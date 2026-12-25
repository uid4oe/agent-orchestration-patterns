import type { StreamEvent } from "@agent-patterns/core";

export interface DemoTraceEvent {
  delayMs: number;
  elapsedMs: number;
  event: StreamEvent;
}

export interface DemoTrace {
  id: string;
  pattern: string;
  label: string;
  prompt: string;
  keywords: readonly string[];
  events: readonly DemoTraceEvent[];
}
