import { memo } from "react";
import {
  formatPatternLabel,
  getPatternContent,
  PATTERN_ORDER,
} from "../data/pattern-content.ts";
import type { PatternTracesState } from "../hooks/usePatternTraces.ts";
import { formatDurationCompact } from "../utils/format.ts";
import {
  formatStepDisambiguator,
  type TraceTelemetrySummary,
} from "../utils/trace-analytics.ts";
import { AgentAvatar, getAgentColors } from "./AgentAvatar.tsx";
import { PatternIcon } from "./PatternIcon.tsx";
import { TokenSplitBar, WaterfallBarTrack } from "./TracePrimitives.tsx";

function SelectChevron() {
  return (
    <svg
      className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[var(--color-text-tertiary)]"
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={2}
      aria-hidden="true"
    >
      <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
    </svg>
  );
}

const SELECTOR_ACCENT_STYLES = {
  blue: {
    card: "border-blue-200/80 bg-blue-50/45",
    label: "text-blue-700",
  },
  violet: {
    card: "border-violet-200/80 bg-violet-50/45",
    label: "text-violet-700",
  },
} as const;

export interface PatternTraceSelectorCardProps {
  sideLabel: "Pattern A" | "Pattern B";
  scenarioLabel: "Scenario A" | "Scenario B";
  accent: "blue" | "violet";
  patternSelectId: string;
  patternSelectName: string;
  scenarioSelectId: string;
  scenarioSelectName: string;
  patternName: string;
  tracesState: PatternTracesState;
  onPatternChange: (nextPattern: string) => void;
  onScenarioChange: (nextTraceId: string) => void;
}

export const PatternTraceSelectorCard = memo(function PatternTraceSelectorCard({
  sideLabel,
  scenarioLabel,
  accent,
  patternSelectId,
  patternSelectName,
  scenarioSelectId,
  scenarioSelectName,
  patternName,
  tracesState,
  onPatternChange,
  onScenarioChange,
}: PatternTraceSelectorCardProps) {
  const accentStyle = SELECTOR_ACCENT_STYLES[accent];

  return (
    <div
      className={`rounded-xl border ${accentStyle.card} p-3 grid grid-cols-1 sm:grid-cols-[minmax(140px,1fr)_minmax(0,1.5fr)] gap-2.5`}
    >
      <div className="flex flex-col gap-1 min-w-0">
        <label
          htmlFor={patternSelectId}
          className={`text-[10px] font-semibold uppercase tracking-wider ${accentStyle.label}`}
        >
          {sideLabel}
        </label>
        <div className="relative">
          <select
            id={patternSelectId}
            name={patternSelectName}
            value={patternName}
            onChange={(e) => onPatternChange(e.target.value)}
            className="appearance-none w-full min-h-[44px] lg:min-h-0 rounded-lg border border-[var(--color-border-control)] hover:border-slate-500 bg-white px-2.5 pr-8 py-2 lg:py-1.5 text-xs font-medium text-[var(--color-text-primary)] cursor-pointer transition-colors"
          >
            {PATTERN_ORDER.map((name) => (
              <option key={name} value={name}>
                {formatPatternLabel(name)}
              </option>
            ))}
          </select>
          <SelectChevron />
        </div>
      </div>
      <div className="flex flex-col gap-1 min-w-0">
        <label
          htmlFor={scenarioSelectId}
          className="text-[10px] font-semibold uppercase tracking-wider text-[var(--color-text-tertiary)]"
        >
          {scenarioLabel}
        </label>
        <div className="relative">
          <select
            id={scenarioSelectId}
            name={scenarioSelectName}
            value={tracesState.selectedTraceId}
            disabled={tracesState.loading || tracesState.traces.length === 0}
            onChange={(e) => onScenarioChange(e.target.value)}
            className="appearance-none w-full min-h-[44px] lg:min-h-0 rounded-lg border border-[var(--color-border-control)] hover:border-slate-500 bg-white px-2.5 pr-8 py-2 lg:py-1.5 text-xs text-[var(--color-text-primary)] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
          >
            {tracesState.loading ? (
              <option value="">Loading scenarios…</option>
            ) : tracesState.traces.length === 0 ? (
              <option value="">No scenarios available</option>
            ) : (
              tracesState.traces.map((trace) => (
                <option key={trace.id} value={trace.id}>
                  {trace.label}
                </option>
              ))
            )}
          </select>
          <SelectChevron />
        </div>
      </div>
    </div>
  );
});

