import { memo } from "react";
import type { TraceEdge, TraceNode } from "../types.ts";
import { formatDurationCompact } from "../utils/format.ts";
import { formatStepDisambiguator } from "../utils/trace-analytics.ts";
import { AgentAvatar } from "./AgentAvatar.tsx";

const STATUS_DOT: Record<TraceNode["status"], string> = {
  running: "bg-blue-600 animate-pulse",
  done: "bg-emerald-600",
  error: "bg-red-600",
};

const STATUS_LABEL: Record<TraceNode["status"], string> = {
  running: "running",
  done: "completed",
  error: "error",
};

type FlowSegment =
  | { kind: "single"; node: TraceNode }
  | { kind: "parallel"; groupName: string; nodes: TraceNode[] };

function groupTraceNodes(traceNodes: readonly TraceNode[]): FlowSegment[] {
  const segments: FlowSegment[] = [];
  let i = 0;

  while (i < traceNodes.length) {
    const current = traceNodes[i];
    if (!current) break;

    const explicitGroup = current.meta?.parallelGroup;
    if (explicitGroup) {
      const grouped: TraceNode[] = [current];
      let j = i + 1;
      while (j < traceNodes.length) {
        const candidate = traceNodes[j];
        if (!candidate || candidate.meta?.parallelGroup !== explicitGroup) {
          break;
        }
        grouped.push(candidate);
        j += 1;
      }
      if (grouped.length >= 2) {
        segments.push({
          kind: "parallel",
          groupName: explicitGroup,
          nodes: grouped,
        });
        i = j;
        continue;
      }
    }

    // Fallback detection for concurrent mappers without explicit meta.parallelGroup
    if (current.role.toLowerCase() === "mapper") {
      const grouped: TraceNode[] = [current];
      let j = i + 1;
      while (j < traceNodes.length) {
        const candidate = traceNodes[j];
        if (!candidate || candidate.role.toLowerCase() !== "mapper") {
          break;
        }
        grouped.push(candidate);
        j += 1;
      }
      if (grouped.length >= 2) {
        segments.push({
          kind: "parallel",
          groupName: "mappers",
          nodes: grouped,
        });
        i = j;
        continue;
      }
    }

    segments.push({ kind: "single", node: current });
    i += 1;
  }

  return segments;
}

function resolveSegmentEdgeLabel(
  prev: FlowSegment,
  curr: FlowSegment,
  traceEdges: readonly TraceEdge[],
): string | undefined {
  if (prev.kind === "single" && curr.kind === "single") {
    const exact = traceEdges.find(
      (edge) =>
        edge.fromStepIndex === prev.node.stepIndex &&
        edge.toStepIndex === curr.node.stepIndex,
    );
    if (exact) return exact.reason;

    const byStepFrom = traceEdges.find(
      (edge) =>
        edge.fromStepIndex === prev.node.stepIndex &&
        edge.to === curr.node.agent,
    );
    if (byStepFrom) return byStepFrom.reason;

    const byStepTo = traceEdges.find(
      (edge) =>
        edge.toStepIndex === curr.node.stepIndex &&
        edge.from === prev.node.agent,
    );
    return byStepTo?.reason;
  }

  if (curr.kind === "parallel") {
    return "fan-out";
  }

  if (prev.kind === "parallel" && curr.kind === "single") {
    const fanIn = traceEdges.find(
      (edge) =>
        edge.toStepIndex === curr.node.stepIndex ||
        (edge.to === curr.node.agent && edge.from === prev.groupName),
    );
    return fanIn?.reason ?? "fan-in";
  }

  return undefined;
}

interface FlowNodeButtonProps {
  node: TraceNode;
  isSelected: boolean;
  onSelectStep?: (stepIndex: number) => void;
}

