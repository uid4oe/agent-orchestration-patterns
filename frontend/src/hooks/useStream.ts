import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { IS_DEMO_MODE } from "../config.ts";
import {
  findDemoTrace,
  findDemoTraceById,
} from "../data/demo-traces/index.ts";
import { runLivePatternStream } from "../services/stream-transport.ts";
import type {
  ChatMessage,
  PlaybackSpeed,
  RecordedStreamEvent,
  TokenUsage,
  TraceEdge,
  TraceNode,
} from "../types.ts";
import {
  archiveMessagesForNextTurn,
  buildReplaySchedule,
  createInitialState,
  EMPTY_STATE,
  finalizeCanceledRun,
  finalizeRunOutcome,
  finalizeUnexpectedEOF,
  getStepMilestoneIndices,
  nextMessageId,
  normalizeStepCount,
  reduceEvent,
  reduceStateToStep,
  type ScheduledPlaybackItem,
  type StreamState,
} from "../utils/stream-engine.ts";
import { createRecord, getOwn, setOwn } from "../utils/safe-record.ts";

function isAbortError(err: unknown): boolean {
  return (
    (err instanceof DOMException || err instanceof Error) &&
    err.name === "AbortError"
  );
}

interface PlaybackController {
  runId: number;
  pattern: string;
  items: ScheduledPlaybackItem[];
  cursor: number;
  timerId: ReturnType<typeof setTimeout> | null;
  paused: boolean;
  speed: PlaybackSpeed;
  active: boolean;
  scheduleNext: () => void;
}

export interface UseStreamOptions {
  demoMode?: boolean;
}

export interface UseStreamReturn {
  messages: ChatMessage[];
  traceNodes: TraceNode[];
  traceEdges: TraceEdge[];
  recordedEvents: RecordedStreamEvent[];
  isStreaming: boolean;
  error: string | null;
  totalUsage: TokenUsage | null;
  runDurationMs: number | null;
  activeAgents: string[];
  demoNotice: string | null;
  lastInput: string | null;
  activeTraceId: string | null;
  activeTraceLabel: string | null;
  isPaused: boolean;
  speed: PlaybackSpeed;
  isPlaybackActive: boolean;
  canReplay: boolean;
  currentStep: number;
  totalSteps: number;
  isScrubbed: boolean;
  send: (pattern: string, input: string) => void;
  playDemoTrace: (
    pattern: string,
    traceId: string,
    onSettled?: () => void,
  ) => void;
  cancel: () => void;
  reset: () => void;
  togglePause: () => void;
  setSpeed: (speed: PlaybackSpeed) => void;
  skipToEnd: () => void;
  replay: () => void;
  scrubToStep: (stepCount: number) => void;
}

