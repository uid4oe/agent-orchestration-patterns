import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from "react";
import {
  DEFAULT_COMPARE_PAIR,
  type PatternGoalTag,
} from "../data/pattern-content.ts";
import {
  normalizePathname,
  parseUrlState,
  serializeUrlState,
  type InspectorTab,
  type PrimaryView,
  type UrlAppState,
} from "../utils/url-state.ts";

export type MobileExplorePane = "learn" | "playground";
type HistorySyncMode = "replace" | "push" | "pop";

export function readInitialUrlState(): UrlAppState {
  return typeof window !== "undefined"
    ? parseUrlState(window.location.search)
    : {};
}

export function resolveInitialPattern(
  urlState: UrlAppState,
  demoMode: boolean,
): string | null {
  return urlState.pattern ?? (demoMode ? "router" : null);
}

export interface UseAppUrlStateOptions {
  demoMode: boolean;
  initialUrlState?: UrlAppState;
  selectedPattern: string | null;
  setSelectedPattern: Dispatch<SetStateAction<string | null>>;
  activeTraceId: string | null;
  playDemoTrace: (
    pattern: string,
    traceId: string,
    onSettled?: () => void,
  ) => void;
  cancel: () => void;
  exploreMainRef: RefObject<HTMLElement | null>;
  compareMainRef: RefObject<HTMLElement | null>;
  onClearHighlight: () => void;
  onRunStarted: () => void;
  onPrefillLivePrompt: (prompt: string) => void;
}

export interface UseAppUrlStateReturn {
  activeView: PrimaryView;
  mobileExplorePane: MobileExplorePane;
  inspectorTab: InspectorTab;
  setInspectorTab: Dispatch<SetStateAction<InspectorTab>>;
  comparePair: readonly [string, string];
  compareTraces: readonly [string | null, string | null] | null;
  setCompareTraces: Dispatch<
    SetStateAction<readonly [string | null, string | null] | null>
  >;
  compareGoal: "all" | PatternGoalTag;
  setCompareGoal: Dispatch<SetStateAction<"all" | PatternGoalTag>>;
  popTick: number;
  urlAppState: UrlAppState;
  serializedUrl: string;
  clearPendingHydrationTrace: () => void;
  navigateToPlayground: () => void;
  handleInitialPatternSelect: (pattern: string) => void;
  handlePatternSelect: (pattern: string) => void;
  handleOpenExplore: (pane?: MobileExplorePane) => void;
  handleOpenCompare: () => void;
  handleExplorePatternFromCompare: (
    pattern: string,
    traceId?: string,
    prompt?: string,
  ) => void;
  handleComparePairSelect: (left: string, right: string) => void;
}

