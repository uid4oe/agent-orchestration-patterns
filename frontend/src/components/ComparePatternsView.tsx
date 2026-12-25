import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  DEFAULT_COMPARE_PAIR,
  formatPatternLabel,
  GOAL_FILTERS,
  ORDERED_PATTERNS,
  type PatternGoalTag,
} from "../data/pattern-content.ts";
import type { ShareStatus } from "../types.ts";
import { prefersReducedMotion } from "../utils/motion.ts";
import { PatternComparisonMatrix } from "./PatternComparisonMatrix.tsx";
import { PatternIcon } from "./PatternIcon.tsx";
import { TraceComparisonLab } from "./TraceComparisonLab.tsx";

export interface ComparePatternsViewProps {
  selectedPattern: string | null;
  onSelectPattern: (pattern: string, traceId?: string, prompt?: string) => void;
  comparePair?: readonly [string, string];
  onChangeComparePair?: (left: string, right: string) => void;
  compareTraces?: readonly [string | null, string | null] | null;
  onChangeCompareTraces?: (
    traces: readonly [string | null, string | null] | null,
  ) => void;
  activeGoal?: "all" | PatternGoalTag;
  onChangeGoal?: (goal: "all" | PatternGoalTag) => void;
  onCopyShareLink?: () => void;
  shareStatus?: ShareStatus;
  demoMode?: boolean;
}

