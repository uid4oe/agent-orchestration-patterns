import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { IS_DEMO_MODE } from "./config.ts";
import { BottomDock, type BottomDockHandle } from "./components/BottomDock.tsx";
import { Chat } from "./components/Chat.tsx";
import { ErrorBoundary, retryableLazy } from "./components/ErrorBoundary.tsx";
import { LearnView } from "./components/LearnView.tsx";
import { getPatternContent } from "./data/pattern-content.ts";
import {
  readInitialUrlState,
  resolveInitialPattern,
  useAppUrlState,
} from "./hooks/useAppUrlState.ts";
import { useClipboardFeedback } from "./hooks/useClipboardFeedback.ts";
import { useExploreShortcuts } from "./hooks/useExploreShortcuts.ts";
import { useStream } from "./hooks/useStream.ts";
import type { ActiveAgentRole } from "./types.ts";
import { prefersReducedMotion } from "./utils/motion.ts";
import { buildShareableUrl } from "./utils/url-state.ts";

const LazyComparePatternsView = retryableLazy(() =>
  import("./components/ComparePatternsView.tsx").then((mod) => ({
    default: mod.ComparePatternsView,
  })),
);

const LazyTraceInspector = retryableLazy(() =>
  import("./components/TraceInspector.tsx").then((mod) => ({
    default: mod.TraceInspector,
  })),
);

type MobileTab = "learn" | "playground" | "compare";

const MOBILE_TABS: ReadonlyArray<{ id: MobileTab; label: string }> = [
  { id: "learn", label: "Learn" },
  { id: "playground", label: "Playground" },
  { id: "compare", label: "Compare" },
];

const EMPTY_ACTIVE_AGENT_ROLES: ActiveAgentRole[] = [];

export interface AppProps {
  demoMode?: boolean;
}

