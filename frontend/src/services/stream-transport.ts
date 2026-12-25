import { IS_DEMO_MODE } from "../config.ts";
import { ORDERED_PATTERNS } from "../data/pattern-content.ts";
import type {
  PatternInfo,
  StreamEvent,
  StreamEventMeta,
  TokenUsage,
} from "../types.ts";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isTokenUsage(value: unknown): value is TokenUsage {
  if (!isRecord(value)) return false;
  const inputTokens = value["inputTokens"];
  const outputTokens = value["outputTokens"];
  return (
    typeof inputTokens === "number" &&
    Number.isFinite(inputTokens) &&
    inputTokens >= 0 &&
    typeof outputTokens === "number" &&
    Number.isFinite(outputTokens) &&
    outputTokens >= 0
  );
}

function isOptionalMeta(value: unknown): value is StreamEventMeta | undefined {
  if (value === undefined) return true;
  if (!isRecord(value)) return false;

  const round = value["round"];
  const iteration = value["iteration"];
  const attempt = value["attempt"];
  const parallelGroup = value["parallelGroup"];

  if (round !== undefined && (typeof round !== "number" || !Number.isFinite(round))) {
    return false;
  }
  if (
    iteration !== undefined &&
    (typeof iteration !== "number" || !Number.isFinite(iteration))
  ) {
    return false;
  }
  if (
    attempt !== undefined &&
    (typeof attempt !== "number" || !Number.isFinite(attempt))
  ) {
    return false;
  }
  if (parallelGroup !== undefined && typeof parallelGroup !== "string") {
    return false;
  }
  return true;
}

export function isValidStreamEvent(value: unknown): value is StreamEvent {
  if (!isRecord(value) || typeof value["type"] !== "string") {
    return false;
  }

  switch (value["type"]) {
    case "agent_start":
      return (
        typeof value["agent"] === "string" &&
        typeof value["role"] === "string" &&
        isOptionalMeta(value["meta"])
      );
    case "chunk":
      return (
        typeof value["agent"] === "string" &&
        typeof value["content"] === "string"
      );
    case "handoff":
      return (
        typeof value["from"] === "string" &&
        typeof value["to"] === "string" &&
        typeof value["reason"] === "string" &&
        isOptionalMeta(value["meta"])
      );
    case "agent_end":
      return (
        typeof value["agent"] === "string" &&
        typeof value["durationMs"] === "number" &&
        Number.isFinite(value["durationMs"]) &&
        value["durationMs"] >= 0 &&
        isTokenUsage(value["usage"]) &&
        isOptionalMeta(value["meta"])
      );
    case "error":
      return (
        typeof value["agent"] === "string" &&
        typeof value["message"] === "string"
      );
    case "done":
      return isTokenUsage(value["totalUsage"]);
    default:
      return false;
  }
}

export function parseSSELines(raw: string): StreamEvent[] {
  const events: StreamEvent[] = [];
  const lines = raw.split(/\r?\n/);

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed === "" || trimmed.startsWith(":")) {
      continue;
    }
    if (!trimmed.startsWith("data:")) {
      continue;
    }
    const jsonStr = trimmed.slice(5).trim();
    if (jsonStr === "" || jsonStr === "[DONE]") {
      continue;
    }
    try {
      const parsed: unknown = JSON.parse(jsonStr);
      if (isValidStreamEvent(parsed)) {
        events.push(parsed);
      }
    } catch {
      // Skip malformed JSON frames
    }
  }

  return events;
}

function isPatternInfo(value: unknown): value is PatternInfo {
  return (
    isRecord(value) &&
    typeof value["name"] === "string" &&
    typeof value["description"] === "string"
  );
}

function isPatternInfoArray(value: unknown): value is PatternInfo[] {
  return Array.isArray(value) && value.every(isPatternInfo);
}

export function getDemoCatalog(): PatternInfo[] {
  return ORDERED_PATTERNS.map((content) => ({
    name: content.name,
    description: content.tagline,
  }));
}

const MAX_HTTP_ERROR_DETAIL_LENGTH = 240;