export function useStream(
  activePattern: string | null,
  options?: UseStreamOptions,
): UseStreamReturn {
  const effectiveDemoMode = options?.demoMode ?? IS_DEMO_MODE;

  const [statesByPattern, setStatesByPattern] = useState<
    Record<string, StreamState>
  >(createRecord);
  const [isPaused, setIsPaused] = useState(false);
  const [speed, setSpeedState] = useState<PlaybackSpeed>(1);
  const [playbackPattern, setPlaybackPattern] = useState<string | null>(null);

  const statesRef = useRef<Record<string, StreamState>>(createRecord());
  const abortRef = useRef<AbortController | null>(null);
  const activeRunPatternRef = useRef<string | null>(null);
  const runIdRef = useRef(0);
  const speedRef = useRef<PlaybackSpeed>(1);
  const playbackRef = useRef<PlaybackController | null>(null);

  // Synchronous mirror kept in lockstep by updatePatternState so same-tick
  // sequences (scrubToStep -> togglePause, skipToEnd -> replay) never read stale state.
  const updatePatternState = useCallback(
    (pattern: string, updater: (prev: StreamState) => StreamState) => {
      const syncPrevMap = statesRef.current;
      const syncCurrent = getOwn(syncPrevMap, pattern) ?? EMPTY_STATE;
      const syncNext = updater(syncCurrent);
      if (syncNext !== syncCurrent || !Object.hasOwn(syncPrevMap, pattern)) {
        statesRef.current = setOwn(syncPrevMap, pattern, syncNext);
      }

      setStatesByPattern((prevMap) => {
        const current = getOwn(prevMap, pattern) ?? EMPTY_STATE;
        const next = current === syncCurrent ? syncNext : updater(current);
        if (next === current && Object.hasOwn(prevMap, pattern)) {
          return prevMap;
        }
        return setOwn(prevMap, pattern, next);
      });
    },
    [],
  );

  const clearPlaybackController = useCallback(
    (controller: PlaybackController, pattern: string) => {
      if (controller.timerId !== null) {
        clearTimeout(controller.timerId);
        controller.timerId = null;
      }
      controller.active = false;
      if (playbackRef.current === controller) {
        playbackRef.current = null;
      }
      if (activeRunPatternRef.current === pattern) {
        activeRunPatternRef.current = null;
      }
      setPlaybackPattern(null);
      setIsPaused(false);
    },
    [],
  );

  const handleDemoLoadError = useCallback(
    (pattern: string, runId: number, err: unknown, onSettled?: () => void) => {
      if (runId !== runIdRef.current) {
        return;
      }
      if (activeRunPatternRef.current === pattern) {
        activeRunPatternRef.current = null;
      }
      const message =
        err instanceof Error ? err.message : "Failed to load demo trace";
      updatePatternState(pattern, (prev) => ({
        ...prev,
        isStreaming: false,
        error: message,
        activeAgents: [],
      }));
      onSettled?.();
    },
    [updatePatternState],
  );

  const stopActiveRun = useCallback(
    (skipFinalizeForPattern?: string) => {
      runIdRef.current += 1;
      if (abortRef.current) {
        abortRef.current.abort();
        abortRef.current = null;
      }
      if (playbackRef.current) {
        if (playbackRef.current.timerId !== null) {
          clearTimeout(playbackRef.current.timerId);
        }
        playbackRef.current.active = false;
        playbackRef.current = null;
      }
      setPlaybackPattern(null);
      setIsPaused(false);

      const runningPattern = activeRunPatternRef.current;
      activeRunPatternRef.current = null;
      if (
        runningPattern !== null &&
        runningPattern !== skipFinalizeForPattern
      ) {
        updatePatternState(runningPattern, finalizeCanceledRun);
      }
    },
    [updatePatternState],
  );

  useEffect(() => {
    if (
      activeRunPatternRef.current !== null &&
      activeRunPatternRef.current !== activePattern
    ) {
      stopActiveRun();
    }
  }, [activePattern, stopActiveRun]);

  useEffect(() => {
    return () => {
      stopActiveRun();
    };
  }, [stopActiveRun]);

  const launchPlaybackController = useCallback(
    (
      pattern: string,
      items: ScheduledPlaybackItem[],
      startCursor: number,
    ) => {
      const runId = runIdRef.current;
      setPlaybackPattern(pattern);
      setIsPaused(false);

      const controller: PlaybackController = {
        runId,
        pattern,
        items,
        cursor: startCursor,
        timerId: null,
        paused: false,
        speed: speedRef.current,
        active: true,
        scheduleNext: () => {
          if (!controller.active || controller.runId !== runIdRef.current) {
            return;
          }
          if (controller.paused) {
            return;
          }
          const nextItem = controller.items[controller.cursor];
          if (!nextItem) {
            clearPlaybackController(controller, controller.pattern);
            updatePatternState(controller.pattern, finalizeRunOutcome);
            return;
          }

          const adjustedDelay = Math.max(
            8,
            Math.round(nextItem.delayMs / controller.speed),
          );

          controller.timerId = setTimeout(() => {
            controller.timerId = null;
            if (!controller.active || controller.runId !== runIdRef.current) {
              return;
            }
            controller.cursor += 1;

            const remainingAfterCurrent = controller.items.slice(
              controller.cursor,
            );
            const onlyTrailingDone =
              nextItem.event.type === "error" &&
              remainingAfterCurrent.length > 0 &&
              remainingAfterCurrent.every((item) => item.event.type === "done");
            if (onlyTrailingDone) {
              controller.cursor = controller.items.length;
            }

            const isLast = controller.cursor >= controller.items.length;

            updatePatternState(controller.pattern, (prev) => {
              let reduced = reduceEvent(
                prev,
                nextItem.event,
                nextItem.elapsedMs,
              );
              if (onlyTrailingDone) {
                for (const trailing of remainingAfterCurrent) {
                  reduced = reduceEvent(
                    reduced,
                    trailing.event,
                    trailing.elapsedMs,
                  );
                }
              }
              if (isLast) {
                return finalizeRunOutcome(reduced);
              }
              if (!reduced.isStreaming) {
                return { ...reduced, isStreaming: true };
              }
              return reduced;
            });

            if (isLast) {
              clearPlaybackController(controller, controller.pattern);
              return;
            }

            controller.scheduleNext();
          }, adjustedDelay);
        },
      };

      playbackRef.current = controller;
      controller.scheduleNext();
    },
    [clearPlaybackController, updatePatternState],
  );

  const startScheduledPlayback = useCallback(
    (params: {
      pattern: string;
      items: ScheduledPlaybackItem[];
      baseMessages?: ChatMessage[];
      resolveBaseMessages?: (prev: StreamState) => ChatMessage[];
      demoNotice: string | null;
      lastInput: string | null;
      activeTraceId?: string | null;
      activeTraceLabel?: string | null;
      endedWithUnexpectedEof?: boolean;
      unexpectedEofError?: string | null;
    }) => {
      stopActiveRun(params.pattern);

      const fullTimeline: RecordedStreamEvent[] = params.items.map(
        (item, index) => ({
          index,
          elapsedMs: item.elapsedMs,
          delayMs: item.delayMs,
          event: item.event,
        }),
      );
      const hasItems = params.items.length > 0;

      if (hasItems) {
        activeRunPatternRef.current = params.pattern;
      }

      updatePatternState(params.pattern, (prev) => {
        const resolvedBase = params.resolveBaseMessages
          ? params.resolveBaseMessages(prev)
          : (params.baseMessages ?? prev.baseMessages);
        return {
          ...createInitialState(),
          messages: [...resolvedBase],
          baseMessages: [...resolvedBase],
          timelineEvents: fullTimeline,
          isStreaming: hasItems,
          demoNotice: params.demoNotice,
          lastInput: params.lastInput,
          activeTraceId: params.activeTraceId ?? prev.activeTraceId,
          activeTraceLabel: params.activeTraceLabel ?? prev.activeTraceLabel,
          scrubStep: null,
          endedWithUnexpectedEof: params.endedWithUnexpectedEof ?? false,
          unexpectedEofError: params.unexpectedEofError ?? null,
        };
      });

      if (hasItems) {
        launchPlaybackController(params.pattern, params.items, 0);
      }
    },
    [launchPlaybackController, stopActiveRun, updatePatternState],
  );

  const send = useCallback(
    (pattern: string, input: string) => {
      stopActiveRun(pattern);
      const runId = runIdRef.current;
      activeRunPatternRef.current = pattern;

      const userMsg: ChatMessage = {
        id: nextMessageId(),
        content: input,
        isUser: true,
      };

      updatePatternState(pattern, (prev) => {
        const baseMessages: ChatMessage[] = [
          ...archiveMessagesForNextTurn(prev),
          userMsg,
        ];
        return {
          ...createInitialState(),
          messages: baseMessages,
          baseMessages,
          isStreaming: true,
          lastInput: input,
        };
      });

      if (effectiveDemoMode) {
        void (async () => {
          try {
            const match = await findDemoTrace(pattern, input);
            if (runId !== runIdRef.current) {
              return;
            }
            const demoNotice = match.isExactMatch
              ? null
              : `Static Demo Mode: playing closest recorded trace (“${match.trace.label}”). Run locally with an API key for live LLM generation.`;

            const items: ScheduledPlaybackItem[] = match.trace.events.map(
              (ev) => ({
                delayMs: ev.delayMs,
                elapsedMs: ev.elapsedMs,
                event: ev.event,
              }),
            );

            startScheduledPlayback({
              pattern,
              items,
              demoNotice,
              lastInput: input,
              activeTraceId: match.trace.id,
              activeTraceLabel: match.trace.label,
            });
          } catch (err: unknown) {
            handleDemoLoadError(pattern, runId, err);
          }
        })();
        return;
      }

      const controller = new AbortController();
      abortRef.current = controller;

      void (async () => {
        try {
          const { receivedDone } = await runLivePatternStream({
            pattern,
            input,
            signal: controller.signal,
            onEvent: (event, elapsedMs) => {
              if (runId !== runIdRef.current) return;
              updatePatternState(pattern, (prev) => {
                const reduced = reduceEvent(prev, event, elapsedMs);
                return {
                  ...reduced,
                  timelineEvents: reduced.recordedEvents,
                };
              });
            },
          });

          if (runId !== runIdRef.current) return;
          if (controller.signal.aborted) {
            updatePatternState(pattern, finalizeCanceledRun);
            return;
          }
          if (!receivedDone) {
            updatePatternState(pattern, finalizeUnexpectedEOF);
          }
        } catch (err: unknown) {
          if (runId !== runIdRef.current) return;
          if (isAbortError(err) || controller.signal.aborted) {
            updatePatternState(pattern, finalizeCanceledRun);
            return;
          }
          const message =
            (err instanceof DOMException || err instanceof Error) &&
            err.name === "TimeoutError"
              ? "Request timed out — the server took too long to respond"
              : err instanceof Error
                ? err.message
                : "Unknown error occurred";
          updatePatternState(pattern, (prev) => {
            const effectiveError = prev.error ?? message;
            const settled = finalizeUnexpectedEOF({
              ...prev,
              error: effectiveError,
            });
            return {
              ...settled,
              error: effectiveError,
            };
          });
        } finally {
          if (abortRef.current === controller) {
            abortRef.current = null;
          }
          if (
            runId === runIdRef.current &&
            activeRunPatternRef.current === pattern
          ) {
            activeRunPatternRef.current = null;
          }
        }
      })();
    },
    [
      effectiveDemoMode,
      handleDemoLoadError,
      startScheduledPlayback,
      stopActiveRun,
      updatePatternState,
    ],
  );

  const playDemoTrace = useCallback(
    (pattern: string, traceId: string, onSettled?: () => void) => {
      if (!effectiveDemoMode) return;
      stopActiveRun(pattern);
      const runId = runIdRef.current;
      activeRunPatternRef.current = pattern;

      updatePatternState(pattern, (prev) => ({
        ...prev,
        isStreaming: true,
        error: null,
      }));

      void (async () => {
        try {
          const trace = await findDemoTraceById(pattern, traceId);
          if (runId !== runIdRef.current) {
            return;
          }
          if (!trace) {
            if (activeRunPatternRef.current === pattern) {
              activeRunPatternRef.current = null;
            }
            updatePatternState(pattern, finalizeCanceledRun);
            onSettled?.();
            return;
          }

          const userMsg: ChatMessage = {
            id: nextMessageId(),
            content: trace.prompt,
            isUser: true,
          };

          const items: ScheduledPlaybackItem[] = trace.events.map((ev) => ({
            delayMs: ev.delayMs,
            elapsedMs: ev.elapsedMs,
            event: ev.event,
          }));

          startScheduledPlayback({
            pattern,
            items,
            resolveBaseMessages: (prev) => [
              ...archiveMessagesForNextTurn(prev),
              userMsg,
            ],
            demoNotice: null,
            lastInput: trace.prompt,
            activeTraceId: trace.id,
            activeTraceLabel: trace.label,
          });
          onSettled?.();
        } catch (err: unknown) {
          handleDemoLoadError(pattern, runId, err, onSettled);
        }
      })();
    },
    [
      effectiveDemoMode,
      handleDemoLoadError,
      startScheduledPlayback,
      stopActiveRun,
      updatePatternState,
    ],
  );

  const cancel = useCallback(() => {
    stopActiveRun();
    if (!activePattern) return;
    updatePatternState(activePattern, finalizeCanceledRun);
  }, [activePattern, stopActiveRun, updatePatternState]);

  const reset = useCallback(() => {
    stopActiveRun(activePattern ?? undefined);
    if (!activePattern) return;
    updatePatternState(activePattern, createInitialState);
  }, [activePattern, stopActiveRun, updatePatternState]);

  const togglePause = useCallback(() => {
    const controller = playbackRef.current;
    if (
      controller &&
      controller.active &&
      (activePattern === null || controller.pattern === activePattern)
    ) {
      if (controller.paused) {
        controller.paused = false;
        setIsPaused(false);
        updatePatternState(controller.pattern, (prev) => ({
          ...prev,
          scrubStep: null,
          isStreaming: true,
        }));
        controller.scheduleNext();
      } else {
        controller.paused = true;
        if (controller.timerId !== null) {
          clearTimeout(controller.timerId);
          controller.timerId = null;
        }
        setIsPaused(true);
      }
      return;
    }

    if (!activePattern) return;
    const current = getOwn(statesRef.current, activePattern);
    if (
      !current ||
      current.isStreaming ||
      current.timelineEvents.length === 0
    ) {
      return;
    }
    const milestones = getStepMilestoneIndices(current.timelineEvents);
    const wasScrubbed = current.scrubStep !== null;
    const effectiveStep = wasScrubbed
      ? (current.scrubStep ?? 0)
      : current.completedStepCount;

    if (effectiveStep >= milestones.length) {
      return;
    }

    const startCursor =
      effectiveStep === 0
        ? 0
        : (milestones[effectiveStep - 1] ?? -1) + 1;
    const schedule = buildReplaySchedule(current.timelineEvents);

    stopActiveRun(activePattern);
    activeRunPatternRef.current = activePattern;
    updatePatternState(activePattern, (prev) => {
      if (!wasScrubbed) {
        return {
          ...reduceStateToStep(prev, effectiveStep),
          isStreaming: true,
          scrubStep: null,
        };
      }
      return {
        ...prev,
        isStreaming: true,
        scrubStep: null,
      };
    });
    launchPlaybackController(activePattern, schedule, startCursor);
  }, [activePattern, launchPlaybackController, stopActiveRun, updatePatternState]);

  const setSpeed = useCallback((nextSpeed: PlaybackSpeed) => {
    const controller = playbackRef.current;
    if (
      speedRef.current === nextSpeed &&
      (!controller || !controller.active || controller.speed === nextSpeed)
    ) {
      return;
    }
    speedRef.current = nextSpeed;
    setSpeedState(nextSpeed);
    if (controller && controller.active) {
      if (controller.speed === nextSpeed) {
        return;
      }
      controller.speed = nextSpeed;
      if (!controller.paused && controller.timerId !== null) {
        clearTimeout(controller.timerId);
        controller.timerId = null;
        controller.scheduleNext();
      }
    }
  }, []);

  const skipToEnd = useCallback(() => {
    const controller = playbackRef.current;
    if (
      !controller ||
      !controller.active ||
      (activePattern !== null && controller.pattern !== activePattern)
    ) {
      return;
    }

    const remaining = controller.items.slice(controller.cursor);
    const targetPattern = controller.pattern;
    controller.cursor = controller.items.length;
    clearPlaybackController(controller, targetPattern);

    updatePatternState(targetPattern, (prev) => {
      let next: StreamState = { ...prev, scrubStep: null };
      for (const item of remaining) {
        next = reduceEvent(next, item.event, item.elapsedMs);
      }
      return finalizeRunOutcome(next);
    });
  }, [activePattern, clearPlaybackController, updatePatternState]);

  const replay = useCallback(() => {
    if (!activePattern) return;
    const current = getOwn(statesRef.current, activePattern);
    if (!current || current.timelineEvents.length === 0) return;

    const schedule = buildReplaySchedule(current.timelineEvents);
    startScheduledPlayback({
      pattern: activePattern,
      items: schedule,
      baseMessages: current.baseMessages,
      demoNotice: current.demoNotice,
      lastInput: current.lastInput,
      activeTraceId: current.activeTraceId,
      activeTraceLabel: current.activeTraceLabel,
      endedWithUnexpectedEof: current.endedWithUnexpectedEof,
      unexpectedEofError: current.unexpectedEofError,
    });
  }, [activePattern, startScheduledPlayback]);

  const scrubToStep = useCallback(
    (stepCount: number) => {
      if (!activePattern) return;
      const normalizedStep = normalizeStepCount(stepCount);

      const controller = playbackRef.current;
      if (
        controller &&
        controller.active &&
        controller.pattern === activePattern
      ) {
        if (controller.timerId !== null) {
          clearTimeout(controller.timerId);
          controller.timerId = null;
        }

        const milestones = getStepMilestoneIndices(controller.items);
        const total = milestones.length;
        const clamped = Math.max(0, Math.min(normalizedStep, total));

        if (clamped >= total) {
          controller.cursor = controller.items.length;
          clearPlaybackController(controller, activePattern);
          updatePatternState(activePattern, (prev) =>
            prev.timelineEvents.length === 0
              ? prev
              : reduceStateToStep(prev, clamped),
          );
          return;
        }

        controller.cursor =
          clamped === 0 ? 0 : (milestones[clamped - 1] ?? -1) + 1;
        controller.paused = true;
        setIsPaused(true);

        updatePatternState(activePattern, (prev) =>
          prev.timelineEvents.length === 0
            ? prev
            : {
                ...reduceStateToStep(prev, clamped),
                isStreaming: true,
              },
        );
        return;
      }

      // Never abort an in-flight Live SSE stream when scrubbing
      if (
        abortRef.current !== null &&
        activeRunPatternRef.current === activePattern
      ) {
        return;
      }

      stopActiveRun(activePattern);
      updatePatternState(activePattern, (prev) =>
        prev.timelineEvents.length === 0
          ? prev
          : reduceStateToStep(prev, normalizedStep),
      );
    },
    [activePattern, clearPlaybackController, stopActiveRun, updatePatternState],
  );

  const state = activePattern
    ? (getOwn(statesByPattern, activePattern) ?? EMPTY_STATE)
    : EMPTY_STATE;

  const totalSteps = useMemo(
    () => getStepMilestoneIndices(state.timelineEvents).length,
    [state.timelineEvents],
  );
  const currentStep = state.scrubStep ?? state.completedStepCount;

  const isPlaybackActive =
    activePattern !== null && playbackPattern === activePattern;
  const effectiveIsPaused = isPlaybackActive && isPaused;
  const canReplay = !state.isStreaming && state.timelineEvents.length > 0;

  return {
    messages: state.messages,
    traceNodes: state.traceNodes,
    traceEdges: state.traceEdges,
    recordedEvents: state.recordedEvents,
    isStreaming: state.isStreaming,
    error: state.error,
    totalUsage: state.totalUsage,
    runDurationMs: state.runDurationMs,
    activeAgents: state.activeAgents,
    demoNotice: state.demoNotice,
    lastInput: state.lastInput,
    activeTraceId: state.activeTraceId,
    activeTraceLabel: state.activeTraceLabel,
    isPaused: effectiveIsPaused,
    speed,
    isPlaybackActive,
    canReplay,
    currentStep,
    totalSteps,
    isScrubbed: state.scrubStep !== null,
    send,
    playDemoTrace,
    cancel,
    reset,
    togglePause,
    setSpeed,
    skipToEnd,
    replay,
    scrubToStep,
  };
}