export function useAppUrlState({
  demoMode,
  initialUrlState: providedInitialUrlState,
  selectedPattern,
  setSelectedPattern,
  activeTraceId,
  playDemoTrace,
  cancel,
  exploreMainRef,
  compareMainRef,
  onClearHighlight,
  onRunStarted,
  onPrefillLivePrompt,
}: UseAppUrlStateOptions): UseAppUrlStateReturn {
  const [initialUrlState] = useState<UrlAppState>(
    () => providedInitialUrlState ?? readInitialUrlState(),
  );

  const [activeView, setActiveView] = useState<PrimaryView>(
    () => initialUrlState.view ?? "explore",
  );
  const [mobileExplorePane, setMobileExplorePane] =
    useState<MobileExplorePane>("playground");
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>(
    () => initialUrlState.tab ?? "flow",
  );
  const [comparePair, setComparePair] = useState<readonly [string, string]>(
    () => initialUrlState.compare ?? DEFAULT_COMPARE_PAIR,
  );
  const [compareTraces, setCompareTraces] = useState<
    readonly [string | null, string | null] | null
  >(() => initialUrlState.compareTraces ?? null);
  const [compareGoal, setCompareGoal] = useState<"all" | PatternGoalTag>(
    () => initialUrlState.goal ?? "all",
  );
  const [popTick, setPopTick] = useState(0);
  const [pendingHydrationTrace, setPendingHydrationTrace] = useState<
    string | null
  >(() =>
    demoMode && initialUrlState.view !== "compare"
      ? (initialUrlState.trace ?? null)
      : null,
  );

  const historyModeRef = useRef<HistorySyncMode>("replace");

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onPopState = () => {
      const parsed = parseUrlState(window.location.search);
      const nextView: PrimaryView = parsed.view ?? "explore";
      const nextPattern = resolveInitialPattern(parsed, demoMode);
      const nextTab: InspectorTab = parsed.tab ?? "flow";
      const nextCompare: readonly [string, string] =
        parsed.compare ?? DEFAULT_COMPARE_PAIR;
      const nextCompareTraces = parsed.compareTraces ?? null;
      const nextGoal: "all" | PatternGoalTag = parsed.goal ?? "all";
      const nextHydrationTrace =
        demoMode && nextView !== "compare" ? (parsed.trace ?? null) : null;

      historyModeRef.current = "pop";
      cancel();
      onClearHighlight();
      setActiveView(nextView);
      setSelectedPattern(nextPattern);
      setInspectorTab(nextTab);
      setComparePair(nextCompare);
      setCompareTraces(nextCompareTraces);
      setCompareGoal(nextGoal);
      setPendingHydrationTrace(nextHydrationTrace);
      setPopTick((prev) => prev + 1);
    };

    window.addEventListener("popstate", onPopState);
    return () => {
      window.removeEventListener("popstate", onPopState);
    };
  }, [cancel, demoMode, onClearHighlight, setSelectedPattern]);

  useEffect(() => {
    if (!demoMode || !pendingHydrationTrace || activeView === "compare") {
      return;
    }
    if (activeTraceId === pendingHydrationTrace) {
      let cancelled = false;
      queueMicrotask(() => {
        if (!cancelled) {
          setPendingHydrationTrace(null);
        }
      });
      return () => {
        cancelled = true;
      };
    }
    const targetPattern = selectedPattern ?? "router";
    playDemoTrace(targetPattern, pendingHydrationTrace, () => {
      setPendingHydrationTrace(null);
    });
  }, [
    activeTraceId,
    activeView,
    demoMode,
    pendingHydrationTrace,
    playDemoTrace,
    selectedPattern,
  ]);

  const effectiveTraceId = activeTraceId ?? pendingHydrationTrace;

  const urlAppState = useMemo<UrlAppState>(() => {
    const bothCompareTraces: readonly [string, string] | undefined =
      compareTraces?.[0] && compareTraces?.[1]
        ? [compareTraces[0], compareTraces[1]]
        : undefined;
    return {
      view: activeView,
      ...(selectedPattern ? { pattern: selectedPattern } : {}),
      ...(effectiveTraceId ? { trace: effectiveTraceId } : {}),
      tab: inspectorTab,
      compare: comparePair,
      ...(bothCompareTraces ? { compareTraces: bothCompareTraces } : {}),
      goal: compareGoal,
    };
  }, [
    activeView,
    compareGoal,
    comparePair,
    compareTraces,
    effectiveTraceId,
    inspectorTab,
    selectedPattern,
  ]);

  const serializedUrl = useMemo(
    () => serializeUrlState(urlAppState),
    [urlAppState],
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const mode = historyModeRef.current;
    historyModeRef.current = "replace";

    if (mode === "pop") {
      return;
    }

    const isDefaultState =
      activeView === "explore" &&
      (!selectedPattern || (demoMode && selectedPattern === "router")) &&
      !effectiveTraceId &&
      inspectorTab === "flow";

    const nextQuery = isDefaultState ? "" : serializedUrl;

    if (window.location.search !== nextQuery) {
      const safePathname = normalizePathname(window.location.pathname);
      const nextUrl = `${safePathname}${nextQuery}${window.location.hash}`;
      try {
        if (mode === "push") {
          window.history.pushState(null, "", nextUrl);
        } else {
          window.history.replaceState(null, "", nextUrl);
        }
      } catch {
        // Ignore browser history rate-limit or SecurityError restrictions
      }
    }
  }, [
    activeView,
    demoMode,
    effectiveTraceId,
    inspectorTab,
    popTick,
    selectedPattern,
    serializedUrl,
  ]);

  const clearPendingHydrationTrace = useCallback(() => {
    setPendingHydrationTrace(null);
  }, []);

  const navigateToPlayground = useCallback(() => {
    setPendingHydrationTrace(null);
    setActiveView("explore");
    setMobileExplorePane("playground");
  }, []);

  const handleInitialPatternSelect = useCallback(
    (pattern: string) => {
      historyModeRef.current = "replace";
      setPendingHydrationTrace(null);
      setSelectedPattern(pattern);
      onClearHighlight();
    },
    [onClearHighlight, setSelectedPattern],
  );

  const handlePatternSelect = useCallback(
    (pattern: string) => {
      if (pattern !== selectedPattern) {
        historyModeRef.current = "push";
      }
      setPendingHydrationTrace(null);
      setSelectedPattern(pattern);
      onClearHighlight();
    },
    [onClearHighlight, selectedPattern, setSelectedPattern],
  );

  const handleOpenExplore = useCallback(
    (pane?: MobileExplorePane) => {
      if (activeView !== "explore") {
        historyModeRef.current = "push";
        setActiveView("explore");
      }
      if (pane) {
        setMobileExplorePane(pane);
      }
    },
    [activeView],
  );

  const handleOpenCompare = useCallback(() => {
    const fromInsideExplore =
      typeof document !== "undefined" &&
      document.activeElement instanceof Node &&
      Boolean(exploreMainRef.current?.contains(document.activeElement));
    cancel();
    onClearHighlight();
    setPendingHydrationTrace(null);
    if (activeView !== "compare") {
      historyModeRef.current = "push";
    }
    setActiveView("compare");
    if (activeView !== "compare" && fromInsideExplore) {
      requestAnimationFrame(() => {
        compareMainRef.current?.focus();
      });
    }
  }, [activeView, cancel, compareMainRef, exploreMainRef, onClearHighlight]);

  const handleExplorePatternFromCompare = useCallback(
    (pattern: string, traceId?: string, prompt?: string) => {
      if (activeView !== "explore" || pattern !== selectedPattern) {
        historyModeRef.current = "push";
      }
      setPendingHydrationTrace(null);
      setSelectedPattern(pattern);
      setActiveView("explore");
      onClearHighlight();
      if (traceId && demoMode) {
        onRunStarted();
        setMobileExplorePane("playground");
        playDemoTrace(pattern, traceId);
        requestAnimationFrame(() => {
          exploreMainRef.current?.focus();
        });
      } else if (prompt && !demoMode) {
        setMobileExplorePane("playground");
        onPrefillLivePrompt(prompt);
      } else {
        setMobileExplorePane("learn");
        requestAnimationFrame(() => {
          exploreMainRef.current?.focus();
        });
      }
    },
    [
      activeView,
      demoMode,
      exploreMainRef,
      onClearHighlight,
      onPrefillLivePrompt,
      onRunStarted,
      playDemoTrace,
      selectedPattern,
      setSelectedPattern,
    ],
  );

  const handleComparePairSelect = useCallback(
    (left: string, right: string) => {
      cancel();
      onClearHighlight();
      setPendingHydrationTrace(null);
      const isEnteringCompare = activeView !== "compare";
      const isPairChanged =
        comparePair[0] !== left || comparePair[1] !== right;
      if (isEnteringCompare || isPairChanged) {
        historyModeRef.current = "push";
      }
      setCompareTraces((prev) => {
        if (!prev || !isPairChanged) return prev;
        if (comparePair[0] === right && comparePair[1] === left) {
          return [prev[1], prev[0]];
        }
        if (comparePair[0] === left && comparePair[1] !== right) {
          return prev[0] ? [prev[0], null] : null;
        }
        if (comparePair[1] === right && comparePair[0] !== left) {
          return prev[1] ? [null, prev[1]] : null;
        }
        return null;
      });
      setComparePair([left, right]);
      setActiveView("compare");
      if (isEnteringCompare) {
        requestAnimationFrame(() => {
          compareMainRef.current?.focus();
        });
      }
    },
    [activeView, cancel, compareMainRef, comparePair, onClearHighlight],
  );

  return {
    activeView,
    mobileExplorePane,
    inspectorTab,
    setInspectorTab,
    comparePair,
    compareTraces,
    setCompareTraces,
    compareGoal,
    setCompareGoal,
    popTick,
    urlAppState,
    serializedUrl,
    clearPendingHydrationTrace,
    navigateToPlayground,
    handleInitialPatternSelect,
    handlePatternSelect,
    handleOpenExplore,
    handleOpenCompare,
    handleExplorePatternFromCompare,
    handleComparePairSelect,
  };
}
