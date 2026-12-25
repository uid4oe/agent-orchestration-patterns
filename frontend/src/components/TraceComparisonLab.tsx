import { memo, useCallback, useEffect, useId, useMemo, useState } from "react";
import { formatPatternLabel } from "../data/pattern-content.ts";
import { usePatternTraces } from "../hooks/usePatternTraces.ts";
import type { ShareStatus } from "../types.ts";
import { formatDurationCompact } from "../utils/format.ts";
import {
  analyzeDemoTrace,
  compareTraceTelemetry,
  CURATED_COMPARISON_PRESETS,
} from "../utils/trace-analytics.ts";
import {
  ComparisonMetricCard,
  PatternTraceSelectorCard,
  SynchronizedWaterfallCard,
} from "./ComparisonCards.tsx";

export interface TraceComparisonLabProps {
  leftPattern: string;
  rightPattern: string;
  compareTraces?: readonly [string | null, string | null] | null;
  onChangePair: (left: string, right: string) => void;
  onChangeCompareTraces?: (
    traces: readonly [string | null, string | null] | null,
  ) => void;
  onExplorePattern: (pattern: string, traceId?: string, prompt?: string) => void;
  onCopyShareLink?: () => void;
  shareStatus?: ShareStatus;
  demoMode?: boolean;
}

