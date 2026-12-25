import {
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type Ref,
} from "react";
import { PatternSelector } from "./PatternSelector.tsx";

const MAX_PROMPT_LENGTH = 16_000;

function useScheduledFocusRestore() {
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  return useCallback(
    (
      triggerEl: HTMLButtonElement | null,
      getTarget: () => HTMLElement | null,
    ) => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
      }
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        const active = document.activeElement;
        if (
          active &&
          active !== document.body &&
          active !== document.documentElement &&
          active !== triggerEl
        ) {
          return;
        }
        getTarget()?.focus();
      });
    },
    [],
  );
}

export interface BottomDockHandle {
  setPrompt: (text: string, focus?: boolean) => void;
  focusPrompt: () => boolean;
}

export interface BottomDockProps {
  ref?: Ref<BottomDockHandle>;
  initialDraft?: string;
  onDraftPersist?: (draft: string) => void;
  demoMode: boolean;
  selectedPattern: string | null;
  isStreaming: boolean;
  hasMessages: boolean;
  onSelectPattern: (pattern: string) => void;
  onInitialSelectPattern: (pattern: string) => void;
  onSend: (prompt: string) => void;
  onPlayDefaultDemo: () => void;
  onCancel: () => void;
  onReset: () => void;
}

interface LiveComposerProps {
  ref?: Ref<BottomDockHandle>;
  initialDraft?: string;
  onDraftPersist?: (draft: string) => void;
  selectedPattern: string | null;
  isStreaming: boolean;
  hasMessages: boolean;
  onSelectPattern: (pattern: string) => void;
  onInitialSelectPattern: (pattern: string) => void;
  onSend: (prompt: string) => void;
  onCancel: () => void;
  onReset: () => void;
}

