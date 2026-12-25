import { normalizeLineEndings } from "./markdown-plain.ts";

interface OpenFence {
  char: "`" | "~";
  length: number;
  lineIndex: number;
}

interface CodeSpanRange {
  start: number;
  end: number;
}

interface UnclosedCodeSpan {
  start: number;
  tickCount: number;
}

interface EmphasisToken {
  type: "**" | "*" | "~~" | "__";
  pos: number;
}

const FENCE_OPEN_RE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const FENCE_CLOSE_RE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/;
const DANGLING_HEADING_RE = /(^|\n) {0,3}#{1,6}[ \t]*$/;
const HORIZONTAL_RULE_LINE_RE = /^ {0,3}(?:\*[ \t]*){3,}$/;
const TABLE_SEPARATOR_CELL_RE = /^:?-{1,}:?$/;
const TABLE_PARTIAL_SEPARATOR_LINE_RE = /^ {0,3}[|:\- \t]+$/;
const NON_HEADER_BLOCK_PREFIX_RE = /^ {0,3}(?:#{1,6}(?:[ \t]|$)|>)/;

function findFenceState(content: string): {
  openFence: OpenFence | null;
  lastClosedFenceEnd: number;
  lines: string[];
  lineStarts: number[];
} {
  const lines = content.split("\n");
  const lineStarts: number[] = [];
  let offset = 0;
  let openFence: OpenFence | null = null;
  let lastClosedFenceEnd = 0;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? "";
    lineStarts.push(offset);
    const nextOffset = offset + line.length + (i < lines.length - 1 ? 1 : 0);

    if (openFence === null) {
      const openMatch = FENCE_OPEN_RE.exec(line);
      if (openMatch) {
        const marker = openMatch[1] ?? "";
        const info = openMatch[2] ?? "";
        const char = marker[0] as "`" | "~";
        // CommonMark: backtick fence info strings cannot contain backticks
        if (char !== "`" || !info.includes("`")) {
          openFence = { char, length: marker.length, lineIndex: i };
        }
      }
    } else {
      const closeMatch = FENCE_CLOSE_RE.exec(line);
      if (closeMatch) {
        const marker = closeMatch[1] ?? "";
        if (
          marker[0] === openFence.char &&
          marker.length >= openFence.length
        ) {
          openFence = null;
          lastClosedFenceEnd = nextOffset;
        }
      }
    }

    offset = nextOffset;
  }

  return { openFence, lastClosedFenceEnd, lines, lineStarts };
}

function scanInlineCodeSpans(text: string): {
  spans: CodeSpanRange[];
  unclosed: UnclosedCodeSpan | null;
} {
  const spans: CodeSpanRange[] = [];
  let unclosed: UnclosedCodeSpan | null = null;
  let i = 0;

  while (i < text.length) {
    if (text[i] === "\\" && i + 1 < text.length) {
      i += 2;
      continue;
    }

    if (text[i] === "`") {
      let tickCount = 0;
      while (i + tickCount < text.length && text[i + tickCount] === "`") {
        tickCount += 1;
      }

      let search = i + tickCount;
      let closePos = -1;
      while (search < text.length) {
        if (text[search] === "`") {
          let runLen = 0;
          while (
            search + runLen < text.length &&
            text[search + runLen] === "`"
          ) {
            runLen += 1;
          }
          if (runLen === tickCount) {
            closePos = search;
            break;
          }
          search += runLen;
          continue;
        }
        search += 1;
      }

      if (closePos !== -1) {
        spans.push({ start: i, end: closePos + tickCount });
        i = closePos + tickCount;
        continue;
      }

      unclosed = { start: i, tickCount };
      break;
    }

    i += 1;
  }

  return { spans, unclosed };
}

function isEscapedAt(text: string, index: number): boolean {
  let backslashes = 0;
  let cursor = index - 1;
  while (cursor >= 0 && text[cursor] === "\\") {
    backslashes += 1;
    cursor -= 1;
  }
  return backslashes % 2 === 1;
}

