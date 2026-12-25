import { memo } from "react";
import type { SuggestedPrompt } from "../data/pattern-content.ts";

interface SuggestedPromptsProps {
  prompts: readonly SuggestedPrompt[];
  onTryPrompt: (prompt: string) => void;
  demoMode?: boolean;
  disabled?: boolean;
  heading?: string | null;
  centered?: boolean;
}

export const SuggestedPrompts = memo(function SuggestedPrompts({
  prompts,
  onTryPrompt,
  demoMode = false,
  disabled = false,
  heading,
  centered = false,
}: SuggestedPromptsProps) {
  const resolvedHeading =
    heading === undefined
      ? demoMode
        ? "Play a Demo Scenario"
        : "Try it"
      : heading;

  const list = (
    <div
      className={
        centered ? "flex flex-wrap justify-center gap-2" : "flex flex-wrap gap-2"
      }
    >
      {prompts.map((p) => (
        <button
          key={p.prompt}
          type="button"
          disabled={disabled}
          onClick={() => onTryPrompt(p.prompt)}
          className="group inline-flex items-center gap-1.5 min-h-[44px] lg:min-h-[34px] rounded-xl border border-blue-200/70 bg-[var(--color-accent-subtle)] px-3 py-1.5 text-left text-[12px] font-medium text-blue-700 hover:bg-[var(--color-accent-light)] hover:border-blue-300/80 motion-safe:active:scale-[0.98] disabled:opacity-40 disabled:cursor-not-allowed transition-[background-color,border-color,scale,opacity] duration-150 leading-snug"
          title={p.prompt}
        >
          {demoMode && (
            <svg
              className="h-3.5 w-3.5 shrink-0 fill-current"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path d="M8 5.14v14l11-7-11-7Z" />
            </svg>
          )}
          <span className="whitespace-normal break-words">{p.label}</span>
          {!demoMode && (
            <svg
              className="h-3.5 w-3.5 shrink-0 opacity-60 group-hover:opacity-100 group-hover:translate-x-0.5 transition-[opacity,translate] duration-150"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
              aria-hidden="true"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M13.5 4.5 21 12m0 0-7.5 7.5M21 12H3"
              />
            </svg>
          )}
        </button>
      ))}
    </div>
  );

  if (!resolvedHeading) {
    return list;
  }

  return (
    <div className="space-y-2">
      <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--color-text-tertiary)]">
        {resolvedHeading}
      </h3>
      {list}
    </div>
  );
});