export function App({ demoMode = IS_DEMO_MODE }: AppProps = {}) {
  const [initialUrlState] = useState(readInitialUrlState);
  const [selectedPattern, setSelectedPattern] = useState<string | null>(() =>
    resolveInitialPattern(initialUrlState, demoMode),
  );
  const [isInspectorOpen, setIsInspectorOpen] = useState(true);
  const [shortcutsEnabled, setShortcutsEnabled] = useState(true);
  const [liveDraft, setLiveDraft] = useState("");
  const [highlightedStepIndex, setHighlightedStepIndex] = useState<
    number | null
  >(null);
  const [runCounter, setRunCounter] = useState(0);

  const exploreMainRef = useRef<HTMLElement>(null);
  const compareMainRef = useRef<HTMLElement>(null);
  const inspectorContainerRef = useRef<HTMLDivElement>(null);
  const bottomDockRef = useRef<BottomDockHandle | null>(null);
  const pendingLivePromptRef = useRef<string | null>(null);
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearHighlight = useCallback(() => {
    if (highlightTimerRef.current !== null) {
      clearTimeout(highlightTimerRef.current);
      highlightTimerRef.current = null;
    }
    setHighlightedStepIndex(null);
  }, []);

  const incrementRunCounter = useCallback(() => {
    setRunCounter((prev) => prev + 1);
  }, []);

  const handleToggleInspectorOpen = useCallback(() => {
    setIsInspectorOpen((prev) => !prev);
  }, []);

  const handleToggleShortcuts = useCallback(() => {
    setShortcutsEnabled((prev) => !prev);
  }, []);

  const focusPromptOrMain = useCallback(() => {
    requestAnimationFrame(() => {
      if (!bottomDockRef.current?.focusPrompt()) {
        exploreMainRef.current?.focus();
      }
    });
  }, []);

  const handlePrefillLivePrompt = useCallback(
    (prompt: string) => {
      if (bottomDockRef.current) {
        bottomDockRef.current.setPrompt(prompt, false);
        focusPromptOrMain();
        return;
      }
      setLiveDraft(prompt);
      pendingLivePromptRef.current = prompt;
    },
    [focusPromptOrMain],
  );

  const stream = useStream(selectedPattern, { demoMode });
  const { isStreaming, lastInput, send, playDemoTrace, cancel, reset, replay } =
    stream;

  const url = useAppUrlState({
    demoMode,
    initialUrlState,
    selectedPattern,
    setSelectedPattern,
    activeTraceId: stream.activeTraceId,
    playDemoTrace,
    cancel,
    exploreMainRef,
    compareMainRef,
    onClearHighlight: clearHighlight,
    onRunStarted: incrementRunCounter,
    onPrefillLivePrompt: handlePrefillLivePrompt,
  });
  const { clearPendingHydrationTrace, navigateToPlayground, urlAppState } = url;

  const { status: shareStatus, triggerCopy: copyShareUrl } =
    useClipboardFeedback({
      timeoutMs: 1800,
      resetKey: `${url.serializedUrl}:${url.popTick}`,
    });

  const activeAgentRoles = useMemo(() => {
    const running = stream.traceNodes.filter((n) => n.status === "running");
    return running.length > 0
      ? running.map((n) => ({ agent: n.agent, role: n.role }))
      : EMPTY_ACTIVE_AGENT_ROLES;
  }, [stream.traceNodes]);

  useEffect(() => {
    document.title = demoMode
      ? "Agent Orchestration Patterns — Interactive Demo"
      : "Agent Orchestration Patterns";
  }, [demoMode]);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current !== null) {
        clearTimeout(highlightTimerRef.current);
      }
    };
  }, []);

  const showCompareView = url.activeView === "compare";
  const showTraceInspector =
    stream.traceNodes.length > 0 || stream.totalSteps > 0;

  useEffect(() => {
    if (showCompareView || demoMode) return;
    const pendingPrompt = pendingLivePromptRef.current;
    if (pendingPrompt === null) return;
    pendingLivePromptRef.current = null;
    bottomDockRef.current?.setPrompt(pendingPrompt, false);
    focusPromptOrMain();
  }, [demoMode, focusPromptOrMain, showCompareView]);

  const startRun = useCallback(
    (pattern: string, prompt: string, openPlayground: boolean) => {
      clearHighlight();
      incrementRunCounter();
      if (openPlayground) {
        navigateToPlayground();
      } else {
        clearPendingHydrationTrace();
      }
      send(pattern, prompt);
    },
    [
      clearHighlight,
      clearPendingHydrationTrace,
      incrementRunCounter,
      navigateToPlayground,
      send,
    ],
  );

  const handleReset = useCallback(() => {
    clearPendingHydrationTrace();
    clearHighlight();
    incrementRunCounter();
    reset();
  }, [clearHighlight, clearPendingHydrationTrace, incrementRunCounter, reset]);

  const handleSend = useCallback(
    (prompt: string) => {
      const trimmed = prompt.trim();
      if (!trimmed || !selectedPattern || isStreaming) return;
      startRun(selectedPattern, trimmed, true);
    },
    [isStreaming, selectedPattern, startRun],
  );

  const handleTryPrompt = useCallback(
    (prompt: string) => {
      if (demoMode && isStreaming) return;
      if (demoMode && selectedPattern) {
        startRun(selectedPattern, prompt, true);
        return;
      }
      navigateToPlayground();
      if (bottomDockRef.current) {
        bottomDockRef.current.setPrompt(prompt, true);
      } else {
        setLiveDraft(prompt);
        pendingLivePromptRef.current = prompt;
      }
    },
    [demoMode, isStreaming, navigateToPlayground, selectedPattern, startRun],
  );

  const handlePlayDefaultDemo = useCallback(() => {
    if (!selectedPattern || isStreaming) return;
    const firstPrompt =
      getPatternContent(selectedPattern)?.suggestedPrompts[0]?.prompt;
    if (firstPrompt) {
      startRun(selectedPattern, firstPrompt, true);
    } else {
      clearPendingHydrationTrace();
    }
  }, [clearPendingHydrationTrace, isStreaming, selectedPattern, startRun]);

  const handleCancel = useCallback(() => {
    clearPendingHydrationTrace();
    cancel();
  }, [cancel, clearPendingHydrationTrace]);

  const handleRetry = useCallback(() => {
    if (!selectedPattern || !lastInput || isStreaming) return;
    startRun(selectedPattern, lastInput, false);
  }, [isStreaming, lastInput, selectedPattern, startRun]);

  const handleReplay = useCallback(() => {
    clearHighlight();
    incrementRunCounter();
    replay();
  }, [clearHighlight, incrementRunCounter, replay]);

  const handleSelectStep = useCallback((stepIndex: number) => {
    setHighlightedStepIndex(stepIndex);
    const el = document.getElementById(`step-${stepIndex}`);
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({
        behavior: prefersReducedMotion() ? "auto" : "smooth",
        block: "center",
      });
    }
    if (highlightTimerRef.current !== null) {
      clearTimeout(highlightTimerRef.current);
    }
    highlightTimerRef.current = setTimeout(() => {
      setHighlightedStepIndex(null);
      highlightTimerRef.current = null;
    }, 2400);
  }, []);

  const handleCopyShareLink = useCallback(() => {
    if (typeof window === "undefined") return;
    const shareUrl = buildShareableUrl(
      window.location.origin,
      window.location.pathname,
      urlAppState,
    );
    void copyShareUrl(shareUrl);
  }, [copyShareUrl, urlAppState]);

  useExploreShortcuts({
    enabled: shortcutsEnabled,
    activeView: url.activeView,
    mobileExplorePane: url.mobileExplorePane,
    demoMode,
    selectedPattern,
    isStreaming,
    isPlaybackActive: stream.isPlaybackActive,
    canReplay: stream.canReplay,
    currentStep: stream.currentStep,
    totalSteps: stream.totalSteps,
    hasTrace: showTraceInspector,
    isInspectorOpen,
    inspectorTab: url.inspectorTab,
    inspectorContainerRef,
    onTogglePause: stream.togglePause,
    onReplay: handleReplay,
    onPlayDefaultDemo: handlePlayDefaultDemo,
    onScrubToStep: stream.scrubToStep,
    onSelectInspectorTab: url.setInspectorTab,
  });

  return (
    <div className="flex flex-col h-dvh overflow-hidden p-2 lg:p-2.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] lg:pb-[max(0.625rem,env(safe-area-inset-bottom))] gap-2">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-white focus:px-3 focus:py-2 focus:text-xs focus:font-semibold focus:text-[var(--color-text-primary)] focus:shadow-md focus:ring-2 focus:ring-[var(--color-accent)]"
      >
        Skip to main content
      </a>

      <span className="sr-only" role="status" aria-live="polite">
        {shareStatus === "copied"
          ? "Shareable link copied to clipboard"
          : shareStatus === "failed"
            ? "Unable to copy shareable link"
            : ""}
      </span>

      <header className="shrink-0 flex items-center justify-between gap-3 px-2 sm:px-3 py-1">
        <div className="flex items-center gap-2 min-w-0">
          <img
            src="/favicon.svg"
            alt=""
            aria-hidden="true"
            className="h-5 w-5 shrink-0 rounded-md"
          />
          <h1 className="text-[15px] font-semibold text-[var(--color-text-primary)] tracking-tight truncate">
            Agent Orchestration Patterns
          </h1>
          {demoMode && (
            <span className="shrink-0 rounded-full bg-blue-100/90 border border-blue-200 px-2 py-[3px] text-[10px] leading-none font-semibold uppercase tracking-wide text-blue-700">
              Demo
            </span>
          )}
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <nav
            aria-label="Primary view"
            className="hidden lg:inline-flex items-center rounded-xl glass-strong p-0.5 gap-0.5 text-[12px] lg:text-[11px]"
          >
            <button
              type="button"
              aria-pressed={!showCompareView}
              onClick={() => url.handleOpenExplore()}
              className={`rounded-lg px-3 py-1 transition-[background-color,color,box-shadow,scale] duration-150 motion-safe:active:scale-[0.98] ${
                !showCompareView
                  ? "bg-[var(--color-accent)] text-white font-semibold shadow-xs"
                  : "font-medium text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-white/50"
              }`}
            >
              Explore
            </button>
            <button
              type="button"
              aria-pressed={showCompareView}
              onClick={url.handleOpenCompare}
              className={`rounded-lg px-3 py-1 transition-[background-color,color,box-shadow,scale] duration-150 motion-safe:active:scale-[0.98] ${
                showCompareView
                  ? "bg-[var(--color-accent)] text-white font-semibold shadow-xs"
                  : "font-medium text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-white/50"
              }`}
            >
              Compare Patterns
            </button>
          </nav>

          <a
            href="https://github.com/uid4oe/agent-orchestration-patterns"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="View on GitHub (opens in a new tab)"
            title="View on GitHub"
            className="shrink-0 inline-flex items-center justify-center h-11 w-11 lg:h-8 lg:w-8 rounded-lg text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)] hover:bg-white/75 motion-safe:active:scale-[0.97] transition-[background-color,color,scale] duration-150"
          >
            <svg
              className="h-5 w-5"
              fill="currentColor"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path d="M12 0c-6.626 0-12 5.373-12 12 0 5.302 3.438 9.8 8.207 11.387.599.111.793-.261.793-.577v-2.234c-3.338.726-4.033-1.416-4.033-1.416-.546-1.387-1.333-1.756-1.333-1.756-1.089-.745.083-.729.083-.729 1.205.084 1.839 1.237 1.839 1.237 1.07 1.834 2.807 1.304 3.492.997.107-.775.418-1.305.762-1.604-2.665-.305-5.467-1.334-5.467-5.931 0-1.311.469-2.381 1.236-3.221-.124-.303-.535-1.524.117-3.176 0 0 1.008-.322 3.301 1.23.957-.266 1.983-.399 3.003-.404 1.02.005 2.047.138 3.006.404 2.291-1.552 3.297-1.23 3.297-1.23.653 1.653.242 2.874.118 3.176.77.84 1.235 1.911 1.235 3.221 0 4.609-2.807 5.624-5.479 5.921.43.372.823 1.102.823 2.222v3.293c0 .319.192.694.801.576 4.765-1.589 8.199-6.086 8.199-11.386 0-6.627-5.373-12-12-12z" />
            </svg>
          </a>
        </div>
      </header>

      <nav
        aria-label="Mobile view switcher"
        className="lg:hidden shrink-0 grid grid-cols-3 gap-0.5 rounded-xl glass-strong p-0.5 text-[12px]"
      >
        {MOBILE_TABS.map((tab) => {
          const active =
            tab.id === "compare"
              ? showCompareView
              : !showCompareView && url.mobileExplorePane === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              aria-pressed={active}
              onClick={() => {
                if (tab.id === "compare") {
                  url.handleOpenCompare();
                } else {
                  url.handleOpenExplore(tab.id);
                }
              }}
              className={`rounded-lg py-2 min-h-[44px] transition-[background-color,color,box-shadow,scale] duration-150 motion-safe:active:scale-[0.98] ${
                active
                  ? "bg-[var(--color-accent)] text-white font-semibold shadow-xs"
                  : "font-medium text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-white/50"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </nav>

      {showCompareView ? (
        <main
          id="main-content"
          ref={compareMainRef}
          tabIndex={-1}
          className="flex-1 min-h-0 glass-strong rounded-2xl overflow-hidden focus:outline-none focus-visible:outline-none"
        >
          <ErrorBoundary name="Pattern comparison">
            <Suspense
              fallback={
                <div
                  role="status"
                  className="h-full flex items-center justify-center text-xs text-[var(--color-text-secondary)]"
                >
                  Loading pattern comparison workspace…
                </div>
              }
            >
              <LazyComparePatternsView
                selectedPattern={selectedPattern}
                onSelectPattern={url.handleExplorePatternFromCompare}
                comparePair={url.comparePair}
                onChangeComparePair={url.handleComparePairSelect}
                compareTraces={url.compareTraces}
                onChangeCompareTraces={url.setCompareTraces}
                activeGoal={url.compareGoal}
                onChangeGoal={url.setCompareGoal}
                onCopyShareLink={handleCopyShareLink}
                shareStatus={shareStatus}
                demoMode={demoMode}
              />
            </Suspense>
          </ErrorBoundary>
        </main>
      ) : (
        <main
          id="main-content"
          ref={exploreMainRef}
          tabIndex={-1}
          className="flex flex-1 min-h-0 flex-col lg:flex-row gap-2 lg:gap-2.5 focus:outline-none focus-visible:outline-none"
        >
          <div
            className={`${
              url.mobileExplorePane === "learn" ? "flex" : "hidden"
            } lg:flex flex-col flex-1 min-w-0 min-h-0 glass rounded-2xl overflow-hidden`}
          >
            <LearnView
              selectedPattern={selectedPattern}
              onTryPrompt={handleTryPrompt}
              onSelectPattern={url.handlePatternSelect}
              onOpenCompare={url.handleOpenCompare}
              onCompareWith={url.handleComparePairSelect}
              activeAgents={stream.activeAgents}
              activeAgentRoles={activeAgentRoles}
              demoMode={demoMode}
              isStreaming={isStreaming}
            />
          </div>

          <div
            className={`${
              url.mobileExplorePane === "playground" ? "flex" : "hidden"
            } lg:flex flex-1 min-w-0 min-h-0 flex-col gap-2`}
          >
            <div className="flex-1 min-h-[96px] sm:min-h-[140px] glass-strong rounded-2xl overflow-hidden">
              <Chat
                messages={stream.messages}
                events={stream.recordedEvents}
                isStreaming={isStreaming}
                error={stream.error}
                selectedPattern={selectedPattern}
                demoMode={demoMode}
                demoNotice={stream.demoNotice}
                activeAgents={stream.activeAgents}
                highlightedStepIndex={highlightedStepIndex}
                isPaused={stream.isPaused}
                isScrubbed={stream.isScrubbed}
                currentStep={stream.currentStep}
                totalSteps={stream.totalSteps}
                canRetry={Boolean(lastInput && !isStreaming)}
                onRetry={handleRetry}
                onPlayDemo={handlePlayDefaultDemo}
                onTryPrompt={handleTryPrompt}
              />
            </div>

            {showTraceInspector && (
              <div
                ref={inspectorContainerRef}
                className="shrink-0 flex flex-col min-h-0 [@media(max-height:480px)]:max-h-[55%] glass-strong rounded-2xl overflow-hidden"
              >
                <ErrorBoundary
                  key={selectedPattern ?? "none"}
                  name="Trace Inspector"
                  compact
                >
                  <Suspense
                    fallback={
                      <div
                        role="status"
                        className="px-4 py-3 text-xs text-[var(--color-text-secondary)]"
                      >
                        Loading trace inspector…
                      </div>
                    }
                  >
                    <LazyTraceInspector
                      pattern={selectedPattern}
                      traceLabel={stream.activeTraceLabel}
                      prompt={lastInput}
                      runId={runCounter}
                      demoMode={demoMode}
                      traceNodes={stream.traceNodes}
                      traceEdges={stream.traceEdges}
                      recordedEvents={stream.recordedEvents}
                      isStreaming={isStreaming}
                      totalUsage={stream.totalUsage}
                      runDurationMs={stream.runDurationMs}
                      selectedStepIndex={highlightedStepIndex}
                      onSelectStep={handleSelectStep}
                      isOpen={isInspectorOpen}
                      onToggleOpen={handleToggleInspectorOpen}
                      activeTab={url.inspectorTab}
                      onTabChange={url.setInspectorTab}
                      onCopyShareLink={handleCopyShareLink}
                      shareStatus={shareStatus}
                      isScrubbed={stream.isScrubbed}
                      isPlaybackActive={stream.isPlaybackActive}
                      isPaused={stream.isPaused}
                      speed={stream.speed}
                      canReplay={stream.canReplay}
                      currentStep={stream.currentStep}
                      totalSteps={stream.totalSteps}
                      onTogglePause={stream.togglePause}
                      onSpeedChange={stream.setSpeed}
                      onSkipToEnd={stream.skipToEnd}
                      onReplay={handleReplay}
                      onScrubToStep={stream.scrubToStep}
                      shortcutsEnabled={shortcutsEnabled}
                      onToggleShortcuts={handleToggleShortcuts}
                    />
                  </Suspense>
                </ErrorBoundary>
              </div>
            )}
          </div>
        </main>
      )}

      {!showCompareView && (
        <BottomDock
          ref={bottomDockRef}
          initialDraft={liveDraft}
          onDraftPersist={setLiveDraft}
          demoMode={demoMode}
          selectedPattern={selectedPattern}
          isStreaming={isStreaming}
          hasMessages={stream.messages.length > 0}
          onSelectPattern={url.handlePatternSelect}
          onInitialSelectPattern={url.handleInitialPatternSelect}
          onSend={handleSend}
          onPlayDefaultDemo={handlePlayDefaultDemo}
          onCancel={handleCancel}
          onReset={handleReset}
        />
      )}
    </div>
  );
}
