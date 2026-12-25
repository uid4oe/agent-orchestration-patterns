import { memo } from "react";
import Markdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { stabilizeStreamingMarkdown } from "../utils/markdown-stream.ts";
import {
  isExternalHttpUrl,
  sanitizeMarkdownUrl,
} from "../utils/markdown-url.ts";

interface MarkdownRendererProps {
  content: string;
  isStreaming?: boolean;
  className?: string;
}

const REMARK_PLUGINS = [remarkGfm];
const URL_TRANSFORM = (url: string): string => sanitizeMarkdownUrl(url) ?? "";

function mergeClass(base: string, extra?: string): string {
  return extra ? `${base} ${extra}` : base;
}

const H1_VISUAL_CLASS =
  "mt-[0.85em] mb-[0.35em] text-[1.2em] font-semibold leading-[1.3] tracking-[-0.015em]";
const H2_VISUAL_CLASS =
  "mt-[0.85em] mb-[0.35em] text-[1.1em] font-semibold leading-[1.35] tracking-[-0.01em]";
const H3_VISUAL_CLASS =
  "mt-[0.85em] mb-[0.35em] text-[1em] font-semibold leading-[1.4]";
const SUB_HEADING_CLASS =
  "mt-[0.85em] mb-[0.35em] text-[0.92em] font-semibold tracking-[0.02em] text-[var(--color-text-secondary)]";

const VISUAL_CLASSES_BY_MD_LEVEL = [
  H1_VISUAL_CLASS,
  H2_VISUAL_CLASS,
  H3_VISUAL_CLASS,
  SUB_HEADING_CLASS,
  SUB_HEADING_CLASS,
  SUB_HEADING_CLASS,
] as const;

type SemanticHeadingTag = "h4" | "h5" | "h6";

function createHeadingRenderer(
  tag: SemanticHeadingTag,
  visualClass: string,
): NonNullable<Components["h1"]> {
  return function RemappedHeading({
    node: _node,
    children,
    className,
    ...props
  }) {
    const merged = mergeClass(visualClass, className);
    if (tag === "h4") {
      return (
        <h4 {...props} className={merged}>
          {children}
        </h4>
      );
    }
    if (tag === "h5") {
      return (
        <h5 {...props} className={merged}>
          {children}
        </h5>
      );
    }
    return (
      <h6 {...props} className={merged}>
        {children}
      </h6>
    );
  };
}

const SHARED_MARKDOWN_COMPONENTS: Components = {
  a({ node: _node, href, children, target: _target, rel: _rel, ...props }) {
    const safeHref = sanitizeMarkdownUrl(href);
    if (!safeHref) {
      return (
        <span className="underline decoration-dotted text-[var(--color-text-secondary)]">
          {children}
        </span>
      );
    }

    if (isExternalHttpUrl(safeHref)) {
      return (
        <a
          {...props}
          href={safeHref}
          target="_blank"
          rel="noopener noreferrer"
        >
          {children}
          <span className="sr-only"> (opens in a new tab)</span>
        </a>
      );
    }

    return (
      <a {...props} href={safeHref}>
        {children}
      </a>
    );
  },
  img({ node: _node, alt }) {
    const trimmedAlt = alt?.trim();
    return (
      <span className="inline-block rounded bg-[var(--color-surface-tertiary)] px-1.5 py-0.5 text-xs text-[var(--color-text-secondary)]">
        {trimmedAlt ? `[Image: ${trimmedAlt}]` : "[Image omitted]"}
      </span>
    );
  },
  pre({ node: _node, children, ...props }) {
    return (
      <pre tabIndex={0} aria-label="Code block" {...props}>
        {children}
      </pre>
    );
  },
  table({ node: _node, children, ...props }) {
    return (
      <div
        role="region"
        aria-label="Scrollable table"
        tabIndex={0}
        className="rounded-lg border border-[var(--color-border)] overflow-x-auto custom-scrollbar my-2.5 focus-visible:outline-offset-[-2px]"
      >
        <table {...props}>{children}</table>
      </div>
    );
  },
};

