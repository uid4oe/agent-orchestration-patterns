import type { DemoTrace } from "../data/demo-traces/types.ts";
import { formatPatternLabel } from "../data/pattern-content.ts";
import type {
  RecordedStreamEvent,
  StreamEventMeta,
  TokenUsage,
} from "../types.ts";
import { formatDurationCompact } from "./format.ts";
import {
  computeStepEndOffset,
  SIBLING_ABORT_ERROR_MESSAGE,
} from "./stream-engine.ts";

export function formatStepDisambiguator(
  agent: string,
  role: string,
  meta?: StreamEventMeta,
): string | null {
  if (meta?.round !== undefined) return `R${meta.round}`;
  if (meta?.iteration !== undefined) return `Iter ${meta.iteration}`;
  if (meta?.attempt !== undefined && meta.attempt > 1) {
    return `Try ${meta.attempt}`;
  }
  const normalizedRole = role.toLowerCase();
  if (
    agent.toLowerCase() === "supervisor" &&
    (normalizedRole === "planner" || normalizedRole === "reviewer")
  ) {
    return normalizedRole;
  }
  return null;
}

export interface StepHandoffInfo {
  from: string;
  to: string;
  reason: string;
  meta?: StreamEventMeta;
  elapsedMs: number;
}

export interface TraceStepSummary {
  stepIndex: number;
  agent: string;
  role: string;
  status: "running" | "done" | "error";
  startOffsetMs: number;
  endOffsetMs: number;
  durationMs: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  meta?: StreamEventMeta;
  outputText: string;
  errorMessage?: string;
  incomingHandoff?: StepHandoffInfo;
  events: RecordedStreamEvent[];
  chunkCount: number;
  latencySharePct: number;
}

export interface TraceTelemetrySummary {
  pattern: string;
  label: string;
  prompt: string;
  llmCalls: number;
  uniqueAgents: string[];
  wallClockMs: number;
  cumulativeAgentMs: number;
  parallelismFactor: number;
  timeSavedMs: number;
  hasParallelism: boolean;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  handoffCount: number;
  retryCount: number;
  critiqueLoopCount: number;
  errorCount: number;
  steps: TraceStepSummary[];
  handoffs: StepHandoffInfo[];
  finalOutput: string;
  finalOutputAgent: string | null;
}

export interface TraceComparisonResult {
  left: TraceTelemetrySummary;
  right: TraceTelemetrySummary;
  leftDisplayName: string;
  rightDisplayName: string;
  maxWallClockMs: number;
  maxTotalTokens: number;
  maxLlmCalls: number;
  llmCallsDelta: number;
  wallClockDeltaMs: number;
  totalTokensDelta: number;
  insights: string[];
}

export interface ComparisonPreset {
  id: string;
  label: string;
  leftPattern: string;
  rightPattern: string;
  tagline: string;
}

export const CURATED_COMPARISON_PRESETS: readonly ComparisonPreset[] = [
  {
    id: "pipeline-vs-supervisor",
    label: "Pipeline vs Supervisor",
    leftPattern: "pipeline",
    rightPattern: "supervisor",
    tagline: "Fixed 3-stage chain vs quality-gated review & retries",
  },
  {
    id: "debate-vs-reflection",
    label: "Debate vs Reflection",
    leftPattern: "debate",
    rightPattern: "reflection",
    tagline: "Adversarial multi-round rebuttals vs self-critique early exit",
  },
  {
    id: "router-vs-swarm",
    label: "Router vs Swarm",
    leftPattern: "router",
    rightPattern: "swarm",
    tagline: "Fixed 2-call central dispatch vs emergent peer handoffs",
  },
  {
    id: "map-reduce-vs-pipeline",
    label: "Map-Reduce vs Pipeline",
    leftPattern: "map-reduce",
    rightPattern: "pipeline",
    tagline: "Concurrent parallel fan-out vs strictly serial stages",
  },
];

export interface AnalyzeContext {
  pattern?: string;
  label?: string;
  prompt?: string;
  totalUsage?: TokenUsage | null;
  runDurationMs?: number | null;
}