const LiveComposer = memo(function LiveComposer({
  ref,
  initialDraft = "",
  onDraftPersist,
  selectedPattern,
  isStreaming,
  hasMessages,
  onSelectPattern,
  onInitialSelectPattern,
  onSend,
  onCancel,
  onReset,
}: LiveComposerProps) {
  const [input, setInput] = useState(initialDraft);
  const latestInputRef = useRef(initialDraft);
  const onDraftPersistRef = useRef(onDraftPersist);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const sendBtnRef = useRef<HTMLButtonElement>(null);
  const scheduleFocusRestore = useScheduledFocusRestore();

  useEffect(() => {
    onDraftPersistRef.current = onDraftPersist;
  }, [onDraftPersist]);

  useEffect(() => {
    return () => {
      onDraftPersistRef.current?.(latestInputRef.current);
    };
  }, []);

  const updateInput = useCallback((next: string) => {
    latestInputRef.current = next;
    setInput(next);
  }, []);

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    if (el.scrollHeight > 0) {
      el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
    }
  }, [input]);

  useImperativeHandle(
    ref,
    () => ({
      setPrompt: (text: string, focus = false) => {
        updateInput(text);
        if (focus) {
          inputRef.current?.focus();
        }
      },
      focusPrompt: () => {
        if (!inputRef.current) return false;
        inputRef.current.focus();
        return true;
      },
    }),
    [updateInput],
  );

  const handleSubmit = useCallback(() => {
    const trimmed = input.trim();
    if (!trimmed || !selectedPattern || isStreaming) return;
    updateInput("");
    onSend(trimmed);
  }, [input, isStreaming, onSend, selectedPattern, updateInput]);

  const handleKeyDown = useCallback(
    (e: ReactKeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
        e.preventDefault();
        handleSubmit();
      }
    },
    [handleSubmit],
  );

  const handleResetClick = useCallback(
    (e: ReactMouseEvent<HTMLButtonElement>) => {
      const triggerEl = e.currentTarget;
      onReset();
      scheduleFocusRestore(triggerEl, () => inputRef.current);
    },
    [onReset, scheduleFocusRestore],
  );

  const handleCancelClick = useCallback(
    (e: ReactMouseEvent<HTMLButtonElement>) => {
      const triggerEl = e.currentTarget;
      onCancel();
      scheduleFocusRestore(triggerEl, () => {
        if (inputRef.current && !inputRef.current.disabled) {
          return inputRef.current;
        }
        if (sendBtnRef.current && !sendBtnRef.current.disabled) {
          return sendBtnRef.current;
        }
        return null;
      });
    },
    [onCancel, scheduleFocusRestore],
  );

  return (
    <div className="max-w-3xl w-full mx-auto rounded-2xl glass-strong px-3 py-2 has-[textarea:focus-visible]:ring-2 has-[textarea:focus-visible]:ring-[var(--color-accent)]/75 has-[textarea:focus-visible]:border-[var(--color-accent)]/70 transition-[box-shadow,border-color] duration-150">
      <div className="flex items-end gap-2">
        <textarea
          id="prompt-input"
          name="prompt"
          ref={inputRef}
          value={input}
          maxLength={MAX_PROMPT_LENGTH}
          onChange={(e) => updateInput(e.target.value)}
          onKeyDown={handleKeyDown}
          aria-label="Prompt input"
          placeholder="Type a message…"
          rows={1}
          className="flex-1 resize-none bg-transparent px-1 py-1.5 text-sm text-[var(--color-text-primary)] placeholder:text-[var(--color-text-tertiary)] focus-visible:outline-2 focus-visible:outline-transparent disabled:opacity-50 max-h-[120px]"
          disabled={isStreaming}
        />
        {hasMessages && !isStreaming && (
          <button
            type="button"
            onClick={handleResetClick}
            aria-label="Clear chat"
            title="Clear chat"
            className="shrink-0 inline-flex items-center justify-center min-h-11 lg:min-h-0 h-11 lg:h-8 rounded-xl border border-[var(--color-border)] bg-white/75 hover:bg-white motion-safe:active:scale-[0.98] px-3 text-xs font-medium text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] transition-[background-color,color,scale] duration-150"
          >
            Clear
          </button>
        )}
        {isStreaming ? (
          <button
            type="button"
            onClick={handleCancelClick}
            aria-label="Stop streaming"
            className="shrink-0 inline-flex items-center justify-center min-h-11 lg:min-h-0 h-11 lg:h-8 rounded-xl bg-rose-700 hover:bg-rose-800 motion-safe:active:scale-[0.98] px-3.5 text-xs font-medium text-white transition-[background-color,scale] duration-150 shadow-sm"
          >
            Stop
          </button>
        ) : (
          <button
            ref={sendBtnRef}
            type="button"
            onClick={handleSubmit}
            disabled={!input.trim() || !selectedPattern}
            className="shrink-0 inline-flex items-center justify-center min-h-11 lg:min-h-0 h-11 lg:h-8 rounded-xl bg-[var(--color-accent)] hover:bg-[var(--color-accent-hover)] motion-safe:active:scale-[0.98] px-4 text-xs font-medium text-white disabled:opacity-35 disabled:cursor-not-allowed transition-[background-color,box-shadow,scale,opacity] duration-150 shadow-sm shadow-blue-500/20"
          >
            Send
          </button>
        )}
      </div>

      <div className="flex items-center gap-2 mt-1.5 pt-1.5 border-t border-[var(--color-border-light)]">
        <div className="min-w-0 flex-1">
          <PatternSelector
            selected={selectedPattern}
            onSelect={onSelectPattern}
            onInitialSelect={onInitialSelectPattern}
            isStreaming={isStreaming}
            demoMode={false}
          />
        </div>
        {!isStreaming && (
          <span className="text-[10px] text-[var(--color-text-tertiary)] pointer-events-none select-none shrink-0 hidden sm:flex items-center gap-1">
            <kbd className="rounded border border-[var(--color-border)] bg-[var(--color-surface-tertiary)] px-1.5 py-0.5 font-mono font-medium text-[var(--color-text-secondary)]">
              &crarr;
            </kbd>
            <span>to send</span>
          </span>
        )}
      </div>
    </div>
  );
});