export function formatHttpErrorMessage(
  response: Response,
  rawText: string,
): string {
  const contentType = response.headers.get("Content-Type")?.toLowerCase() ?? "";
  let detail = rawText.trim();
  const isHtmlBody =
    contentType.includes("text/html") ||
    /^<!doctype\b/i.test(detail) ||
    /^<html\b/i.test(detail);

  if (isHtmlBody) {
    detail = response.statusText.trim() || "Unexpected HTML error response";
  } else if (detail) {
    try {
      const parsed: unknown = JSON.parse(detail);
      if (
        isRecord(parsed) &&
        typeof parsed["error"] === "string" &&
        parsed["error"].trim()
      ) {
        detail = parsed["error"].trim();
      }
    } catch {
      // Non-JSON response body; keep plain text
    }

    if (detail.length > MAX_HTTP_ERROR_DETAIL_LENGTH) {
      detail = `${detail.slice(0, MAX_HTTP_ERROR_DETAIL_LENGTH - 1).trimEnd()}\u2026`;
    }
  }

  const retryAfter = response.headers.get("Retry-After")?.trim();
  const retryNote = retryAfter
    ? /^\d+$/.test(retryAfter)
      ? ` (retry after ${retryAfter}s)`
      : ` (retry after ${retryAfter})`
    : "";

  const base = detail ? `HTTP ${response.status}: ${detail}` : `HTTP ${response.status}`;
  return retryNote ? `${base}${retryNote}` : base;
}

export async function fetchPatterns(options?: {
  demoMode?: boolean;
  signal?: AbortSignal;
}): Promise<PatternInfo[]> {
  const demoMode = options?.demoMode ?? IS_DEMO_MODE;
  if (demoMode) {
    return getDemoCatalog();
  }

  const response = await fetch("/api/patterns", {
    signal: options?.signal,
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  const parsed: unknown = await response.json();
  if (!isPatternInfoArray(parsed)) {
    throw new Error("Invalid pattern catalog response");
  }
  return parsed;
}

export interface LiveStreamParams {
  pattern: string;
  input: string;
  signal: AbortSignal;
  onEvent: (event: StreamEvent, elapsedMs: number) => void;
}

export async function runLivePatternStream(
  params: LiveStreamParams,
): Promise<{ receivedDone: boolean }> {
  const { pattern, input, signal, onEvent } = params;
  const startedAt = performance.now();

  const response = await fetch(`/api/patterns/${encodeURIComponent(pattern)}/run`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ input }),
    signal,
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(formatHttpErrorMessage(response, text));
  }

  const rawContentType = response.headers.get("Content-Type")?.trim();
  if (rawContentType) {
    const mimeType = rawContentType.split(";")[0]?.trim().toLowerCase() ?? "";
    if (
      mimeType !== "" &&
      mimeType !== "text/event-stream" &&
      mimeType !== "text/plain"
    ) {
      void response.body?.cancel().catch(() => {});
      throw new Error(
        `Unexpected response content type (${mimeType}) \u2014 expected an event stream`,
      );
    }
  }

  const body = response.body;
  if (!body) {
    throw new Error("No response body");
  }

  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let receivedDone = false;
  let streamFinished = false;

  const emitFrame = (frame: string) => {
    const events = parseSSELines(frame);
    const elapsedMs = Math.max(0, Math.round(performance.now() - startedAt));
    for (const event of events) {
      if (signal.aborted) return;
      if (event.type === "done") {
        receivedDone = true;
      }
      onEvent(event, elapsedMs);
    }
  };

  try {
    for (;;) {
      if (signal.aborted) break;
      const { done, value } = await reader.read();
      if (done) {
        streamFinished = true;
        break;
      }
      if (signal.aborted) break;

      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split(/\r?\n\r?\n/);
      buffer = parts.pop() ?? "";

      for (const part of parts) {
        if (signal.aborted) break;
        emitFrame(part);
      }
      if (signal.aborted) break;
    }

    if (!signal.aborted) {
      buffer += decoder.decode();
      if (buffer.trim()) {
        emitFrame(buffer);
      }
    }

    return { receivedDone };
  } finally {
    if (!streamFinished || signal.aborted) {
      void reader.cancel().catch(() => {});
    }
    try {
      reader.releaseLock();
    } catch {
      // Lock may already be released after stream cancellation
    }
  }
}