interface MutableStep {
  stepIndex: number;
  agent: string;
  role: string;
  status: "running" | "done" | "error";
  startOffsetMs: number;
  endOffsetMs?: number;
  durationMs?: number;
  inputTokens: number;
  outputTokens: number;
  meta?: StreamEventMeta;
  outputChunks: string[];
  errorMessage?: string;
  incomingHandoff?: StepHandoffInfo;
  events: RecordedStreamEvent[];
  chunkCount: number;
}

function findLastRunningStep(
  steps: readonly MutableStep[],
  agent: string,
): MutableStep | undefined {
  for (let i = steps.length - 1; i >= 0; i -= 1) {
    const candidate = steps[i];
    if (candidate && candidate.agent === agent && candidate.status === "running") {
      return candidate;
    }
  }
  return undefined;
}

function finalizeRunningStep(
  step: MutableStep,
  status: "done" | "error",
  elapsedMs: number,
  errorMessage?: string,
): void {
  step.status = status;
  step.endOffsetMs = computeStepEndOffset(elapsedMs, step.startOffsetMs, 0);
  step.durationMs = Math.max(0, step.endOffsetMs - step.startOffsetMs);
  if (errorMessage !== undefined) {
    step.errorMessage = errorMessage;
  }
}

function resolveStepTiming(
  step: MutableStep,
  lastElapsedMs: number,
): { durationMs: number; endOffsetMs: number } {
  const durationMs =
    step.durationMs !== undefined
      ? Math.max(0, step.durationMs)
      : step.endOffsetMs !== undefined
        ? Math.max(0, step.endOffsetMs - step.startOffsetMs)
        : Math.max(0, lastElapsedMs - step.startOffsetMs);
  const endOffsetMs =
    step.endOffsetMs !== undefined
      ? step.endOffsetMs
      : step.startOffsetMs + durationMs;
  return { durationMs, endOffsetMs };
}

export interface ParallelismInterval {
  startOffsetMs: number;
  endOffsetMs: number;
  meta?: { parallelGroup?: string };
}

export function computeParallelismMetrics(
  intervals: readonly ParallelismInterval[],
  cumulativeAgentMs: number,
  wallClockMs: number,
): { hasParallelism: boolean; parallelismFactor: number } {
  let hasParallelism = false;
  for (let i = 0; i < intervals.length && !hasParallelism; i += 1) {
    const a = intervals[i];
    if (!a) continue;
    for (let j = i + 1; j < intervals.length; j += 1) {
      const b = intervals[j];
      if (!b) continue;
      if (
        (a.meta?.parallelGroup &&
          a.meta.parallelGroup === b.meta?.parallelGroup) ||
        Math.min(a.endOffsetMs, b.endOffsetMs) -
          Math.max(a.startOffsetMs, b.startOffsetMs) >
          50
      ) {
        hasParallelism = true;
        break;
      }
    }
  }

  const rawParallelism =
    hasParallelism && wallClockMs > 0 ? cumulativeAgentMs / wallClockMs : 1;
  const parallelismFactor = Math.max(1, Number(rawParallelism.toFixed(2)));
  return { hasParallelism, parallelismFactor };
}

export function extractFinalOutput(
  pattern: string,
  steps: readonly TraceStepSummary[],
): { text: string; agent: string | null } {
  const nonEmpty = steps.filter((s) => s.outputText.trim().length > 0);
  if (nonEmpty.length === 0) {
    return { text: "", agent: null };
  }

  if (pattern === "supervisor") {
    for (let i = nonEmpty.length - 1; i >= 0; i -= 1) {
      const step = nonEmpty[i];
      if (step && step.agent !== "supervisor") {
        return { text: step.outputText, agent: step.agent };
      }
    }
  }

  if (pattern === "reflection") {
    for (let i = nonEmpty.length - 1; i >= 0; i -= 1) {
      const step = nonEmpty[i];
      if (step && step.agent === "generator") {
        return { text: step.outputText, agent: step.agent };
      }
    }
  }

  const last = nonEmpty[nonEmpty.length - 1];
  return last
    ? { text: last.outputText, agent: last.agent }
    : { text: "", agent: null };
}