const COMPARE_WATERFALL_GRID_CLASS =
  "grid grid-cols-[minmax(88px,112px)_minmax(0,1fr)_44px_52px] sm:grid-cols-[minmax(108px,136px)_minmax(0,1fr)_48px_58px] items-center gap-1.5 sm:gap-2";

export interface ComparisonMetricCardProps {
  title: string;
  leftLabel: string;
  rightLabel: string;
  leftPct: number;
  rightPct: number;
  leftValue: string;
  rightValue: string;
  valueWidthClass?: string;
}

export const ComparisonMetricCard = memo(function ComparisonMetricCard({
  title,
  leftLabel,
  rightLabel,
  leftPct,
  rightPct,
  leftValue,
  rightValue,
  valueWidthClass = "min-w-[56px]",
}: ComparisonMetricCardProps) {
  return (
    <div className="rounded-xl bg-white/75 border border-[var(--color-border-light)] p-2.5 space-y-1.5">
      <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--color-text-tertiary)]">
        {title}
      </div>
      <div className="space-y-1">
        {[
          {
            label: leftLabel,
            pct: leftPct,
            value: leftValue,
            barClass: "bg-blue-600",
          },
          {
            label: rightLabel,
            pct: rightPct,
            value: rightValue,
            barClass: "bg-violet-600",
          },
        ].map((row, idx) => (
          <div key={`${title}-${idx}`} className="flex items-center gap-2">
            <span
              className="w-24 sm:w-[112px] truncate font-medium text-[var(--color-text-primary)]"
              title={row.label}
            >
              {row.label}
            </span>
            <div className="flex-1 h-2 rounded-full bg-slate-200/65 overflow-hidden">
              <div
                className={`h-full rounded-full transition-[width] duration-300 ease-out ${row.barClass}`}
                style={{ width: `${row.pct}%` }}
              />
            </div>
            <span
              className={`${valueWidthClass} shrink-0 text-right font-mono tabular-nums whitespace-nowrap text-[var(--color-text-secondary)]`}
            >
              {row.value}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
});

export interface SynchronizedWaterfallCardProps {
  sideLabel: "Pattern A" | "Pattern B";
  displayName: string;
  accentBadgeClass: string;
  summary: TraceTelemetrySummary;
  maxWallClockMs: number;
  selectedTraceId: string;
  demoMode: boolean;
  onExplorePattern: (pattern: string, traceId?: string, prompt?: string) => void;
}

export const SynchronizedWaterfallCard = memo(function SynchronizedWaterfallCard({
  sideLabel,
  displayName,
  accentBadgeClass,
  summary,
  maxWallClockMs,
  selectedTraceId,
  demoMode,
  onExplorePattern,
}: SynchronizedWaterfallCardProps) {
  const patternMeta = getPatternContent(summary.pattern);
  const loopCount = summary.retryCount + summary.critiqueLoopCount;
  const ctaButtonClass =
    sideLabel === "Pattern A"
      ? "bg-blue-50/90 text-blue-700 border border-blue-200/80 hover:bg-blue-600 hover:text-white hover:border-blue-600"
      : "bg-violet-50/90 text-violet-700 border border-violet-200/80 hover:bg-violet-700 hover:text-white hover:border-violet-700";

  return (
    <div className="rounded-2xl border border-[var(--color-border)] glass-card p-4 flex flex-col gap-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h3 className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
              <span
                className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${accentBadgeClass}`}
              >
                {sideLabel}
              </span>
              <span className="sr-only"> &mdash; </span>
              <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--color-text-primary)]">
                <PatternIcon
                  pattern={summary.pattern}
                  size="sm"
                  className="text-[var(--color-accent)]"
                />
                <span>{displayName}</span>
              </span>
            </h3>
            {summary.hasParallelism && summary.parallelismFactor >= 1.15 && (
              <span className="whitespace-nowrap rounded-md bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 tabular-nums">
                {summary.parallelismFactor.toFixed(1)}&times; parallel
              </span>
            )}
          </div>
          <p
            className="text-[11px] text-[var(--color-text-secondary)] mt-1 line-clamp-1"
            title={summary.prompt}
          >
            {summary.label} &mdash; &ldquo;{summary.prompt}&rdquo;
          </p>
        </div>

        <button
          type="button"
          aria-label={
            demoMode
              ? `Run Trace: ${displayName} (${summary.label})`
              : `Try Prompt: ${displayName} (${summary.label})`
          }
          onClick={() =>
            onExplorePattern(summary.pattern, selectedTraceId, summary.prompt)
          }
          className={`shrink-0 inline-flex items-center min-h-[44px] lg:min-h-0 rounded-lg px-3 py-2 lg:px-2.5 lg:py-1 text-[11px] font-medium active:scale-[0.98] transition-[background-color,border-color,color,scale] duration-150 ${ctaButtonClass}`}
        >
          {demoMode ? "Run Trace \u2192" : "Try Prompt \u2192"}
        </button>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-2 2xl:grid-cols-4 gap-2 text-[11px]">
        <div className="rounded-xl bg-white/80 border border-[var(--color-border-light)] px-2.5 py-2 flex flex-col justify-between">
          <div>
            <div className="text-[10px] uppercase tracking-wider text-[var(--color-text-tertiary)]">
              LLM Calls
            </div>
            <div className="font-mono tabular-nums text-sm font-semibold text-[var(--color-text-primary)] mt-0.5">
              {summary.llmCalls}
            </div>
          </div>
          <div className="text-[10px] text-[var(--color-text-tertiary)] tabular-nums mt-1">
            {summary.steps.length}{" "}
            {summary.steps.length === 1 ? "agent step" : "agent steps"}
          </div>
        </div>
        <div className="rounded-xl bg-white/80 border border-[var(--color-border-light)] px-2.5 py-2 flex flex-col justify-between">
          <div>
            <div className="text-[10px] uppercase tracking-wider text-[var(--color-text-tertiary)]">
              Wall-Clock
            </div>
            <div className="font-mono tabular-nums text-sm font-semibold text-[var(--color-text-primary)] mt-0.5">
              {formatDurationCompact(summary.wallClockMs)}
            </div>
          </div>
          {summary.timeSavedMs > 0 ? (
            <div className="text-[10px] text-emerald-700 font-medium tabular-nums mt-1">
              {formatDurationCompact(summary.cumulativeAgentMs)} compute
            </div>
          ) : (
            <div className="text-[10px] text-[var(--color-text-tertiary)] mt-1">
              End-to-end
            </div>
          )}
        </div>
        <div className="rounded-xl bg-white/80 border border-[var(--color-border-light)] px-2.5 py-2 flex flex-col justify-between">
          <div>
            <div className="text-[10px] uppercase tracking-wider text-[var(--color-text-tertiary)]">
              Total Tokens
            </div>
            <div className="font-mono tabular-nums text-sm font-semibold text-[var(--color-text-primary)] mt-0.5">
              {summary.totalTokens.toLocaleString()}
            </div>
          </div>
          <div className="mt-1">
            <TokenSplitBar
              inputTokens={summary.inputTokens}
              outputTokens={summary.outputTokens}
              title={`${summary.inputTokens.toLocaleString()} input / ${summary.outputTokens.toLocaleString()} output`}
            />
            <div className="text-[10px] font-mono text-[var(--color-text-tertiary)] tabular-nums mt-0.5 leading-snug">
              {summary.inputTokens.toLocaleString()} in &middot;{" "}
              {summary.outputTokens.toLocaleString()} out
            </div>
          </div>
        </div>
        <div className="rounded-xl bg-white/80 border border-[var(--color-border-light)] px-2.5 py-2 flex flex-col justify-between">
          <div>
            <div className="text-[10px] uppercase tracking-wider text-[var(--color-text-tertiary)]">
              Handoffs / Loops
            </div>
            <div className="font-mono tabular-nums text-sm font-semibold text-[var(--color-text-primary)] mt-0.5">
              {summary.handoffCount}
            </div>
          </div>
          <div
            className={`text-[10px] mt-1 tabular-nums ${
              loopCount > 0
                ? "font-medium text-amber-700"
                : "text-[var(--color-text-tertiary)]"
            }`}
          >
            {loopCount > 0
              ? `(${loopCount} ${loopCount === 1 ? "loop" : "loops"})`
              : "No retries"}
          </div>
        </div>
      </div>

      <div className="space-y-1.5 flex-1">
        <div className="flex items-center justify-between text-[10px] text-[var(--color-text-tertiary)] font-mono tabular-nums">
          <span>Synchronized Waterfall (0ms)</span>
          <span>Shared scale: {formatDurationCompact(maxWallClockMs)}</span>
        </div>
        <div
          className={`${COMPARE_WATERFALL_GRID_CLASS} pb-1 text-[10px] font-semibold uppercase tracking-wider text-[var(--color-text-tertiary)] border-b border-[var(--color-border-light)]`}
        >
          <span>Agent</span>
          <span>Timeline</span>
          <span className="text-right">Time</span>
          <span className="text-right">Tokens</span>
        </div>
        <div className="space-y-0.5">
          {summary.steps.map((step) => {
            const leftPct = Math.min(
              95,
              (step.startOffsetMs / maxWallClockMs) * 100,
            );
            const widthPct = Math.max(
              3,
              Math.min(100 - leftPct, (step.durationMs / maxWallClockMs) * 100),
            );
            const colors = getAgentColors(step.role, step.agent);
            const stepTag = formatStepDisambiguator(
              step.agent,
              step.role,
              step.meta,
            );

            return (
              <div
                key={`cmp-${sideLabel}-${summary.pattern}-${step.stepIndex}`}
                className={`${COMPARE_WATERFALL_GRID_CLASS} rounded-md px-1 -mx-1 py-0.5 text-[10px] hover:bg-black/[0.025] transition-colors`}
              >
                <div className="flex items-center gap-1 min-w-0">
                  <AgentAvatar name={step.agent} role={step.role} size="sm" />
                  <span className="font-medium text-[var(--color-text-primary)] truncate">
                    {step.agent}
                  </span>
                  {stepTag && (
                    <span className="shrink-0 rounded bg-slate-100 px-1 py-0.25 text-[10px] font-medium text-[var(--color-text-secondary)]">
                      {stepTag}
                    </span>
                  )}
                </div>
                <WaterfallBarTrack
                  leftPct={leftPct}
                  widthPct={widthPct}
                  barClassName={colors.bar}
                  title={`${step.agent}: +${formatDurationCompact(step.startOffsetMs)} for ${formatDurationCompact(step.durationMs)} (${step.inputTokens} in / ${step.outputTokens} out)`}
                />
                <span className="text-right font-mono text-[10px] text-[var(--color-text-secondary)] tabular-nums whitespace-nowrap">
                  {formatDurationCompact(step.durationMs)}
                </span>
                <span className="text-right font-mono text-[10px] text-[var(--color-text-secondary)] tabular-nums whitespace-nowrap">
                  {step.totalTokens.toLocaleString()}t
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {patternMeta && (
        <dl className="mt-auto grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-[var(--color-border-light)] text-[11px]">
          <div>
            <dt className="text-[10px] uppercase tracking-wider text-[var(--color-text-tertiary)]">
              Best For
            </dt>
            <dd className="text-[var(--color-text-primary)] mt-0.5">
              {patternMeta.comparison.bestFor}
            </dd>
          </div>
          <div>
            <dt className="text-[10px] uppercase tracking-wider text-[var(--color-text-tertiary)]">
              Primary Tradeoff
            </dt>
            <dd className="text-[var(--color-text-secondary)] mt-0.5">
              {patternMeta.comparison.primaryTradeoff}
            </dd>
          </div>
        </dl>
      )}
    </div>
  );
});
