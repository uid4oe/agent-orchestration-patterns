import {
  memo,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import type { RecordedStreamEvent } from "../types.ts";
import { formatDurationCompact } from "../utils/format.ts";
import {
  buildDisplayEventRows,
  extractEventAgents,
} from "../utils/trace-events.ts";

const EVENT_BADGE_STYLES: Record<
  RecordedStreamEvent["event"]["type"],
  string
> = {
  agent_start: "bg-blue-100 text-blue-700",
  chunk: "bg-slate-100 text-slate-700",
  handoff: "bg-purple-100 text-purple-700",
  agent_end: "bg-emerald-100 text-emerald-700",
  error: "bg-red-100 text-red-700",
  done: "bg-teal-100 text-teal-800",
};

export interface TraceEventsPanelProps {
  panelId: string;
  tabId: string;
  scopeKey: string;
  recordedEvents: readonly RecordedStreamEvent[];
}

export const TraceEventsPanel = memo(function TraceEventsPanel({
  panelId,
  tabId,
  scopeKey,
  recordedEvents,
}: TraceEventsPanelProps) {
  const [showRawChunks, setShowRawChunks] = useState(false);
  const [scopedFilters, setScopedFilters] = useState<{
    scope: string;
    search: string;
    agent: string;
    type: string;
  }>({
    scope: "",
    search: "",
    agent: "all",
    type: "all",
  });
  const controlBaseId = useId();
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const resetFocusRafRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (resetFocusRafRef.current !== null) {
        cancelAnimationFrame(resetFocusRafRef.current);
      }
    };
  }, []);

  const eventSearch =
    scopedFilters.scope === scopeKey ? scopedFilters.search : "";
  const rawAgentFilter =
    scopedFilters.scope === scopeKey ? scopedFilters.agent : "all";
  const rawTypeFilter =
    scopedFilters.scope === scopeKey ? scopedFilters.type : "all";

  const setEventSearch = useCallback(
    (search: string) => {
      setScopedFilters((prev) => ({
        scope: scopeKey,
        search,
        agent: prev.scope === scopeKey ? prev.agent : "all",
        type: prev.scope === scopeKey ? prev.type : "all",
      }));
    },
    [scopeKey],
  );

  const setEventAgentFilter = useCallback(
    (agent: string) => {
      setScopedFilters((prev) => ({
        scope: scopeKey,
        search: prev.scope === scopeKey ? prev.search : "",
        agent,
        type: prev.scope === scopeKey ? prev.type : "all",
      }));
    },
    [scopeKey],
  );

  const setEventTypeFilter = useCallback(
    (type: string) => {
      setScopedFilters((prev) => ({
        scope: scopeKey,
        search: prev.scope === scopeKey ? prev.search : "",
        agent: prev.scope === scopeKey ? prev.agent : "all",
        type,
      }));
    },
    [scopeKey],
  );

  const resetEventFilters = useCallback(() => {
    setScopedFilters({
      scope: scopeKey,
      search: "",
      agent: "all",
      type: "all",
    });
    if (resetFocusRafRef.current !== null) {
      cancelAnimationFrame(resetFocusRafRef.current);
    }
    resetFocusRafRef.current = requestAnimationFrame(() => {
      resetFocusRafRef.current = null;
      searchInputRef.current?.focus();
    });
  }, [scopeKey]);

  const eventRows = useMemo(
    () => buildDisplayEventRows(recordedEvents, showRawChunks),
    [recordedEvents, showRawChunks],
  );

  const availableEventAgents = useMemo(() => {
    const seen = new Set<string>();
    const agents: string[] = [];
    for (const entry of recordedEvents) {
      for (const agent of extractEventAgents(entry.event)) {
        if (!seen.has(agent)) {
          seen.add(agent);
          agents.push(agent);
        }
      }
    }
    return agents;
  }, [recordedEvents]);

  const availableEventTypes = useMemo(() => {
    const seen = new Set<RecordedStreamEvent["event"]["type"]>();
    const types: RecordedStreamEvent["event"]["type"][] = [];
    for (const entry of recordedEvents) {
      if (!seen.has(entry.event.type)) {
        seen.add(entry.event.type);
        types.push(entry.event.type);
      }
    }
    return types;
  }, [recordedEvents]);

  const activeAgentFilter =
    rawAgentFilter !== "all" && availableEventAgents.includes(rawAgentFilter)
      ? rawAgentFilter
      : "all";
  const activeTypeFilter =
    rawTypeFilter !== "all" &&
    availableEventTypes.includes(
      rawTypeFilter as RecordedStreamEvent["event"]["type"],
    )
      ? rawTypeFilter
      : "all";

  const normalizedEventSearch = eventSearch.trim().toLowerCase();
  const hasActiveEventFilters =
    normalizedEventSearch.length > 0 ||
    activeAgentFilter !== "all" ||
    activeTypeFilter !== "all";

  const filteredEventRows = useMemo(() => {
    if (!hasActiveEventFilters) {
      return eventRows;
    }
    return eventRows.filter((row) => {
      if (
        activeAgentFilter !== "all" &&
        !row.agents.includes(activeAgentFilter)
      ) {
        return false;
      }
      if (activeTypeFilter !== "all" && row.type !== activeTypeFilter) {
        return false;
      }
      if (
        normalizedEventSearch.length > 0 &&
        !row.searchText.includes(normalizedEventSearch)
      ) {
        return false;
      }
      return true;
    });
  }, [
    activeAgentFilter,
    activeTypeFilter,
    eventRows,
    hasActiveEventFilters,
    normalizedEventSearch,
  ]);

  const filterStatusAnnouncement = hasActiveEventFilters
    ? filteredEventRows.length === 0
      ? "No events match current filters"
      : `Showing ${filteredEventRows.length} of ${eventRows.length} events`
    : "";

  return (
    <div
      id={panelId}
      role="tabpanel"
      aria-labelledby={tabId}
      className="space-y-1.5"
    >
      <span role="status" aria-live="polite" className="sr-only">
        {filterStatusAnnouncement}
      </span>
      <div className="flex flex-wrap items-center gap-1.5 rounded-lg bg-[var(--color-surface-tertiary)] px-2 py-1.5">
        <input
          ref={searchInputRef}
          id={`${controlBaseId}-event-search`}
          name="event-search"
          type="search"
          value={eventSearch}
          onChange={(e) => setEventSearch(e.target.value)}
          aria-label="Filter protocol events"
          placeholder="Filter events…"
          className="min-h-[44px] lg:min-h-0 lg:h-[26px] flex-1 min-w-[130px] rounded-md border border-[var(--color-border-control)] bg-white/90 px-2.5 lg:px-2 text-[11px] text-[var(--color-text-primary)] placeholder:text-[var(--color-text-tertiary)] focus:bg-white focus:border-[var(--color-accent)]/70 focus-visible:outline-offset-[-1px]"
        />
        <select
          id={`${controlBaseId}-event-agent`}
          name="event-agent-filter"
          value={activeAgentFilter}
          onChange={(e) => setEventAgentFilter(e.target.value)}
          aria-label="Filter by agent"
          className="min-h-[44px] lg:min-h-0 lg:h-[26px] rounded-md border border-[var(--color-border-control)] bg-white/90 px-2 lg:px-1.5 text-[10px] font-medium text-[var(--color-text-secondary)] hover:bg-white focus:border-[var(--color-accent)]/70 focus-visible:outline-offset-[-1px] cursor-pointer"
        >
          <option value="all">All agents</option>
          {availableEventAgents.map((agent) => (
            <option key={agent} value={agent}>
              {agent}
            </option>
          ))}
        </select>
        <select
          id={`${controlBaseId}-event-type`}
          name="event-type-filter"
          value={activeTypeFilter}
          onChange={(e) => setEventTypeFilter(e.target.value)}
          aria-label="Filter by event type"
          className="min-h-[44px] lg:min-h-0 lg:h-[26px] rounded-md border border-[var(--color-border-control)] bg-white/90 px-2 lg:px-1.5 text-[10px] font-medium text-[var(--color-text-secondary)] hover:bg-white focus:border-[var(--color-accent)]/70 focus-visible:outline-offset-[-1px] cursor-pointer"
        >
          <option value="all">All types</option>
          {availableEventTypes.map((type) => (
            <option key={type} value={type}>
              {type}
            </option>
          ))}
        </select>
        <label className="min-h-[44px] lg:min-h-0 lg:h-[26px] inline-flex items-center gap-1.5 rounded-md border border-[var(--color-border)] bg-white/80 px-2.5 lg:px-2 text-xs lg:text-[10px] font-medium text-[var(--color-text-secondary)] hover:bg-white hover:text-[var(--color-text-primary)] cursor-pointer select-none transition-colors">
          <input
            id={`${controlBaseId}-raw-chunks`}
            name="show-raw-chunks"
            type="checkbox"
            checked={showRawChunks}
            onChange={(e) => setShowRawChunks(e.target.checked)}
            className="accent-[var(--color-accent)] h-4 w-4 lg:h-3.5 lg:w-3.5 rounded cursor-pointer"
          />
          Raw chunks
        </label>
        {hasActiveEventFilters && (
          <div className="inline-flex items-center gap-1.5 ml-auto text-[10px] text-[var(--color-text-secondary)]">
            <span
              aria-hidden="true"
              className="font-mono tabular-nums whitespace-nowrap"
            >
              Showing {filteredEventRows.length} of {eventRows.length}
            </span>
            {filteredEventRows.length > 0 && (
              <button
                type="button"
                onClick={resetEventFilters}
                className="min-h-[44px] lg:min-h-0 lg:h-[24px] inline-flex items-center rounded-md border border-[var(--color-border)] bg-white/90 hover:bg-white px-2.5 lg:px-2 text-xs lg:text-[10px] font-medium text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] transition-colors"
              >
                Reset filters
              </button>
            )}
          </div>
        )}
      </div>

      <div
        role="region"
        tabIndex={0}
        aria-label="Protocol event log"
        className="max-h-36 sm:max-h-56 overflow-y-auto rounded-lg bg-[var(--color-surface-tertiary)] p-2 font-mono text-[10px] focus-visible:outline-offset-[-2px] custom-scrollbar"
      >
        {eventRows.length === 0 ? (
          <p className="text-[var(--color-text-tertiary)] font-sans text-[11px] py-1">
            No protocol events yet.
          </p>
        ) : filteredEventRows.length === 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-2 py-1 font-sans text-[11px] text-[var(--color-text-tertiary)]">
            <span>No events match your current filters.</span>
            <button
              type="button"
              onClick={resetEventFilters}
              className="min-h-[44px] lg:min-h-0 inline-flex items-center rounded-md border border-[var(--color-border)] bg-white px-3 py-1.5 lg:px-2 lg:py-0.5 text-xs lg:text-[10px] font-medium text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)] transition-colors"
            >
              Reset filters
            </button>
          </div>
        ) : (
          filteredEventRows.map((row) => (
            <div
              key={row.key}
              className="grid grid-cols-[54px_minmax(76px,auto)_minmax(0,1fr)] items-baseline gap-2 border-b border-black/[0.03] last:border-0 rounded px-1.5 py-1 hover:bg-white/60"
            >
              <span className="text-[var(--color-text-tertiary)] tabular-nums text-right whitespace-nowrap">
                +{formatDurationCompact(row.elapsedMs)}
              </span>
              <span
                className={`justify-self-start rounded px-1.5 py-0.25 font-semibold whitespace-nowrap ${EVENT_BADGE_STYLES[row.type]}`}
              >
                {row.badgeLabel}
              </span>
              <span className="text-[var(--color-text-secondary)] break-words min-w-0">
                {row.summary}
              </span>
            </div>
          ))
        )}
      </div>
    </div>
  );
});
