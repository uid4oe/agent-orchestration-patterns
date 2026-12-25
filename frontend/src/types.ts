import type {
  StreamEvent,
  StreamEventMeta,
  TokenUsage,
} from "@agent-patterns/core";

export type { StreamEvent, StreamEventMeta, TokenUsage };

export interface PatternInfo {
  name: string;
  description: string;
}

export type PlaybackSpeed = 0.5 | 1 | 2 | 4;

export type ShareStatus = "idle" | "copied" | "failed";

export interface ActiveAgentRole {
  agent: string;
  role?: string;
}

export interface RecordedStreamEvent {
  index: number;
  elapsedMs: number;
  delayMs?: number;
  event: StreamEvent;
}

export interface AgentMessage {
  id: string;
  stepIndex: number;
  agent: string;
  role: string;
  content: string;
  isStreaming: boolean;
  isHistorical?: boolean;
  hasError?: boolean;
  errorMessage?: string;
  usage?: TokenUsage;
  durationMs?: number;
  meta?: StreamEventMeta;
}

export interface UserMessage {
  id: string;
  content: string;
  isUser: true;
}

export interface HandoffMessage {
  id: string;
  from: string;
  to: string;
  reason: string;
  meta?: StreamEventMeta;
  isHandoff: true;
}

export type ChatMessage = AgentMessage | UserMessage | HandoffMessage;

export function isUserMessage(msg: ChatMessage): msg is UserMessage {
  return "isUser" in msg && msg.isUser;
}

export function isHandoffMessage(msg: ChatMessage): msg is HandoffMessage {
  return "isHandoff" in msg && msg.isHandoff;
}

export function isAgentMessage(msg: ChatMessage): msg is AgentMessage {
  return "agent" in msg && !("isHandoff" in msg);
}

export interface TraceNode {
  stepIndex: number;
  agent: string;
  role: string;
  status: "running" | "done" | "error";
  startOffsetMs: number;
  endOffsetMs?: number;
  usage?: TokenUsage;
  durationMs?: number;
  meta?: StreamEventMeta;
}

export interface TraceEdge {
  index: number;
  from: string;
  to: string;
  reason: string;
  fromStepIndex?: number;
  toStepIndex?: number;
  meta?: StreamEventMeta;
}
