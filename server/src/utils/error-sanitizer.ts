const MAX_CLIENT_ERROR_LENGTH = 200;
const DEFAULT_MAX_LOG_LENGTH = 512;

const STACK_TRACE_LINE_PATTERN = /\r?\n\s*at\b[^\r\n]*/g;
const SECRET_PATTERNS: ReadonlyArray<RegExp> = [
  /\bBearer\s+\S+/gi,
  /(?<![A-Za-z0-9])sk-[A-Za-z0-9_-]+/g,
  /(?<![A-Za-z0-9])AIza[A-Za-z0-9_-]+/g,
];
const PATH_PATTERNS: ReadonlyArray<RegExp> = [
  /\/(?:Users|home|app|var|etc|tmp|opt|srv|private|usr|root)\/[^\s'")\]]+/g,
  /\b[A-Za-z]:\\[^\s'")\]]+/g,
];

function isControlOrLineSeparator(code: number): boolean {
  return (
    code <= 0x1f ||
    (code >= 0x7f && code <= 0x9f) ||
    code === 0x2028 ||
    code === 0x2029
  );
}

function stripAnsiCsi(value: string): string {
  let out = "";
  for (let i = 0; i < value.length; i++) {
    if (value.charCodeAt(i) === 0x1b && value.charCodeAt(i + 1) === 0x5b) {
      let j = i + 2;
      while (j < value.length) {
        const code = value.charCodeAt(j);
        if (code < 0x30 || code > 0x3f) {
          break;
        }
        j++;
      }
      while (j < value.length) {
        const code = value.charCodeAt(j);
        if (code < 0x20 || code > 0x2f) {
          break;
        }
        j++;
      }
      if (j < value.length) {
        const finalCode = value.charCodeAt(j);
        if (finalCode >= 0x40 && finalCode <= 0x7e) {
          i = j;
          continue;
        }
      }
      continue;
    }
    out += value[i];
  }
  return out;
}

function replaceControlCharsWithSpace(value: string): string {
  let out = "";
  let prevWasControl = false;
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (isControlOrLineSeparator(code)) {
      if (!prevWasControl) {
        out += " ";
        prevWasControl = true;
      }
      continue;
    }
    prevWasControl = false;
    out += value[i];
  }
  return out;
}

export function sanitizeLogValue(
  value: string,
  maxLength = DEFAULT_MAX_LOG_LENGTH,
): string {
  const limit = Number.isFinite(maxLength)
    ? Math.max(0, Math.floor(maxLength))
    : DEFAULT_MAX_LOG_LENGTH;
  if (limit === 0 || value.length === 0) {
    return "";
  }
  const withoutAnsi = stripAnsiCsi(value);
  const safe = replaceControlCharsWithSpace(withoutAnsi);
  if (safe.length > limit) {
    return safe.slice(0, limit);
  }
  return safe;
}

export function sanitizeClientError(err: unknown, fallback: string): string {
  let raw: string;
  if (err instanceof Error) {
    raw = err.message;
  } else if (typeof err === "string") {
    raw = err;
  } else {
    return fallback;
  }

  let cleaned = raw.replace(STACK_TRACE_LINE_PATTERN, "");
  cleaned = stripAnsiCsi(cleaned);
  cleaned = replaceControlCharsWithSpace(cleaned);

  for (const pattern of SECRET_PATTERNS) {
    cleaned = cleaned.replace(pattern, "[REDACTED]");
  }
  for (const pattern of PATH_PATTERNS) {
    cleaned = cleaned.replace(pattern, "[REDACTED]");
  }

  cleaned = cleaned.replace(/\s+/g, " ").trim();

  const withoutRedacted = cleaned.replace(/\[REDACTED\]/g, "");
  if (cleaned.length === 0 || !/[A-Za-z0-9]/.test(withoutRedacted)) {
    return fallback;
  }

  if (cleaned.length > MAX_CLIENT_ERROR_LENGTH) {
    return `${cleaned.slice(0, MAX_CLIENT_ERROR_LENGTH - 3).trimEnd()}...`;
  }

  return cleaned;
}
