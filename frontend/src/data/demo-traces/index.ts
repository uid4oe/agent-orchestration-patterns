import type { DemoTrace } from "./types.ts";

export type { DemoTrace } from "./types.ts";

const STOPWORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "that",
  "this",
  "from",
  "about",
  "into",
  "your",
  "their",
  "what",
  "when",
  "how",
  "are",
  "was",
  "not",
  "but",
  "can",
  "get",
  "should",
  "would",
]);

function normalizeText(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function extractTokens(value: string): Set<string> {
  const words = value
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((word) => word.length >= 3 && !STOPWORDS.has(word));
  return new Set(words);
}

const traceCache = new Map<string, readonly DemoTrace[]>();

export async function loadDemoTracesForPattern(
  pattern: string,
): Promise<readonly DemoTrace[]> {
  const cached = traceCache.get(pattern);
  if (cached) {
    return cached;
  }

  let loaded: readonly DemoTrace[];
  switch (pattern) {
    case "router": {
      const mod = await import("./router.ts");
      loaded = mod.ROUTER_DEMO_TRACES;
      break;
    }
    case "pipeline": {
      const mod = await import("./pipeline.ts");
      loaded = mod.PIPELINE_DEMO_TRACES;
      break;
    }
    case "supervisor": {
      const mod = await import("./supervisor.ts");
      loaded = mod.SUPERVISOR_DEMO_TRACES;
      break;
    }
    case "debate": {
      const mod = await import("./debate.ts");
      loaded = mod.DEBATE_DEMO_TRACES;
      break;
    }
    case "swarm": {
      const mod = await import("./swarm.ts");
      loaded = mod.SWARM_DEMO_TRACES;
      break;
    }
    case "map-reduce": {
      const mod = await import("./map-reduce.ts");
      loaded = mod.MAP_REDUCE_DEMO_TRACES;
      break;
    }
    case "reflection": {
      const mod = await import("./reflection.ts");
      loaded = mod.REFLECTION_DEMO_TRACES;
      break;
    }
    default:
      throw new Error(`No demo traces available for pattern "${pattern}"`);
  }

  traceCache.set(pattern, loaded);
  return loaded;
}

export interface DemoTraceMatch {
  trace: DemoTrace;
  isExactMatch: boolean;
}

export async function findDemoTraceById(
  pattern: string,
  traceId: string,
): Promise<DemoTrace | null> {
  const traces = await loadDemoTracesForPattern(pattern);
  const byId = traces.find((t) => t.id === traceId);
  if (byId) {
    return byId;
  }
  const indexMatch = /^[0-9]+$/.exec(traceId);
  if (indexMatch) {
    const idx = Number(traceId);
    if (Number.isInteger(idx) && idx >= 0 && idx < traces.length) {
      return traces[idx] ?? null;
    }
  }
  return null;
}

export async function findDemoTrace(
  pattern: string,
  input: string,
): Promise<DemoTraceMatch> {
  const traces = await loadDemoTracesForPattern(pattern);
  const firstTrace = traces[0];
  if (!firstTrace) {
    throw new Error(`Demo trace list is empty for pattern "${pattern}"`);
  }

  const normalizedInput = normalizeText(input);
  for (const trace of traces) {
    if (normalizeText(trace.prompt) === normalizedInput) {
      return { trace, isExactMatch: true };
    }
  }

  const inputTokens = extractTokens(input);
  let bestTrace: DemoTrace = firstTrace;
  let bestScore = 0;

  for (const trace of traces) {
    const candidateTokens = extractTokens(
      `${trace.prompt} ${trace.label} ${trace.keywords.join(" ")}`,
    );
    let overlap = 0;
    for (const token of inputTokens) {
      if (candidateTokens.has(token)) {
        overlap += 2;
        continue;
      }
      if (token.length >= 4) {
        for (const candidate of candidateTokens) {
          if (
            candidate.length >= 4 &&
            (token.startsWith(candidate) || candidate.startsWith(token))
          ) {
            overlap += 1;
            break;
          }
        }
      }
    }
    if (overlap > bestScore) {
      bestScore = overlap;
      bestTrace = trace;
    }
  }

  return { trace: bestTrace, isExactMatch: false };
}