function isInsideCodeSpan(
  pos: number,
  spans: readonly CodeSpanRange[],
): boolean {
  for (const span of spans) {
    if (pos >= span.start && pos < span.end) {
      return true;
    }
  }
  return false;
}

function stabilizeIncompleteTrailingLink(
  tail: string,
  spans: readonly CodeSpanRange[],
): string {
  const lastNewline = tail.lastIndexOf("\n");
  const lineStart = lastNewline + 1;
  const line = tail.slice(lineStart);

  // Incomplete `[label](partial-url` (or image `![alt](partial-url`) at EOF
  const openUrlMatch = /(!?)\[([^[\]\n]*)\]\([^)\n]*$/.exec(line);
  if (openUrlMatch) {
    const matchIndex = openUrlMatch.index;
    const bangLen = openUrlMatch[1]?.length ?? 0;
    const label = openUrlMatch[2] ?? "";
    const absoluteBracket = lineStart + matchIndex + bangLen;
    const absoluteOpenParen = absoluteBracket + 1 + label.length + 1;
    if (
      !isEscapedAt(tail, absoluteBracket) &&
      !isInsideCodeSpan(absoluteBracket, spans) &&
      !isInsideCodeSpan(absoluteOpenParen, spans)
    ) {
      return tail.slice(0, lineStart + matchIndex) + label;
    }
  }

  // Unclosed `[label` (or `![alt`) at EOF with no closing `]`
  const openBracketMatch = /(!?)\[([^[\]\n]*)$/.exec(line);
  if (openBracketMatch) {
    const matchIndex = openBracketMatch.index;
    const bangLen = openBracketMatch[1]?.length ?? 0;
    const label = openBracketMatch[2] ?? "";
    const absoluteBracket = lineStart + matchIndex + bangLen;
    if (
      !isEscapedAt(tail, absoluteBracket) &&
      !isInsideCodeSpan(absoluteBracket, spans)
    ) {
      return tail.slice(0, lineStart + matchIndex) + label;
    }
  }

  return tail;
}

function isLineStartBullet(
  text: string,
  pos: number,
  lineStart: number,
): boolean {
  const nextChar = text[pos + 1];
  if (nextChar !== " " && nextChar !== "\t") {
    return false;
  }
  if (pos - lineStart > 3) {
    return false;
  }
  for (let idx = lineStart; idx < pos; idx += 1) {
    if (text[idx] !== " ") {
      return false;
    }
  }
  return true;
}

function splitUnescapedPipes(line: string): string[] {
  const parts: string[] = [];
  let current = "";
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === "\\" && i + 1 < line.length && line[i + 1] === "|") {
      current += "\\|";
      i += 1;
      continue;
    }
    if (ch === "|") {
      parts.push(current);
      current = "";
      continue;
    }
    current += ch;
  }
  parts.push(current);
  return parts;
}

function extractPipeRowCells(line: string): {
  cells: string[];
  hasLeadingPipe: boolean;
  hasTrailingPipe: boolean;
} | null {
  const trimmed = line.trim();
  if (!trimmed) return null;

  const parts = splitUnescapedPipes(trimmed);
  if (parts.length < 2) return null;

  const hasLeadingPipe = parts[0] === "";
  if (hasLeadingPipe) {
    parts.shift();
  }
  const hasTrailingPipe = parts.length > 0 && parts[parts.length - 1] === "";
  if (hasTrailingPipe) {
    parts.pop();
  }

  return { cells: parts, hasLeadingPipe, hasTrailingPipe };
}

function isCompleteTableSeparatorRow(
  line: string,
  expectedColumns?: number,
): boolean {
  const trimmed = line.trim();
  if (!trimmed || !TABLE_PARTIAL_SEPARATOR_LINE_RE.test(trimmed)) {
    return false;
  }
  const parsed = extractPipeRowCells(trimmed);
  if (!parsed || parsed.cells.length === 0) return false;
  if (
    expectedColumns !== undefined &&
    parsed.cells.length !== expectedColumns
  ) {
    return false;
  }
  return parsed.cells.every((cell) =>
    TABLE_SEPARATOR_CELL_RE.test(cell.trim()),
  );
}

