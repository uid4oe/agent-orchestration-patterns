import { memo } from "react";
import {
  formatPatternLabel,
  ORDERED_PATTERNS,
  type PatternGoalTag,
} from "../data/pattern-content.ts";
import { PatternIcon } from "./PatternIcon.tsx";

export interface MatrixRowTone {
  primaryText: string;
  secondaryText: string;
  tableRowClass: string;
  mobileCardClass: string;
}

export function resolveMatrixRowTone(
  isRecommended: boolean,
  isMuted: boolean,
  isSelected: boolean,
): MatrixRowTone {
  const primaryText = isMuted
    ? "text-[var(--color-text-secondary)]"
    : "text-[var(--color-text-primary)]";
  const secondaryText = isMuted
    ? "text-[var(--color-text-tertiary)]"
    : "text-[var(--color-text-secondary)]";

  if (isRecommended) {
    return {
      primaryText,
      secondaryText,
      tableRowClass: isSelected
        ? "shadow-[inset_3px_0_0_var(--color-accent)] bg-blue-50/80 hover:bg-blue-100/60"
        : "bg-blue-50/75 hover:bg-blue-100/60",
      mobileCardClass: isSelected
        ? "border-blue-400 ring-1 ring-blue-200 bg-blue-50/75"
        : "border-blue-300 bg-blue-50/70",
    };
  }

  if (isMuted) {
    return {
      primaryText,
      secondaryText,
      tableRowClass: isSelected
        ? "shadow-[inset_3px_0_0_var(--color-accent)] bg-slate-100/70 hover:bg-slate-100/90"
        : "bg-slate-50/60 hover:bg-slate-100/75",
      mobileCardClass: isSelected
        ? "border-blue-300/90 bg-slate-100/75"
        : "border-slate-200/80 bg-slate-50/65",
    };
  }

  return {
    primaryText,
    secondaryText,
    tableRowClass: isSelected
      ? "shadow-[inset_3px_0_0_var(--color-accent)] bg-blue-50/40 hover:bg-blue-50/60"
      : "hover:bg-white/70",
    mobileCardClass: isSelected
      ? "border-blue-300/90 bg-blue-50/30 glass-card"
      : "border-[var(--color-border-light)] glass-card",
  };
}

export interface PatternComparisonMatrixProps {
  selectedPattern: string | null;
  activeGoal: "all" | PatternGoalTag;
  recommendedNames: ReadonlySet<string>;
  fallbackPartnerPattern: string;
  onSelectPattern: (pattern: string) => void;
  onCompareShortcut: (left: string, right: string) => void;
}

