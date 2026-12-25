import { memo, useEffect, useRef } from "react";
import {
  formatPatternLabel,
  getPatternContent,
  ORDERED_PATTERNS,
  type PatternContent,
} from "../data/pattern-content.ts";
import type { ActiveAgentRole } from "../types.ts";
import { ArchitectureDiagram } from "./ArchitectureDiagram.tsx";
import { CollapsibleSection } from "./CollapsibleSection.tsx";
import { PatternIcon } from "./PatternIcon.tsx";
import { SuggestedPrompts } from "./SuggestedPrompts.tsx";

const iconTarget = (
  <svg
    className="h-3.5 w-3.5"
    fill="none"
    viewBox="0 0 24 24"
    stroke="currentColor"
    strokeWidth={2}
    aria-hidden="true"
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M15 10.5a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z"
    />
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M19.5 10.5c0 7.142-7.5 11.25-7.5 11.25S4.5 17.642 4.5 10.5a7.5 7.5 0 1 1 15 0Z"
    />
  </svg>
);

const iconArch = (
  <svg
    className="h-3.5 w-3.5"
    fill="none"
    viewBox="0 0 24 24"
    stroke="currentColor"
    strokeWidth={2}
    aria-hidden="true"
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M3.75 6A2.25 2.25 0 0 1 6 3.75h2.25A2.25 2.25 0 0 1 10.5 6v2.25a2.25 2.25 0 0 1-2.25 2.25H6a2.25 2.25 0 0 1-2.25-2.25V6ZM3.75 15.75A2.25 2.25 0 0 1 6 13.5h2.25a2.25 2.25 0 0 1 2.25 2.25V18a2.25 2.25 0 0 1-2.25 2.25H6A2.25 2.25 0 0 1 3.75 18v-2.25ZM13.5 6a2.25 2.25 0 0 1 2.25-2.25H18A2.25 2.25 0 0 1 20.25 6v2.25A2.25 2.25 0 0 1 18 10.5h-2.25a2.25 2.25 0 0 1-2.25-2.25V6ZM13.5 15.75a2.25 2.25 0 0 1 2.25-2.25H18a2.25 2.25 0 0 1 2.25 2.25V18A2.25 2.25 0 0 1 18 20.25h-2.25a2.25 2.25 0 0 1-2.25-2.25v-2.25Z"
    />
  </svg>
);

const iconSteps = (
  <svg
    className="h-3.5 w-3.5"
    fill="none"
    viewBox="0 0 24 24"
    stroke="currentColor"
    strokeWidth={2}
    aria-hidden="true"
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M3.75 12h16.5m-16.5 3.75h16.5M3.75 19.5h16.5M5.625 4.5h12.75a1.875 1.875 0 0 1 0 3.75H5.625a1.875 1.875 0 0 1 0-3.75Z"
    />
  </svg>
);

const iconStream = (
  <svg
    className="h-3.5 w-3.5"
    fill="none"
    viewBox="0 0 24 24"
    stroke="currentColor"
    strokeWidth={2}
    aria-hidden="true"
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M17.25 6.75 22.5 12l-5.25 5.25m-10.5 0L1.5 12l5.25-5.25m7.5-3-4.5 16.5"
    />
  </svg>
);

const iconAgents = (
  <svg
    className="h-3.5 w-3.5"
    fill="none"
    viewBox="0 0 24 24"
    stroke="currentColor"
    strokeWidth={2}
    aria-hidden="true"
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M15 19.128a9.38 9.38 0 0 0 2.625.372 9.337 9.337 0 0 0 4.121-.952 4.125 4.125 0 0 0-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 0 1 8.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0 1 11.964-3.07M12 6.375a3.375 3.375 0 1 1-6.75 0 3.375 3.375 0 0 1 6.75 0Zm8.25 2.25a2.625 2.625 0 1 1-5.25 0 2.625 2.625 0 0 1 5.25 0Z"
    />
  </svg>
);