export function analyzeRecordedEvents(
  recordedEvents: readonly RecordedStreamEvent[],
  context: AnalyzeContext = {},
): TraceTelemetrySummary {
  const pattern = context.pattern ?? "";
  const label = context.label ?? "";
  const prompt = context.prompt ?? "";

  const steps: MutableStep[] = [];
  const handoffs: StepHandoffInfo[] = [];
  const pendingHandoffs: StepHandoffInfo[] = [];
  let doneUsage: TokenUsage | null = null;
  let lastElapsedMs = 0;
  let errorCount = 0;
  let retryCount = 0;
  let critiqueLoopCount = 0;

  for (const entry of recordedEvents) {
    if (entry.elapsedMs > lastElapsedMs) {
      lastElapsedMs = entry.elapsedMs;
    }
    const { event } = entry;

    switch (event.type) {
      case "agent_start": {
        const pendingIdx = pendingHandoffs.findIndex(
          (h) => h.to === event.agent,
        );
        let incomingHandoff: StepHandoffInfo | undefined;
        if (pendingIdx >= 0) {
          incomingHandoff = pendingHandoffs[pendingIdx];
          pendingHandoffs.splice(pendingIdx, 1);
        }

        const nextStep: MutableStep = {
          stepIndex: steps.length,
          agent: event.agent,
          role: event.role,
          status: "running",
          startOffsetMs: entry.elapsedMs,
          inputTokens: 0,
          outputTokens: 0,
          outputChunks: [],
          events: [entry],
          chunkCount: 0,
          ...(event.meta ? { meta: event.meta } : {}),
          ...(incomingHandoff ? { incomingHandoff } : {}),
        };
        steps.push(nextStep);
        break;
      }

      case "chunk": {
        const target = findLastRunningStep(steps, event.agent);
        if (target) {
          target.outputChunks.push(event.content);
          target.chunkCount += 1;
          target.events.push(entry);
        }
        break;
      }

      case "handoff": {
        const info: StepHandoffInfo = {
          from: event.from,
          to: event.to,
          reason: event.reason,
          elapsedMs: entry.elapsedMs,
          ...(event.meta ? { meta: event.meta } : {}),
        };
        handoffs.push(info);
        pendingHandoffs.push(info);

        if (
          (event.meta?.attempt !== undefined && event.meta.attempt > 1) ||
          /\bretry\b/i.test(event.reason)
        ) {
          retryCount += 1;
        }
        if (
          /\brevision\b|\brevise\b/i.test(event.reason) ||
          (event.from === "bear" && event.to === "bull")
        ) {
          critiqueLoopCount += 1;
        }
        break;
      }

      case "agent_end": {
        const target = findLastRunningStep(steps, event.agent);
        if (target) {
          target.status = "done";
          target.durationMs = event.durationMs;
          target.endOffsetMs = computeStepEndOffset(
            entry.elapsedMs,
            target.startOffsetMs,
            event.durationMs,
          );
          target.inputTokens = event.usage.inputTokens;
          target.outputTokens = event.usage.outputTokens;
          if (event.meta) {
            target.meta = event.meta;
          }
          target.events.push(entry);
        }
        break;
      }

      case "error": {
        errorCount += 1;
        const target = findLastRunningStep(steps, event.agent);
        if (target) {
          finalizeRunningStep(target, "error", entry.elapsedMs, event.message);
          target.events.push(entry);

          for (const step of steps) {
            if (step !== target && step.status === "running") {
              finalizeRunningStep(
                step,
                "error",
                entry.elapsedMs,
                SIBLING_ABORT_ERROR_MESSAGE,
              );
            }
          }
        } else {
          for (const step of steps) {
            if (step.status === "running") {
              finalizeRunningStep(step, "error", entry.elapsedMs, event.message);
              step.events.push(entry);
            }
          }
        }
        break;
      }

      case "done": {
        doneUsage = event.totalUsage;
        for (const step of steps) {
          if (step.status === "running") {
            finalizeRunningStep(step, "done", entry.elapsedMs);
          }
        }
        break;
      }
    }
  }

  let maxEnd = Math.max(context.runDurationMs ?? 0, lastElapsedMs);
  let cumulativeAgentMs = 0;
  let sumInput = 0;
  let sumOutput = 0;
  const uniqueAgentsSet = new Set<string>();

  for (const step of steps) {
    uniqueAgentsSet.add(step.agent);
    const { durationMs, endOffsetMs } = resolveStepTiming(step, lastElapsedMs);

    if (endOffsetMs > maxEnd) {
      maxEnd = endOffsetMs;
    }
    cumulativeAgentMs += durationMs;
    sumInput += step.inputTokens;
    sumOutput += step.outputTokens;
  }

  const wallClockMs = Math.max(0, Math.round(maxEnd));
  const finalSteps: TraceStepSummary[] = steps.map((step) => {
    const { durationMs, endOffsetMs } = resolveStepTiming(step, lastElapsedMs);
    const totalTokens = step.inputTokens + step.outputTokens;
    const latencySharePct =
      wallClockMs > 0
        ? Math.min(100, Math.round((durationMs / wallClockMs) * 100))
        : 0;

    return {
      stepIndex: step.stepIndex,
      agent: step.agent,
      role: step.role,
      status: step.status,
      startOffsetMs: step.startOffsetMs,
      endOffsetMs,
      durationMs,
      inputTokens: step.inputTokens,
      outputTokens: step.outputTokens,
      totalTokens,
      outputText: step.outputChunks.join(""),
      events: step.events,
      chunkCount: step.chunkCount,
      latencySharePct,
      ...(step.meta ? { meta: step.meta } : {}),
      ...(step.errorMessage ? { errorMessage: step.errorMessage } : {}),
      ...(step.incomingHandoff ? { incomingHandoff: step.incomingHandoff } : {}),
    };
  });

  const { hasParallelism, parallelismFactor } = computeParallelismMetrics(
    finalSteps,
    cumulativeAgentMs,
    wallClockMs,
  );
  const timeSavedMs =
    hasParallelism && cumulativeAgentMs > wallClockMs
      ? Math.round(cumulativeAgentMs - wallClockMs)
      : 0;

  const effectiveUsage = context.totalUsage ?? doneUsage;
  const inputTokens = effectiveUsage ? effectiveUsage.inputTokens : sumInput;
  const outputTokens = effectiveUsage ? effectiveUsage.outputTokens : sumOutput;
  const totalTokens = inputTokens + outputTokens;

  const finalOutputInfo = extractFinalOutput(pattern, finalSteps);

  return {
    pattern,
    label,
    prompt,
    llmCalls: finalSteps.length,
    uniqueAgents: [...uniqueAgentsSet],
    wallClockMs,
    cumulativeAgentMs: Math.round(cumulativeAgentMs),
    parallelismFactor,
    timeSavedMs,
    hasParallelism,
    inputTokens,
    outputTokens,
    totalTokens,
    handoffCount: handoffs.length,
    retryCount,
    critiqueLoopCount,
    errorCount,
    steps: finalSteps,
    handoffs,
    finalOutput: finalOutputInfo.text,
    finalOutputAgent: finalOutputInfo.agent,
  };
}

