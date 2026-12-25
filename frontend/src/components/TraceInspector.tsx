import {
  memo,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import type {
  PlaybackSpeed,
  RecordedStreamEvent,
  ShareStatus,
  TokenUsage,
  TraceEdge,
  TraceNode,
} from "../types.ts";
import { formatDurationCompact } from "../utils/format.ts";
import { getStepMilestoneIndices } from "../utils/stream-engine.ts";
import { analyzeRecordedEvents } from "../utils/trace-analytics.ts";
import { computeInspectorSummary } from "../utils/trace-events.ts";
import {
  buildExportFilename,
  buildTraceJsonExport,
  buildTraceMarkdownExport,
  downloadTextFile,
  type TraceExportOptions,
} from "../utils/trace-export.ts";
import type { InspectorTab } from "../utils/url-state.ts";
import { AgentFlowSummary } from "./AgentFlowSummary.tsx";
import { TraceEventsPanel } from "./TraceEventsPanel.tsx";
import { TraceReplayBar } from "./TraceReplayBar.tsx";
import { TraceWaterfallPanel } from "./TraceWaterfallPanel.tsx";

const INSPECTOR_TABS: readonly InspectorTab[] = ["flow", "waterfall", "events"];

interface TraceInspectorProps {
  pattern?: string | null;
  traceLabel?: string | null;
  prompt?: string | null;
  runId?: number;
  demoMode?: boolean;
  traceNodes: TraceNode[];
  traceEdges: TraceEdge[];
  recordedEvents: RecordedStreamEvent[];
  isStreaming: boolean;
  totalUsage: TokenUsage | null;
  runDurationMs: number | null;
  selectedStepIndex?: number | null;
  onSelectStep?: (stepIndex: number) => void;
  isOpen?: boolean;
  onToggleOpen?: () => void;
  activeTab?: InspectorTab;
  onTabChange?: (tab: InspectorTab) => void;
  onCopyShareLink?: () => void;
  shareStatus?: ShareStatus;
  isScrubbed?: boolean;
  isPlaybackActive: boolean;
  isPaused: boolean;
  speed: PlaybackSpeed;
  canReplay: boolean;
  currentStep: number;
  totalSteps: number;
  onTogglePause: () => void;
  onSpeedChange: (speed: PlaybackSpeed) => void;
  onSkipToEnd: () => void;
  onReplay: () => void;
  onScrubToStep: (step: number) => void;
  shortcutsEnabled?: boolean;
  onToggleShortcuts?: () => void;
}

export const TraceInspector = memo(function TraceInspector({
  pattern = null,
  traceLabel = null,
  prompt = null,
  runId = 0,
  demoMode = false,
  traceNodes,
  traceEdges,
  recordedEvents,
  isStreaming,
  totalUsage,
  runDurationMs,
  selectedStepIndex = null,
  onSelectStep,
  isOpen: controlledIsOpen,
  onToggleOpen,
  activeTab: controlledTab,
  onTabChange,
  onCopyShareLink,
  shareStatus = "idle",
  isScrubbed = false,
  isPlaybackActive,
  isPaused,
  speed,
  canReplay,
  currentStep,
  totalSteps,
  onTogglePause,
  onSpeedChange,
  onSkipToEnd,
  onReplay,
  onScrubToStep,
  shortcutsEnabled = true,
  onToggleShortcuts,
}: TraceInspectorProps) {
  const [internalIsOpen, setInternalIsOpen] = useState(true);
  const [internalTab, setInternalTab] = useState<InspectorTab>("flow");
  const [inspectedStepKey, setInspectedStepKey] = useState<string | null>(null);
  const [exportFeedback, setExportFeedback] = useState<{
    text: string;
    isError: boolean;
  } | null>(null);
  const traceScopeKey = `${runId}:${pattern ?? ""}:${traceLabel ?? ""}:${prompt ?? ""}`;
  const tabBaseId = useId();
  const tabRefs = useRef<
    Partial<Record<InspectorTab, HTMLButtonElement | null>>
  >({});
  const exportTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isOpen = controlledIsOpen ?? internalIsOpen;
  const handleToggleOpen = useCallback(() => {
    if (onToggleOpen) {
      onToggleOpen();
    } else {
      setInternalIsOpen((prev) => !prev);
    }
  }, [onToggleOpen]);

  const activeTab = controlledTab ?? internalTab;
  const setActiveTab = useCallback(
    (next: InspectorTab) => {
      if (onTabChange) {
        onTabChange(next);
      } else {
        setInternalTab(next);
      }
    },
    [onTabChange],
  );

  useEffect(() => {
    return () => {
      if (exportTimerRef.current !== null) {
        clearTimeout(exportTimerRef.current);
      }
    };
  }, []);

  const inspectedStepIndex = useMemo(() => {
    if (!inspectedStepKey) return null;
    const prefix = `${traceScopeKey}:`;
    if (!inspectedStepKey.startsWith(prefix)) return null;
    const parsed = Number(inspectedStepKey.slice(prefix.length));
    return Number.isInteger(parsed) ? parsed : null;
  }, [inspectedStepKey, traceScopeKey]);

  const inspectedNodePresent =
    inspectedStepIndex !== null &&
    traceNodes.some((node) => node.stepIndex === inspectedStepIndex);

  useEffect(() => {
    if (inspectedStepKey === null || inspectedNodePresent) {
      return;
    }
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) {
        setInspectedStepKey(null);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [inspectedNodePresent, inspectedStepKey]);

  const activeInspectedStepIndex = inspectedNodePresent
    ? inspectedStepIndex
    : null;

  const handleTabKeyDown = useCallback(
    (e: ReactKeyboardEvent<HTMLButtonElement>, current: InspectorTab) => {
      const idx = INSPECTOR_TABS.indexOf(current);
      if (idx === -1) return;

      let nextIdx: number | null = null;
      if (e.key === "ArrowRight") {
        nextIdx = (idx + 1) % INSPECTOR_TABS.length;
      } else if (e.key === "ArrowLeft") {
        nextIdx = (idx - 1 + INSPECTOR_TABS.length) % INSPECTOR_TABS.length;
      } else if (e.key === "Home") {
        nextIdx = 0;
      } else if (e.key === "End") {
        nextIdx = INSPECTOR_TABS.length - 1;
      }

      if (nextIdx === null) return;
      const nextTab = INSPECTOR_TABS[nextIdx];
      if (!nextTab) return;
      e.preventDefault();
      e.stopPropagation();
      setActiveTab(nextTab);
      tabRefs.current[nextTab]?.focus();
    },
    [setActiveTab],
  );

  const lastEvent =
    recordedEvents.length > 0
      ? recordedEvents[recordedEvents.length - 1]
      : undefined;
  const lastEventElapsedMs = lastEvent?.elapsedMs ?? 0;

  const summary = useMemo(
    () =>
      computeInspectorSummary(
        traceNodes,
        totalUsage,
        runDurationMs,
        lastEvent,
      ),
    [lastEvent, runDurationMs, totalUsage, traceNodes],
  );

  const clampedStep = Math.min(currentStep, totalSteps);

  const flashExportFeedback = useCallback((text: string, isError = false) => {
    setExportFeedback({ text, isError });
    if (exportTimerRef.current !== null) {
      clearTimeout(exportTimerRef.current);
    }
    exportTimerRef.current = setTimeout(() => {
      setExportFeedback(null);
      exportTimerRef.current = null;
    }, 1800);
  }, []);

  const handleExport = useCallback(
    (format: "json" | "md") => {
      try {
        const telemetry = analyzeRecordedEvents(recordedEvents, {
          pattern: pattern ?? "",
          label: traceLabel ?? "",
          prompt: prompt ?? "",
          totalUsage,
          runDurationMs,
        });
        const isPartial =
          isStreaming ||
          isScrubbed ||
          (totalSteps > 0 && clampedStep < totalSteps);
        const options: TraceExportOptions = {
          mode: demoMode ? "demo" : "live",
          ...(isPartial
            ? {
                isPartial: true,
                scrubNote:
                  isStreaming && clampedStep === totalSteps
                    ? "Partial snapshot (stream in progress)"
                    : totalSteps > 0
                      ? `Partial snapshot at step ${clampedStep} of ${totalSteps}`
                      : "Partial trace snapshot",
              }
            : {}),
        };
        const content =
          format === "json"
            ? buildTraceJsonExport(telemetry, recordedEvents, options)
            : buildTraceMarkdownExport(telemetry, options);
        const mimeType =
          format === "json"
            ? "application/json;charset=utf-8"
            : "text/markdown;charset=utf-8";
        downloadTextFile(
          buildExportFilename(pattern ?? "trace", format),
          content,
          mimeType,
        );
        flashExportFeedback(
          format === "json" ? "JSON exported" : "Markdown exported",
        );
      } catch {
        flashExportFeedback("Export failed", true);
      }
    },
    [
      clampedStep,
      demoMode,
      flashExportFeedback,
      isScrubbed,
      isStreaming,
      pattern,
      prompt,
      recordedEvents,
      runDurationMs,
      totalSteps,
      totalUsage,
      traceLabel,
    ],
  );

  const handleScrubToStep = useCallback(
    (step: number) => {
      setInspectedStepKey(null);
      onScrubToStep(step);
    },
    [onScrubToStep],
  );

  const handleToggleWaterfallSpan = useCallback(
    (stepIndex: number) => {
      const nextKey = `${traceScopeKey}:${stepIndex}`;
      const isClosing = inspectedStepKey === nextKey;
      setInspectedStepKey(isClosing ? null : nextKey);
      if (!isClosing) {
        onSelectStep?.(stepIndex);
      }
    },
    [inspectedStepKey, onSelectStep, traceScopeKey],
  );

  const handleCloseSpanDetail = useCallback(() => {
    setInspectedStepKey(null);
  }, []);

  const activeScrubAgent = useMemo(() => {
    if (clampedStep <= 0) return null;
    if (isScrubbed) {
      const milestones = getStepMilestoneIndices(recordedEvents);
      const milestoneIdx = milestones[clampedStep - 1];
      const entry =
        milestoneIdx !== undefined ? recordedEvents[milestoneIdx] : undefined;
      if (
        entry &&
        (entry.event.type === "agent_end" || entry.event.type === "error")
      ) {
        return entry.event.agent;
      }
    }
    return (
      traceNodes[clampedStep - 1]?.agent ??
      traceNodes[traceNodes.length - 1]?.agent ??
      null
    );
  }, [clampedStep, isScrubbed, recordedEvents, traceNodes]);

  const scrubberValueText = `Step ${clampedStep} of ${totalSteps}${
    activeScrubAgent ? ` — ${activeScrubAgent}` : ""
  }`;
  const showReplayBar = isPlaybackActive || canReplay || totalSteps > 0;
  const isLiveStreaming = isStreaming && !isPlaybackActive;

  if (traceNodes.length === 0 && totalSteps === 0) {
    return null;
  }

  return (
    <section
      aria-label="Trace Inspector"
      className="animate-fade-in flex flex-col min-h-0 px-3.5 py-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={handleToggleOpen}
          aria-expanded={isOpen}
          aria-controls={isOpen ? `${tabBaseId}-body` : undefined}
          className="inline-flex items-center gap-2 min-h-[44px] lg:min-h-0 text-left rounded-lg px-1.5 py-1 lg:px-1 lg:py-0.5 hover:bg-black/[0.03] transition-colors"
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="text-[var(--color-text-tertiary)] shrink-0"
            aria-hidden="true"
          >
            <path d="M7.5 21 3 16.5m0 0L7.5 12M3 16.5h13.5m0-13.5L21 7.5m0 0L16.5 12M21 7.5H7.5" />
          </svg>
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--color-text-secondary)]">
            Trace Inspector
          </span>
          {isStreaming && (
            <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-medium text-blue-700">
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 rounded-full bg-blue-600 animate-pulse"
              />
              Live
            </span>
          )}
          <svg
            className={`h-3.5 w-3.5 text-[var(--color-text-tertiary)] transition-transform ${
              isOpen ? "rotate-180" : ""
            }`}
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2}
            aria-hidden="true"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M19 9l-7 7-7-7"
            />
          </svg>
        </button>

        <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-mono tabular-nums text-[var(--color-text-secondary)]">
          <div className="inline-flex flex-wrap items-center gap-1.5 rounded-lg bg-[var(--color-surface-tertiary)] px-2 py-0.5">
            <span>
              {summary.stepCount} {summary.stepCount === 1 ? "step" : "steps"}
            </span>
            {summary.wallClockMs > 0 && (
              <>
                <span
                  aria-hidden="true"
                  className="text-[var(--color-text-tertiary)]"
                >
                  &middot;
                </span>
                <span>{formatDurationCompact(summary.wallClockMs)}</span>
              </>
            )}
            {summary.totalTokens > 0 && (
              <>
                <span
                  aria-hidden="true"
                  className="text-[var(--color-text-tertiary)]"
                >
                  &middot;
                </span>
                <span>
                  {summary.inputTokens.toLocaleString()} in &middot;{" "}
                  {summary.outputTokens.toLocaleString()} out
                </span>
              </>
            )}
          </div>
          {summary.hasParallelism && summary.parallelismFactor >= 1.15 && (
            <span className="rounded-md bg-emerald-50 border border-emerald-200/80 px-1.5 py-0.5 font-sans font-semibold text-emerald-700 tabular-nums">
              {summary.parallelismFactor.toFixed(1)}&times; parallel
            </span>
          )}
        </div>
      </div>

      {isOpen && (
        <div
          id={`${tabBaseId}-body`}
          className="mt-2 -mx-0.5 -mb-0.5 p-0.5 space-y-2.5 min-h-0 max-h-[42dvh] [@media(max-height:560px)]:max-h-[28dvh] lg:max-h-[50dvh] overflow-y-auto custom-scrollbar"
        >
          {showReplayBar && (
            <TraceReplayBar
              scrubberId={`${tabBaseId}-step-scrubber`}
              isPlaybackActive={isPlaybackActive}
              isPaused={isPaused}
              isLiveStreaming={isLiveStreaming}
              speed={speed}
              canReplay={canReplay}
              clampedStep={clampedStep}
              totalSteps={totalSteps}
              scrubberValueText={scrubberValueText}
              onTogglePause={onTogglePause}
              onSpeedChange={onSpeedChange}
              onSkipToEnd={onSkipToEnd}
              onReplay={onReplay}
              onScrubToStep={handleScrubToStep}
            />
          )}

          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <div
              role="tablist"
              aria-label="Trace inspector views"
              className="inline-flex items-center gap-0.5 rounded-xl glass-strong p-0.5"
            >
              {(
                [
                  { id: "flow", label: "Flow" },
                  { id: "waterfall", label: "Waterfall" },
                  { id: "events", label: `Events (${recordedEvents.length})` },
                ] satisfies ReadonlyArray<{ id: InspectorTab; label: string }>
              ).map((tab) => {
                const selected = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    ref={(el) => {
                      tabRefs.current[tab.id] = el;
                    }}
                    id={`${tabBaseId}-tab-${tab.id}`}
                    type="button"
                    role="tab"
                    tabIndex={selected ? 0 : -1}
                    aria-selected={selected}
                    aria-controls={
                      selected ? `${tabBaseId}-panel-${tab.id}` : undefined
                    }
                    onClick={() => setActiveTab(tab.id)}
                    onKeyDown={(e) => handleTabKeyDown(e, tab.id)}
                    className={`inline-flex items-center min-h-[44px] lg:min-h-0 rounded-lg px-3 py-2 lg:px-2.5 lg:py-1 text-[11px] font-medium focus-visible:outline-offset-[-2px] transition-[background-color,color,box-shadow,scale] duration-150 motion-safe:active:scale-[0.98] ${
                      selected
                        ? "bg-[var(--color-accent)] text-white shadow-xs"
                        : "text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]"
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {recordedEvents.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => handleExport("json")}
                    aria-label="Export trace as JSON"
                    title="Download trace as JSON"
                    className="min-h-[44px] min-w-[44px] lg:min-h-0 lg:min-w-0 lg:h-[26px] inline-flex items-center justify-center rounded-md border border-[var(--color-border)] bg-white/80 hover:bg-white px-2.5 lg:px-2 text-[10px] font-medium text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] active:scale-[0.97] transition-[background-color,border-color,color,scale] duration-150"
                  >
                    JSON
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExport("md")}
                    aria-label="Export MD trace summary"
                    title="Download trace summary as Markdown"
                    className="min-h-[44px] min-w-[44px] lg:min-h-0 lg:min-w-0 lg:h-[26px] inline-flex items-center justify-center rounded-md border border-[var(--color-border)] bg-white/80 hover:bg-white px-2.5 lg:px-2 text-[10px] font-medium text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] active:scale-[0.97] transition-[background-color,border-color,color,scale] duration-150"
                  >
                    MD
                  </button>
                </>
              )}

              {onCopyShareLink && (
                <button
                  type="button"
                  onClick={onCopyShareLink}
                  aria-label={
                    shareStatus === "copied"
                      ? "Copied! Shareable link copied"
                      : shareStatus === "failed"
                        ? "Failed to copy shareable link"
                        : "Share link"
                  }
                  title="Copy shareable deep link"
                  className={`min-h-[44px] min-w-[44px] lg:min-h-0 lg:min-w-0 lg:h-[26px] inline-flex items-center justify-center rounded-md border px-2.5 lg:px-2 text-[10px] font-medium motion-safe:active:scale-[0.97] transition-[background-color,border-color,color,scale] duration-150 ${
                    shareStatus === "copied"
                      ? "text-emerald-700 border-emerald-200 bg-emerald-50/80"
                      : shareStatus === "failed"
                        ? "text-rose-700 border-rose-200 bg-rose-50/80"
                        : "border-[var(--color-border)] bg-white/80 hover:bg-blue-50 text-[var(--color-accent)]"
                  }`}
                >
                  {shareStatus === "copied"
                    ? "Copied!"
                    : shareStatus === "failed"
                      ? "Failed"
                      : "Share"}
                </button>
              )}

              <span
                role="status"
                aria-live="polite"
                className={`text-[10px] font-medium ${
                  exportFeedback
                    ? exportFeedback.isError
                      ? "text-rose-700"
                      : "text-emerald-700"
                    : "sr-only"
                }`}
              >
                {exportFeedback?.text ?? ""}
              </span>
            </div>
          </div>

          {activeTab === "flow" && (
            <div
              id={`${tabBaseId}-panel-flow`}
              role="tabpanel"
              aria-labelledby={`${tabBaseId}-tab-flow`}
            >
              {traceNodes.length === 0 ? (
                <p className="text-[11px] text-[var(--color-text-tertiary)] py-2">
                  Scrub forward or press Replay to inspect execution steps.
                </p>
              ) : (
                <AgentFlowSummary
                  traceNodes={traceNodes}
                  traceEdges={traceEdges}
                  selectedStepIndex={selectedStepIndex}
                  onSelectStep={onSelectStep}
                />
              )}
            </div>
          )}

          {activeTab === "waterfall" && (
            <TraceWaterfallPanel
              panelId={`${tabBaseId}-panel-waterfall`}
              tabId={`${tabBaseId}-tab-waterfall`}
              pattern={pattern}
              traceLabel={traceLabel}
              prompt={prompt}
              traceNodes={traceNodes}
              recordedEvents={recordedEvents}
              totalUsage={totalUsage}
              runDurationMs={runDurationMs}
              wallClockMs={summary.wallClockMs}
              lastEventElapsedMs={lastEventElapsedMs}
              selectedStepIndex={selectedStepIndex}
              inspectedStepIndex={activeInspectedStepIndex}
              onToggleStepDetail={handleToggleWaterfallSpan}
              onCloseSpanDetail={handleCloseSpanDetail}
            />
          )}

          {activeTab === "events" && (
            <TraceEventsPanel
              panelId={`${tabBaseId}-panel-events`}
              tabId={`${tabBaseId}-tab-events`}
              scopeKey={traceScopeKey}
              recordedEvents={recordedEvents}
            />
          )}

          <div
            className={`${onToggleShortcuts ? "flex" : "hidden lg:flex"} flex-wrap items-center gap-2 pt-0.5 text-[10px] text-[var(--color-text-tertiary)]`}
          >
            {!isLiveStreaming && (
              <>
                <span className="hidden lg:inline-flex items-center gap-1">
                  <kbd className="rounded bg-[var(--color-surface-tertiary)] px-1 py-0.25 font-mono text-[9px] text-[var(--color-text-secondary)]">
                    Space
                  </kbd>
                  Play / Pause
                </span>
                <span className="hidden lg:inline-flex items-center gap-1">
                  <kbd className="rounded bg-[var(--color-surface-tertiary)] px-1 py-0.25 font-mono text-[9px] text-[var(--color-text-secondary)]">
                    &larr;/&rarr;
                  </kbd>
                  Step
                </span>
              </>
            )}
            <span className="hidden lg:inline-flex items-center gap-1">
              <kbd className="rounded bg-[var(--color-surface-tertiary)] px-1 py-0.25 font-mono text-[9px] text-[var(--color-text-secondary)]">
                1–3
              </kbd>
              Tabs
            </span>
            {onToggleShortcuts && (
              <button
                type="button"
                onClick={onToggleShortcuts}
                aria-pressed={shortcutsEnabled}
                className="ml-auto inline-flex items-center justify-center min-h-[44px] lg:min-h-0 rounded-md border border-[var(--color-border)] bg-white/80 hover:bg-white px-2.5 lg:px-1.5 py-1 lg:py-0.5 text-[11px] lg:text-[10px] font-medium text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] transition-colors"
              >
                Shortcuts: {shortcutsEnabled ? "On" : "Off"}
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
});