export const PatternComparisonMatrix = memo(function PatternComparisonMatrix({
  selectedPattern,
  activeGoal,
  recommendedNames,
  fallbackPartnerPattern,
  onSelectPattern,
  onCompareShortcut,
}: PatternComparisonMatrixProps) {
  return (
    <>
      <div
        tabIndex={0}
        role="region"
        aria-label="Pattern comparison matrix"
        className="hidden lg:block overflow-x-auto rounded-2xl border border-[var(--color-border)] glass-card focus-visible:outline-offset-[-2px] custom-scrollbar"
      >
        <table className="w-full min-w-[980px] text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-[var(--color-border)] bg-white/60 text-[10px] uppercase tracking-wider text-[var(--color-text-tertiary)]">
              <th scope="col" className="py-2.5 px-3 font-semibold whitespace-nowrap">
                Pattern
              </th>
              <th scope="col" className="py-2.5 px-3 font-semibold whitespace-nowrap">
                Control Topology
              </th>
              <th scope="col" className="py-2.5 px-3 font-semibold whitespace-nowrap">
                LLM Calls
              </th>
              <th scope="col" className="py-2.5 px-3 font-semibold whitespace-nowrap">
                Parallelism
              </th>
              <th scope="col" className="py-2.5 px-3 font-semibold whitespace-nowrap">
                Quality / Retry
              </th>
              <th scope="col" className="py-2.5 px-3 font-semibold whitespace-nowrap">
                Latency
              </th>
              <th scope="col" className="py-2.5 px-3 font-semibold whitespace-nowrap">
                Context Growth
              </th>
              <th scope="col" className="py-2.5 px-3 font-semibold whitespace-nowrap">
                Best For
              </th>
              <th scope="col" className="py-2.5 px-3 font-semibold whitespace-nowrap">
                Primary Tradeoff
              </th>
            </tr>
          </thead>
          <tbody>
            {ORDERED_PATTERNS.map((pattern) => {
              const isRecommended = recommendedNames.has(pattern.name);
              const isMuted = activeGoal !== "all" && !isRecommended;
              const isSelected = selectedPattern === pattern.name;
              const patternLabel = formatPatternLabel(pattern.name);
              const tone = resolveMatrixRowTone(
                isRecommended,
                isMuted,
                isSelected,
              );

              return (
                <tr
                  key={pattern.name}
                  onClick={() => {
                    if (
                      typeof window !== "undefined" &&
                      window.getSelection()?.toString()
                    ) {
                      return;
                    }
                    onSelectPattern(pattern.name);
                  }}
                  className={`group border-b border-[var(--color-border-light)] last:border-0 cursor-pointer transition-colors ${tone.tableRowClass}`}
                >
                  <td className="py-3 px-3 align-top whitespace-nowrap leading-relaxed">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        aria-label={`Explore ${patternLabel}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectPattern(pattern.name);
                        }}
                        className={`inline-flex items-center gap-1.5 font-semibold group-hover:text-[var(--color-accent)] hover:text-[var(--color-accent)] transition-colors ${tone.primaryText}`}
                      >
                        <PatternIcon
                          pattern={pattern.name}
                          size="sm"
                          className="text-[var(--color-accent)]"
                        />
                        <span>{patternLabel}</span>
                      </button>
                      {isRecommended && (
                        <span className="rounded-full bg-blue-100 px-1.5 py-0.5 text-[10px] font-medium text-blue-700">
                          Recommended
                        </span>
                      )}
                    </div>
                  </td>
                  <td className={`py-3 px-3 align-top leading-relaxed ${tone.secondaryText}`}>
                    {pattern.comparison.controlTopology}
                  </td>
                  <td className={`py-3 px-3 align-top leading-relaxed font-mono tabular-nums text-[11px] min-w-[104px] ${tone.primaryText}`}>
                    {pattern.comparison.llmCallsPerRun}
                  </td>
                  <td className={`py-3 px-3 align-top leading-relaxed ${tone.secondaryText}`}>
                    {pattern.comparison.parallelism}
                  </td>
                  <td className={`py-3 px-3 align-top leading-relaxed ${tone.secondaryText}`}>
                    {pattern.comparison.qualityLoop}
                  </td>
                  <td className={`py-3 px-3 align-top leading-relaxed ${tone.secondaryText}`}>
                    {pattern.comparison.latencyProfile}
                  </td>
                  <td className={`py-3 px-3 align-top leading-relaxed ${tone.secondaryText}`}>
                    {pattern.comparison.contextGrowth}
                  </td>
                  <td className={`py-3 px-3 align-top leading-relaxed ${tone.primaryText}`}>
                    {pattern.comparison.bestFor}
                  </td>
                  <td className={`py-3 px-3 align-top leading-relaxed ${tone.secondaryText}`}>
                    {pattern.comparison.primaryTradeoff}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:hidden gap-2.5">
        {ORDERED_PATTERNS.map((pattern) => {
          const isRecommended = recommendedNames.has(pattern.name);
          const isMuted = activeGoal !== "all" && !isRecommended;
          const isSelected = selectedPattern === pattern.name;
          const patternLabel = formatPatternLabel(pattern.name);
          const partner =
            pattern.compareWith[0]?.target ?? fallbackPartnerPattern;
          const partnerLabel = formatPatternLabel(partner);
          const tone = resolveMatrixRowTone(isRecommended, isMuted, isSelected);

          return (
            <div
              key={pattern.name}
              className={`rounded-xl border p-3.5 space-y-2 transition-colors ${tone.mobileCardClass}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <PatternIcon
                    pattern={pattern.name}
                    size="sm"
                    className="text-[var(--color-accent)] shrink-0"
                  />
                  <span className={`text-sm font-semibold truncate ${tone.primaryText}`}>
                    {patternLabel}
                  </span>
                  {isRecommended && (
                    <span className="shrink-0 rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-medium text-blue-700">
                      Recommended
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    aria-label={`Compare ${patternLabel} vs ${partnerLabel}`}
                    onClick={() => onCompareShortcut(pattern.name, partner)}
                    className="inline-flex items-center min-h-[44px] lg:min-h-0 rounded-lg border border-[var(--color-border)] bg-white/85 hover:bg-white hover:border-slate-300 px-3 py-2 lg:px-2 lg:py-1 text-[11px] font-medium text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] active:scale-[0.98] transition-[background-color,border-color,color,scale] duration-150"
                  >
                    Compare
                  </button>
                  <button
                    type="button"
                    aria-label={`Explore ${patternLabel}`}
                    onClick={() => onSelectPattern(pattern.name)}
                    className="inline-flex items-center min-h-[44px] lg:min-h-0 rounded-lg bg-blue-50/85 text-blue-700 border border-blue-200/80 hover:bg-[var(--color-accent)] hover:text-white hover:border-[var(--color-accent)] active:scale-[0.98] px-3 py-2 lg:px-2.5 lg:py-1 text-[11px] font-medium transition-[background-color,border-color,color,scale] duration-150"
                  >
                    Explore &rarr;
                  </button>
                </div>
              </div>

              <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px]">
                <div>
                  <dt className="text-[10px] uppercase tracking-wider text-[var(--color-text-tertiary)]">
                    Topology
                  </dt>
                  <dd className={tone.primaryText}>
                    {pattern.comparison.controlTopology}
                  </dd>
                </div>
                <div>
                  <dt className="text-[10px] uppercase tracking-wider text-[var(--color-text-tertiary)]">
                    LLM Calls
                  </dt>
                  <dd className={`font-mono tabular-nums ${tone.primaryText}`}>
                    {pattern.comparison.llmCallsPerRun}
                  </dd>
                </div>
                <div>
                  <dt className="text-[10px] uppercase tracking-wider text-[var(--color-text-tertiary)]">
                    Parallelism
                  </dt>
                  <dd className={tone.secondaryText}>
                    {pattern.comparison.parallelism}
                  </dd>
                </div>
                <div>
                  <dt className="text-[10px] uppercase tracking-wider text-[var(--color-text-tertiary)]">
                    Quality Loop
                  </dt>
                  <dd className={tone.secondaryText}>
                    {pattern.comparison.qualityLoop}
                  </dd>
                </div>
                <div>
                  <dt className="text-[10px] uppercase tracking-wider text-[var(--color-text-tertiary)]">
                    Latency
                  </dt>
                  <dd className={tone.secondaryText}>
                    {pattern.comparison.latencyProfile}
                  </dd>
                </div>
                <div>
                  <dt className="text-[10px] uppercase tracking-wider text-[var(--color-text-tertiary)]">
                    Context Growth
                  </dt>
                  <dd className={tone.secondaryText}>
                    {pattern.comparison.contextGrowth}
                  </dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-[10px] uppercase tracking-wider text-[var(--color-text-tertiary)]">
                    Best For
                  </dt>
                  <dd className={tone.primaryText}>
                    {pattern.comparison.bestFor}
                  </dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-[10px] uppercase tracking-wider text-[var(--color-text-tertiary)]">
                    Primary Tradeoff
                  </dt>
                  <dd className={tone.secondaryText}>
                    {pattern.comparison.primaryTradeoff}
                  </dd>
                </div>
              </dl>
            </div>
          );
        })}
      </div>
    </>
  );
});
