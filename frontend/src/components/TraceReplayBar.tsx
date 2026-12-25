import {
  memo,
  useCallback,
  useEffect,
  useRef,
  type CSSProperties,
  type FocusEvent as ReactFocusEvent,
} from "react";
import type { PlaybackSpeed } from "../types.ts";

const SPEED_OPTIONS: readonly PlaybackSpeed[] = [0.5, 1, 2, 4];

export interface TraceReplayBarProps {
  scrubberId: string;
  isPlaybackActive: boolean;
  isPaused: boolean;
  isLiveStreaming: boolean;
  speed: PlaybackSpeed;
  canReplay: boolean;
  clampedStep: number;
  totalSteps: number;
  scrubberValueText: string;
  onTogglePause: () => void;
  onSpeedChange: (speed: PlaybackSpeed) => void;
  onSkipToEnd: () => void;
  onReplay: () => void;
  onScrubToStep: (step: number) => void;
}

export const TraceReplayBar = memo(function TraceReplayBar({
  scrubberId,
  isPlaybackActive,
  isPaused,
  isLiveStreaming,
  speed,
  canReplay,
  clampedStep,
  totalSteps,
  scrubberValueText,
  onTogglePause,
  onSpeedChange,
  onSkipToEnd,
  onReplay,
  onScrubToStep,
}: TraceReplayBarProps) {
  const pauseBtnRef = useRef<HTMLButtonElement | null>(null);
  const replayBtnRef = useRef<HTMLButtonElement | null>(null);
  const activeControlFocusedRef = useRef(false);
  const inactiveControlFocusedRef = useRef(false);
  const pendingReplayFocusRef = useRef(false);
  const prevIsPlaybackActiveRef = useRef(isPlaybackActive);

  const handleActiveControlFocus = useCallback(() => {
    activeControlFocusedRef.current = true;
  }, []);

  const handleActiveControlBlur = useCallback(
    (e: ReactFocusEvent<HTMLButtonElement>) => {
      if (e.relatedTarget !== null) {
        activeControlFocusedRef.current = false;
        return;
      }
      const target = e.currentTarget;
      queueMicrotask(() => {
        if (target.isConnected && document.activeElement !== target) {
          activeControlFocusedRef.current = false;
        }
      });
    },
    [],
  );

  const handleInactiveControlFocus = useCallback(() => {
    inactiveControlFocusedRef.current = true;
  }, []);

  const handleInactiveControlBlur = useCallback(
    (e: ReactFocusEvent<HTMLButtonElement>) => {
      if (e.relatedTarget !== null) {
        inactiveControlFocusedRef.current = false;
        return;
      }
      const target = e.currentTarget;
      queueMicrotask(() => {
        if (target.isConnected && document.activeElement !== target) {
          inactiveControlFocusedRef.current = false;
        }
      });
    },
    [],
  );

  const handleSkipClick = useCallback(() => {
    pendingReplayFocusRef.current = true;
    onSkipToEnd();
  }, [onSkipToEnd]);

  useEffect(() => {
    const wasActive = prevIsPlaybackActiveRef.current;
    prevIsPlaybackActiveRef.current = isPlaybackActive;

    if (wasActive && !isPlaybackActive) {
      const shouldFocusReplay =
        pendingReplayFocusRef.current || activeControlFocusedRef.current;
      pendingReplayFocusRef.current = false;
      activeControlFocusedRef.current = false;

      if (!shouldFocusReplay) {
        return;
      }

      const rafId = requestAnimationFrame(() => {
        if (replayBtnRef.current && !replayBtnRef.current.disabled) {
          replayBtnRef.current.focus();
        }
      });
      return () => {
        cancelAnimationFrame(rafId);
      };
    }

    if (!wasActive && isPlaybackActive) {
      const shouldFocusPause = inactiveControlFocusedRef.current;
      inactiveControlFocusedRef.current = false;

      if (!shouldFocusPause) {
        return;
      }

      const rafId = requestAnimationFrame(() => {
        pauseBtnRef.current?.focus();
      });
      return () => {
        cancelAnimationFrame(rafId);
      };
    }
  }, [isPlaybackActive]);

  const rangePct = `${totalSteps > 0 ? (clampedStep / totalSteps) * 100 : 0}%`;

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-xl bg-[var(--color-surface-tertiary)] px-2.5 py-1.5">
      <div className="flex items-center gap-1">
        {isPlaybackActive ? (
          <>
            <button
              ref={pauseBtnRef}
              type="button"
              onClick={onTogglePause}
              onFocus={handleActiveControlFocus}
              onBlur={handleActiveControlBlur}
              title="Play / Pause (Space)"
              className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] lg:min-h-0 lg:min-w-0 lg:h-6 rounded-lg bg-white border border-slate-200/80 px-3 lg:px-2 text-[11px] font-medium text-[var(--color-text-primary)] hover:bg-slate-50 active:scale-[0.97] transition-[background-color,border-color,color,scale] duration-150"
            >
              {isPaused ? "Resume" : "Pause"}
            </button>
            <button
              type="button"
              onClick={handleSkipClick}
              onFocus={handleActiveControlFocus}
              onBlur={handleActiveControlBlur}
              className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] lg:min-h-0 lg:min-w-0 lg:h-6 rounded-lg bg-white border border-slate-200/80 px-3 lg:px-2 text-[11px] font-medium text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-slate-50 active:scale-[0.97] transition-[background-color,border-color,color,scale] duration-150"
            >
              Skip
            </button>
          </>
        ) : (
          <>
            {canReplay &&
              totalSteps > 0 &&
              clampedStep > 0 &&
              clampedStep < totalSteps && (
                <button
                  type="button"
                  onClick={onTogglePause}
                  onFocus={handleInactiveControlFocus}
                  onBlur={handleInactiveControlBlur}
                  title="Resume from current step (Space)"
                  className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] lg:min-h-0 lg:min-w-0 lg:h-6 rounded-lg bg-white border border-slate-200/80 px-3 lg:px-2 text-[11px] font-medium text-[var(--color-text-primary)] hover:bg-slate-50 motion-safe:active:scale-[0.97] transition-[background-color,border-color,color,scale] duration-150"
                >
                  Resume
                </button>
              )}
            <button
              ref={replayBtnRef}
              type="button"
              disabled={!canReplay}
              onClick={onReplay}
              onFocus={handleInactiveControlFocus}
              onBlur={handleInactiveControlBlur}
              title="Replay trace (Space)"
              className="inline-flex items-center justify-center gap-1 min-h-[44px] min-w-[44px] lg:min-h-0 lg:min-w-0 lg:h-6 rounded-lg bg-white border border-slate-200/80 px-3 lg:px-2 text-[11px] font-medium text-[var(--color-text-primary)] hover:bg-slate-50 active:scale-[0.97] disabled:opacity-40 transition-[background-color,border-color,color,scale] duration-150"
            >
              <svg
                className="h-3 w-3 text-[var(--color-accent)]"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2.2}
                aria-hidden="true"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0 3.181 3.183a8.25 8.25 0 0 0 13.803-3.7M4.031 9.865a8.25 8.25 0 0 1 13.803-3.7l3.181 3.182"
                />
              </svg>
              Replay
            </button>
          </>
        )}
      </div>

      <div
        role="group"
        aria-label="Playback speed"
        className="inline-flex items-center gap-0.5 lg:gap-0 min-h-[44px] lg:min-h-0 lg:h-6 rounded-lg glass-strong p-0.5"
      >
        {SPEED_OPTIONS.map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={speed === option}
            onClick={() => onSpeedChange(option)}
            className={`inline-flex items-center justify-center min-h-[44px] min-w-[44px] lg:min-h-0 lg:min-w-0 lg:h-full rounded-md px-2 lg:px-1.5 text-[10px] font-mono tabular-nums motion-safe:active:scale-[0.96] transition-[background-color,border-color,color,box-shadow,scale] duration-150 ${
              speed === option
                ? "bg-slate-800 text-white font-semibold shadow-xs"
                : "font-medium text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]"
            }`}
          >
            {option}&times;
          </button>
        ))}
      </div>

      {totalSteps > 0 && (
        <div className="flex items-center gap-1.5 flex-1 min-w-[140px]">
          <button
            type="button"
            disabled={isLiveStreaming || clampedStep <= 0}
            onClick={() => onScrubToStep(Math.max(0, clampedStep - 1))}
            aria-label="Step backward"
            title="Step backward (Left Arrow)"
            className="inline-flex items-center justify-center h-11 w-11 lg:h-6 lg:w-6 rounded-md bg-white border border-slate-200/80 text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-slate-50 active:scale-[0.97] disabled:opacity-35 transition-[background-color,border-color,color,scale] duration-150"
          >
            <svg
              width="10"
              height="10"
              viewBox="0 0 12 12"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M7.5 2.5 4 6l3.5 3.5" />
            </svg>
          </button>
          <div className="flex items-center flex-1 min-h-[44px] lg:min-h-0">
            <input
              id={scrubberId}
              name="step-scrubber"
              type="range"
              min={0}
              max={totalSteps}
              step={1}
              value={clampedStep}
              disabled={isLiveStreaming}
              onChange={(e) => onScrubToStep(Number(e.target.value))}
              aria-label="Scrub execution steps"
              aria-valuetext={scrubberValueText}
              style={{ "--range-pct": rangePct } as CSSProperties}
              className="trace-range w-full"
            />
          </div>
          <button
            type="button"
            disabled={isLiveStreaming || clampedStep >= totalSteps}
            onClick={() => onScrubToStep(Math.min(totalSteps, clampedStep + 1))}
            aria-label="Step forward"
            title="Step forward (Right Arrow)"
            className="inline-flex items-center justify-center h-11 w-11 lg:h-6 lg:w-6 rounded-md bg-white border border-slate-200/80 text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] hover:bg-slate-50 active:scale-[0.97] disabled:opacity-35 transition-[background-color,border-color,color,scale] duration-150"
          >
            <svg
              width="10"
              height="10"
              viewBox="0 0 12 12"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M4.5 2.5 8 6l-3.5 3.5" />
            </svg>
          </button>
          <span className="text-[10px] font-mono text-[var(--color-text-secondary)] shrink-0 tabular-nums">
            Step {clampedStep}/{totalSteps}
          </span>
        </div>
      )}
    </div>
  );
});
