import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { RecordedStreamEvent, TokenUsage, TraceNode } from "../types.ts";
import { isEditableEventTarget } from "../utils/dom.ts";
import { formatDurationCompact } from "../utils/format.ts";
import { stripMarkdownToPlainText } from "../utils/markdown-plain.ts";
import { prefersReducedMotion } from "../utils/motion.ts";
import {
  analyzeRecordedEvents,
  formatStepDisambiguator,
} from "../utils/trace-analytics.ts";
import { AgentAvatar, getAgentColors } from "./AgentAvatar.tsx";
import { TokenSplitBar, WaterfallBarTrack } from "./TracePrimitives.tsx";

const WATERFALL_GRID_CLASS =
  "grid grid-cols-[minmax(80px,104px)_minmax(0,1fr)_44px_72px] sm:grid-cols-[minmax(108px,136px)_minmax(0,1fr)_48px_82px] items-center gap-1.5 sm:gap-2";

export interface TraceWaterfallPanelProps {
  panelId: string;
  tabId: string;
  pattern: string | null;
  traceLabel: string | null;
  prompt: string | null;
  traceNodes: readonly TraceNode[];
  recordedEvents: readonly RecordedStreamEvent[];
  totalUsage: TokenUsage | null;
  runDurationMs: number | null;
  wallClockMs: number;
  lastEventElapsedMs: number;
  selectedStepIndex: number | null;
  inspectedStepIndex: number | null;
  onToggleStepDetail: (stepIndex: number) => void;
  onCloseSpanDetail: () => void;
}