const iconTradeoffs = (
  <svg
    className="h-3.5 w-3.5"
    fill="none"
    viewBox="0 0 24 24"
    stroke="currentColor"
    strokeWidth={2}
    aria-hidden="true"
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M12 3v17.25m0 0c-1.472 0-2.882.265-4.185.75M12 20.25c1.472 0 2.882.265 4.185.75M18.75 4.97A48.416 48.416 0 0 0 12 4.5c-2.291 0-4.545.16-6.75.47m13.5 0c1.01.143 2.01.317 3 .52m-3-.52 2.62 10.726c.122.499-.106 1.028-.589 1.202a5.988 5.988 0 0 1-2.031.352 5.988 5.988 0 0 1-2.031-.352c-.483-.174-.711-.703-.59-1.202L18.75 4.971Zm-16.5.52c.99-.203 1.99-.377 3-.52m0 0 2.62 10.726c.122.499-.106 1.028-.589 1.202a5.989 5.989 0 0 1-2.031.352 5.989 5.989 0 0 1-2.031-.352c-.483-.174-.711-.703-.59-1.202L5.25 4.971Z"
    />
  </svg>
);

function PatternOverviewGrid({
  onSelectPattern,
}: {
  onSelectPattern?: (pattern: string) => void;
}) {
  return (
    <div className="h-full overflow-y-auto p-5 custom-scrollbar">
      <div className="mb-5">
        <h2 className="text-sm font-semibold text-[var(--color-text-primary)] mb-1">
          Orchestration Patterns
        </h2>
        <p className="text-xs text-[var(--color-text-secondary)] leading-relaxed max-w-[65ch]">
          Explore 7 multi-agent orchestration patterns. Select a pattern to inspect its architecture and watch it execute.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {ORDERED_PATTERNS.map((p) => (
          <button
            key={p.name}
            type="button"
            onClick={() => onSelectPattern?.(p.name)}
            className="flex items-start gap-3 rounded-xl border border-[var(--color-border-light)] glass-card px-3.5 py-3 text-left hover:bg-white/90 hover:border-slate-300/90 motion-safe:active:scale-[0.99] transition-[background-color,border-color,scale] duration-150"
          >
            <PatternIcon
              pattern={p.name}
              size="md"
              className="text-[var(--color-accent)] mt-0.5"
            />
            <div className="min-w-0">
              <span className="text-[13px] font-semibold text-[var(--color-text-primary)]">
                {formatPatternLabel(p.name)}
              </span>
              <p className="text-[11px] text-[var(--color-text-secondary)] leading-relaxed mt-0.5">
                {p.tagline}
              </p>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}

interface PatternContentViewProps {
  pattern: PatternContent;
  onTryPrompt: (prompt: string) => void;
  onSelectPattern?: (pattern: string) => void;
  onOpenCompare?: () => void;
  onCompareWith?: (left: string, right: string) => void;
  activeAgents?: readonly string[];
  activeAgentRoles?: ReadonlyArray<ActiveAgentRole>;
  demoMode?: boolean;
  isStreaming?: boolean;
}

function PatternContentView({
  pattern,
  onTryPrompt,
  onSelectPattern,
  onOpenCompare,
  onCompareWith,
  activeAgents = [],
  activeAgentRoles,
  demoMode = false,
  isStreaming = false,
}: PatternContentViewProps) {
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = 0;
    }
  }, [pattern.name]);

  return (
    <div
      ref={scrollRef}
      className="h-full overflow-y-auto p-4 sm:p-5 custom-scrollbar"
    >
      <div className="mb-4 animate-fade-in">
        <div className="flex items-center gap-3 mb-2">
          <PatternIcon pattern={pattern.name} size="lg" framed />
          <div>
            <h2 className="text-base sm:text-lg font-semibold tracking-tight text-[var(--color-text-primary)]">
              {formatPatternLabel(pattern.name)}
            </h2>
            <p className="text-xs text-[var(--color-text-secondary)]">
              {pattern.tagline}
            </p>
          </div>
        </div>
        <p className="text-[13px] text-[var(--color-text-secondary)] leading-relaxed max-w-[65ch]">
          {pattern.description}
        </p>

        <div className="mt-3 flex flex-wrap gap-1.5 text-[11px] tabular-nums">
          <span className="rounded-md bg-white/75 border border-[var(--color-border-light)] px-2 py-0.5 text-[var(--color-text-secondary)]">
            <strong className="font-semibold text-[var(--color-text-primary)]">
              Calls:
            </strong>{" "}
            {pattern.comparison.llmCallsPerRun}
          </span>
          <span className="rounded-md bg-white/75 border border-[var(--color-border-light)] px-2 py-0.5 text-[var(--color-text-secondary)]">
            <strong className="font-semibold text-[var(--color-text-primary)]">
              Parallel:
            </strong>{" "}
            {pattern.comparison.parallelism}
          </span>
          <span className="rounded-md bg-white/75 border border-[var(--color-border-light)] px-2 py-0.5 text-[var(--color-text-secondary)]">
            <strong className="font-semibold text-[var(--color-text-primary)]">
              Quality Loop:
            </strong>{" "}
            {pattern.comparison.qualityLoop}
          </span>
        </div>
      </div>

      <div className="space-y-2.5">
        <CollapsibleSection title="When to Use" icon={iconTarget} defaultOpen>
          <ul className="space-y-1.5 max-w-[65ch]">
            {pattern.whenToUse.map((item) => (
              <li
                key={item}
                className="flex items-start gap-2 text-[12.5px] text-[var(--color-text-secondary)] leading-relaxed"
              >
                <span
                  aria-hidden="true"
                  className="w-1.5 h-1.5 rounded-full bg-[var(--color-accent)] mt-[7.5px] shrink-0"
                />
                {item}
              </li>
            ))}
          </ul>
        </CollapsibleSection>

        <CollapsibleSection title="Architecture" icon={iconArch} defaultOpen>
          <ArchitectureDiagram
            patternName={pattern.name}
            title={`${pattern.name} pattern architecture diagram`}
            activeAgents={activeAgents}
            activeAgentRoles={activeAgentRoles}
          />
        </CollapsibleSection>

        <CollapsibleSection title="How It Works" icon={iconSteps} defaultOpen>
          <ol className="space-y-2 max-w-[65ch]">
            {pattern.howItWorks.map((step, i) => (
              <li
                key={step}
                className="flex items-start gap-2.5 text-[12.5px] text-[var(--color-text-secondary)] leading-relaxed"
              >
                <span className="flex items-center justify-center w-5 h-5 rounded-full bg-[var(--color-accent-light)] shrink-0">
                  <span className="text-[10px] font-bold text-blue-700 tabular-nums">
                    {i + 1}
                  </span>
                </span>
                {step}
              </li>
            ))}
          </ol>
        </CollapsibleSection>

        <CollapsibleSection title="Event Flow" icon={iconStream}>
          <pre
            tabIndex={0}
            aria-label="Event flow protocol example"
            className="text-[11px] leading-relaxed bg-[var(--color-surface-tertiary)] rounded-lg p-3 overflow-x-auto custom-scrollbar font-mono text-[var(--color-text-secondary)]"
          >
            <code>{pattern.eventFlow}</code>
          </pre>
        </CollapsibleSection>

        <CollapsibleSection title="Agent Roles" icon={iconAgents}>
          <div
            tabIndex={0}
            role="region"
            aria-label="Agent roles table"
            className="overflow-x-auto custom-scrollbar focus-visible:outline-offset-[-2px]"
          >
            <table className="w-full text-[11px]">
              <thead>
                <tr className="border-b border-[var(--color-border-light)]">
                  <th
                    scope="col"
                    className="text-left py-1.5 pr-3 font-semibold text-[var(--color-text-tertiary)] uppercase tracking-wider"
                  >
                    Agent
                  </th>
                  <th
                    scope="col"
                    className="text-left py-1.5 pr-3 font-semibold text-[var(--color-text-tertiary)] uppercase tracking-wider"
                  >
                    Role
                  </th>
                  <th
                    scope="col"
                    className="text-left py-1.5 font-semibold text-[var(--color-text-tertiary)] uppercase tracking-wider"
                  >
                    Description
                  </th>
                </tr>
              </thead>
              <tbody>
                {pattern.agents.map((agent) => (
                  <tr
                    key={agent.name}
                    className="border-b border-[var(--color-border-light)] last:border-0"
                  >
                    <td className="py-1.5 pr-3 font-mono text-[var(--color-accent)] whitespace-nowrap align-top">
                      {agent.name}
                    </td>
                    <td className="py-1.5 pr-3 text-[var(--color-text-secondary)] whitespace-nowrap align-top">
                      {agent.role}
                    </td>
                    <td className="py-1.5 text-[var(--color-text-tertiary)] align-top">
                      {agent.description}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CollapsibleSection>

        <CollapsibleSection title="Tradeoffs" icon={iconTradeoffs}>
          <div className="space-y-3">
            <div>
              <h4 className="text-[10px] font-semibold uppercase tracking-wider text-emerald-700 mb-1.5">
                Pros
              </h4>
              <ul className="space-y-1.5 max-w-[65ch]">
                {pattern.tradeoffs.pros.map((pro) => (
                  <li
                    key={pro}
                    className="flex items-start gap-2 text-[12.5px] text-[var(--color-text-secondary)] leading-relaxed"
                  >
                    <svg
                      className="h-3.5 w-3.5 mt-[3px] shrink-0 text-emerald-600"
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
                    {pro}
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h4 className="text-[10px] font-semibold uppercase tracking-wider text-amber-700 mb-1.5">
                Cons
              </h4>
              <ul className="space-y-1.5 max-w-[65ch]">
                {pattern.tradeoffs.cons.map((con) => (
                  <li
                    key={con}
                    className="flex items-start gap-2 text-[12.5px] text-[var(--color-text-secondary)] leading-relaxed"
                  >
                    <svg
                      className="h-3.5 w-3.5 mt-[3px] shrink-0 text-amber-600"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                      strokeWidth={2}
                      aria-hidden="true"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126ZM12 15.75h.007v.008H12v-.008Z"
                      />
                    </svg>
                    {con}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </CollapsibleSection>

        {pattern.compareWith.length > 0 && (
          <div className="rounded-xl border border-[var(--color-border-light)] glass-card p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--color-text-tertiary)]">
                Compare with…
              </h3>
              {onOpenCompare && (
                <button
                  type="button"
                  onClick={onOpenCompare}
                  className="inline-flex items-center min-h-[44px] px-2 -mx-2 lg:min-h-0 lg:px-1 lg:-mx-1 rounded-md text-[11px] font-medium text-[var(--color-accent)] hover:underline"
                >
                  Full matrix &rarr;
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {pattern.compareWith.map((item) => {
                const target = getPatternContent(item.target);
                if (!target) return null;
                return (
                  <button
                    key={item.target}
                    type="button"
                    disabled={!onCompareWith && isStreaming}
                    onClick={() => {
                      if (onCompareWith) {
                        onCompareWith(pattern.name, target.name);
                      } else {
                        onSelectPattern?.(target.name);
                      }
                    }}
                    className="flex-1 min-w-[180px] rounded-lg border border-[var(--color-border-light)] bg-white/75 hover:border-slate-300/90 hover:bg-white/95 motion-safe:active:scale-[0.99] px-2.5 py-2 text-left transition-[background-color,border-color,scale] duration-150 disabled:opacity-45"
                  >
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--color-text-primary)]">
                      <PatternIcon
                        pattern={target.name}
                        size="sm"
                        className="text-[var(--color-accent)]"
                      />
                      <span>vs. {formatPatternLabel(target.name)}</span>
                    </div>
                    <p className="text-[11px] text-[var(--color-text-secondary)] mt-0.5 leading-snug">
                      {item.summary}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="pt-1">
          <SuggestedPrompts
            prompts={pattern.suggestedPrompts}
            onTryPrompt={onTryPrompt}
            demoMode={demoMode}
            disabled={isStreaming}
          />
        </div>
      </div>
    </div>
  );
}

interface LearnViewProps {
  selectedPattern: string | null;
  onTryPrompt: (prompt: string) => void;
  onSelectPattern?: (pattern: string) => void;
  onOpenCompare?: () => void;
  onCompareWith?: (left: string, right: string) => void;
  activeAgents?: readonly string[];
  activeAgentRoles?: ReadonlyArray<ActiveAgentRole>;
  demoMode?: boolean;
  isStreaming?: boolean;
}

export const LearnView = memo(function LearnView({
  selectedPattern,
  onTryPrompt,
  onSelectPattern,
  onOpenCompare,
  onCompareWith,
  activeAgents = [],
  activeAgentRoles,
  demoMode = false,
  isStreaming = false,
}: LearnViewProps) {
  if (!selectedPattern) {
    return <PatternOverviewGrid onSelectPattern={onSelectPattern} />;
  }

  const content = getPatternContent(selectedPattern);
  if (!content) {
    return <PatternOverviewGrid onSelectPattern={onSelectPattern} />;
  }

  return (
    <PatternContentView
      pattern={content}
      onTryPrompt={onTryPrompt}
      onSelectPattern={onSelectPattern}
      onOpenCompare={onOpenCompare}
      onCompareWith={onCompareWith}
      activeAgents={activeAgents}
      activeAgentRoles={activeAgentRoles}
      demoMode={demoMode}
      isStreaming={isStreaming}
    />
  );
});