export function analyzeDemoTrace(trace: DemoTrace): TraceTelemetrySummary {
  const recordedEvents: RecordedStreamEvent[] = trace.events.map(
    (item, index) => ({
      index,
      elapsedMs: item.elapsedMs,
      event: item.event,
    }),
  );
  return analyzeRecordedEvents(recordedEvents, {
    pattern: trace.pattern,
    label: trace.label,
    prompt: trace.prompt,
  });
}

export function compareTraceTelemetry(
  left: TraceTelemetrySummary,
  right: TraceTelemetrySummary,
): TraceComparisonResult {
  const maxWallClockMs = Math.max(left.wallClockMs, right.wallClockMs, 1);
  const maxTotalTokens = Math.max(left.totalTokens, right.totalTokens, 1);
  const maxLlmCalls = Math.max(left.llmCalls, right.llmCalls, 1);

  const llmCallsDelta = left.llmCalls - right.llmCalls;
  const wallClockDeltaMs = left.wallClockMs - right.wallClockMs;
  const totalTokensDelta = left.totalTokens - right.totalTokens;

  const baseLeftTitle = formatPatternLabel(left.pattern || "Left");
  const baseRightTitle = formatPatternLabel(right.pattern || "Right");
  const samePattern = left.pattern !== "" && left.pattern === right.pattern;
  const leftDisplayName = samePattern ? `${baseLeftTitle} (A)` : baseLeftTitle;
  const rightDisplayName = samePattern
    ? `${baseRightTitle} (B)`
    : baseRightTitle;
  const insights: string[] = [];

  if (wallClockDeltaMs !== 0) {
    const faster = wallClockDeltaMs < 0 ? left : right;
    const slower = wallClockDeltaMs < 0 ? right : left;
    const fasterName =
      wallClockDeltaMs < 0 ? leftDisplayName : rightDisplayName;
    const slowerName =
      wallClockDeltaMs < 0 ? rightDisplayName : leftDisplayName;
    const exactPct =
      slower.wallClockMs > 0
        ? ((slower.wallClockMs - faster.wallClockMs) / slower.wallClockMs) * 100
        : 0;
    const fasterDur = formatDurationCompact(faster.wallClockMs);
    const slowerDur = formatDurationCompact(slower.wallClockMs);

    if (exactPct < 2 || fasterDur === slowerDur) {
      insights.push(
        `${leftDisplayName} and ${rightDisplayName} have nearly identical wall-clock latency (${formatDurationCompact(left.wallClockMs)} vs ${formatDurationCompact(right.wallClockMs)}).`,
      );
    } else {
      const pct = Math.round(exactPct);
      const parallelNote =
        faster.hasParallelism && faster.parallelismFactor >= 1.15
          ? ` \u2014 ${faster.parallelismFactor.toFixed(1)}\u00D7 parallel fan-out saves ${formatDurationCompact(faster.timeSavedMs)}`
          : "";
      insights.push(
        `${fasterName} finishes ${pct}% faster than ${slowerName} in wall-clock time (${fasterDur} vs ${slowerDur})${parallelNote}.`,
      );
    }
  } else {
    insights.push(
      `Both traces finish in matching wall-clock time (${formatDurationCompact(left.wallClockMs)}).`,
    );
  }

  if (totalTokensDelta !== 0) {
    const leaner = totalTokensDelta < 0 ? left : right;
    const heavier = totalTokensDelta < 0 ? right : left;
    const leanerName =
      totalTokensDelta < 0 ? leftDisplayName : rightDisplayName;
    const heavierName =
      totalTokensDelta < 0 ? rightDisplayName : leftDisplayName;
    if (leaner.totalTokens > 0) {
      const rawRatio = heavier.totalTokens / leaner.totalTokens;
      if (rawRatio < 1.05) {
        insights.push(
          `${leftDisplayName} and ${rightDisplayName} use nearly identical tokens (${left.totalTokens.toLocaleString()} vs ${right.totalTokens.toLocaleString()}).`,
        );
      } else {
        const ratio = rawRatio.toFixed(1);
        insights.push(
          `${heavierName} uses ${ratio}\u00D7 the tokens of ${leanerName} (${heavier.totalTokens.toLocaleString()} vs ${leaner.totalTokens.toLocaleString()} across ${heavier.llmCalls} vs ${leaner.llmCalls} LLM calls).`,
        );
      }
    } else {
      insights.push(
        `${heavierName} uses ${heavier.totalTokens.toLocaleString()} tokens across ${heavier.llmCalls} LLM calls vs 0 recorded in ${leanerName}.`,
      );
    }
  }

  const leftLoops = left.retryCount + left.critiqueLoopCount;
  const rightLoops = right.retryCount + right.critiqueLoopCount;
  if (leftLoops > 0 || rightLoops > 0) {
    const loopParts: string[] = [];
    if (leftLoops > 0) {
      loopParts.push(
        `${leftDisplayName} executes ${leftLoops} quality/rebuttal ${leftLoops === 1 ? "loop" : "loops"}`,
      );
    }
    if (rightLoops > 0) {
      loopParts.push(
        `${rightDisplayName} executes ${rightLoops} quality/rebuttal ${rightLoops === 1 ? "loop" : "loops"}`,
      );
    }
    insights.push(
      `${loopParts.join(", while ")}, trading extra LLM calls for higher output verification.`,
    );
  } else if (left.handoffCount !== right.handoffCount) {
    insights.push(
      `${leftDisplayName} coordinates ${left.handoffCount} ${left.handoffCount === 1 ? "handoff" : "handoffs"} vs ${right.handoffCount} in ${rightDisplayName}.`,
    );
  }

  return {
    left,
    right,
    leftDisplayName,
    rightDisplayName,
    maxWallClockMs,
    maxTotalTokens,
    maxLlmCalls,
    llmCallsDelta,
    wallClockDeltaMs,
    totalTokensDelta,
    insights,
  };
}
