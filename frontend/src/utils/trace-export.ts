import type { RecordedStreamEvent } from "../types.ts";
import { formatDurationCompact } from "./format.ts";
import type { TraceTelemetrySummary } from "./trace-analytics.ts";

export interface TraceExportOptions {
  mode: "demo" | "live";
  exportedAt?: string;
  isPartial?: boolean;
  scrubNote?: string;
}

export interface TraceExportStepRecord {
  stepIndex: number;
  agent: string;
  role: string;
  status: "running" | "done" | "error";
  startOffsetMs: number;
  endOffsetMs: number;
  durationMs: number;
  latencySharePct: number;
  usage: {
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
  };
  meta?: TraceTelemetrySummary["steps"][number]["meta"];
  incomingHandoff?: TraceTelemetrySummary["steps"][number]["incomingHandoff"];
  output: string;
  errorMessage?: string;
}

export interface TraceExportPayload {
  schema: "agent-orchestration-trace.v1";
  exportedAt: string;
  mode: "demo" | "live";
  isPartial?: boolean;
  scrubNote?: string;
  pattern: string;
  label: string;
  prompt: string;
  summary: {
    llmCalls: number;
    uniqueAgents: string[];
    wallClockMs: number;
    cumulativeAgentMs: number;
    parallelismFactor: number;
    timeSavedMs: number;
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
    handoffCount: number;
    retryCount: number;
    critiqueLoopCount: number;
    errorCount: number;
    finalOutputAgent: string | null;
  };
  finalOutput: string;
  steps: TraceExportStepRecord[];
  events: RecordedStreamEvent[];
}

export function buildTraceExportPayload(
  summary: TraceTelemetrySummary,
  recordedEvents: readonly RecordedStreamEvent[],
  options: TraceExportOptions,
): TraceExportPayload {
  const trimmedScrubNote = options.scrubNote?.trim();
  return {
    schema: "agent-orchestration-trace.v1",
    exportedAt: options.exportedAt ?? new Date().toISOString(),
    mode: options.mode,
    ...(options.isPartial ? { isPartial: true } : {}),
    ...(trimmedScrubNote ? { scrubNote: trimmedScrubNote } : {}),
    pattern: summary.pattern,
    label: summary.label,
    prompt: summary.prompt,
    summary: {
      llmCalls: summary.llmCalls,
      uniqueAgents: summary.uniqueAgents,
      wallClockMs: summary.wallClockMs,
      cumulativeAgentMs: summary.cumulativeAgentMs,
      parallelismFactor: summary.parallelismFactor,
      timeSavedMs: summary.timeSavedMs,
      inputTokens: summary.inputTokens,
      outputTokens: summary.outputTokens,
      totalTokens: summary.totalTokens,
      handoffCount: summary.handoffCount,
      retryCount: summary.retryCount,
      critiqueLoopCount: summary.critiqueLoopCount,
      errorCount: summary.errorCount,
      finalOutputAgent: summary.finalOutputAgent,
    },
    finalOutput: summary.finalOutput,
    steps: summary.steps.map((step) => ({
      stepIndex: step.stepIndex,
      agent: step.agent,
      role: step.role,
      status: step.status,
      startOffsetMs: step.startOffsetMs,
      endOffsetMs: step.endOffsetMs,
      durationMs: step.durationMs,
      latencySharePct: step.latencySharePct,
      usage: {
        inputTokens: step.inputTokens,
        outputTokens: step.outputTokens,
        totalTokens: step.totalTokens,
      },
      output: step.outputText,
      ...(step.meta ? { meta: step.meta } : {}),
      ...(step.incomingHandoff ? { incomingHandoff: step.incomingHandoff } : {}),
      ...(step.errorMessage ? { errorMessage: step.errorMessage } : {}),
    })),
    events: [...recordedEvents],
  };
}

export function buildTraceJsonExport(
  summary: TraceTelemetrySummary,
  recordedEvents: readonly RecordedStreamEvent[],
  options: TraceExportOptions,
): string {
  return JSON.stringify(
    buildTraceExportPayload(summary, recordedEvents, options),
    null,
    2,
  );
}

