import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent as ReactFocusEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { IS_DEMO_MODE } from "../config.ts";
import { formatPatternLabel } from "../data/pattern-content.ts";
import { fetchPatterns, getDemoCatalog } from "../services/stream-transport.ts";
import type { PatternInfo } from "../types.ts";
import { prefersReducedMotion } from "../utils/motion.ts";
import { PatternIcon } from "./PatternIcon.tsx";

interface PatternSelectorProps {
  selected: string | null;
  onSelect: (pattern: string) => void;
  onInitialSelect?: (pattern: string) => void;
  isStreaming?: boolean;
  demoMode?: boolean;
}

export const PatternSelector = memo(function PatternSelector({
  selected,
  onSelect,
  onInitialSelect,
  isStreaming = false,
  demoMode = IS_DEMO_MODE,
}: PatternSelectorProps) {
  const demoCatalog = useMemo(() => getDemoCatalog(), []);
  const [livePatterns, setLivePatterns] = useState<PatternInfo[]>([]);
  const [liveLoaded, setLiveLoaded] = useState(false);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [retryToken, setRetryToken] = useState(0);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const [focusedPattern, setFocusedPattern] = useState<string | null>(null);

  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const onInitialSelectRef = useRef(onInitialSelect ?? onSelect);
  useEffect(() => {
    onInitialSelectRef.current = onInitialSelect ?? onSelect;
  }, [onInitialSelect, onSelect]);

  useEffect(() => {
    if (demoMode) {
      return;
    }

    const controller = new AbortController();
    let cancelled = false;

    void (async () => {
      try {
        const data = await fetchPatterns({
          demoMode: false,
          signal: controller.signal,
        });
        if (!cancelled) {
          setLivePatterns(data);
          setLiveError(null);
          setLiveLoaded(true);
        }
      } catch (err: unknown) {
        if (
          !cancelled &&
          !(err instanceof Error && err.name === "AbortError")
        ) {
          const message =
            err instanceof Error ? err.message : "Failed to load patterns";
          setLiveError(message);
          setLiveLoaded(true);
        }
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [demoMode, retryToken]);

  useEffect(() => {
    if (selected !== null) return;
    const defaultPattern = demoMode ? demoCatalog[0] : livePatterns[0];
    if (defaultPattern) {
      onInitialSelectRef.current(defaultPattern.name);
    }
  }, [demoCatalog, demoMode, livePatterns, selected]);

  const handleRetry = useCallback(() => {
    setLiveError(null);
    setLiveLoaded(false);
    setRetryToken((prev) => prev + 1);
  }, []);

  const handleSelect = useCallback(
    (name: string) => {
      if (name !== selected && !isStreaming) {
        onSelect(name);
      }
    },
    [selected, onSelect, isStreaming],
  );

  const patterns = demoMode ? demoCatalog : livePatterns;
  const loading = !demoMode && !liveLoaded && !liveError;
  const error = demoMode ? null : liveError;

  const updateScrollShadows = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const maxScrollLeft = el.scrollWidth - el.clientWidth;
    setCanScrollLeft(el.scrollLeft > 2);
    setCanScrollRight(maxScrollLeft - el.scrollLeft > 2);
  }, []);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;

    const rafId = requestAnimationFrame(updateScrollShadows);

    if (typeof ResizeObserver !== "undefined") {
      const observer = new ResizeObserver(updateScrollShadows);
      observer.observe(el);
      return () => {
        cancelAnimationFrame(rafId);
        observer.disconnect();
      };
    }

    window.addEventListener("resize", updateScrollShadows);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", updateScrollShadows);
    };
  }, [patterns, updateScrollShadows]);

  useEffect(() => {
    if (!selected) return;
    const container = scrollContainerRef.current;
    if (!container) return;
    for (const btn of container.querySelectorAll<HTMLButtonElement>(
      "button[data-pattern]",
    )) {
      if (btn.dataset.pattern === selected) {
        if (typeof btn.scrollIntoView === "function") {
          btn.scrollIntoView({
            behavior: prefersReducedMotion() ? "auto" : "smooth",
            block: "nearest",
            inline: "center",
          });
        }
        break;
      }
    }
  }, [selected, patterns]);

  const handleKeyDown = useCallback(
    (e: ReactKeyboardEvent<HTMLDivElement>) => {
      if (
        e.key !== "ArrowLeft" &&
        e.key !== "ArrowRight" &&
        e.key !== "Home" &&
        e.key !== "End"
      ) {
        return;
      }
      const container = scrollContainerRef.current;
      if (!container) return;
      const buttons = Array.from(
        container.querySelectorAll<HTMLButtonElement>(
          "button[data-pattern]:not(:disabled)",
        ),
      );
      if (buttons.length === 0) return;

      const targetButton =
        e.target instanceof HTMLElement
          ? e.target.closest<HTMLButtonElement>("button[data-pattern]")
          : null;
      const currentIdx = targetButton ? buttons.indexOf(targetButton) : -1;
      if (currentIdx === -1) return;

      let nextIdx: number;
      if (e.key === "ArrowRight") {
        nextIdx = (currentIdx + 1) % buttons.length;
      } else if (e.key === "ArrowLeft") {
        nextIdx = (currentIdx - 1 + buttons.length) % buttons.length;
      } else if (e.key === "Home") {
        nextIdx = 0;
      } else {
        nextIdx = buttons.length - 1;
      }

      e.preventDefault();
      const nextBtn = buttons[nextIdx];
      if (nextBtn) {
        setFocusedPattern(nextBtn.dataset.pattern ?? null);
        nextBtn.focus();
      }
    },
    [],
  );

  const handleContainerBlur = useCallback(
    (e: ReactFocusEvent<HTMLDivElement>) => {
      if (
        !(e.relatedTarget instanceof Node) ||
        !e.currentTarget.contains(e.relatedTarget)
      ) {
        setFocusedPattern(null);
      }
    },
    [],
  );

  const reducedMotion = prefersReducedMotion();
  const activeTabStopPattern = useMemo(() => {
    if (isStreaming) {
      return selected ?? patterns[0]?.name ?? null;
    }
    if (focusedPattern && patterns.some((p) => p.name === focusedPattern)) {
      return focusedPattern;
    }
    if (selected && patterns.some((p) => p.name === selected)) {
      return selected;
    }
    return patterns[0]?.name ?? null;
  }, [focusedPattern, isStreaming, patterns, selected]);

  if (loading) {
    return (
      <div
        role="status"
        aria-label="Loading patterns"
        className="flex items-center gap-2 text-xs text-[var(--color-text-tertiary)] py-1"
      >
        <span
          aria-hidden="true"
          className="h-3 w-3 rounded-full border-2 border-[var(--color-border)] border-t-[var(--color-accent)] animate-spin-slow"
        />
        Loading patterns…
      </div>
    );
  }

  if (error) {
    return (
      <div
        role="alert"
        className="flex items-center gap-2 text-xs text-amber-700 py-0.5"
      >
        <span>Could not load patterns ({error})</span>
        <button
          type="button"
          onClick={handleRetry}
          className="inline-flex items-center justify-center rounded-md bg-amber-100 hover:bg-amber-200 min-h-[44px] lg:min-h-0 h-7 px-2.5 text-[11px] font-medium text-amber-800 transition-colors"
        >
          Retry
        </button>
      </div>
    );
  }

  if (patterns.length === 0) {
    return (
      <div className="text-xs text-[var(--color-text-tertiary)] py-1">
        No patterns available
      </div>
    );
  }

  return (
    <div className="relative min-w-0">
      <div
        ref={scrollContainerRef}
        onScroll={updateScrollShadows}
        onKeyDown={handleKeyDown}
        onBlur={handleContainerBlur}
        data-arrow-nav="true"
        role="group"
        aria-label="Pattern selector"
        className="flex items-center gap-1 overflow-x-auto max-w-full py-1 px-1 scrollbar-none scroll-smooth"
      >
        {patterns.map((pattern) => {
          const isActive = pattern.name === selected;
          const isTabStop = pattern.name === activeTabStopPattern;
          return (
            <button
              key={pattern.name}
              data-pattern={pattern.name}
              type="button"
              tabIndex={isTabStop ? 0 : -1}
              onClick={() => handleSelect(pattern.name)}
              onFocus={() => setFocusedPattern(pattern.name)}
              aria-pressed={isActive}
              disabled={isStreaming && !isActive}
              className={`min-h-11 lg:min-h-0 shrink-0 rounded-xl px-3 lg:px-2.5 py-2 lg:py-1.5 text-[12.5px] lg:text-[12px] font-medium transition duration-150 motion-safe:active:scale-[0.98] flex items-center gap-1.5 focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] ${
                isActive
                  ? "bg-[var(--color-accent)] text-white shadow-sm shadow-blue-500/20 focus-visible:ring-offset-1"
                  : isStreaming
                    ? "text-[var(--color-text-tertiary)] opacity-40 cursor-not-allowed"
                    : "text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-black/[0.04]"
              }`}
              title={pattern.description}
            >
              <PatternIcon
                pattern={pattern.name}
                size="sm"
                className="h-3.5 w-3.5 shrink-0"
              />
              <span>{formatPatternLabel(pattern.name)}</span>
              {isActive && isStreaming &&
                (reducedMotion ? (
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 rounded-full bg-white/90"
                  />
                ) : (
                  <span
                    aria-hidden="true"
                    className="h-3 w-3 rounded-full border-[1.5px] border-white/40 border-t-white animate-spin-slow"
                  />
                ))}
            </button>
          );
        })}
      </div>
      {canScrollLeft && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 w-6 bg-gradient-to-r from-white/90 to-transparent rounded-l-xl"
        />
      )}
      {canScrollRight && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 right-0 w-6 bg-gradient-to-l from-white/90 to-transparent rounded-r-xl"
        />
      )}
    </div>
  );
});
