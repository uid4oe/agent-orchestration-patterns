import { Suspense, memo, useCallback, useEffect } from "react";
import { useClipboardFeedback } from "../hooks/useClipboardFeedback.ts";
import type { AgentMessage, StreamEventMeta } from "../types.ts";
import { formatDurationCompact } from "../utils/format.ts";
import { stripMarkdownToPlainText } from "../utils/markdown-plain.ts";
import { AgentAvatar } from "./AgentAvatar.tsx";
import { ErrorBoundary, retryableLazy } from "./ErrorBoundary.tsx";

const LazyMarkdownRenderer = retryableLazy(() =>
  import("./MarkdownRenderer.tsx").then((mod) => ({
    default: mod.MarkdownRenderer,
  })),
);

let markdownPreloaded = false;

function PlainTextMarkdownFallback({
  content,
  className,
}: {
  content: string;
  className: string;
}) {
  return (
    <div className={className}>
      <p className="whitespace-pre-wrap">{stripMarkdownToPlainText(content)}</p>
    </div>
  );
}

function formatMetaBadge(meta: StreamEventMeta | undefined): string | null {
  if (!meta) return null;
  if (meta.round !== undefined) return `Round ${meta.round}`;
  if (meta.iteration !== undefined) return `Iteration ${meta.iteration}`;
  if (meta.attempt !== undefined) return `Attempt ${meta.attempt}`;
  if (meta.parallelGroup) return "Parallel";
  return null;
}

interface MessageBubbleProps {
  message: AgentMessage;
  isHighlighted?: boolean;
  isRunStreaming?: boolean;
}

