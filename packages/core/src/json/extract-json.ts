export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

type ObjectPredicate = (obj: Record<string, unknown>) => boolean;

interface Span {
  start: number;
  end: number;
}

const FENCED_BLOCK_PATTERN = /```(?:json)?\s*([\s\S]*?)```/gi;
export const MAX_CANDIDATE_SPANS = 256;

type JsonParseResult =
  | { ok: true; value: unknown }
  | { ok: false };

function tryParseJson(raw: string): JsonParseResult {
  try {
    return { ok: true, value: JSON.parse(raw) };
  } catch {
    return { ok: false };
  }
}

function isInsideAnySpan(span: Span, excluded: ReadonlyArray<Span>): boolean {
  for (const range of excluded) {
    if (span.start >= range.start && span.end <= range.end) {
      return true;
    }
  }
  return false;
}

function scanOutsideJsonStrings(
  text: string,
  isInStructure: () => boolean,
  onChar: (ch: string, index: number) => void,
): void {
  let inString = false;
  let escaped = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === undefined) continue;

    if (inString) {
      if (ch === "\n" || ch === "\r") {
        // Raw newlines cannot appear inside valid JSON strings; recover from stray prose quotes.
        inString = false;
        escaped = false;
      } else if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"' && isInStructure()) {
      inString = true;
      escaped = false;
      continue;
    }

    onChar(ch, i);
  }
}

function collectValidJsonArraySpans(text: string): Span[] {
  const excluded: Span[] = [];
  const bracketStack: number[] = [];
  let braceDepth = 0;
  let attempts = 0;

  scanOutsideJsonStrings(
    text,
    () => braceDepth > 0 || bracketStack.length > 0,
    (ch, i) => {
      if (ch === "{") {
        braceDepth += 1;
      } else if (ch === "}" && braceDepth > 0) {
        braceDepth -= 1;
      } else if (ch === "[" && braceDepth === 0) {
        bracketStack.push(i);
      } else if (ch === "]" && braceDepth === 0 && bracketStack.length > 0) {
        const start = bracketStack.pop();
        if (start !== undefined && attempts < MAX_CANDIDATE_SPANS) {
          attempts += 1;
          const end = i + 1;
          const parsed = tryParseJson(text.slice(start, end));
          if (parsed.ok && Array.isArray(parsed.value)) {
            excluded.push({ start, end });
          }
        }
      }
    },
  );

  return excluded;
}

function collectBalancedBraceSpans(text: string): {
  topLevel: Span[];
  nested: Span[];
} {
  const topLevel: Span[] = [];
  const nested: Span[] = [];
  const openStack: number[] = [];

  scanOutsideJsonStrings(
    text,
    () => openStack.length > 0,
    (ch, i) => {
      if (ch === "{") {
        openStack.push(i);
      } else if (ch === "}" && openStack.length > 0) {
        const start = openStack.pop();
        if (start !== undefined) {
          const span: Span = { start, end: i + 1 };
          if (openStack.length === 0) {
            topLevel.push(span);
          } else {
            nested.push(span);
          }
        }
      }
    },
  );

  return { topLevel, nested };
}

export function extractJsonObject(
  text: string,
  predicate?: ObjectPredicate,
): Record<string, unknown> | null {
  const trimmed = text.trim();
  if (trimmed.length === 0) {
    return null;
  }

  const direct = tryParseJson(trimmed);
  if (direct.ok) {
    if (isRecord(direct.value) && (!predicate || predicate(direct.value))) {
      return direct.value;
    }
    return null;
  }

  const excludedSpans: Span[] = [];
  const fencedMatches: Array<{ content: string; span: Span }> = [];
  for (const match of text.matchAll(FENCED_BLOCK_PATTERN)) {
    const captured = match[1];
    const start = match.index;
    if (captured !== undefined && start !== undefined) {
      fencedMatches.push({
        content: captured,
        span: { start, end: start + match[0].length },
      });
    }
  }
  let candidateAttempts = 0;
  for (let i = fencedMatches.length - 1; i >= 0; i--) {
    if (candidateAttempts >= MAX_CANDIDATE_SPANS) {
      break;
    }
    const entry = fencedMatches[i];
    if (entry === undefined) {
      continue;
    }
    candidateAttempts += 1;
    const parsed = tryParseJson(entry.content.trim());
    if (parsed.ok) {
      if (isRecord(parsed.value) && (!predicate || predicate(parsed.value))) {
        return parsed.value;
      }
      excludedSpans.push(entry.span);
    }
  }

  for (const arraySpan of collectValidJsonArraySpans(text)) {
    excludedSpans.push(arraySpan);
  }

  const { topLevel, nested } = collectBalancedBraceSpans(text);
  for (const span of topLevel) {
    if (candidateAttempts >= MAX_CANDIDATE_SPANS) {
      break;
    }
    if (isInsideAnySpan(span, excludedSpans)) {
      continue;
    }
    candidateAttempts += 1;
    const parsed = tryParseJson(text.slice(span.start, span.end));
    if (parsed.ok) {
      if (isRecord(parsed.value) && (!predicate || predicate(parsed.value))) {
        return parsed.value;
      }
      excludedSpans.push(span);
    }
  }

  if (candidateAttempts < MAX_CANDIDATE_SPANS) {
    nested.sort((a, b) => a.start - b.start);
    for (const span of nested) {
      if (candidateAttempts >= MAX_CANDIDATE_SPANS) {
        break;
      }
      if (isInsideAnySpan(span, excludedSpans)) {
        continue;
      }
      candidateAttempts += 1;
      const parsed = tryParseJson(text.slice(span.start, span.end));
      if (parsed.ok && isRecord(parsed.value) && (!predicate || predicate(parsed.value))) {
        return parsed.value;
      }
    }
  }

  return null;
}