export const TraceWaterfallPanel = memo(function TraceWaterfallPanel({
  panelId,
  tabId,
  pattern,
  traceLabel,
  prompt,
  traceNodes,
  recordedEvents,
  totalUsage,
  runDurationMs,
  wallClockMs,
  lastEventElapsedMs,
  selectedStepIndex,
  inspectedStepIndex,
  onToggleStepDetail,
  onCloseSpanDetail,
}: TraceWaterfallPanelProps) {
  const [rawPayloadStepIndex, setRawPayloadStepIndex] = useState<number | null>(
    null,
  );
  const panelRef = useRef<HTMLDivElement | null>(null);
  const spanDetailRef = useRef<HTMLDivElement | null>(null);
  const rowRefs = useRef<Record<number, HTMLButtonElement | null>>({});

  const activeInspectedStep = useMemo(() => {
    if (inspectedStepIndex === null) return null;
    const telemetry = analyzeRecordedEvents(recordedEvents, {
      pattern: pattern ?? "",
      label: traceLabel ?? "",
      prompt: prompt ?? "",
      totalUsage,
      runDurationMs,
    });
    return (
      telemetry.steps.find((s) => s.stepIndex === inspectedStepIndex) ?? null
    );
  }, [
    inspectedStepIndex,
    pattern,
    prompt,
    recordedEvents,
    runDurationMs,
    totalUsage,
    traceLabel,
  ]);

  const showRawSpanEvents =
    activeInspectedStep !== null &&
    rawPayloadStepIndex === activeInspectedStep.stepIndex;

  const closeSpanDetail = useCallback(
    (options?: { restoreFocus?: boolean }) => {
      const returnStepIndex = activeInspectedStep?.stepIndex ?? null;
      setRawPayloadStepIndex(null);
      onCloseSpanDetail();
      if (options?.restoreFocus !== false && returnStepIndex !== null) {
        rowRefs.current[returnStepIndex]?.focus();
      }
    },
    [activeInspectedStep, onCloseSpanDetail],
  );

  const handleRowClick = useCallback(
    (stepIndex: number) => {
      setRawPayloadStepIndex(null);
      onToggleStepDetail(stepIndex);
    },
    [onToggleStepDetail],
  );

  const activeInspectedStepIndex = activeInspectedStep?.stepIndex ?? null;

  useEffect(() => {
    if (activeInspectedStepIndex === null) {
      return;
    }
    spanDetailRef.current?.scrollIntoView?.({
      block: "nearest",
      behavior: prefersReducedMotion() ? "auto" : "smooth",
    });
  }, [activeInspectedStepIndex]);

  useEffect(() => {
    if (!activeInspectedStep) {
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) {
        return;
      }
      const eventTarget =
        e.target instanceof HTMLElement ? e.target : document.activeElement;
      if (isEditableEventTarget(eventTarget)) {
        return;
      }
      const insideWaterfall =
        (e.target instanceof Node && panelRef.current?.contains(e.target)) ||
        (document.activeElement instanceof Node &&
          panelRef.current?.contains(document.activeElement));
      closeSpanDetail({ restoreFocus: Boolean(insideWaterfall) });
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [activeInspectedStep, closeSpanDetail]);

  const inspectedLifecycleEvents = useMemo(() => {
    if (!activeInspectedStep) return [];
    return activeInspectedStep.events.filter((e) => e.event.type !== "chunk");
  }, [activeInspectedStep]);

  const inspectedPreviewText = useMemo(() => {
    if (!activeInspectedStep) return "";
    const trimmed = activeInspectedStep.outputText.trim();
    if (!trimmed) return "";
    return stripMarkdownToPlainText(activeInspectedStep.outputText) || trimmed;
  }, [activeInspectedStep]);

  const spanDetailId = `${panelId}-span-detail`;
  const payloadId = `${panelId}-span-payload`;

  return (
    <div
      ref={panelRef}
      id={panelId}
      role="tabpanel"
      aria-labelledby={tabId}
      className="space-y-2"
    >
      <div className="space-y-1.5 max-h-36 sm:max-h-56 overflow-y-auto px-1 pb-1 [scrollbar-gutter:stable] custom-scrollbar">
        {traceNodes.length > 0 && (
          <div
            className={`sticky top-0 z-10 ${WATERFALL_GRID_CLASS} bg-white/95 backdrop-blur-sm px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--color-text-tertiary)] border-b border-[var(--color-border-light)]`}
          >
            <span>Agent</span>
            <div className="flex items-center justify-between gap-2 min-w-0">
              <span>Timeline</span>
              {wallClockMs > 0 && (
                <span className="hidden sm:inline font-mono font-normal normal-case tracking-normal tabular-nums whitespace-nowrap">
                  0 &ndash; {formatDurationCompact(wallClockMs)}
                </span>
              )}
            </div>
            <span className="text-right">Time</span>
            <span className="inline-flex items-center justify-end gap-1 whitespace-nowrap">
              <span
                className="inline-flex items-center gap-0.5"
                aria-hidden="true"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-blue-600" />
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-600" />
              </span>
              <span>In / Out</span>
            </span>
          </div>
        )}

        {traceNodes.length === 0 ? (
          <p className="text-[11px] text-[var(--color-text-tertiary)] py-2">
            No steps recorded yet.
          </p>
        ) : (
          traceNodes.map((node) => {
            const totalSpan = Math.max(wallClockMs, 1);
            const start = Math.max(0, node.startOffsetMs);
            const duration =
              node.durationMs !== undefined
                ? Math.max(0, node.durationMs)
                : node.endOffsetMs !== undefined
                  ? Math.max(0, node.endOffsetMs - node.startOffsetMs)
                  : Math.max(0, lastEventElapsedMs - node.startOffsetMs);
            const durationText =
              node.status === "running" &&
              node.durationMs === undefined &&
              duration === 0
                ? "\u2026"
                : formatDurationCompact(duration);
            const leftPct = Math.min(96, (start / totalSpan) * 100);
            const widthPct = Math.max(
              3,
              Math.min(100 - leftPct, (duration / totalSpan) * 100),
            );
            const colors = getAgentColors(node.role, node.agent);
            const isError = node.status === "error";
            const inTok = node.usage?.inputTokens ?? 0;
            const outTok = node.usage?.outputTokens ?? 0;
            const totalTok = inTok + outTok;
            const isExpanded =
              activeInspectedStep?.stepIndex === node.stepIndex;
            const stepTag = formatStepDisambiguator(
              node.agent,
              node.role,
              node.meta,
            );
            const statusLabel = isError
              ? "error"
              : node.status === "running"
                ? "running"
                : "completed";
            const ariaLabelParts = [
              `Step ${node.stepIndex + 1}`,
              node.agent,
              statusLabel,
              durationText,
            ];
            if (totalTok > 0) {
              ariaLabelParts.push(`${totalTok} tokens`);
            }

            return (
              <button
                key={`wf-${node.stepIndex}`}
                ref={(el) => {
                  rowRefs.current[node.stepIndex] = el;
                }}
                type="button"
                aria-expanded={isExpanded}
                aria-controls={isExpanded ? spanDetailId : undefined}
                aria-label={ariaLabelParts.join(", ")}
                onClick={() => handleRowClick(node.stepIndex)}
                className={`w-full ${WATERFALL_GRID_CLASS} min-h-[44px] lg:min-h-0 rounded-lg px-2 py-1 text-left focus-visible:outline-offset-[-2px] transition-colors ${
                  isExpanded || selectedStepIndex === node.stepIndex
                    ? "bg-blue-50 ring-1 ring-blue-300"
                    : "hover:bg-black/[0.03]"
                }`}
              >
                <div className="flex items-center gap-1 min-w-0">
                  <AgentAvatar name={node.agent} role={node.role} size="sm" />
                  <span className="text-[11px] font-medium text-[var(--color-text-primary)] truncate">
                    {node.agent}
                  </span>
                  {stepTag && (
                    <span className="shrink-0 rounded bg-slate-100 px-1 py-0.25 text-[10px] font-medium text-[var(--color-text-secondary)]">
                      {stepTag}
                    </span>
                  )}
                  {isError && (
                    <span className="shrink-0 rounded bg-red-100 px-1 py-0.25 text-[10px] font-semibold uppercase text-red-700">
                      Error
                    </span>
                  )}
                </div>

                <WaterfallBarTrack
                  leftPct={leftPct}
                  widthPct={widthPct}
                  barClassName={colors.bar}
                  isRunning={node.status === "running"}
                  isError={isError}
                  title={`+${formatDurationCompact(start)} (${durationText}) — click for span details`}
                />

                <span className="text-right font-mono text-[10px] text-[var(--color-text-secondary)] tabular-nums whitespace-nowrap">
                  {durationText}
                </span>

                <div className="flex flex-col items-end gap-0.5">
                  <span className="text-[10px] font-mono text-[var(--color-text-secondary)] whitespace-nowrap tabular-nums">
                    {totalTok > 0
                      ? `${inTok.toLocaleString()}/${outTok.toLocaleString()}`
                      : "—"}
                  </span>
                  {totalTok > 0 && (
                    <TokenSplitBar inputTokens={inTok} outputTokens={outTok} />
                  )}
                </div>
              </button>
            );
          })
        )}
      </div>

      {activeInspectedStep ? (
        <div
          ref={spanDetailRef}
          id={spanDetailId}
          role="region"
          aria-label={`Step ${activeInspectedStep.stepIndex + 1} ${activeInspectedStep.agent} span details`}
          data-testid="waterfall-span-detail"
          className="rounded-xl border border-blue-200/90 bg-blue-50/45 p-2.5 flex flex-col gap-2 text-[11px] animate-fade-in"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <AgentAvatar
                name={activeInspectedStep.agent}
                role={activeInspectedStep.role}
                size="sm"
              />
              <span className="font-semibold text-[var(--color-text-primary)]">
                Step {activeInspectedStep.stepIndex + 1}:{" "}
                {activeInspectedStep.agent}
              </span>
              <span className="rounded bg-white/90 px-1.5 py-0.5 text-[10px] text-[var(--color-text-secondary)]">
                {activeInspectedStep.role}
              </span>
            </div>
            <div className="flex items-center gap-2 lg:gap-1.5">
              <button
                type="button"
                aria-expanded={showRawSpanEvents}
                aria-controls={payloadId}
                onClick={() =>
                  setRawPayloadStepIndex((prev) =>
                    prev === activeInspectedStep.stepIndex
                      ? null
                      : activeInspectedStep.stepIndex,
                  )
                }
                className="min-h-[44px] lg:min-h-0 lg:h-6 inline-flex items-center rounded-md bg-white/90 border border-slate-200 px-3 lg:px-2 text-[10px] font-medium text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-white transition-colors"
              >
                {showRawSpanEvents
                  ? "Hide payload"
                  : `Payload (${inspectedLifecycleEvents.length})`}
              </button>
              <button
                type="button"
                aria-label="Close span details"
                onClick={() => closeSpanDetail({ restoreFocus: true })}
                className="h-11 w-11 lg:h-6 lg:w-6 inline-flex items-center justify-center rounded-md bg-white/90 border border-slate-200 text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-white transition-colors"
              >
                <svg
                  width="12"
                  height="12"
                  viewBox="0 0 12 12"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                  aria-hidden="true"
                >
                  <path d="M2.5 2.5l7 7M9.5 2.5l-7 7" />
                </svg>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5 text-[10px] font-mono tabular-nums text-[var(--color-text-secondary)]">
            <span className="rounded bg-white/85 px-1.5 py-0.5 tabular-nums">
              +{formatDurationCompact(activeInspectedStep.startOffsetMs)} &rarr;
              +{formatDurationCompact(activeInspectedStep.endOffsetMs)}
            </span>
            <span className="rounded bg-white/85 px-1.5 py-0.5 tabular-nums">
              {formatDurationCompact(activeInspectedStep.durationMs)} (
              {activeInspectedStep.latencySharePct}% of run)
            </span>
            <span className="rounded bg-white/85 px-1.5 py-0.5 tabular-nums">
              {activeInspectedStep.inputTokens.toLocaleString()} in /{" "}
              {activeInspectedStep.outputTokens.toLocaleString()} out
            </span>
            <span className="rounded bg-white/85 px-1.5 py-0.5 tabular-nums">
              {activeInspectedStep.chunkCount}{" "}
              {activeInspectedStep.chunkCount === 1 ? "chunk" : "chunks"}
            </span>
          </div>

          {activeInspectedStep.errorMessage && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-[11px] font-medium text-red-700"
            >
              Error: {activeInspectedStep.errorMessage}
            </div>
          )}

          {activeInspectedStep.incomingHandoff && (
            <div className="text-[10px] text-purple-800 bg-purple-50/90 border border-purple-200/70 rounded-lg px-2 py-1">
              Triggered by handoff:{" "}
              <strong>{activeInspectedStep.incomingHandoff.from}</strong> &rarr;{" "}
              <strong>{activeInspectedStep.incomingHandoff.to}</strong> (
              {activeInspectedStep.incomingHandoff.reason})
            </div>
          )}

          {inspectedPreviewText.length > 0 && (
            <div className="bg-white/80 rounded-lg px-2.5 py-1.5">
              <p className="text-[11px] text-[var(--color-text-secondary)] line-clamp-3 leading-relaxed">
                {inspectedPreviewText}
              </p>
            </div>
          )}

          <pre
            id={payloadId}
            hidden={!showRawSpanEvents}
            tabIndex={showRawSpanEvents ? 0 : undefined}
            className="max-h-32 overflow-auto rounded-lg bg-slate-900 text-slate-100 p-2 text-[10px] font-mono leading-relaxed custom-scrollbar"
          >
            {showRawSpanEvents && (
              <code>
                {JSON.stringify(
                  inspectedLifecycleEvents.map((e) => ({
                    elapsedMs: e.elapsedMs,
                    ...e.event,
                  })),
                  null,
                  2,
                )}
              </code>
            )}
          </pre>
        </div>
      ) : (
        traceNodes.length > 0 && (
          <p className="text-[10px] text-[var(--color-text-tertiary)]">
            Click any span bar to inspect its exact event payload, handoff
            trigger, and timing share.
          </p>
        )
      )}
    </div>
  );
});
