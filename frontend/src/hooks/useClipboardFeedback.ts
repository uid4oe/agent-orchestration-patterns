import { useCallback, useEffect, useRef, useState } from "react";
import type { ShareStatus } from "../types.ts";
import { copyTextToClipboard } from "../utils/clipboard.ts";

export interface UseClipboardFeedbackOptions {
  timeoutMs?: number;
  resetKey?: string;
}

export interface ClipboardFeedback {
  status: ShareStatus;
  triggerCopy: (text: string) => Promise<void>;
}

export function useClipboardFeedback(
  options: UseClipboardFeedbackOptions = {},
): ClipboardFeedback {
  const { timeoutMs = 2000, resetKey = "" } = options;
  const [feedback, setFeedback] = useState<{
    key: string;
    status: ShareStatus;
  }>({ key: resetKey, status: "idle" });

  if (feedback.key !== resetKey) {
    setFeedback({ key: resetKey, status: "idle" });
  }

  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);
  const resetKeyRef = useRef(resetKey);
  const requestIdRef = useRef(0);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => {
    resetKeyRef.current = resetKey;
    requestIdRef.current += 1;
    clearTimer();
  }, [resetKey, clearTimer]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearTimer();
    };
  }, [clearTimer]);

  const triggerCopy = useCallback(
    async (text: string) => {
      const keyAtCopy = resetKeyRef.current;
      requestIdRef.current += 1;
      const requestId = requestIdRef.current;
      clearTimer();

      const ok = await copyTextToClipboard(text);
      if (
        !mountedRef.current ||
        resetKeyRef.current !== keyAtCopy ||
        requestIdRef.current !== requestId
      ) {
        return;
      }

      setFeedback({
        key: keyAtCopy,
        status: ok ? "copied" : "failed",
      });

      timerRef.current = setTimeout(() => {
        if (mountedRef.current && requestIdRef.current === requestId) {
          setFeedback({ key: resetKeyRef.current, status: "idle" });
        }
        timerRef.current = null;
      }, timeoutMs);
    },
    [clearTimer, timeoutMs],
  );

  const status: ShareStatus =
    feedback.key === resetKey ? feedback.status : "idle";

  return { status, triggerCopy };
}
