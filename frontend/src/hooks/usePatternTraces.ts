import { useCallback, useEffect, useMemo, useState } from "react";
import {
  loadDemoTracesForPattern,
  type DemoTrace,
} from "../data/demo-traces/index.ts";
import {
  createRecord,
  deleteOwn,
  getOwn,
  setOwn,
} from "../utils/safe-record.ts";

const EMPTY_TRACES: readonly DemoTrace[] = [];

export interface PatternTracesState {
  traces: readonly DemoTrace[];
  selectedTraceId: string;
  loading: boolean;
  error: string | null;
}

export interface UsePatternTracesResult {
  state: PatternTracesState;
  hasLoaded: boolean;
  isInvalidControlled: boolean;
  setSelectedTraceId: (id: string, targetPattern?: string) => void;
  clearSelectedTraceId: (targetPattern?: string) => void;
  retry: () => void;
  selectedTrace: DemoTrace | null;
}

export function usePatternTraces(
  pattern: string,
  controlledTraceId?: string | null,
): UsePatternTracesResult {
  const [tracesByPattern, setTracesByPattern] = useState<
    Record<string, readonly DemoTrace[]>
  >(createRecord);
  const [selectedIdByPattern, setSelectedIdByPattern] = useState<
    Record<string, string>
  >(createRecord);
  const [errorByPattern, setErrorByPattern] =
    useState<Record<string, string>>(createRecord);
  const [retryCounts, setRetryCounts] =
    useState<Record<string, number>>(createRecord);
  const [prevControlledByPattern, setPrevControlledByPattern] = useState<{
    pattern: string;
    controlledTraceId: string | null | undefined;
  }>({ pattern, controlledTraceId });

  if (
    prevControlledByPattern.pattern !== pattern ||
    prevControlledByPattern.controlledTraceId !== controlledTraceId
  ) {
    const prevPattern = prevControlledByPattern.pattern;
    const wasPinned =
      typeof prevControlledByPattern.controlledTraceId === "string" &&
      prevControlledByPattern.controlledTraceId.length > 0;
    const isNowUnpinned =
      controlledTraceId === null || controlledTraceId === undefined;
    setPrevControlledByPattern({ pattern, controlledTraceId });
    if (prevPattern !== pattern) {
      setSelectedIdByPattern((prev) => deleteOwn(prev, prevPattern));
    } else if (wasPinned && isNowUnpinned) {
      setSelectedIdByPattern((prev) => deleteOwn(prev, pattern));
    }
  }

  const hasLoaded = Object.hasOwn(tracesByPattern, pattern);
  const hasError = Object.hasOwn(errorByPattern, pattern);
  const retryCount = getOwn(retryCounts, pattern) ?? 0;

  useEffect(() => {
    if (hasLoaded || hasError) return;
    let cancelled = false;
    void loadDemoTracesForPattern(pattern)
      .then((loaded) => {
        if (cancelled) return;
        setTracesByPattern((prev) => setOwn(prev, pattern, loaded));
        setErrorByPattern((prev) => deleteOwn(prev, pattern));
        setSelectedIdByPattern((prev) => {
          const existing = getOwn(prev, pattern);
          return setOwn(prev, pattern, existing || loaded[0]?.id || "");
        });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const message =
          err instanceof Error ? err.message : "Failed to load demo traces";
        setErrorByPattern((prev) => setOwn(prev, pattern, message));
      });
    return () => {
      cancelled = true;
    };
  }, [hasError, hasLoaded, pattern, retryCount]);

  const retry = useCallback(() => {
    setErrorByPattern((prev) => deleteOwn(prev, pattern));
    setRetryCounts((prev) =>
      setOwn(prev, pattern, (getOwn(prev, pattern) ?? 0) + 1),
    );
  }, [pattern]);

  const setSelectedTraceId = useCallback(
    (id: string, targetPattern = pattern) => {
      setSelectedIdByPattern((prev) => setOwn(prev, targetPattern, id));
    },
    [pattern],
  );

  const clearSelectedTraceId = useCallback(
    (targetPattern = pattern) => {
      setSelectedIdByPattern((prev) => deleteOwn(prev, targetPattern));
    },
    [pattern],
  );

  const traces = getOwn(tracesByPattern, pattern) ?? EMPTY_TRACES;
  const hasControlled =
    typeof controlledTraceId === "string" && controlledTraceId.length > 0;
  const matchesControlled =
    hasControlled && traces.some((t) => t.id === controlledTraceId);
  const isInvalidControlled = hasControlled && hasLoaded && !matchesControlled;

  const localSelectedId = getOwn(selectedIdByPattern, pattern);
  const validLocalId =
    localSelectedId && traces.some((t) => t.id === localSelectedId)
      ? localSelectedId
      : (traces[0]?.id ?? "");

  const selectedTraceId = hasControlled
    ? matchesControlled
      ? controlledTraceId
      : hasLoaded
        ? (traces[0]?.id ?? "")
        : ""
    : validLocalId;
  const selectedTrace =
    traces.find((t) => t.id === selectedTraceId) ?? traces[0] ?? null;
  const loading = !hasLoaded && !hasError;
  const error = getOwn(errorByPattern, pattern) ?? null;

  const state = useMemo<PatternTracesState>(
    () => ({ traces, selectedTraceId, loading, error }),
    [error, loading, selectedTraceId, traces],
  );

  return {
    state,
    hasLoaded,
    isInvalidControlled,
    setSelectedTraceId,
    clearSelectedTraceId,
    retry,
    selectedTrace,
  };
}