export const MessageBubble = memo(function MessageBubble({
  message,
  isHighlighted = false,
  isRunStreaming = true,
}: MessageBubbleProps) {
  const { status: copyStatus, triggerCopy } = useClipboardFeedback({
    timeoutMs: 1500,
    resetKey: message.id,
  });

  useEffect(() => {
    if (!markdownPreloaded) {
      markdownPreloaded = true;
      void import("./MarkdownRenderer.tsx").catch(() => {
        markdownPreloaded = false;
      });
    }
  }, []);

  const handleCopy = useCallback(() => {
    if (!message.content) return;
    void triggerCopy(message.content);
  }, [message.content, triggerCopy]);

  const metaBadge = formatMetaBadge(message.meta);
  const showRoleChip =
    Boolean(message.role) &&
    message.role.trim().toLowerCase() !== message.agent.trim().toLowerCase();
  const isActivelyStreaming = message.isStreaming && isRunStreaming;
  const isPausedMidStream = message.isStreaming && !isRunStreaming;
  const proseClassName = `prose-chat text-[13px] break-words${
    isActivelyStreaming ? " prose-chat-streaming" : ""
  }`;

  return (
    <article
      id={message.isHistorical ? undefined : `step-${message.stepIndex}`}
      className={`animate-message-in flex items-start gap-3 px-4 sm:px-5 py-2.5 max-w-3xl transition-[background-color,box-shadow] duration-[250ms] ${
        isHighlighted ? "message-highlight-ring rounded-r-xl" : ""
      }`}
    >
      <AgentAvatar name={message.agent} role={message.role} />
      <div className="min-w-0 flex-1">
        <span className="sr-only" role="status" aria-live="polite">
          {copyStatus === "copied"
            ? `Copied ${message.agent} response to clipboard`
            : copyStatus === "failed"
              ? `Unable to copy ${message.agent} response`
              : ""}
        </span>

        <div className="flex flex-wrap items-center gap-1.5 mb-1">
          <h3 className="text-[13px] font-semibold text-[var(--color-text-primary)]">
            {message.agent}
          </h3>
          {showRoleChip && (
            <span className="text-[11px] text-[var(--color-text-secondary)] bg-[var(--color-surface-tertiary)] rounded-md px-1.5 py-0.5">
              {message.role}
            </span>
          )}
          {metaBadge && (
            <span className="text-[10px] font-medium text-blue-700 bg-blue-50 border border-blue-200/70 rounded-md px-1.5 py-0.5">
              {metaBadge}
            </span>
          )}
          {isPausedMidStream && (
            <span className="text-[10px] font-medium text-amber-800 bg-amber-50 border border-amber-200/80 rounded-md px-1.5 py-0.5">
              Paused
            </span>
          )}
          {message.hasError && (
            <span className="text-[10px] font-semibold text-red-700 bg-red-50 border border-red-200 rounded-md px-1.5 py-0.5">
              Error
            </span>
          )}
        </div>

        {isActivelyStreaming && !message.content && (
          <div
            role="img"
            className="flex items-center gap-1 pt-1"
            aria-label="Agent generating response"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--color-accent)] animate-pulse" />
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--color-accent)] animate-pulse [animation-delay:150ms]" />
            <span className="h-1.5 w-1.5 rounded-full bg-[var(--color-accent)] animate-pulse [animation-delay:300ms]" />
          </div>
        )}

        {isPausedMidStream && !message.content && (
          <p className="text-[12px] text-[var(--color-text-tertiary)] italic pt-0.5">
            Paused before output
          </p>
        )}

        {message.content && (
          <ErrorBoundary name="Message formatting" compact>
            <Suspense
              fallback={
                <PlainTextMarkdownFallback
                  content={message.content}
                  className={proseClassName}
                />
              }
            >
              <LazyMarkdownRenderer
                content={message.content}
                isStreaming={message.isStreaming}
                className={proseClassName}
              />
            </Suspense>
          </ErrorBoundary>
        )}

        {message.hasError && message.errorMessage && (
          <div className="mt-1.5 rounded-lg border border-red-200 bg-red-50/90 px-2.5 py-1.5 text-[11px] text-red-700">
            {message.errorMessage}
          </div>
        )}

        {!message.isStreaming &&
          (message.usage || message.durationMs !== undefined || message.content) && (
            <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-[var(--color-text-tertiary)]">
              {(message.durationMs !== undefined || message.usage) && (
                <div className="inline-flex flex-wrap items-center gap-1.5 font-mono tabular-nums">
                  {message.durationMs !== undefined && (
                    <span>{formatDurationCompact(message.durationMs)}</span>
                  )}
                  {message.durationMs !== undefined && message.usage && (
                    <span aria-hidden="true">&middot;</span>
                  )}
                  {message.usage && (
                    <span>
                      {message.usage.inputTokens.toLocaleString()} in &middot;{" "}
                      {message.usage.outputTokens.toLocaleString()} out
                    </span>
                  )}
                </div>
              )}
              {message.content && (
                <button
                  type="button"
                  onClick={handleCopy}
                  aria-label={`Copy ${message.agent} response`}
                  className="inline-flex items-center justify-center gap-1 min-h-[44px] min-w-[60px] lg:min-h-[28px] rounded-lg px-2.5 lg:px-2 text-[11px] font-medium text-[var(--color-text-tertiary)] hover:text-[var(--color-text-primary)] hover:bg-black/[0.04] active:scale-[0.98] transition-[background-color,color,scale] duration-150"
                >
                  {copyStatus === "copied" ? (
                    <>
                      <svg
                        className="h-3 w-3 text-emerald-600 shrink-0"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                        strokeWidth={2.5}
                        aria-hidden="true"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          d="m4.5 12.75 6 6 9-13.5"
                        />
                      </svg>
                      <span className="text-emerald-700">Copied</span>
                    </>
                  ) : copyStatus === "failed" ? (
                    <span className="text-rose-700">Failed</span>
                  ) : (
                    <>
                      <svg
                        className="h-3 w-3 shrink-0"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                        strokeWidth={2}
                        aria-hidden="true"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          d="M15.666 3.888A2.25 2.25 0 0 0 13.5 2.25h-3c-1.03 0-1.9.693-2.166 1.638m7.332 0c.055.194.084.4.084.612v0a.75.75 0 0 1-.75.75H9.75a.75.75 0 0 1-.75-.75v0c0-.212.03-.418.084-.612m7.332 0c.646.049 1.288.11 1.927.184 1.1.128 1.907 1.077 1.907 2.185V19.5a2.25 2.25 0 0 1-2.25 2.25H6.75A2.25 2.25 0 0 1 4.5 19.5V6.257c0-1.108.806-2.057 1.907-2.185a48.208 48.208 0 0 1 1.927-.184"
                        />
                      </svg>
                      Copy
                    </>
                  )}
                </button>
              )}
            </div>
          )}
      </div>
    </article>
  );
});
