export function normalizeLineEndings(content: string): string {
  return content.includes("\r") ? content.replace(/\r\n?/g, "\n") : content;
}

export function stripMarkdownToPlainText(content: string): string {
  if (!content) return "";

  let text = normalizeLineEndings(content);

  text = text.replace(/^ {0,3}(?:`{3,}[^`\n]*|~{3,}[^\n]*)$/gm, "");
  text = text.replace(
    /^\s*\|?(?:\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?\s*$/gm,
    "",
  );
  text = text.replace(/^ {0,3}#{1,6}(?:[ \t]+|[ \t]*$)/gm, "");
  text = text.replace(/^ {0,3}(?:>[ \t]?)+/gm, "");
  text = text.replace(/^ {0,3}\*[ \t]+/gm, "");
  text = text.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1");
  text = text.replace(/!?\[([^\]\n]*)\]\([^)\n]*$/g, "$1");
  text = text.replace(/`+([^`]*)`+/g, "$1");
  text = text.replace(/`+/g, "");
  text = text.replace(/\*\*|__|~~/g, "");
  text = text.replace(/(?<!\s)\*|\*(?!\s)/g, "");
  text = text.replace(/\|/g, " ");
  text = text.replace(/\s+/g, " ").trim();

  return text;
}