export const TraceComparisonLab = memo(function TraceComparisonLab({
  leftPattern,
  rightPattern,
  compareTraces,
  onChangePair,
  onChangeCompareTraces,
  onExplorePattern,
  onCopyShareLink,
  shareStatus = "idle",
  demoMode = true,
}: TraceComparisonLabProps) {
  const idBase = useId();
  const [labAnnouncement, setLabAnnouncement] = useState("");
  const leftControlledId =
    compareTraces === undefined ? undefined : (compareTraces?.[0] ?? null);
  const rightControlledId =
    compareTraces === undefined ? undefined : (compareTraces?.[1] ?? null);

  const leftHook = usePatternTraces(leftPattern, leftControlledId);
  const rightHook = usePatternTraces(rightPattern, rightControlledId);

  const leftDefaultId = leftHook.state.traces[0]?.id ?? null;
  const rightDefaultId = rightHook.state.traces[0]?.id ?? null;
  const leftSelectedId = leftHook.selectedTrace?.id ?? null;
  const rightSelectedId = rightHook.selectedTrace?.id ?? null;

  useEffect(() => {
    if (!onChangeCompareTraces || !compareTraces) return;
    const [rawLeft, rawRight] = compareTraces;

    const hasInvalidSlot =
      leftHook.isInvalidControlled || rightHook.isInvalidControlled;
    const hasNullSlot = rawLeft === null || rawRight === null;
    const bothLoaded = leftHook.hasLoaded && rightHook.hasLoaded;
    const neitherLoading = !leftHook.state.loading && !rightHook.state.loading;

    if (hasInvalidSlot && neitherLoading) {
      const resolvedLeft = leftHook.hasLoaded ? leftSelectedId : rawLeft;
      const resolvedRight = rightHook.hasLoaded ? rightSelectedId : rawRight;
      if (
        bothLoaded &&
        resolvedLeft === leftDefaultId &&
        resolvedRight === rightDefaultId
      ) {
        onChangeCompareTraces(null);
        return;
      }
      if (resolvedLeft !== rawLeft || resolvedRight !== rawRight) {
        onChangeCompareTraces([resolvedLeft, resolvedRight]);
      }
      return;
    }

    if (hasNullSlot && bothLoaded) {
      const resolvedLeft = leftSelectedId;
      const resolvedRight = rightSelectedId;
      if (
        resolvedLeft === leftDefaultId &&
        resolvedRight === rightDefaultId
      ) {
        onChangeCompareTraces(null);
        return;
      }
      if (resolvedLeft !== rawLeft || resolvedRight !== rawRight) {
        onChangeCompareTraces([resolvedLeft, resolvedRight]);
      }
    }
  }, [
    compareTraces,
    leftDefaultId,
    leftHook.hasLoaded,
    leftHook.isInvalidControlled,
    leftHook.state.loading,
    leftSelectedId,
    onChangeCompareTraces,
    rightDefaultId,
    rightHook.hasLoaded,
    rightHook.isInvalidControlled,
    rightHook.state.loading,
    rightSelectedId,
  ]);

  const comparison = useMemo(() => {
    if (!leftHook.selectedTrace || !rightHook.selectedTrace) {
      return null;
    }
    const leftSummary = analyzeDemoTrace(leftHook.selectedTrace);
    const rightSummary = analyzeDemoTrace(rightHook.selectedTrace);
    return compareTraceTelemetry(leftSummary, rightSummary);
  }, [leftHook.selectedTrace, rightHook.selectedTrace]);

  const isIdenticalTrace = Boolean(
    leftHook.selectedTrace &&
      rightHook.selectedTrace &&
      leftHook.selectedTrace.id === rightHook.selectedTrace.id &&
      leftPattern === rightPattern,
  );

  const {
    setSelectedTraceId: setLeftSelectedTraceId,
    clearSelectedTraceId: clearLeftSelectedTraceId,
    hasLoaded: leftHasLoaded,
  } = leftHook;
  const {
    setSelectedTraceId: setRightSelectedTraceId,
    clearSelectedTraceId: clearRightSelectedTraceId,
    hasLoaded: rightHasLoaded,
  } = rightHook;

  const handleLeftPatternChange = useCallback(
    (nextLeft: string) => {
      if (nextLeft !== leftPattern) {
        clearLeftSelectedTraceId(nextLeft);
      }
      onChangePair(nextLeft, rightPattern);
    },
    [clearLeftSelectedTraceId, leftPattern, onChangePair, rightPattern],
  );

  const handleRightPatternChange = useCallback(
    (nextRight: string) => {
      if (nextRight !== rightPattern) {
        clearRightSelectedTraceId(nextRight);
      }
      onChangePair(leftPattern, nextRight);
    },
    [clearRightSelectedTraceId, leftPattern, onChangePair, rightPattern],
  );

  const handleLeftTraceChange = useCallback(
    (nextLeftId: string) => {
      setLeftSelectedTraceId(nextLeftId);
      if (!onChangeCompareTraces || !nextLeftId) return;
      const resolvedRight: string | null =
        rightSelectedId ?? compareTraces?.[1] ?? null;
      const bothLoaded = leftHasLoaded && rightHasLoaded;
      const isDefault =
        bothLoaded &&
        nextLeftId === leftDefaultId &&
        resolvedRight === rightDefaultId;
      onChangeCompareTraces(isDefault ? null : [nextLeftId, resolvedRight]);
    },
    [
      compareTraces,
      leftDefaultId,
      leftHasLoaded,
      onChangeCompareTraces,
      rightDefaultId,
      rightHasLoaded,
      rightSelectedId,
      setLeftSelectedTraceId,
    ],
  );

  const handleRightTraceChange = useCallback(
    (nextRightId: string) => {
      setRightSelectedTraceId(nextRightId);
      if (!onChangeCompareTraces || !nextRightId) return;
      const resolvedLeft: string | null =
        leftSelectedId ?? compareTraces?.[0] ?? null;
      const bothLoaded = leftHasLoaded && rightHasLoaded;
      const isDefault =
        bothLoaded &&
        resolvedLeft === leftDefaultId &&
        nextRightId === rightDefaultId;
      onChangeCompareTraces(isDefault ? null : [resolvedLeft, nextRightId]);
    },
    [
      compareTraces,
      leftDefaultId,
      leftHasLoaded,
      leftSelectedId,
      onChangeCompareTraces,
      rightDefaultId,
      rightHasLoaded,
      setRightSelectedTraceId,
    ],
  );

  const handleSwap = () => {
    if (leftPattern === rightPattern) {
      const leftId =
        leftHook.state.selectedTraceId || compareTraces?.[0] || null;
      const rightId =
        rightHook.state.selectedTraceId || compareTraces?.[1] || null;
      if (leftId !== rightId) {
        if (rightId) setLeftSelectedTraceId(rightId);
        if (leftId) setRightSelectedTraceId(leftId);
        onChangeCompareTraces?.([rightId, leftId]);
      }
    } else {
      const leftId = leftHook.state.selectedTraceId;
      const rightId = rightHook.state.selectedTraceId;
      if (rightId) setLeftSelectedTraceId(rightId, rightPattern);
      if (leftId) setRightSelectedTraceId(leftId, leftPattern);
    }
    onChangePair(rightPattern, leftPattern);
    setLabAnnouncement(
      `Swapped comparison: ${formatPatternLabel(rightPattern)} vs ${formatPatternLabel(leftPattern)}`,
    );
  };

  const shareButtonLabel =
    shareStatus === "copied"
      ? "Copied!"
      : shareStatus === "failed"
        ? "Copy failed"
        : "Copy link";
  const shareButtonClass =
    shareStatus === "copied"
      ? "text-emerald-700 border-emerald-200 bg-emerald-50/80"
      : shareStatus === "failed"
        ? "text-rose-700 border-rose-200 bg-rose-50/80"
        : "border-[var(--color-border)] bg-white/80 hover:bg-white text-[var(--color-accent)]";

  const errorItems: Array<{
    side: "Pattern A" | "Pattern B";
    patternLabel: string;
    message: string;
    retry: () => void;
  }> = [];
  if (leftHook.state.error) {
    errorItems.push({
      side: "Pattern A",
      patternLabel: formatPatternLabel(leftPattern),
      message: leftHook.state.error,
      retry: leftHook.retry,
    });
  }
  if (rightHook.state.error) {
    errorItems.push({
      side: "Pattern B",
      patternLabel: formatPatternLabel(rightPattern),
      message: rightHook.state.error,
      retry: rightHook.retry,
    });
  }

  const emptySides: Array<{
    side: "Pattern A" | "Pattern B";
    patternLabel: string;
  }> = [];
  if (
    leftHasLoaded &&
    !leftHook.state.error &&
    leftHook.state.traces.length === 0
  ) {
    emptySides.push({
      side: "Pattern A",
      patternLabel: formatPatternLabel(leftPattern),
    });
  }
  if (
    rightHasLoaded &&
    !rightHook.state.error &&
    rightHook.state.traces.length === 0
  ) {
    emptySides.push({
      side: "Pattern B",
      patternLabel: formatPatternLabel(rightPattern),
    });
  }

  return (
    <section aria-labelledby={`${idBase}-heading`} className="space-y-4">
      <span
        data-testid="lab-announcement"
        className="sr-only"
        role="status"
        aria-live="polite"
      >
        {labAnnouncement}
      </span>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2
            id={`${idBase}-heading`}
            className="text-base sm:text-lg font-semibold text-[var(--color-text-primary)] tracking-tight"
          >
            Side-by-Side Trace Comparison
          </h2>
          <p className="text-xs text-[var(--color-text-secondary)] mt-0.5">
            Compare real recorded trace telemetry on a shared wall-clock timeline: LLM calls, token split, parallelism speedup, and quality loops.
          </p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {onCopyShareLink && (
            <button
              type="button"
              onClick={onCopyShareLink}
              className={`inline-flex items-center gap-1 min-h-[44px] lg:min-h-0 rounded-lg border px-3 py-2 lg:px-2.5 lg:py-1 text-[11px] font-medium active:scale-[0.97] transition-[background-color,border-color,color,scale] duration-150 ${shareButtonClass}`}
            >
              {shareButtonLabel}
            </button>
          )}
          <button
            type="button"
            onClick={handleSwap}
            className="inline-flex items-center gap-1.5 min-h-[44px] lg:min-h-0 rounded-lg border border-[var(--color-border)] bg-white/80 hover:bg-white px-3 py-2 lg:px-2.5 lg:py-1 text-[11px] font-medium text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] active:scale-[0.97] transition-[background-color,border-color,color,scale] duration-150"
          >
            <svg
              width="12"
              height="12"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M2.5 5.5h11M10.5 2.5l3 3-3 3M13.5 10.5h-11M5.5 7.5l-3 3 3 3" />
            </svg>
            <span>Swap A / B</span>
          </button>
        </div>
      </div>

      <div
        role="group"
        aria-label="Curated pattern comparisons"
        className="flex flex-wrap gap-1.5"
      >
        {CURATED_COMPARISON_PRESETS.map((preset) => {
          const isActive =
            leftPattern === preset.leftPattern &&
            rightPattern === preset.rightPattern;
          return (
            <button
              key={preset.id}
              type="button"
              aria-pressed={isActive}
              onClick={() => {
                if (preset.leftPattern !== leftPattern) {
                  clearLeftSelectedTraceId(preset.leftPattern);
                }
                if (preset.rightPattern !== rightPattern) {
                  clearRightSelectedTraceId(preset.rightPattern);
                }
                onChangePair(preset.leftPattern, preset.rightPattern);
                setLabAnnouncement(
                  `Comparing ${formatPatternLabel(preset.leftPattern)} vs ${formatPatternLabel(preset.rightPattern)}`,
                );
              }}
              title={preset.tagline}
              className={`inline-flex items-center min-h-[44px] lg:min-h-0 rounded-full px-3.5 py-2 lg:px-3 lg:py-1.5 text-xs font-medium motion-safe:active:scale-[0.98] transition-[background-color,border-color,color,box-shadow,scale] duration-150 ${
                isActive
                  ? "border border-transparent bg-[var(--color-accent)] text-white shadow-sm shadow-blue-500/20"
                  : "border border-[var(--color-border)] bg-white/80 hover:bg-white hover:border-slate-300 text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]"
              }`}
            >
              {preset.label}
            </button>
          );
        })}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <PatternTraceSelectorCard
          sideLabel="Pattern A"
          scenarioLabel="Scenario A"
          accent="blue"
          patternSelectId={`${idBase}-left-pattern`}
          patternSelectName="compare-pattern-a"
          scenarioSelectId={`${idBase}-left-trace`}
          scenarioSelectName="compare-trace-a"
          patternName={leftPattern}
          tracesState={leftHook.state}
          onPatternChange={handleLeftPatternChange}
          onScenarioChange={handleLeftTraceChange}
        />
        <PatternTraceSelectorCard
          sideLabel="Pattern B"
          scenarioLabel="Scenario B"
          accent="violet"
          patternSelectId={`${idBase}-right-pattern`}
          patternSelectName="compare-pattern-b"
          scenarioSelectId={`${idBase}-right-trace`}
          scenarioSelectName="compare-trace-b"
          patternName={rightPattern}
          tracesState={rightHook.state}
          onPatternChange={handleRightPatternChange}
          onScenarioChange={handleRightTraceChange}
        />
      </div>

      {(leftHook.state.loading || rightHook.state.loading) && (
        <div
          role="status"
          className="rounded-2xl border border-[var(--color-border-light)] glass-card p-6 text-center text-xs text-[var(--color-text-secondary)] animate-pulse"
        >
          Loading recorded trace telemetry…
        </div>
      )}

      {errorItems.length > 0 && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700"
        >
          {errorItems.length === 1 && errorItems[0] ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                <strong className="font-semibold">
                  {errorItems[0].side} ({errorItems[0].patternLabel}):
                </strong>{" "}
                {errorItems[0].message}
              </span>
              <button
                type="button"
                onClick={errorItems[0].retry}
                className="shrink-0 inline-flex items-center min-h-[44px] lg:min-h-0 rounded-lg bg-red-600 hover:bg-red-700 px-3 py-2 lg:py-1 text-[11px] font-medium text-white transition-colors"
              >
                Retry
              </button>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold">
                  Failed to load demo traces for both patterns
                </span>
                <button
                  type="button"
                  onClick={() => {
                    for (const item of errorItems) {
                      item.retry();
                    }
                  }}
                  className="shrink-0 inline-flex items-center min-h-[44px] lg:min-h-0 rounded-lg bg-red-600 hover:bg-red-700 px-3 py-2 lg:py-1 text-[11px] font-medium text-white transition-colors"
                >
                  Retry All
                </button>
              </div>
              <ul className="space-y-1.5 border-t border-red-200/80 pt-2">
                {errorItems.map((item) => (
                  <li
                    key={item.side}
                    className="flex flex-wrap items-center justify-between gap-2"
                  >
                    <span>
                      <strong className="font-semibold">
                        {item.side} ({item.patternLabel}):
                      </strong>{" "}
                      {item.message}
                    </span>
                    <button
                      type="button"
                      onClick={item.retry}
                      className="shrink-0 inline-flex items-center min-h-[44px] lg:min-h-0 rounded-lg border border-red-300 bg-white/85 hover:bg-white px-3 py-2 lg:px-2.5 lg:py-0.5 text-[11px] font-medium text-red-700 transition-colors"
                    >
                      Retry {item.side}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {emptySides.length > 0 && (
        <div
          role="status"
          className="rounded-2xl border border-[var(--color-border-light)] glass-card p-5 text-center text-xs text-[var(--color-text-secondary)]"
        >
          No recorded demo traces are available for{" "}
          {emptySides
            .map((item) => `${item.side} (${item.patternLabel})`)
            .join(" or ")}
          . Choose another pattern to contrast trace telemetry.
        </div>
      )}

      {comparison && (
        <div className="space-y-3 animate-fade-in">
          <div className="rounded-2xl border border-[var(--color-border)] glass-card p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--color-text-secondary)]">
                Head-to-Head Telemetry Takeaways
              </h3>
              <div className="flex items-center gap-3 text-[10px] text-[var(--color-text-secondary)]">
                <span className="inline-flex items-center gap-1">
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 rounded-full bg-blue-600"
                  />
                  <span>{comparison.leftDisplayName}</span>
                </span>
                <span className="inline-flex items-center gap-1">
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 rounded-full bg-violet-600"
                  />
                  <span>{comparison.rightDisplayName}</span>
                </span>
              </div>
            </div>

            {isIdenticalTrace ? (
              <p
                role="status"
                className="rounded-xl border border-[var(--color-border-light)] bg-white/75 px-3.5 py-2.5 text-xs text-[var(--color-text-secondary)] leading-relaxed"
              >
                Comparing the same scenario on both sides &mdash; choose another
                scenario or pattern to contrast telemetry.
              </p>
            ) : (
              <>
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 text-[11px]">
                  <ComparisonMetricCard
                    title="Wall-Clock Latency"
                    leftLabel={comparison.leftDisplayName}
                    rightLabel={comparison.rightDisplayName}
                    leftPct={Math.max(
                      4,
                      Math.round(
                        (comparison.left.wallClockMs /
                          comparison.maxWallClockMs) *
                          100,
                      ),
                    )}
                    rightPct={Math.max(
                      4,
                      Math.round(
                        (comparison.right.wallClockMs /
                          comparison.maxWallClockMs) *
                          100,
                      ),
                    )}
                    leftValue={formatDurationCompact(
                      comparison.left.wallClockMs,
                    )}
                    rightValue={formatDurationCompact(
                      comparison.right.wallClockMs,
                    )}
                    valueWidthClass="min-w-[56px]"
                  />

                  <ComparisonMetricCard
                    title="Total Token Spend"
                    leftLabel={comparison.leftDisplayName}
                    rightLabel={comparison.rightDisplayName}
                    leftPct={Math.max(
                      4,
                      Math.round(
                        (comparison.left.totalTokens /
                          comparison.maxTotalTokens) *
                          100,
                      ),
                    )}
                    rightPct={Math.max(
                      4,
                      Math.round(
                        (comparison.right.totalTokens /
                          comparison.maxTotalTokens) *
                          100,
                      ),
                    )}
                    leftValue={comparison.left.totalTokens.toLocaleString()}
                    rightValue={comparison.right.totalTokens.toLocaleString()}
                    valueWidthClass="min-w-[56px]"
                  />

                  <ComparisonMetricCard
                    title="LLM Calls & Parallelism"
                    leftLabel={comparison.leftDisplayName}
                    rightLabel={comparison.rightDisplayName}
                    leftPct={Math.max(
                      8,
                      Math.round(
                        (comparison.left.llmCalls / comparison.maxLlmCalls) *
                          100,
                      ),
                    )}
                    rightPct={Math.max(
                      8,
                      Math.round(
                        (comparison.right.llmCalls / comparison.maxLlmCalls) *
                          100,
                      ),
                    )}
                    leftValue={`${comparison.left.llmCalls} (${comparison.left.parallelismFactor.toFixed(1)}\u00D7)`}
                    rightValue={`${comparison.right.llmCalls} (${comparison.right.parallelismFactor.toFixed(1)}\u00D7)`}
                    valueWidthClass="min-w-[76px]"
                  />
                </div>

                {comparison.insights.length > 0 && (
                  <ul className="space-y-1 pt-1 border-t border-[var(--color-border-light)] max-w-4xl">
                    {comparison.insights.map((insight) => (
                      <li
                        key={insight}
                        className="flex items-start gap-2 text-xs text-[var(--color-text-secondary)] leading-relaxed"
                      >
                        <span
                          aria-hidden="true"
                          className="w-1.5 h-1.5 rounded-full bg-[var(--color-accent)] mt-[7px] shrink-0"
                        />
                        <span>{insight}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
            <SynchronizedWaterfallCard
              sideLabel="Pattern A"
              displayName={comparison.leftDisplayName}
              accentBadgeClass="bg-blue-100 text-blue-700"
              summary={comparison.left}
              maxWallClockMs={comparison.maxWallClockMs}
              selectedTraceId={leftHook.state.selectedTraceId}
              demoMode={demoMode}
              onExplorePattern={onExplorePattern}
            />
            <SynchronizedWaterfallCard
              sideLabel="Pattern B"
              displayName={comparison.rightDisplayName}
              accentBadgeClass="bg-violet-100 text-violet-700"
              summary={comparison.right}
              maxWallClockMs={comparison.maxWallClockMs}
              selectedTraceId={rightHook.state.selectedTraceId}
              demoMode={demoMode}
              onExplorePattern={onExplorePattern}
            />
          </div>
        </div>
      )}
    </section>
  );
});