export function ComparePatternsView({
  selectedPattern,
  onSelectPattern,
  comparePair,
  onChangeComparePair,
  compareTraces,
  onChangeCompareTraces,
  activeGoal: controlledGoal,
  onChangeGoal,
  onCopyShareLink,
  shareStatus,
  demoMode = true,
}: ComparePatternsViewProps) {
  const [internalGoal, setInternalGoal] = useState<"all" | PatternGoalTag>(
    "all",
  );
  const [internalPair, setInternalPair] =
    useState<readonly [string, string]>(DEFAULT_COMPARE_PAIR);
  const [compareAnnouncement, setCompareAnnouncement] = useState("");
  const labRef = useRef<HTMLDivElement>(null);
  const allPatternsBtnRef = useRef<HTMLButtonElement | null>(null);
  const clearFilterRafRef = useRef<number | null>(null);

  const activeGoal = controlledGoal ?? internalGoal;
  const setActiveGoal = onChangeGoal ?? setInternalGoal;

  useEffect(() => {
    return () => {
      if (clearFilterRafRef.current !== null) {
        cancelAnimationFrame(clearFilterRafRef.current);
      }
    };
  }, []);

  const handleGoalChange = useCallback(
    (nextGoal: "all" | PatternGoalTag) => {
      setActiveGoal(nextGoal);
      if (nextGoal === "all") {
        setCompareAnnouncement(
          `Showing all ${ORDERED_PATTERNS.length} patterns`,
        );
        return;
      }
      const goalMeta = GOAL_FILTERS.find((g) => g.id === nextGoal);
      const count = ORDERED_PATTERNS.filter((p) =>
        p.comparison.goalTags.includes(nextGoal),
      ).length;
      const noun = count === 1 ? "pattern" : "patterns";
      setCompareAnnouncement(
        `Showing ${count} ${noun} for ${goalMeta?.label ?? nextGoal}`,
      );
    },
    [setActiveGoal],
  );

  const handleClearFilter = useCallback(() => {
    handleGoalChange("all");
    if (clearFilterRafRef.current !== null) {
      cancelAnimationFrame(clearFilterRafRef.current);
    }
    clearFilterRafRef.current = requestAnimationFrame(() => {
      clearFilterRafRef.current = null;
      allPatternsBtnRef.current?.focus();
    });
  }, [handleGoalChange]);

  const [leftPattern, rightPattern] = comparePair ?? internalPair;

  const handlePairChange = useCallback(
    (left: string, right: string) => {
      if (onChangeComparePair) {
        onChangeComparePair(left, right);
      } else {
        setInternalPair([left, right]);
      }
    },
    [onChangeComparePair],
  );

  const handleCompareShortcut = useCallback(
    (left: string, right: string) => {
      handlePairChange(left, right);
      setCompareAnnouncement(
        `Comparing ${formatPatternLabel(left)} vs ${formatPatternLabel(right)}`,
      );
      labRef.current?.scrollIntoView?.({
        behavior: prefersReducedMotion() ? "auto" : "smooth",
        block: "start",
      });
      labRef.current?.focus?.({ preventScroll: true });
    },
    [handlePairChange],
  );

  const recommendedNames = useMemo(() => {
    if (activeGoal === "all") return new Set<string>();
    const set = new Set<string>();
    for (const pattern of ORDERED_PATTERNS) {
      if (pattern.comparison.goalTags.includes(activeGoal)) {
        set.add(pattern.name);
      }
    }
    return set;
  }, [activeGoal]);

  const recommendedPatterns = useMemo(
    () => ORDERED_PATTERNS.filter((p) => recommendedNames.has(p.name)),
    [recommendedNames],
  );

  const activeGoalMeta = GOAL_FILTERS.find((g) => g.id === activeGoal);
  const recommendedGridClass =
    recommendedPatterns.length === 1
      ? "grid-cols-1 max-w-xl"
      : recommendedPatterns.length === 2
        ? "grid-cols-1 md:grid-cols-2"
        : "grid-cols-1 md:grid-cols-2 lg:grid-cols-3";

  return (
    <div className="h-full overflow-y-auto p-4 sm:p-6 custom-scrollbar">
      <div className="max-w-[1320px] mx-auto space-y-8">
        <span className="sr-only" role="status" aria-live="polite">
          {compareAnnouncement}
        </span>

        <div ref={labRef} tabIndex={-1} className="focus:outline-none">
          <TraceComparisonLab
            leftPattern={leftPattern}
            rightPattern={rightPattern}
            compareTraces={compareTraces}
            onChangePair={handlePairChange}
            onChangeCompareTraces={onChangeCompareTraces}
            onExplorePattern={onSelectPattern}
            onCopyShareLink={onCopyShareLink}
            shareStatus={shareStatus}
            demoMode={demoMode}
          />
        </div>

        <section
          aria-labelledby="decision-helper-heading"
          className="space-y-3 pt-4 border-t border-[var(--color-border)]"
        >
          <div>
            <h2
              id="decision-helper-heading"
              className="text-base sm:text-lg font-semibold text-[var(--color-text-primary)] tracking-tight"
            >
              Which pattern fits your use case?
            </h2>
            <p className="text-xs text-[var(--color-text-secondary)] mt-0.5">
              {activeGoalMeta?.description}
            </p>
          </div>

          <div
            role="group"
            aria-label="Filter patterns by goal"
            className="flex flex-wrap gap-1.5"
          >
            {GOAL_FILTERS.map((goal) => {
              const isSelected = activeGoal === goal.id;
              return (
                <button
                  key={goal.id}
                  ref={goal.id === "all" ? allPatternsBtnRef : undefined}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => handleGoalChange(goal.id)}
                  className={`inline-flex items-center min-h-[44px] lg:min-h-0 rounded-full px-3.5 py-2 lg:px-3 lg:py-1.5 text-xs font-medium motion-safe:active:scale-[0.98] transition-[background-color,border-color,color,box-shadow,scale] duration-150 ${
                    isSelected
                      ? "border border-transparent bg-[var(--color-accent)] text-white shadow-sm shadow-blue-500/20"
                      : "border border-[var(--color-border)] bg-white/80 hover:bg-white hover:border-slate-300 text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]"
                  }`}
                >
                  {goal.label}
                </button>
              );
            })}
          </div>

          {recommendedPatterns.length > 0 && (
            <div
              className={`grid ${recommendedGridClass} gap-2.5 pt-1 animate-fade-in`}
            >
              {recommendedPatterns.map((pattern) => {
                const patternLabel = formatPatternLabel(pattern.name);
                const partner = pattern.compareWith[0]?.target ?? rightPattern;
                const partnerLabel = formatPatternLabel(partner);

                return (
                  <div
                    key={pattern.name}
                    className="rounded-xl border border-blue-200 bg-white/85 p-3.5 flex flex-col justify-between gap-2.5"
                  >
                    <div>
                      <div className="flex items-center gap-2 mb-1">
                        <PatternIcon
                          pattern={pattern.name}
                          size="sm"
                          className="text-[var(--color-accent)]"
                        />
                        <span className="text-sm font-semibold text-[var(--color-text-primary)]">
                          {patternLabel}
                        </span>
                        <span className="ml-auto rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-medium text-blue-700">
                          Recommended
                        </span>
                      </div>
                      <p className="text-xs text-[var(--color-text-secondary)] leading-relaxed">
                        {pattern.comparison.recommendationBlurb}
                      </p>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-blue-200/60">
                      <span className="text-[10px] font-mono tabular-nums text-[var(--color-text-tertiary)]">
                        LLM calls: {pattern.comparison.llmCallsPerRun}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          aria-label={`Compare ${patternLabel} vs ${partnerLabel}`}
                          onClick={() =>
                            handleCompareShortcut(pattern.name, partner)
                          }
                          className="inline-flex items-center min-h-[44px] lg:min-h-0 rounded-lg border border-blue-200 bg-white/85 px-3 py-2 lg:px-2 lg:py-1 text-[11px] font-medium text-blue-700 hover:bg-white active:scale-[0.98] transition-[background-color,border-color,color,scale] duration-150"
                        >
                          Compare
                        </button>
                        <button
                          type="button"
                          aria-label={`Explore ${patternLabel}`}
                          onClick={() => onSelectPattern(pattern.name)}
                          className="inline-flex items-center gap-1 min-h-[44px] lg:min-h-0 rounded-lg bg-[var(--color-accent)] hover:bg-[var(--color-accent-hover)] active:scale-[0.98] px-3 py-2 lg:px-2.5 lg:py-1 text-[11px] font-medium text-white transition-[background-color,scale] duration-150"
                        >
                          Explore &rarr;
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section
          aria-labelledby="comparison-matrix-heading"
          className="space-y-3 pt-5 border-t border-[var(--color-border)]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2
              id="comparison-matrix-heading"
              className="text-base sm:text-lg font-semibold text-[var(--color-text-primary)] tracking-tight"
            >
              Pattern Comparison Matrix
            </h2>
            {activeGoal !== "all" && activeGoalMeta && (
              <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--color-text-secondary)]">
                <span>
                  Showing {recommendedPatterns.length} recommended for{" "}
                  {activeGoalMeta.label}
                </span>
                <button
                  type="button"
                  onClick={handleClearFilter}
                  className="inline-flex items-center min-h-[44px] lg:min-h-0 rounded-lg border border-[var(--color-border)] bg-white/80 hover:bg-white hover:border-slate-300 px-3 py-1.5 lg:px-2 lg:py-0.5 text-[11px] font-medium text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] active:scale-[0.98] transition-[background-color,border-color,color,scale] duration-150"
                >
                  Clear filter
                </button>
              </div>
            )}
          </div>

          <PatternComparisonMatrix
            selectedPattern={selectedPattern}
            activeGoal={activeGoal}
            recommendedNames={recommendedNames}
            fallbackPartnerPattern={rightPattern}
            onSelectPattern={onSelectPattern}
            onCompareShortcut={handleCompareShortcut}
          />
        </section>
      </div>
    </div>
  );
}