function buildComponentsForMinDepth(minDepth: number): Components {
  const tagFor = (mdLevel: number): SemanticHeadingTag => {
    const semantic = Math.min(6, 4 + Math.max(0, mdLevel - minDepth));
    return semantic === 4 ? "h4" : semantic === 5 ? "h5" : "h6";
  };
  return {
    ...SHARED_MARKDOWN_COMPONENTS,
    h1: createHeadingRenderer(tagFor(1), VISUAL_CLASSES_BY_MD_LEVEL[0]),
    h2: createHeadingRenderer(tagFor(2), VISUAL_CLASSES_BY_MD_LEVEL[1]),
    h3: createHeadingRenderer(tagFor(3), VISUAL_CLASSES_BY_MD_LEVEL[2]),
    h4: createHeadingRenderer(tagFor(4), VISUAL_CLASSES_BY_MD_LEVEL[3]),
    h5: createHeadingRenderer(tagFor(5), VISUAL_CLASSES_BY_MD_LEVEL[4]),
    h6: createHeadingRenderer(tagFor(6), VISUAL_CLASSES_BY_MD_LEVEL[5]),
  };
}

const HEADING_COMPONENT_MAPS: readonly Components[] = [
  buildComponentsForMinDepth(1),
  buildComponentsForMinDepth(2),
  buildComponentsForMinDepth(3),
  buildComponentsForMinDepth(4),
  buildComponentsForMinDepth(5),
  buildComponentsForMinDepth(6),
];

const FENCE_OPEN_RE = /^[ ]{0,3}(`{3,}|~{3,})/;
const BACKTICK_CLOSE_RE = /^`+[ \t]*$/;
const TILDE_CLOSE_RE = /^~+[ \t]*$/;
const ATX_HEADING_RE = /^[ ]{0,3}(#{1,6})(?:[ \t]|$)/;

function findMinHeadingDepth(markdown: string): number {
  let minDepth = 7;
  let fenceChar: string | null = null;
  let fenceLen = 0;

  for (const line of markdown.split(/\r?\n/)) {
    if (fenceChar !== null) {
      const trimmed = line.replace(/^[ ]{0,3}/, "");
      const closeRe = fenceChar === "`" ? BACKTICK_CLOSE_RE : TILDE_CLOSE_RE;
      if (
        trimmed.startsWith(fenceChar.repeat(fenceLen)) &&
        closeRe.test(trimmed)
      ) {
        fenceChar = null;
        fenceLen = 0;
      }
      continue;
    }

    const fenceMatch = FENCE_OPEN_RE.exec(line);
    if (fenceMatch) {
      const marker = fenceMatch[1]!;
      const rest = line.slice(fenceMatch[0].length);
      // Backtick info strings cannot contain backticks in CommonMark
      if (marker[0] !== "`" || !rest.includes("`")) {
        fenceChar = marker[0]!;
        fenceLen = marker.length;
        continue;
      }
    }

    const headingMatch = ATX_HEADING_RE.exec(line);
    if (headingMatch) {
      const depth = headingMatch[1]!.length;
      if (depth < minDepth) {
        minDepth = depth;
        if (minDepth === 1) break;
      }
    }
  }

  return minDepth <= 6 ? minDepth : 1;
}

export const MarkdownRenderer = memo(function MarkdownRenderer({
  content,
  isStreaming = false,
  className,
}: MarkdownRendererProps) {
  const renderedContent = isStreaming
    ? stabilizeStreamingMarkdown(content)
    : content;
  const minDepth = findMinHeadingDepth(renderedContent);
  const components = HEADING_COMPONENT_MAPS[minDepth - 1]!;

  const markdown = (
    <Markdown
      remarkPlugins={REMARK_PLUGINS}
      urlTransform={URL_TRANSFORM}
      components={components}
    >
      {renderedContent}
    </Markdown>
  );

  return className ? <div className={className}>{markdown}</div> : markdown;
});
