import type {
  RecordedStreamEvent,
  TokenUsage,
  TraceNode,
} from "../types.ts";
import { formatDurationCompact } from "./format.ts";
import { stripMarkdownToPlainText } from "./markdown-plain.ts";
import {
  computeParallelismMetrics,
  type ParallelismInterval,
} from "./trace-analytics.ts";

export interface InspectorSummary {
  stepCount: number;
  wallClockMs: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  hasParallelism: boolean;
  parallelismFactor: number;
}

export function computeInspectorSummary(
  traceNodes: readonly TraceNode[],
  totalUsage: TokenUsage | null,
  runDurationMs: number | null,
  lastEvent: RecordedStreamEvent | undefined,
): InspectorSummary {
  const lastElapsedMs = lastEvent?.elapsedMs ?? 0;
  let maxEnd = Math.max(runDurationMs ?? 0, lastElapsedMs);
  let cumulativeAgentMs = 0;
  let sumInput = 0;
  let sumOutput = 0;
  const intervals: ParallelismInterval[] = [];

  for (const node of traceNodes) {
    const durationMs =
      node.durationMs !== undefined
        ? Math.max(0, node.durationMs)
        : node.endOffsetMs !== undefined
          ? Math.max(0, node.endOffsetMs - node.startOffsetMs)
          : Math.max(0, lastElapsedMs - node.startOffsetMs);
    const endOffsetMs =
      node.endOffsetMs !== undefined
        ? node.endOffsetMs
        : node.startOffsetMs + durationMs;

    if (endOffsetMs > maxEnd) maxEnd = endOffsetMs;
    cumulativeAgentMs += durationMs;
    sumInput += node.usage?.inputTokens ?? 0;
    sumOutput += node.usage?.outputTokens ?? 0;
    intervals.push({
      startOffsetMs: node.startOffsetMs,
      endOffsetMs,
      ...(node.meta ? { meta: node.meta } : {}),
    });
  }

  const wallClockMs = Math.max(0, Math.round(maxEnd));
  const { hasParallelism, parallelismFactor } = computeParallelismMetrics(
    intervals,
    cumulativeAgentMs,
    wallClockMs,
  );
  const doneUsage =
    lastEvent?.event.type === "done" ? lastEvent.event.totalUsage : null;
  const effectiveUsage = totalUsage ?? doneUsage;
  const inputTokens = effectiveUsage ? effectiveUsage.inputTokens : sumInput;
  const outputTokens = effectiveUsage ? effectiveUsage.outputTokens : sumOutput;

  return {
    stepCount: traceNodes.length,
    wallClockMs,
    inputTokens,
    outputTokens,
    totalTokens: inputTokens + outputTokens,
    hasParallelism,
    parallelismFactor,
  };
}

export interface DisplayEventRow {
  key: string;
  elapsedMs: number;
  type: RecordedStreamEvent["event"]["type"];
  badgeLabel: string;
  summary: string;
  agents: readonly string[];
  searchText: string;
}

export function summarizeEventPayload(entry: RecordedStreamEvent): string {
  const { event } = entry;
  switch (event.type) {
    case "agent_start":
      return `agent="${event.agent}" role="${event.role}"${
        event.meta?.parallelGroup ? ` group="${event.meta.parallelGroup}"` : ""
      }`;
    case "chunk": {
      const preview = event.content.replace(/\s+/g, " ").trim();
      const clipped =
        preview.length > 48 ? `${preview.slice(0, 48)}\u2026` : preview;
      return `${event.agent}: "${clipped}"`;
    }
    case "handoff":
      return `${event.from} \u2192 ${event.to} (${event.reason})`;
    case "agent_end":
      return `${event.agent} \u00B7 ${formatDurationCompact(event.durationMs)} \u00B7 ${event.usage.inputTokens} in / ${event.usage.outputTokens} out`;
    case "error":
      return `${event.agent}: ${event.message}`;
    case "done":
      return `total ${event.totalUsage.inputTokens} in / ${event.totalUsage.outputTokens} out`;
  }
}

export function extractEventAgents(
  event: RecordedStreamEvent["event"],
): string[] {
  switch (event.type) {
    case "agent_start":
    case "chunk":
    case "agent_end":
    case "error":
      return event.agent ? [event.agent] : [];
    case "handoff":
      return [event.from, event.to].filter(Boolean);
    case "done":
      return [];
  }
}

export function buildEventSearchText(
  entry: RecordedStreamEvent,
  summary: string,
): string {
  const { event } = entry;
  switch (event.type) {
    case "agent_start":
      return `${event.type} ${event.agent} ${event.role} ${event.meta?.parallelGroup ?? ""} ${summary}`.toLowerCase();
    case "chunk":
      return `${event.type} ${event.agent} ${event.content} ${summary}`.toLowerCase();
    case "handoff":
      return `${event.type} ${event.from} ${event.to} ${event.reason} ${summary}`.toLowerCase();
    case "agent_end":
      return `${event.type} ${event.agent} ${summary}`.toLowerCase();
    case "error":
      return `${event.type} ${event.agent} ${event.message} ${summary}`.toLowerCase();
    case "done":
      return `${event.type} ${summary}`.toLowerCase();
  }
}

export function buildDisplayEventRows(
  events: readonly RecordedStreamEvent[],
  showRawChunks: boolean,
): DisplayEventRow[] {
  const rows: DisplayEventRow[] = [];

  for (let i = 0; i < events.length; i += 1) {
    const current = events[i];
    if (!current) continue;

    if (!showRawChunks && current.event.type === "chunk") {
      const agent = current.event.agent;
      let count = 1;
      let combined = current.event.content;
      let j = i + 1;

      while (j < events.length) {
        const next = events[j];
        if (
          !next ||
          next.event.type !== "chunk" ||
          next.event.agent !== agent
        ) {
          break;
        }
        count += 1;
        combined += next.event.content;
        j += 1;
      }

      const preview =
        stripMarkdownToPlainText(combined) ||
        combined.replace(/\s+/g, " ").trim();
      const clipped =
        preview.length > 52 ? `${preview.slice(0, 52)}\u2026` : preview;
      const badgeLabel = count > 1 ? `chunk \u00D7${count}` : "chunk";
      const summary = `${agent}: "${clipped}"`;

      rows.push({
        key: `ev-${current.index}-grp-${count}`,
        elapsedMs: current.elapsedMs,
        type: "chunk",
        badgeLabel,
        summary,
        agents: agent ? [agent] : [],
        searchText:
          `chunk ${badgeLabel} ${agent} ${preview} ${combined} ${summary}`.toLowerCase(),
      });
      i = j - 1;
      continue;
    }

    const summary = summarizeEventPayload(current);
    rows.push({
      key: `ev-${current.index}`,
      elapsedMs: current.elapsedMs,
      type: current.event.type,
      badgeLabel: current.event.type,
      summary,
      agents: extractEventAgents(current.event),
      searchText: buildEventSearchText(current, summary),
    });
  }

  return rows;
}