function parseTableHeaderColumnCount(line: string): {
  columns: number;
  hasLeadingPipe: boolean;
  hasTrailingPipe: boolean;
} | null {
  if (NON_HEADER_BLOCK_PREFIX_RE.test(line)) return null;
  if (isCompleteTableSeparatorRow(line)) return null;

  const parsed = extractPipeRowCells(line);
  if (!parsed || parsed.cells.length < 2) return null;
  if (!parsed.cells.some((cell) => cell.trim().length > 0)) return null;

  return {
    columns: parsed.cells.length,
    hasLeadingPipe: parsed.hasLeadingPipe,
    hasTrailingPipe: parsed.hasTrailingPipe,
  };
}

function normalizeSeparatorCell(cell: string): string {
  const trimmed = cell.trim();
  if (trimmed === "" || trimmed === ":") {
    return trimmed === ":" ? ":---" : "---";
  }
  const leftColon = trimmed.startsWith(":");
  const rightColon = trimmed.endsWith(":");
  const dashCount =
    trimmed.length - (leftColon ? 1 : 0) - (rightColon ? 1 : 0);
  const dashes = "-".repeat(Math.max(3, dashCount));
  return `${leftColon ? ":" : ""}${dashes}${rightColon ? ":" : ""}`;
}

function stabilizeTrailingTableSeparator(
  tail: string,
  spans: readonly CodeSpanRange[],
): string {
  const lastNewline = tail.lastIndexOf("\n");
  if (lastNewline === -1) return tail;

  const lastLineStart = lastNewline + 1;
  if (isInsideCodeSpan(lastLineStart, spans)) return tail;

  const lastLine = tail.slice(lastLineStart);
  const trimmedLast = lastLine.trim();
  if (
    !trimmedLast ||
    !trimmedLast.includes("|") ||
    !TABLE_PARTIAL_SEPARATOR_LINE_RE.test(lastLine)
  ) {
    return tail;
  }

  const lines = tail.split("\n");
  const headerIdx = lines.length - 2;
  const headerLine = lines[headerIdx];
  if (headerLine === undefined) return tail;

  const headerInfo = parseTableHeaderColumnCount(headerLine);
  if (!headerInfo) return tail;

  // Do not treat a new body row inside an already-open table as a separator row
  for (let i = headerIdx - 1; i >= 0; i -= 1) {
    const prev = lines[i] ?? "";
    if (prev.trim().length === 0) break;
    if (isCompleteTableSeparatorRow(prev)) return tail;
  }

  if (isCompleteTableSeparatorRow(lastLine, headerInfo.columns)) {
    return tail;
  }

  const completedCells: string[] = [];
  if (trimmedLast !== "|") {
    const parsed = extractPipeRowCells(trimmedLast);
    if (!parsed || parsed.cells.length === 0) return tail;
    if (parsed.cells.length > headerInfo.columns) return tail;

    for (let i = 0; i < parsed.cells.length; i += 1) {
      const cell = (parsed.cells[i] ?? "").trim();
      const isLastCell = i === parsed.cells.length - 1;
      const canBePartial = isLastCell && !parsed.hasTrailingPipe;

      if (TABLE_SEPARATOR_CELL_RE.test(cell)) {
        completedCells.push(normalizeSeparatorCell(cell));
      } else if (canBePartial && cell === ":") {
        completedCells.push(":---");
      } else {
        return tail;
      }
    }
  }

  while (completedCells.length < headerInfo.columns) {
    completedCells.push("---");
  }

  const indent = /^( {0,3})/.exec(lastLine)?.[1] ?? "";
  const wrapWithPipes =
    headerInfo.hasLeadingPipe ||
    headerInfo.hasTrailingPipe ||
    trimmedLast.startsWith("|");
  const stabilizedLine = wrapWithPipes
    ? `${indent}| ${completedCells.join(" | ")} |`
    : `${indent}${completedCells.join(" | ")}`;

  return tail.slice(0, lastLineStart) + stabilizedLine;
}

