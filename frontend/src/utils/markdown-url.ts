const SCHEME_RE = /^([a-zA-Z][a-zA-Z\d+.-]*):/;
const EXTERNAL_HTTP_RE = /^https?:/i;
const EXTERNAL_HTTP_FULL_RE = /^https?:\/\//i;
const DOUBLE_LEADING_SLASH_RE = /^[/\\]{2}/;

function hasAsciiControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

export function isExternalHttpUrl(url: string): boolean {
  return EXTERNAL_HTTP_RE.test(url.trim());
}

export function sanitizeMarkdownUrl(raw: string | undefined): string | null {
  if (typeof raw !== "string") {
    return null;
  }

  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }

  if (hasAsciiControlChar(trimmed)) {
    return null;
  }

  if (DOUBLE_LEADING_SLASH_RE.test(trimmed)) {
    return null;
  }

  if (
    trimmed.startsWith("#") ||
    trimmed.startsWith("/") ||
    trimmed.startsWith("./") ||
    trimmed.startsWith("../") ||
    trimmed.startsWith("?")
  ) {
    return trimmed;
  }

  const schemeMatch = SCHEME_RE.exec(trimmed);
  if (schemeMatch) {
    const scheme = (schemeMatch[1] ?? "").toLowerCase();
    if (scheme === "http" || scheme === "https") {
      if (!EXTERNAL_HTTP_FULL_RE.test(trimmed)) {
        return null;
      }
      try {
        const parsed = new URL(trimmed);
        return parsed.protocol === "http:" || parsed.protocol === "https:"
          ? trimmed
          : null;
      } catch {
        return null;
      }
    }

    if (scheme === "mailto") {
      return trimmed.slice("mailto:".length).trim().length > 0 ? trimmed : null;
    }

    return null;
  }

  // Reject colon-bearing relative segments before the first path/query/hash delimiter
  // to prevent obfuscated non-standard schemes.
  const firstDelimiterIdx = trimmed.search(/[/?#]/);
  const leadingSegment =
    firstDelimiterIdx === -1 ? trimmed : trimmed.slice(0, firstDelimiterIdx);
  if (leadingSegment.includes(":") || trimmed.startsWith("\\")) {
    return null;
  }

  return trimmed;
}