function FlowNodeButton({
  node,
  isSelected,
  onSelectStep,
}: FlowNodeButtonProps) {
  const durationLabel =
    node.durationMs !== undefined ? formatDurationCompact(node.durationMs) : null;
  const totalTokens = node.usage
    ? node.usage.inputTokens + node.usage.outputTokens
    : null;
  const metaTag = formatStepDisambiguator(node.agent, node.role, node.meta);
  const statusText = STATUS_LABEL[node.status];

  const ariaLabelParts = [`Step ${node.stepIndex + 1}`, node.agent, statusText];
  if (durationLabel) ariaLabelParts.push(durationLabel);
  if (totalTokens !== null) ariaLabelParts.push(`${totalTokens} tokens`);

  return (
    <button
      type="button"
      onClick={() => onSelectStep?.(node.stepIndex)}
      aria-label={ariaLabelParts.join(", ")}
      aria-pressed={isSelected}
      className={`group flex flex-col items-center justify-center gap-0.5 min-w-[52px] min-h-[44px] lg:min-h-0 rounded-xl px-2 py-1.5 text-center active:scale-[0.97] focus-visible:outline-offset-[-2px] transition-[background-color,box-shadow,scale] duration-150 ${
        isSelected
          ? "bg-blue-50 ring-1 ring-blue-300"
          : "hover:bg-black/[0.035]"
      }`}
    >
      <div className="relative">
        <AgentAvatar name={node.agent} role={node.role} size="sm" />
        <span
          aria-hidden="true"
          className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-white ${STATUS_DOT[node.status]}`}
        />
      </div>
      <div className="flex items-center gap-1 max-w-[132px]">
        <span className="text-[11px] font-semibold text-[var(--color-text-primary)] truncate leading-tight">
          {node.agent}
        </span>
        {metaTag && (
          <span className="text-[10px] font-semibold text-blue-700 bg-blue-100/80 rounded px-1 leading-tight shrink-0">
            {metaTag}
          </span>
        )}
      </div>
      {(durationLabel || totalTokens !== null) && (
        <span className="text-[10px] font-mono tabular-nums text-[var(--color-text-tertiary)] leading-tight whitespace-nowrap">
          {durationLabel ?? ""}
          {durationLabel && totalTokens !== null ? " · " : ""}
          {totalTokens !== null ? `${totalTokens.toLocaleString()}t` : ""}
        </span>
      )}
    </button>
  );
}

function FlowArrow({
  label,
  variant = "linear",
}: {
  label: string | undefined;
  variant?: "linear" | "fan-out" | "fan-in";
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-0.5 px-1 shrink-0">
      {variant === "fan-out" ? (
        <svg
          width="24"
          height="24"
          viewBox="0 0 24 24"
          className="text-[var(--color-accent)]"
          aria-hidden="true"
        >
          <path
            d="M2 12h6M8 12l12-8M8 12h12M8 12l12 8"
            stroke="currentColor"
            fill="none"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </svg>
      ) : variant === "fan-in" ? (
        <svg
          width="24"
          height="24"
          viewBox="0 0 24 24"
          className="text-[var(--color-accent)]"
          aria-hidden="true"
        >
          <path
            d="M4 4l12 8M4 12h12M4 20l12-8M16 12h6"
            stroke="currentColor"
            fill="none"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </svg>
      ) : (
        <svg
          width="20"
          height="10"
          viewBox="0 0 20 10"
          className="text-[var(--color-text-tertiary)]"
          aria-hidden="true"
        >
          <path
            d="M0 5h16M12 1l4 4-4 4"
            stroke="currentColor"
            fill="none"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )}
      {label && (
        <span
          className="text-[10px] text-[var(--color-accent)] max-w-[128px] sm:max-w-[152px] truncate text-center leading-tight"
          title={label}
        >
          {label}
        </span>
      )}
    </div>
  );
}

interface AgentFlowSummaryProps {
  traceNodes: TraceNode[];
  traceEdges: TraceEdge[];
  selectedStepIndex?: number | null;
  onSelectStep?: (stepIndex: number) => void;
}

export const AgentFlowSummary = memo(function AgentFlowSummary({
  traceNodes,
  traceEdges,
  selectedStepIndex = null,
  onSelectStep,
}: AgentFlowSummaryProps) {
  if (traceNodes.length === 0) return null;

  const segments = groupTraceNodes(traceNodes);

  return (
    <div className="animate-fade-in">
      <div className="flex items-center overflow-x-auto p-1 custom-scrollbar">
        {segments.map((segment, segIdx) => {
          const prevSegment = segIdx > 0 ? segments[segIdx - 1] : undefined;
          const edgeLabel = prevSegment
            ? resolveSegmentEdgeLabel(prevSegment, segment, traceEdges)
            : undefined;
          const arrowVariant =
            segment.kind === "parallel"
              ? "fan-out"
              : prevSegment?.kind === "parallel"
                ? "fan-in"
                : "linear";

          if (segment.kind === "parallel") {
            return (
              <div
                key={`parallel-${segment.groupName}-${segment.nodes[0]?.stepIndex ?? segIdx}`}
                className="flex items-center shrink-0"
              >
                {prevSegment && (
                  <FlowArrow label={edgeLabel} variant={arrowVariant} />
                )}
                <div
                  data-testid="parallel-lane"
                  className="flex flex-col gap-1 rounded-xl border border-blue-200/80 bg-blue-50/50 px-2 py-1.5"
                >
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-blue-700 text-center">
                    Parallel &times;{segment.nodes.length}
                  </span>
                  <div className="flex flex-col gap-1">
                    {segment.nodes.map((node) => (
                      <FlowNodeButton
                        key={`step-${node.stepIndex}`}
                        node={node}
                        isSelected={selectedStepIndex === node.stepIndex}
                        onSelectStep={onSelectStep}
                      />
                    ))}
                  </div>
                </div>
              </div>
            );
          }

          return (
            <div
              key={`step-${segment.node.stepIndex}`}
              className="flex items-center shrink-0"
            >
              {prevSegment && (
                <FlowArrow label={edgeLabel} variant={arrowVariant} />
              )}
              <FlowNodeButton
                node={segment.node}
                isSelected={selectedStepIndex === segment.node.stepIndex}
                onSelectStep={onSelectStep}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
});
