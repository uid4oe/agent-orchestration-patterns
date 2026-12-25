import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  formatPatternLabel,
  getPatternContent,
} from "../data/pattern-content.ts";
import {
  isAgentMessage,
  isHandoffMessage,
  isUserMessage,
  type ChatMessage,
  type RecordedStreamEvent,
} from "../types.ts";
import { MessageBubble } from "./MessageBubble.tsx";
import { PatternIcon } from "./PatternIcon.tsx";
import { SuggestedPrompts } from "./SuggestedPrompts.tsx";

interface ChatProps {
  messages: ChatMessage[];
  events?: readonly RecordedStreamEvent[];
  isStreaming: boolean;
  error: string | null;
  selectedPattern?: string | null;
  demoMode?: boolean;
  demoNotice?: string | null;
  activeAgents?: readonly string[];
  highlightedStepIndex?: number | null;
  isPaused?: boolean;
  isScrubbed?: boolean;
  currentStep?: number;
  totalSteps?: number;
  canRetry?: boolean;
  onRetry?: () => void;
  onPlayDemo?: () => void;
  onTryPrompt?: (prompt: string) => void;
}

export function Chat({
  messages,
  events,
  isStreaming,
  error,
  selectedPattern = null,
  demoMode = false,
  demoNotice = null,
  activeAgents = [],
  highlightedStepIndex = null,
  isPaused = false,
  isScrubbed = false,
  currentStep = 0,
  totalSteps = 0,
  canRetry = false,
  onRetry,
  onPlayDemo,
  onTryPrompt,
}: ChatProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const isNearBottomRef = useRef(true);
  const programmaticScrollTopRef = useRef<number | null>(null);
  const programmaticScrollRafRef = useRef<number | null>(null);
  const [scrolledAwayPattern, setScrolledAwayPattern] = useState<string | null>(
    null,
  );
  const patternKey = selectedPattern ?? "__default__";
  const prevStreamingRef = useRef(isStreaming);
  const prevPatternKeyRef = useRef(patternKey);
  const [settledAnnouncement, setSettledAnnouncement] = useState<{
    patternKey: string;
    message: string;
  } | null>(null);

  const showJumpToBottom =
    scrolledAwayPattern === patternKey && messages.length > 0;

  const clearProgrammaticScroll = useCallback(() => {
    programmaticScrollTopRef.current = null;
    if (programmaticScrollRafRef.current !== null) {
      cancelAnimationFrame(programmaticScrollRafRef.current);
      programmaticScrollRafRef.current = null;
    }
  }, []);

  useEffect(() => clearProgrammaticScroll, [clearProgrammaticScroll]);

  const pinScrollToBottom = useCallback((el: HTMLDivElement) => {
    const prevScrollTop = el.scrollTop;
    const targetScrollTop = el.scrollHeight;
    const maxScrollTop = Math.max(0, targetScrollTop - el.clientHeight);
    if (prevScrollTop >= maxScrollTop) {
      return;
    }
    el.scrollTop = targetScrollTop;
    const appliedScrollTop = el.scrollTop;
    if (appliedScrollTop === prevScrollTop) {
      return;
    }
    programmaticScrollTopRef.current = appliedScrollTop;
    if (programmaticScrollRafRef.current !== null) {
      cancelAnimationFrame(programmaticScrollRafRef.current);
    }
    programmaticScrollRafRef.current = requestAnimationFrame(() => {
      programmaticScrollRafRef.current = null;
      programmaticScrollTopRef.current = null;
    });
  }, []);

  const handleScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const expectedTop = programmaticScrollTopRef.current;
    if (expectedTop !== null) {
      clearProgrammaticScroll();
      if (Math.abs(el.scrollTop - expectedTop) <= 1) {
        return;
      }
    }
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distanceFromBottom < 72;
    isNearBottomRef.current = nearBottom;
    setScrolledAwayPattern(nearBottom ? null : patternKey);
  }, [clearProgrammaticScroll, patternKey]);

  const scrollToBottom = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    pinScrollToBottom(el);
    isNearBottomRef.current = true;
    setScrolledAwayPattern(null);
    el.focus();
  }, [pinScrollToBottom]);

  useEffect(() => {
    isNearBottomRef.current = true;
    const el = scrollRef.current;
    if (el) {
      pinScrollToBottom(el);
    }
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) {
        setScrolledAwayPattern(null);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [patternKey, pinScrollToBottom]);

  useEffect(() => {
    if (highlightedStepIndex !== null) {
      isNearBottomRef.current = false;
      return;
    }
    const el = scrollRef.current;
    if (!el) return;
    if (isNearBottomRef.current) {
      pinScrollToBottom(el);
      return;
    }
    let cancelled = false;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (distanceFromBottom < 72) {
      isNearBottomRef.current = true;
      queueMicrotask(() => {
        if (!cancelled) {
          setScrolledAwayPattern((prev) => (prev === patternKey ? null : prev));
        }
      });
    }
    return () => {
      cancelled = true;
    };
  }, [messages, error, patternKey, highlightedStepIndex, pinScrollToBottom]);

  useEffect(() => {
    const wasStreaming = prevStreamingRef.current;
    const prevPatternKey = prevPatternKeyRef.current;
    prevStreamingRef.current = isStreaming;
    prevPatternKeyRef.current = patternKey;

    let nextAnnouncement:
      | { patternKey: string; message: string }
      | null
      | undefined;

    if (
      prevPatternKey !== patternKey ||
      isStreaming ||
      isPaused ||
      isScrubbed ||
      error
    ) {
      nextAnnouncement = null;
    } else if (wasStreaming && !isStreaming) {
      if (messages.length === 0) {
        nextAnnouncement = null;
      } else if (totalSteps > 0 && currentStep < totalSteps) {
        nextAnnouncement = { patternKey, message: "Run stopped" };
      } else {
        nextAnnouncement = { patternKey, message: "Run complete" };
      }
    }

    if (nextAnnouncement === undefined) {
      return;
    }

    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) {
        setSettledAnnouncement(nextAnnouncement);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [
    currentStep,
    error,
    isPaused,
    isScrubbed,
    isStreaming,
    messages.length,
    patternKey,
    totalSteps,
  ]);

  // Announce ONLY coarse run lifecycle changes — never every streaming chunk
  const statusAnnouncement = useMemo(() => {
    if (error) {
      return "";
    }
    if ((isPaused || isScrubbed) && totalSteps > 0) {
      const clampedStep = Math.max(0, Math.min(currentStep, totalSteps));
      return `Paused at step ${clampedStep} of ${totalSteps}`;
    }
    if (isPaused) {
      return "Paused";
    }
    if (isStreaming) {
      if (activeAgents.length > 0) {
        return `Running ${activeAgents.join(", ")}`;
      }
      const lastEvent =
        events && events.length > 0
          ? events[events.length - 1]?.event
          : undefined;
      if (lastEvent?.type === "handoff") {
        return `Handoff: ${lastEvent.from} to ${lastEvent.to}`;
      }
      const lastMessage =
        messages.length > 0 ? messages[messages.length - 1] : undefined;
      if (lastMessage && isHandoffMessage(lastMessage)) {
        return `Handoff: ${lastMessage.from} to ${lastMessage.to}`;
      }
      if (lastEvent?.type === "agent_end") {
        return "";
      }
      return selectedPattern
        ? `Running ${selectedPattern} pattern`
        : "Running pattern";
    }
    if (
      messages.length > 0 &&
      settledAnnouncement?.patternKey === patternKey
    ) {
      return settledAnnouncement.message;
    }
    return "";
  }, [
    activeAgents,
    currentStep,
    error,
    events,
    isPaused,
    isScrubbed,
    isStreaming,
    messages,
    patternKey,
    selectedPattern,
    settledAnnouncement,
    totalSteps,
  ]);

  const isRunActivelyStreaming = isStreaming && !isPaused;
  const emptyStatePrompts =
    messages.length === 0 && demoMode && selectedPattern && onPlayDemo && onTryPrompt
      ? getPatternContent(selectedPattern)?.suggestedPrompts
      : undefined;

  return (
    <div className="relative h-full flex flex-col">
      <h2 className="sr-only">Playground</h2>

      <div role="status" aria-live="polite" className="sr-only">
        {statusAnnouncement}
      </div>

      <div
        ref={scrollRef}
        tabIndex={0}
        role="region"
        aria-label="Agent conversation transcript"
        onScroll={handleScroll}
        className="flex-1 min-h-0 overflow-y-auto py-4 custom-scrollbar focus-visible:outline-offset-[-2px]"
      >
        <div
          className={
            messages.length === 0 ? "min-h-full flex flex-col" : undefined
          }
        >
          {messages.length === 0 && (
            <div className="flex-1 flex flex-col items-center justify-center px-6 py-2 text-center text-[var(--color-text-tertiary)]">
              {selectedPattern ? (
                <PatternIcon
                  pattern={selectedPattern}
                  size="lg"
                  framed
                  className="mb-3"
                />
              ) : (
                <svg
                  className="h-10 w-10 mb-3 opacity-50"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={1.5}
                  aria-hidden="true"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M8.625 12a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Zm0 0H8.25m4.125 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Zm0 0H12m4.125 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Zm0 0h-.375M21 12c0 4.556-4.03 8.25-9 8.25a9.764 9.764 0 0 1-2.555-.337A5.972 5.972 0 0 1 5.41 20.97a5.969 5.969 0 0 1-.474-.065 4.48 4.48 0 0 0 .978-2.025c.09-.457-.133-.901-.467-1.226C3.93 16.178 3 14.189 3 12c0-4.556 4.03-8.25 9-8.25s9 3.694 9 8.25Z"
                  />
                </svg>
              )}
              {demoMode && selectedPattern && onPlayDemo ? (
                <div className="flex flex-col items-center gap-3.5 max-w-sm">
                  <p className="text-sm text-[var(--color-text-secondary)] leading-relaxed [text-wrap:balance]">
                    Watch the{" "}
                    <span className="font-semibold text-[var(--color-text-primary)]">
                      {formatPatternLabel(selectedPattern)}
                    </span>{" "}
                    orchestration stream step by step
                  </p>
                  {isStreaming && (
                    <p className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--color-accent)]">
                      <span
                        aria-hidden="true"
                        className="h-1.5 w-1.5 rounded-full bg-[var(--color-accent)] animate-pulse"
                      />
                      Starting demo trace…
                    </p>
                  )}
                  <button
                    type="button"
                    disabled={isStreaming}
                    onClick={onPlayDemo}
                    className="inline-flex items-center justify-center gap-2 min-h-[44px] lg:min-h-0 rounded-xl bg-[var(--color-accent)] hover:bg-[var(--color-accent-hover)] active:scale-[0.98] disabled:opacity-45 disabled:cursor-not-allowed px-4 py-2 text-sm font-medium text-white shadow-sm shadow-blue-600/20 transition-[background-color,box-shadow,scale,opacity] duration-150"
                  >
                    <svg
                      className="h-4 w-4 fill-current"
                      viewBox="0 0 24 24"
                      aria-hidden="true"
                    >
                      <path d="M8 5.14v14l11-7-11-7Z" />
                    </svg>
                    Play Demo
                  </button>
                  {onTryPrompt &&
                    emptyStatePrompts &&
                    emptyStatePrompts.length > 0 && (
                      <div className="pt-0.5">
                        <SuggestedPrompts
                          prompts={emptyStatePrompts}
                          onTryPrompt={onTryPrompt}
                          demoMode={true}
                          disabled={isStreaming}
                          heading={null}
                          centered
                        />
                      </div>
                    )}
                </div>
              ) : (
                <div className="flex flex-col items-center gap-2">
                  {isStreaming && (
                    <p className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--color-accent)]">
                      <span
                        aria-hidden="true"
                        className="h-1.5 w-1.5 rounded-full bg-[var(--color-accent)] animate-pulse"
                      />
                      {demoMode ? "Starting demo trace…" : "Starting run…"}
                    </p>
                  )}
                  <span className="text-sm">Send a message to begin</span>
                </div>
              )}
            </div>
          )}

          {demoNotice && messages.length > 0 && (
            <div className="px-4 sm:px-5 pb-2 animate-fade-in">
              <div className="rounded-xl border border-blue-200/80 bg-blue-50/75 px-3.5 py-2 text-[11px] text-blue-800 leading-relaxed">
                {demoNotice}
              </div>
            </div>
          )}

          {messages.map((msg) => {
            if (isUserMessage(msg)) {
              return (
                <div
                  key={msg.id}
                  className="animate-message-in flex justify-end px-4 sm:px-5 py-2.5"
                >
                  <div className="max-w-[85%] sm:max-w-md">
                    <div className="rounded-2xl rounded-br-md bg-[var(--color-accent)] px-4 py-2.5 text-[13px] text-white leading-relaxed whitespace-pre-wrap break-words shadow-sm">
                      {msg.content}
                    </div>
                  </div>
                </div>
              );
            }

            if (isHandoffMessage(msg)) {
              return (
                <div
                  key={msg.id}
                  className="animate-message-in flex items-center gap-2 px-4 sm:px-5 py-2 my-0.5"
                >
                  <span className="h-px flex-1 min-w-3 bg-gradient-to-r from-transparent via-[var(--color-border)] to-transparent" />
                  <span className="inline-flex flex-wrap items-center justify-center gap-x-1.5 gap-y-0.5 max-w-full rounded-2xl bg-white/85 border border-slate-200/80 px-3 py-1 text-[11px] text-[var(--color-text-secondary)] shadow-xs text-center">
                    <span className="font-semibold text-[var(--color-text-primary)]">
                      {msg.from}
                    </span>
                    <svg
                      width="12"
                      height="12"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="text-[var(--color-accent)] shrink-0"
                      aria-hidden="true"
                    >
                      <path d="M5 12h14M12 5l7 7-7 7" />
                    </svg>
                    <span className="font-semibold text-[var(--color-text-primary)]">
                      {msg.to}
                    </span>
                    {msg.reason && (
                      <span className="text-[var(--color-text-tertiary)] break-words">
                        &middot; {msg.reason}
                      </span>
                    )}
                  </span>
                  <span className="h-px flex-1 min-w-3 bg-gradient-to-r from-transparent via-[var(--color-border)] to-transparent" />
                </div>
              );
            }

            if (isAgentMessage(msg)) {
              return (
                <MessageBubble
                  key={msg.id}
                  message={msg}
                  isHighlighted={
                    !msg.isHistorical && highlightedStepIndex === msg.stepIndex
                  }
                  isRunStreaming={msg.isStreaming && isRunActivelyStreaming}
                />
              );
            }

            return null;
          })}

          {error && (
            <div className="px-4 sm:px-5 py-2 animate-fade-in">
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-[13px] text-red-700"
              >
                <span className="break-words">{error}</span>
                {canRetry && onRetry && (
                  <button
                    type="button"
                    onClick={onRetry}
                    className="shrink-0 inline-flex items-center justify-center min-h-[44px] lg:min-h-0 rounded-lg bg-red-600 hover:bg-red-700 active:scale-[0.98] px-3 py-1.5 text-xs font-medium text-white transition-[background-color,scale] duration-150"
                  >
                    Retry
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {showJumpToBottom && messages.length > 0 && (
        <button
          type="button"
          onClick={scrollToBottom}
          aria-label="Jump to bottom"
          className="absolute bottom-3 right-4 inline-flex items-center gap-1.5 min-h-[44px] lg:min-h-0 rounded-full glass-strong px-3 py-1.5 text-[11px] font-medium text-[var(--color-text-primary)] shadow-md hover:bg-white hover:border-slate-300/90 active:scale-[0.98] transition-[background-color,border-color,scale,box-shadow] duration-150"
        >
          <svg
            className="h-3.5 w-3.5 text-[var(--color-accent)]"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth={2.5}
            aria-hidden="true"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M19.5 13.5 12 21m0 0-7.5-7.5M12 21V3"
            />
          </svg>
          Jump to bottom
        </button>
      )}
    </div>
  );
}
