import {
  GOAL_FILTERS,
  PATTERN_ORDER,
  type PatternGoalTag,
} from "../data/pattern-content.ts";

export type PrimaryView = "explore" | "compare";
export type InspectorTab = "flow" | "waterfall" | "events";

const VALID_PATTERNS = new Set<string>(PATTERN_ORDER);
const PATTERNS_BY_DESC_LENGTH: readonly string[] = [...PATTERN_ORDER].sort(
  (a, b) => b.length - a.length,
);
const SAFE_TRACE_ID_RE = /^[a-z0-9-]+$/i;
const MAX_SEARCH_LENGTH = 2048;
const FORBIDDEN_TRACE_IDS = new Set([
  "__proto__",
  "constructor",
  "prototype",
  "tostring",
  "valueof",
  "hasownproperty",
  "isprototypeof",
  "propertyisenumerable",
  "tolocalestring",
  ...Object.getOwnPropertyNames(Object.prototype).map((name) =>
    name.toLowerCase(),
  ),
]);

export interface UrlAppState {
  view?: PrimaryView;
  pattern?: string;
  trace?: string;
  tab?: InspectorTab;
  compare?: readonly [string, string];
  compareTraces?: readonly [string, string];
  goal?: "all" | PatternGoalTag;
}

function isInspectorTab(value: string): value is InspectorTab {
  return (
    value === "flow" || value === "waterfall" || value === "events"
  );
}

function isValidTraceId(value: string | undefined): value is string {
  return Boolean(
    value &&
      SAFE_TRACE_ID_RE.test(value) &&
      value.length <= 80 &&
      !FORBIDDEN_TRACE_IDS.has(value.toLowerCase()),
  );
}

function inferPatternFromTraceId(traceId: string): string | undefined {
  const lower = traceId.toLowerCase();
  for (const pattern of PATTERNS_BY_DESC_LENGTH) {
    if (lower.startsWith(`${pattern}-`)) {
      return pattern;
    }
  }
  return undefined;
}

function parseGoal(raw: string | null): "all" | PatternGoalTag | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim().toLowerCase();
  for (const option of GOAL_FILTERS) {
    if (option.id === trimmed) {
      return option.id;
    }
  }
  return undefined;
}

export function parseUrlState(search: string): UrlAppState {
  if (search.length > MAX_SEARCH_LENGTH) {
    return {};
  }

  let params: URLSearchParams;
  try {
    params = new URLSearchParams(search);
  } catch {
    return {};
  }
  const state: UrlAppState = {};

  const rawView = params.get("view")?.trim().toLowerCase();
  if (rawView === "explore" || rawView === "compare") {
    state.view = rawView;
  }

  const rawPattern = params.get("pattern")?.trim().toLowerCase();
  if (rawPattern && VALID_PATTERNS.has(rawPattern)) {
    state.pattern = rawPattern;
  }

  const rawTrace = params.get("trace")?.trim();
  if (isValidTraceId(rawTrace)) {
    state.trace = rawTrace;
    if (!state.pattern) {
      const inferred = inferPatternFromTraceId(rawTrace);
      if (inferred) {
        state.pattern = inferred;
      }
    }
  }

  const rawTab = params.get("tab")?.trim().toLowerCase();
  if (rawTab && isInspectorTab(rawTab)) {
    state.tab = rawTab;
  }

  const rawCompare = params.get("compare")?.trim().toLowerCase();
  if (rawCompare) {
    const parts = rawCompare.split(",").map((p) => p.trim());
    if (parts.length === 2) {
      const left = parts[0];
      const right = parts[1];
      if (
        left &&
        right &&
        VALID_PATTERNS.has(left) &&
        VALID_PATTERNS.has(right)
      ) {
        state.compare = [left, right];
        if (!state.view) {
          state.view = "compare";
        }
      }
    }
  }

  const rawCompareTraces = params.get("traces")?.trim();
  if (rawCompareTraces) {
    const parts = rawCompareTraces.split(",").map((p) => p.trim());
    if (parts.length === 2) {
      const leftTrace = parts[0];
      const rightTrace = parts[1];
      if (isValidTraceId(leftTrace) && isValidTraceId(rightTrace)) {
        state.compareTraces = [leftTrace, rightTrace];
        if (!state.view) {
          state.view = "compare";
        }
      }
    }
  }

  const parsedGoal = parseGoal(params.get("goal"));
  if (parsedGoal) {
    state.goal = parsedGoal;
    if (parsedGoal !== "all" && !state.view) {
      state.view = "compare";
    }
  }

  return state;
}

export function serializeUrlState(state: UrlAppState): string {
  const params = new URLSearchParams();

  if (state.view === "compare") {
    params.set("view", "compare");
    if (state.compare) {
      const [left, right] = state.compare;
      if (VALID_PATTERNS.has(left) && VALID_PATTERNS.has(right)) {
        params.set("compare", `${left},${right}`);
      }
    }
    if (state.compareTraces) {
      const [leftTrace, rightTrace] = state.compareTraces;
      if (isValidTraceId(leftTrace) && isValidTraceId(rightTrace)) {
        params.set("traces", `${leftTrace},${rightTrace}`);
      }
    }
    if (state.goal && state.goal !== "all") {
      params.set("goal", state.goal);
    }
  } else {
    if (state.pattern && VALID_PATTERNS.has(state.pattern)) {
      params.set("pattern", state.pattern);
    }
    if (isValidTraceId(state.trace)) {
      params.set("trace", state.trace);
    }
    if (state.tab && state.tab !== "flow" && isInspectorTab(state.tab)) {
      params.set("tab", state.tab);
    }
  }

  const encoded = params.toString();
  return encoded ? `?${encoded}` : "";
}

export function normalizePathname(pathname: string): string {
  const collapsed = pathname.replace(/^[/\\]+/, "/");
  if (!collapsed) return "/";
  return collapsed.startsWith("/") ? collapsed : `/${collapsed}`;
}

export function buildShareableUrl(
  origin: string,
  pathname: string,
  state: UrlAppState,
): string {
  const cleanPath = normalizePathname(pathname);
  return `${origin}${cleanPath}${serializeUrlState(state)}`;
}
