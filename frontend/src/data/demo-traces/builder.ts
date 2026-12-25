import type {
  StreamEvent,
  StreamEventMeta,
  TokenUsage,
} from "@agent-patterns/core";
import type { DemoTrace, DemoTraceEvent } from "./types.ts";

export interface AgentStepSpec {
  agent: string;
  role: string;
  text: string;
  durationMs: number;
  usage: TokenUsage;
  meta?: StreamEventMeta;
}

export interface HandoffStepSpec {
  from: string;
  to: string;
  reason: string;
  meta?: StreamEventMeta;
  delayMs?: number;
  elapsedGapMs?: number;
}

function splitIntoChunks(text: string, targetSize = 36): string[] {
  if (text.length <= targetSize) {
    return [text];
  }

  const chunks: string[] = [];
  let cursor = 0;

  while (cursor < text.length) {
    const remaining = text.length - cursor;
    if (remaining <= targetSize + 16) {
      chunks.push(text.slice(cursor));
      break;
    }

    const sliceEnd = cursor + targetSize;
    const windowText = text.slice(cursor, Math.min(text.length, sliceEnd + 20));
    let breakAt = windowText.lastIndexOf(" ", targetSize + 8);
    if (breakAt < Math.floor(targetSize * 0.45)) {
      const newlineIdx = windowText.indexOf("\n", Math.floor(targetSize * 0.4));
      breakAt = newlineIdx > 0 ? newlineIdx + 1 : targetSize;
    } else {
      breakAt += 1;
    }

    chunks.push(text.slice(cursor, cursor + breakAt));
    cursor += breakAt;
  }

  return chunks;
}

export class DemoTraceBuilder {
  private readonly events: DemoTraceEvent[] = [];
  private readonly totalUsage: TokenUsage = { inputTokens: 0, outputTokens: 0 };
  private elapsedMs = 0;

  private push(delayMs: number, elapsedMs: number, event: StreamEvent): void {
    this.events.push({
      delayMs: Math.max(0, Math.round(delayMs)),
      elapsedMs: Math.max(0, Math.round(elapsedMs)),
      event,
    });
  }

  addAgent(spec: AgentStepSpec): this {
    const startMs = this.elapsedMs;
    const chunks = splitIntoChunks(spec.text, 36);
    const baseDelay = 90;

    this.push(
      this.events.length === 0 ? 220 : 320,
      startMs,
      spec.meta
        ? {
            type: "agent_start",
            agent: spec.agent,
            role: spec.role,
            meta: spec.meta,
          }
        : { type: "agent_start", agent: spec.agent, role: spec.role },
    );

    const stepElapsedPerChunk =
      chunks.length > 0 ? spec.durationMs / (chunks.length + 1) : spec.durationMs;

    for (let i = 0; i < chunks.length; i += 1) {
      const chunkText = chunks[i];
      if (chunkText === undefined) continue;
      const chunkElapsed = startMs + stepElapsedPerChunk * (i + 1);
      const jitter = (i % 3) * 14;
      const delayMs = Math.min(135, Math.max(70, baseDelay + jitter));
      this.push(delayMs, chunkElapsed, {
        type: "chunk",
        agent: spec.agent,
        content: chunkText,
      });
    }

    const endMs = startMs + spec.durationMs;
    this.push(
      180,
      endMs,
      spec.meta
        ? {
            type: "agent_end",
            agent: spec.agent,
            durationMs: spec.durationMs,
            usage: { ...spec.usage },
            meta: spec.meta,
          }
        : {
            type: "agent_end",
            agent: spec.agent,
            durationMs: spec.durationMs,
            usage: { ...spec.usage },
          },
    );

    this.totalUsage.inputTokens += spec.usage.inputTokens;
    this.totalUsage.outputTokens += spec.usage.outputTokens;
    this.elapsedMs = endMs;
    return this;
  }

  addHandoff(spec: HandoffStepSpec): this {
    const gap = spec.elapsedGapMs ?? 45;
    this.elapsedMs += gap;
    this.push(
      spec.delayMs ?? 520,
      this.elapsedMs,
      spec.meta
        ? {
            type: "handoff",
            from: spec.from,
            to: spec.to,
            reason: spec.reason,
            meta: spec.meta,
          }
        : {
            type: "handoff",
            from: spec.from,
            to: spec.to,
            reason: spec.reason,
          },
    );
    return this;
  }

  addParallelAgents(steps: readonly AgentStepSpec[]): this {
    if (steps.length === 0) return this;
    const baseElapsed = this.elapsedMs;

    // Emit all agent_start events before any chunks or agent_end events
    for (let idx = 0; idx < steps.length; idx += 1) {
      const step = steps[idx];
      if (!step) continue;
      this.push(
        idx === 0 ? 220 : 110,
        baseElapsed + idx * 12,
        step.meta
          ? {
              type: "agent_start",
              agent: step.agent,
              role: step.role,
              meta: step.meta,
            }
          : { type: "agent_start", agent: step.agent, role: step.role },
      );
    }

    // Collect every chunk and agent_end with true simulated elapsed timestamp
    interface ScheduledItem {
      elapsedMs: number;
      order: number;
      event: StreamEvent;
    }

    const scheduled: ScheduledItem[] = [];
    let maxEndElapsed = baseElapsed;

    for (let sIdx = 0; sIdx < steps.length; sIdx += 1) {
      const step = steps[sIdx];
      if (!step) continue;
      const startAt = baseElapsed + sIdx * 12;
      const chunks = splitIntoChunks(step.text, 36);
      const stepPerChunk =
        chunks.length > 0 ? step.durationMs / (chunks.length + 1) : step.durationMs;

      for (let cIdx = 0; cIdx < chunks.length; cIdx += 1) {
        const chunkText = chunks[cIdx];
        if (chunkText === undefined) continue;
        scheduled.push({
          elapsedMs: startAt + stepPerChunk * (cIdx + 1),
          order: sIdx,
          event: {
            type: "chunk",
            agent: step.agent,
            content: chunkText,
          },
        });
      }

      const endAt = startAt + step.durationMs;
      if (endAt > maxEndElapsed) {
        maxEndElapsed = endAt;
      }

      scheduled.push({
        elapsedMs: endAt,
        order: sIdx + 100,
        event: step.meta
          ? {
              type: "agent_end",
              agent: step.agent,
              durationMs: step.durationMs,
              usage: { ...step.usage },
              meta: step.meta,
            }
          : {
              type: "agent_end",
              agent: step.agent,
              durationMs: step.durationMs,
              usage: { ...step.usage },
            },
      });

      this.totalUsage.inputTokens += step.usage.inputTokens;
      this.totalUsage.outputTokens += step.usage.outputTokens;
    }

    scheduled.sort((a, b) =>
      a.elapsedMs !== b.elapsedMs ? a.elapsedMs - b.elapsedMs : a.order - b.order,
    );

    for (let i = 0; i < scheduled.length; i += 1) {
      const item = scheduled[i];
      if (!item) continue;
      const delayMs =
        item.event.type === "agent_end" ? 140 : 78 + (i % 3) * 16;
      this.push(delayMs, item.elapsedMs, item.event);
    }

    this.elapsedMs = maxEndElapsed;
    return this;
  }

  build(meta: {
    id: string;
    pattern: string;
    label: string;
    prompt: string;
    keywords: readonly string[];
  }): DemoTrace {
    this.push(220, this.elapsedMs + 30, {
      type: "done",
      totalUsage: { ...this.totalUsage },
    });

    return {
      ...meta,
      events: [...this.events],
    };
  }
}