function isHorizontalRuleAt(
  text: string,
  pos: number,
  lineStart: number,
): boolean {
  if (pos - lineStart > 3) {
    return false;
  }
  const lineEndIdx = text.indexOf("\n", pos);
  if (lineEndIdx === -1) {
    return false;
  }
  return HORIZONTAL_RULE_LINE_RE.test(text.slice(lineStart, lineEndIdx));
}

function isWhitespaceChar(ch: string | undefined): boolean {
  return ch === undefined || /\s/.test(ch);
}

function isWordChar(ch: string | undefined): boolean {
  return ch !== undefined && /[A-Za-z0-9]/.test(ch);
}

function handleDoubleDelimiter(
  para: string,
  index: number,
  marker: "~" | "_",
  tokenType: "~~" | "__",
  requireWordBoundary: boolean,
  lastNonSpaceIdx: number,
  stack: EmphasisToken[],
): { nextIndex: number; trailingHalf: boolean } {
  let runLen = 0;
  while (index + runLen < para.length && para[index + runLen] === marker) {
    runLen += 1;
  }

  if (runLen >= 3) {
    return { nextIndex: index + runLen, trailingHalf: false };
  }

  const prevChar = index > 0 ? para[index - 1] : undefined;
  const nextChar = para[index + runLen];
  const restOnlyWhitespace = index + runLen > lastNonSpaceIdx;

  if (runLen === 1) {
    const top = stack[stack.length - 1];
    const trailingHalf =
      index + 1 === para.length &&
      top?.type === tokenType &&
      !isWhitespaceChar(prevChar);
    return { nextIndex: index + 1, trailingHalf };
  }

  const openIdx = findLastTokenIndex(stack, tokenType);
  if (
    openIdx !== -1 &&
    !isWhitespaceChar(prevChar) &&
    (!requireWordBoundary || !isWordChar(nextChar))
  ) {
    stack.splice(openIdx, 1);
    return { nextIndex: index + 2, trailingHalf: false };
  }

  if (
    isWhitespaceChar(prevChar) &&
    isWhitespaceChar(nextChar) &&
    !restOnlyWhitespace
  ) {
    return { nextIndex: index + 2, trailingHalf: false };
  }

  if (
    (!requireWordBoundary || !isWordChar(prevChar)) &&
    (!isWhitespaceChar(nextChar) || restOnlyWhitespace)
  ) {
    stack.push({ type: tokenType, pos: index });
  }

  return { nextIndex: index + 2, trailingHalf: false };
}