export const BottomDock = memo(function BottomDock({
  ref,
  initialDraft,
  onDraftPersist,
  demoMode,
  selectedPattern,
  isStreaming,
  hasMessages,
  onSelectPattern,
  onInitialSelectPattern,
  onSend,
  onPlayDefaultDemo,
  onCancel,
  onReset,
}: BottomDockProps) {
  const playDemoBtnRef = useRef<HTMLButtonElement>(null);
  const scheduleFocusRestore = useScheduledFocusRestore();

  const handleDemoCancelClick = useCallback(
    (e: ReactMouseEvent<HTMLButtonElement>) => {
      const triggerEl = e.currentTarget;
      onCancel();
      scheduleFocusRestore(triggerEl, () => playDemoBtnRef.current);
    },
    [onCancel, scheduleFocusRestore],
  );

  const handleDemoResetClick = useCallback(
    (e: ReactMouseEvent<HTMLButtonElement>) => {
      const triggerEl = e.currentTarget;
      onReset();
      scheduleFocusRestore(triggerEl, () => playDemoBtnRef.current);
    },
    [onReset, scheduleFocusRestore],
  );

  return (
    <footer
      aria-label="Pattern dock and prompt controls"
      className="shrink-0"
    >
      {demoMode ? (
        <div className="max-w-full w-fit mx-auto rounded-2xl glass-strong px-2.5 py-1.5 flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <PatternSelector
              selected={selectedPattern}
              onSelect={onSelectPattern}
              onInitialSelect={onInitialSelectPattern}
              isStreaming={isStreaming}
              demoMode={true}
            />
          </div>
          <div
            aria-hidden="true"
            className="h-5 w-px bg-[var(--color-border)] shrink-0"
          />
          {isStreaming ? (
            <button
              type="button"
              onClick={handleDemoCancelClick}
              aria-label="Stop streaming"
              className="shrink-0 inline-flex items-center justify-center min-h-11 lg:min-h-0 rounded-xl bg-rose-700 hover:bg-rose-800 motion-safe:active:scale-[0.98] px-3 lg:px-2.5 py-2 lg:py-1.5 text-[12.5px] lg:text-[12px] font-medium text-white transition-[background-color,scale] duration-150 shadow-sm"
            >
              Stop
            </button>
          ) : (
            <>
              {hasMessages && (
                <button
                  type="button"
                  onClick={handleDemoResetClick}
                  aria-label="Clear chat"
                  title="Clear chat"
                  className="shrink-0 inline-flex items-center justify-center gap-1 min-h-11 min-w-11 lg:min-h-0 lg:min-w-0 rounded-xl border border-[var(--color-border)] bg-white/75 hover:bg-white motion-safe:active:scale-[0.98] px-3 lg:px-2.5 py-2 lg:py-1.5 text-[12.5px] lg:text-[12px] font-medium text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] transition-[background-color,color,scale] duration-150"
                >
                  <svg
                    className="h-3.5 w-3.5 sm:hidden"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth={2}
                    aria-hidden="true"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M6 18 18 6M6 6l12 12"
                    />
                  </svg>
                  <span className="hidden sm:inline">Clear</span>
                </button>
              )}
              <button
                ref={playDemoBtnRef}
                type="button"
                onClick={onPlayDefaultDemo}
                disabled={!selectedPattern}
                aria-label="Play Demo"
                className="shrink-0 inline-flex items-center justify-center gap-1.5 min-h-11 lg:min-h-0 rounded-xl bg-[var(--color-accent)] hover:bg-[var(--color-accent-hover)] motion-safe:active:scale-[0.98] px-3 lg:px-2.5 py-2 lg:py-1.5 text-[12.5px] lg:text-[12px] font-medium text-white disabled:opacity-35 disabled:cursor-not-allowed transition-[background-color,box-shadow,scale,opacity] duration-150 shadow-sm shadow-blue-500/20"
              >
                <svg
                  className="h-3.5 w-3.5 fill-current"
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                >
                  <path d="M8 5.14v14l11-7-11-7Z" />
                </svg>
                <span>
                  Play<span className="hidden sm:inline"> Demo</span>
                </span>
              </button>
            </>
          )}
        </div>
      ) : (
        <LiveComposer
          ref={ref}
          initialDraft={initialDraft}
          onDraftPersist={onDraftPersist}
          selectedPattern={selectedPattern}
          isStreaming={isStreaming}
          hasMessages={hasMessages}
          onSelectPattern={onSelectPattern}
          onInitialSelectPattern={onInitialSelectPattern}
          onSend={onSend}
          onCancel={onCancel}
          onReset={onReset}
        />
      )}
    </footer>
  );
});