const MAX_FILENAME_LENGTH = 80;
const MAX_PATTERN_SEGMENT_LENGTH = 60;

function stripAllControlAndBidiChars(value: string): string {
  let out = "";
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (
      code <= 0x1f ||
      code === 0x7f ||
      (code >= 0x202a && code <= 0x202e) ||
      (code >= 0x2066 && code <= 0x2069)
    ) {
      continue;
    }
    out += value[i];
  }
  return out;
}

function stripUnsafeMarkdownChars(value: string): string {
  let out = "";
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (
      code <= 0x08 ||
      code === 0x0b ||
      code === 0x0c ||
      (code >= 0x0e && code <= 0x1f) ||
      code === 0x7f ||
      (code >= 0x202a && code <= 0x202e) ||
      (code >= 0x2066 && code <= 0x2069)
    ) {
      continue;
    }
    out += value[i];
  }
  return out;
}

function escapeMarkdownCell(value: string): string {
  return stripUnsafeMarkdownChars(value)
    .replace(/\\/g, "\\\\")
    .replace(/\|/g, "\\|")
    .replace(/`/g, "\\`")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\r\n?|\n/g, " ");
}

function sanitizeMarkdownInline(value: string): string {
  return stripUnsafeMarkdownChars(value)
    .replace(/\\/g, "\\\\")
    .replace(/(?:\r\n?|\n)+/g, " ")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/(^|\s)(#{1,6})(?=\s|$)/g, "$1\\$2")
    .replace(/`/g, "\\`")
    .trim();
}

export function buildTraceMarkdownExport(
  summary: TraceTelemetrySummary,
  options: TraceExportOptions,
): string {
  const exportedAt = sanitizeMarkdownInline(
    options.exportedAt ?? new Date().toISOString(),
  );
  const safePatternTitle = sanitizeMarkdownInline(summary.pattern.toUpperCase());
  const title = safePatternTitle
    ? `${safePatternTitle} Orchestration Trace`
    : "Orchestration Trace";

  const lines: string[] = [
    `# ${title}`,
    "",
    `- **Mode:** ${options.mode === "demo" ? "Interactive Demo" : "Live Execution"}`,
    `- **Exported:** ${exportedAt}`,
  ];

  if (summary.label) {
    lines.push(`- **Scenario:** ${sanitizeMarkdownInline(summary.label)}`);
  }
  if (summary.prompt) {
    lines.push(`- **Prompt:** ${sanitizeMarkdownInline(summary.prompt)}`);
  }
  if (options.isPartial || options.scrubNote?.trim()) {
    const scopeNote = options.scrubNote?.trim()
      ? sanitizeMarkdownInline(options.scrubNote)
      : "Partial trace snapshot (scrubbed or incomplete run)";
    lines.push(`- **Scope:** ${scopeNote}`);
  }

  lines.push(
    "",
    "## Telemetry Summary",
    "",
    "| Metric | Value |",
    "| --- | --- |",
    `| LLM Calls | ${summary.llmCalls} |`,
    `| Wall-Clock Latency | ${formatDurationCompact(summary.wallClockMs)} |`,
    `| Cumulative Agent Time | ${formatDurationCompact(summary.cumulativeAgentMs)} |`,
    `| Parallelism Factor | ${summary.parallelismFactor.toFixed(2)}\u00D7${summary.timeSavedMs > 0 ? ` (saved ${formatDurationCompact(summary.timeSavedMs)})` : ""} |`,
    `| Tokens (In / Out / Total) | ${summary.inputTokens.toLocaleString()} / ${summary.outputTokens.toLocaleString()} / ${summary.totalTokens.toLocaleString()} |`,
    `| Handoffs | ${summary.handoffCount} |`,
    `| Retries / Critique Loops | ${summary.retryCount} / ${summary.critiqueLoopCount} |`,
  );
  if (summary.errorCount > 0) {
    lines.push(`| Errors | ${summary.errorCount} |`);
  }
  lines.push("", "## Execution Steps", "");

  if (summary.steps.length === 0) {
    lines.push("_No execution steps recorded._");
  } else {
    lines.push(
      "| # | Agent | Role | Start | Duration | Tokens (In/Out) | Status |",
      "| --- | --- | --- | --- | --- | --- | --- |",
    );
    for (const step of summary.steps) {
      const statusCell = step.errorMessage
        ? `${step.status}: ${escapeMarkdownCell(step.errorMessage)}`
        : step.status;
      lines.push(
        `| ${step.stepIndex + 1} | ${escapeMarkdownCell(step.agent)} | ${escapeMarkdownCell(step.role)} | +${formatDurationCompact(step.startOffsetMs)} | ${formatDurationCompact(step.durationMs)} | ${step.inputTokens.toLocaleString()}/${step.outputTokens.toLocaleString()} | ${statusCell} |`,
      );
    }
  }

  if (summary.handoffs.length > 0) {
    lines.push("", "## Handoffs", "");
    for (const h of summary.handoffs) {
      lines.push(
        `- \`+${formatDurationCompact(h.elapsedMs)}\` **${sanitizeMarkdownInline(h.from)}** \u2192 **${sanitizeMarkdownInline(h.to)}**: ${sanitizeMarkdownInline(h.reason)}`,
      );
    }
  }

  if (summary.finalOutput.trim().length > 0) {
    const safeAgent = summary.finalOutputAgent
      ? sanitizeMarkdownInline(summary.finalOutputAgent)
      : "";
    lines.push(
      "",
      `## Final Output${safeAgent ? ` (${safeAgent})` : ""}`,
      "",
      summary.finalOutput.trim(),
    );
  }

  lines.push("");
  return lines.join("\n");
}

export function sanitizeFilename(raw: string, fallback = "trace"): string {
  const safeFallback =
    stripAllControlAndBidiChars(fallback)
      .replace(/[^a-zA-Z0-9._-]+/g, "-")
      .replace(/\.{2,}/g, "-")
      .replace(/^[-.]+|[-.]+$/g, "")
      .slice(0, MAX_FILENAME_LENGTH) || "trace";

  const cleaned = stripAllControlAndBidiChars(raw).trim();
  if (!cleaned) {
    return safeFallback;
  }

  const extMatch = /\.([a-zA-Z0-9]{1,10})$/.exec(cleaned);
  const ext = extMatch ? `.${(extMatch[1] ?? "").toLowerCase()}` : "";
  const stemRaw = ext ? cleaned.slice(0, -ext.length) : cleaned;

  const safeStem = stemRaw
    .replace(/[/\\]+/g, "-")
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "");

  if (!safeStem) {
    return ext
      ? `${safeFallback.slice(0, Math.max(1, MAX_FILENAME_LENGTH - ext.length))}${ext}`
      : safeFallback;
  }

  const maxStemLen = Math.max(1, MAX_FILENAME_LENGTH - ext.length);
  const cappedStem =
    safeStem.slice(0, maxStemLen).replace(/-+$/g, "") || safeFallback;
  return `${cappedStem}${ext}`.slice(0, MAX_FILENAME_LENGTH);
}

export function buildExportFilename(
  pattern: string,
  extension: "json" | "md",
): string {
  const safePattern = sanitizeFilename(
    stripAllControlAndBidiChars(pattern || "trace")
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-"),
    "trace",
  )
    .slice(0, MAX_PATTERN_SEGMENT_LENGTH)
    .replace(/-+$/g, "");
  return sanitizeFilename(`${safePattern || "trace"}-trace.${extension}`);
}

export function downloadTextFile(
  filename: string,
  content: string,
  mimeType: string,
): void {
  if (typeof document === "undefined" || !document.body) {
    return;
  }
  const safeFilename = sanitizeFilename(filename);
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = safeFilename;
  link.style.display = "none";
  try {
    document.body.appendChild(link);
    link.click();
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  } finally {
    link.remove();
  }
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 2000);
}