function stabilizeTrailingEmphasis(
  tail: string,
  spans: readonly CodeSpanRange[],
): string {
  const paraBreakIdx = tail.lastIndexOf("\n\n");
  const paraStart = paraBreakIdx === -1 ? 0 : paraBreakIdx + 2;
  let para = tail.slice(paraStart);

  const paraSpans = spans
    .filter((span) => span.end > paraStart)
    .map((span) => ({
      start: Math.max(0, span.start - paraStart),
      end: span.end - paraStart,
    }));

  let lastNonSpaceIdx = para.length - 1;
  while (
    lastNonSpaceIdx >= 0 &&
    (para[lastNonSpaceIdx] === " " || para[lastNonSpaceIdx] === "\t")
  ) {
    lastNonSpaceIdx -= 1;
  }

  const stack: EmphasisToken[] = [];
  let trailingHalfType: "**" | "~~" | "__" | null = null;
  let spanIdx = 0;
  let lineStart = 0;
  let i = 0;

  while (i < para.length) {
    while (spanIdx < paraSpans.length && (paraSpans[spanIdx]?.end ?? 0) <= i) {
      spanIdx += 1;
    }
    const activeSpan = paraSpans[spanIdx];
    if (activeSpan && i >= activeSpan.start && i < activeSpan.end) {
      const nl = para.lastIndexOf("\n", activeSpan.end - 1);
      if (nl >= i) {
        lineStart = nl + 1;
      }
      i = activeSpan.end;
      continue;
    }

    const ch = para[i];
    if (ch === "\n") {
      lineStart = i + 1;
      i += 1;
      continue;
    }

    if (ch === "\\" && i + 1 < para.length) {
      if (para[i + 1] === "\n") {
        lineStart = i + 2;
      }
      i += 2;
      continue;
    }

    if (ch === "*") {
      let runLen = 0;
      while (i + runLen < para.length && para[i + runLen] === "*") {
        runLen += 1;
      }

      if (runLen >= 3 && isHorizontalRuleAt(para, i, lineStart)) {
        i += runLen;
        continue;
      }

      const prevChar = i > 0 ? para[i - 1] : undefined;
      const nextChar = para[i + runLen];
      const restOnlyWhitespace = i + runLen > lastNonSpaceIdx;

      if (runLen === 1) {
        if (isLineStartBullet(para, i, lineStart)) {
          i += 1;
          continue;
        }

        const top = stack[stack.length - 1];
        const atEof = i + 1 === para.length;

        if (atEof && top?.type === "**" && !isWhitespaceChar(prevChar)) {
          trailingHalfType = "**";
          i += 1;
          continue;
        }

        if (top?.type === "*" && !isWhitespaceChar(prevChar)) {
          stack.pop();
          i += 1;
          continue;
        }

        if (isWhitespaceChar(prevChar) && isWhitespaceChar(nextChar) && !atEof) {
          i += 1;
          continue;
        }

        if (atEof && isWhitespaceChar(prevChar)) {
          stack.push({ type: "*", pos: i });
          i += 1;
          continue;
        }

        if (!isWordChar(prevChar) && !isWhitespaceChar(nextChar)) {
          stack.push({ type: "*", pos: i });
        }

        i += 1;
        continue;
      }

      if (runLen === 2) {
        const boldIdx = findLastTokenIndex(stack, "**");
        if (boldIdx !== -1 && !isWhitespaceChar(prevChar)) {
          stack.splice(boldIdx, 1);
          i += 2;
          continue;
        }

        if (
          isWhitespaceChar(prevChar) &&
          isWhitespaceChar(nextChar) &&
          !restOnlyWhitespace
        ) {
          i += 2;
          continue;
        }

        if (!isWhitespaceChar(nextChar) || restOnlyWhitespace) {
          stack.push({ type: "**", pos: i });
        }

        i += 2;
        continue;
      }

      if (runLen === 3) {
        const boldIdx = findLastTokenIndex(stack, "**");
        const starIdx = findLastTokenIndex(stack, "*");

        if (boldIdx !== -1 && starIdx !== -1 && !isWhitespaceChar(prevChar)) {
          const [first, second] =
            boldIdx > starIdx ? [boldIdx, starIdx] : [starIdx, boldIdx];
          stack.splice(first, 1);
          stack.splice(second, 1);
        } else if (boldIdx !== -1 && !isWhitespaceChar(prevChar)) {
          stack.splice(boldIdx, 1);
          if (!isWhitespaceChar(nextChar) || restOnlyWhitespace) {
            stack.push({ type: "*", pos: i + 2 });
          }
        } else if (starIdx !== -1 && !isWhitespaceChar(prevChar)) {
          stack.splice(starIdx, 1);
          if (!isWhitespaceChar(nextChar) || restOnlyWhitespace) {
            stack.push({ type: "**", pos: i + 1 });
          }
        } else if (!isWhitespaceChar(nextChar) || restOnlyWhitespace) {
          stack.push({ type: "**", pos: i });
          stack.push({ type: "*", pos: i + 2 });
        }

        i += runLen;
        continue;
      }

      i += runLen;
      continue;
    }

    if (ch === "~" || ch === "_") {
      const tokenType = ch === "_" ? "__" : "~~";
      const result = handleDoubleDelimiter(
        para,
        i,
        ch,
        tokenType,
        ch === "_",
        lastNonSpaceIdx,
        stack,
      );
      if (result.trailingHalf) {
        trailingHalfType = tokenType;
      }
      i = result.nextIndex;
      continue;
    }

    i += 1;
  }

  while (stack.length > 0) {
    const top = stack[stack.length - 1];
    if (!top) break;
    const afterMarker = para.slice(top.pos + top.type.length);
    if (afterMarker.trim().length === 0) {
      para = para.slice(0, top.pos);
      stack.pop();
      trailingHalfType = null;
    } else {
      break;
    }
  }

  if (stack.length === 0) {
    return tail.slice(0, paraStart) + para;
  }

  let closing = "";
  let consumedHalf = false;

  for (let idx = stack.length - 1; idx >= 0; idx -= 1) {
    const token = stack[idx];
    if (!token) continue;
    if (token.type === trailingHalfType && !consumedHalf) {
      closing += token.type[0] ?? "";
      consumedHalf = true;
    } else {
      closing += token.type;
    }
  }

  // Insert closing delimiters before any trailing whitespace so CommonMark flanks cleanly
  const trailingWsMatch = /(\s+)$/.exec(para);
  if (trailingWsMatch) {
    const ws = trailingWsMatch[1] ?? "";
    para = para.slice(0, para.length - ws.length) + closing + ws;
  } else {
    para += closing;
  }

  return tail.slice(0, paraStart) + para;
}

function findLastTokenIndex(
  stack: readonly EmphasisToken[],
  type: EmphasisToken["type"],
): number {
  for (let i = stack.length - 1; i >= 0; i -= 1) {
    if (stack[i]?.type === type) {
      return i;
    }
  }
  return -1;
}

/**
 * Stabilizes partial markdown chunks while streaming so incomplete tokens
 * (fenced blocks, inline code, bold, strikethrough, links, headings) never
 * flash raw syntax characters before the closing tokens arrive.
 */
export function stabilizeStreamingMarkdown(content: string): string {
  if (!content) return content;

  const normalized = normalizeLineEndings(content);
  const { openFence, lastClosedFenceEnd, lines, lineStarts } =
    findFenceState(normalized);

  if (openFence !== null) {
    const closingFence = openFence.char.repeat(openFence.length);
    const lastLineIndex = lines.length - 1;
    const lastLine = lines[lastLineIndex] ?? "";

    // Complete a partial closing fence line (e.g. `` at EOF inside a ``` block)
    if (lastLineIndex > openFence.lineIndex) {
      const partialCloseRe = new RegExp(
        `^ {0,3}${openFence.char === "`" ? "`" : "~"}{1,${openFence.length - 1}}[ \\t]*$`,
      );
      if (partialCloseRe.test(lastLine)) {
        const lastLineStart = lineStarts[lastLineIndex] ?? 0;
        return normalized.slice(0, lastLineStart) + closingFence;
      }
    }

    return normalized.endsWith("\n")
      ? `${normalized}${closingFence}`
      : `${normalized}\n${closingFence}`;
  }

  const prefix = normalized.slice(0, lastClosedFenceEnd);
  let tail = normalized.slice(lastClosedFenceEnd);

  tail = tail.replace(DANGLING_HEADING_RE, "$1");

  let { spans, unclosed } = scanInlineCodeSpans(tail);
  if (unclosed !== null) {
    const afterTicks = tail.slice(unclosed.start + unclosed.tickCount);
    if (afterTicks.length === 0) {
      tail = tail.slice(0, unclosed.start);
    } else {
      const trailingTicks = /`+$/.exec(afterTicks)?.[0].length ?? 0;
      const suffix =
        trailingTicks > 0 && trailingTicks < unclosed.tickCount
          ? "`".repeat(unclosed.tickCount - trailingTicks)
          : trailingTicks > unclosed.tickCount
            ? ` ${"`".repeat(unclosed.tickCount)}`
            : "`".repeat(unclosed.tickCount);
      tail = `${tail}${suffix}`;
      spans = [...spans, { start: unclosed.start, end: tail.length }];
    }
    unclosed = null;
  }

  tail = stabilizeTrailingTableSeparator(tail, spans);

  const beforeLink = tail;
  tail = stabilizeIncompleteTrailingLink(tail, spans);
  if (tail !== beforeLink) {
    ({ spans } = scanInlineCodeSpans(tail));
  }

  tail = stabilizeTrailingEmphasis(tail, spans);

  return prefix + tail;
}
