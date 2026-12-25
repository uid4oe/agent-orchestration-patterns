import {
  memo,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import {
  getPatternDiagram,
  type DiagramNodeKind,
  type PatternDiagramSpec,
} from "../data/pattern-diagrams.ts";
import type { ActiveAgentRole } from "../types.ts";

function normalizeToken(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

interface NormalizedActiveEntry {
  agentToken: string;
  roleToken: string;
}

function buildNormalizedEntries(
  activeAgents: readonly string[],
  activeAgentRoles?: ReadonlyArray<ActiveAgentRole>,
): NormalizedActiveEntry[] {
  if (activeAgentRoles !== undefined) {
    return activeAgentRoles.map((entry) => ({
      agentToken: normalizeToken(entry.agent),
      roleToken: entry.role ? normalizeToken(entry.role) : "",
    }));
  }
  return activeAgents.map((agent) => ({
    agentToken: normalizeToken(agent),
    roleToken: "",
  }));
}

export function isDiagramNodeActive(
  nodeId: string,
  activeAgents: readonly string[],
  activeAgentRoles?: ReadonlyArray<ActiveAgentRole>,
  nodeKind: DiagramNodeKind = "agent",
): boolean {
  if (nodeKind === "terminal") return false;
  const nodeKey = normalizeToken(nodeId);
  if (nodeKey.length === 0 || nodeKey === "input" || nodeKey === "output") {
    return false;
  }

  const entries = buildNormalizedEntries(activeAgents, activeAgentRoles);
  if (entries.length === 0) return false;

  for (const { agentToken, roleToken } of entries) {
    if (agentToken.length === 0) continue;

    if (agentToken === "supervisor") {
      if (roleToken === "planner") {
        if (nodeKey === "supervisor" || nodeKey === "planner") {
          return true;
        }
        continue;
      }
      if (roleToken === "reviewer") {
        if (nodeKey === "reviewer") {
          return true;
        }
        continue;
      }
      if (nodeKey === "supervisor" || nodeKey === "reviewer") {
        return true;
      }
      continue;
    }

    if (nodeKey === agentToken) {
      return true;
    }
    if (agentToken === "mapper" && /^mapper\d+$/.test(nodeKey)) {
      return true;
    }
  }

  return false;
}

function formatActiveLabels(
  activeAgents: readonly string[],
  activeAgentRoles?: ReadonlyArray<ActiveAgentRole>,
): string[] {
  if (activeAgentRoles === undefined) {
    return [...activeAgents];
  }
  const seen = new Set<string>();
  const labels: string[] = [];
  for (const { agent, role } of activeAgentRoles) {
    const label =
      normalizeToken(agent) === "supervisor" && role && role.trim().length > 0
        ? `${agent} (${role})`
        : agent;
    if (!seen.has(label)) {
      seen.add(label);
      labels.push(label);
    }
  }
  return labels;
}

function computePillWidth(label: string, explicitWidth?: number): number {
  if (explicitWidth !== undefined) {
    return explicitWidth;
  }
  return Math.max(48, Math.ceil(label.length * 6.4) + 20);
}

function buildDiagramDescription(diagram: PatternDiagramSpec): string {
  const shortLabels = new Map<string, string>();
  for (const node of diagram.nodes) {
    shortLabels.set(
      node.id,
      node.sublabel && node.label === "Supervisor"
        ? `${node.label} (${node.sublabel})`
        : node.label,
    );
  }
  for (const cluster of diagram.clusters) {
    shortLabels.set(cluster.id, cluster.label);
  }

  const agentSummaries = diagram.nodes
    .filter((node) => node.kind === "agent")
    .map((node) =>
      node.sublabel ? `${node.label} (${node.sublabel})` : node.label,
    );

  const edgeSummaries = diagram.edges.map((edge) => {
    const from = shortLabels.get(edge.from) ?? edge.from;
    const to = shortLabels.get(edge.to) ?? edge.to;
    if (edge.bidirectional) {
      return edge.label
        ? `${from} and ${to} bidirectionally (${edge.label})`
        : `${from} and ${to} bidirectionally`;
    }
    return edge.label ? `${from} to ${to} (${edge.label})` : `${from} to ${to}`;
  });

  const parts: string[] = [];
  if (agentSummaries.length > 0) {
    parts.push(`Agents: ${agentSummaries.join(", ")}.`);
  }
  if (edgeSummaries.length > 0) {
    parts.push(`Flow: ${edgeSummaries.join("; ")}.`);
  }
  return parts.join(" ");
}

export interface ArchitectureDiagramProps {
  patternName: string;
  title?: string;
  activeAgents?: readonly string[];
  activeAgentRoles?: ReadonlyArray<ActiveAgentRole>;
}

export const ArchitectureDiagram = memo(function ArchitectureDiagram({
  patternName,
  title = "Pattern architecture diagram",
  activeAgents = [],
  activeAgentRoles,
}: ArchitectureDiagramProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const rawMarkerId = useId();
  const safeMarkerId = rawMarkerId.replace(/[^a-zA-Z0-9_-]/g, "");
  const arrowEndId = `diagram-arrow-end-${safeMarkerId}`;
  const arrowStartId = `diagram-arrow-start-${safeMarkerId}`;
  const titleId = `diagram-title-${safeMarkerId}`;
  const descId = `diagram-desc-${safeMarkerId}`;

  const [zoomState, setZoomState] = useState<{
    pattern: string;
    fitToWidth: boolean;
  }>({ pattern: patternName, fitToWidth: true });

  if (zoomState.pattern !== patternName) {
    setZoomState({ pattern: patternName, fitToWidth: true });
  }

  const fitToWidth =
    zoomState.pattern === patternName ? zoomState.fitToWidth : true;

  useEffect(() => {
    if (fitToWidth && scrollRef.current) {
      scrollRef.current.scrollLeft = 0;
    }
  }, [fitToWidth, patternName]);

  const diagram = getPatternDiagram(patternName);
  const diagramDescription = useMemo(
    () => (diagram ? buildDiagramDescription(diagram) : ""),
    [diagram],
  );
  const activeLabels = formatActiveLabels(activeAgents, activeAgentRoles);

  if (!diagram) {
    return (
      <figure aria-label={title} className="m-0 space-y-1.5">
        <figcaption className="sr-only">{title}</figcaption>
        <pre className="text-[11px] leading-relaxed bg-[var(--color-surface-tertiary)] rounded-xl p-3 overflow-x-auto font-mono text-[var(--color-text-secondary)]">
          <code>{`Architecture diagram unavailable for pattern: ${patternName}`}</code>
        </pre>
      </figure>
    );
  }

  const svgStyle = {
    "--diagram-max-w": `${Math.round(diagram.width * 1.15)}px`,
  } as CSSProperties;

  return (
    <figure aria-label={title} className="m-0 space-y-1.5">
      <figcaption className="sr-only">{title}</figcaption>
      <div className="sm:hidden flex items-center justify-between gap-2 text-[11px] text-[var(--color-text-tertiary)]">
        <span>
          {fitToWidth ? "Overview fit" : "Swipe horizontally for full detail"}
        </span>
        <button
          type="button"
          onClick={() => {
            const nextFit = !fitToWidth;
            setZoomState({ pattern: patternName, fitToWidth: nextFit });
            if (nextFit && scrollRef.current) {
              scrollRef.current.scrollLeft = 0;
            }
          }}
          className="min-h-[44px] rounded-md border border-[var(--color-border)] bg-white/85 px-2.5 py-1 text-[11px] font-medium text-[var(--color-text-secondary)] hover:bg-white motion-safe:active:scale-[0.97] transition-[background-color,border-color,color,scale] duration-150"
        >
          {fitToWidth ? "Readable zoom" : "Fit width"}
        </button>
      </div>
      <div className="rounded-xl bg-white/60 ring-1 ring-inset ring-slate-200/50 p-2">
        <div
          ref={scrollRef}
          tabIndex={fitToWidth ? undefined : 0}
          role={fitToWidth ? undefined : "region"}
          aria-label={
            fitToWidth
              ? undefined
              : `${diagram.pattern} architecture diagram scroll area`
          }
          className="architecture-diagram-frame overflow-x-auto custom-scrollbar px-2.5 py-2.5 focus-visible:outline-offset-[-2px]"
        >
          <div
            className={`flex sm:justify-center [&_svg]:h-auto sm:[&_svg]:max-h-[380px] ${
              fitToWidth
                ? "[&_svg]:w-full [&_svg]:max-w-[var(--diagram-max-w,none)] [&_svg]:mx-auto"
                : "[&_svg]:min-w-[540px] [&_svg]:max-w-none sm:[&_svg]:min-w-0 sm:[&_svg]:w-full sm:[&_svg]:max-w-[var(--diagram-max-w,none)] sm:[&_svg]:mx-auto"
            }`}
          >
            <svg
              role="img"
              aria-labelledby={`${titleId} ${descId}`}
              viewBox={`0 0 ${diagram.width} ${diagram.height}`}
              style={svgStyle}
              data-pattern={diagram.pattern}
            >
              <title id={titleId}>{title}</title>
              <desc id={descId}>{diagramDescription}</desc>
              <defs>
                <marker
                  id={arrowEndId}
                  viewBox="0 0 10 10"
                  refX="8.5"
                  refY="5"
                  markerWidth="6.5"
                  markerHeight="6.5"
                  orient="auto"
                >
                  <path d="M 1 1.5 L 8.5 5 L 1 8.5 z" fill="#64748b" />
                </marker>
                <marker
                  id={arrowStartId}
                  viewBox="0 0 10 10"
                  refX="1.5"
                  refY="5"
                  markerWidth="6.5"
                  markerHeight="6.5"
                  orient="auto"
                >
                  <path d="M 9 1.5 L 1.5 5 L 9 8.5 z" fill="#64748b" />
                </marker>
              </defs>

              {diagram.clusters.map((cluster) => (
                <g
                  key={cluster.id}
                  className="cluster"
                  data-id={cluster.id}
                >
                  <rect
                    x={cluster.x}
                    y={cluster.y}
                    width={cluster.width}
                    height={cluster.height}
                    rx="12"
                    fill="rgba(248, 250, 252, 0.78)"
                    stroke="#7c8ea3"
                    strokeWidth="1.25"
                    strokeDasharray="4 3"
                  />
                  <text
                    x={cluster.x + cluster.width / 2}
                    y={cluster.y + 18}
                    textAnchor="middle"
                    fontSize="11"
                    fill="#475569"
                    fontWeight="600"
                  >
                    {cluster.label}
                  </text>
                </g>
              ))}

              {diagram.edges.map((edge) => (
                <path
                  key={edge.id}
                  d={edge.path}
                  fill="none"
                  stroke="#64748b"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  markerEnd={`url(#${arrowEndId})`}
                  markerStart={
                    edge.bidirectional ? `url(#${arrowStartId})` : undefined
                  }
                />
              ))}

              {diagram.nodes.map((node) => {
                const isActive = isDiagramNodeActive(
                  node.id,
                  activeAgents,
                  activeAgentRoles,
                  node.kind,
                );
                const centerX = node.x + node.width / 2;
                const centerY = node.y + node.height / 2;
                const hasSublabel = Boolean(node.sublabel);

                return (
                  <g
                    key={node.id}
                    className={isActive ? "node diagram-node-active" : "node"}
                    data-id={node.id}
                  >
                    <rect
                      x={node.x}
                      y={node.y}
                      width={node.width}
                      height={node.height}
                      rx="10"
                      fill="#ffffff"
                      stroke="#7c8ea3"
                      strokeWidth="1.4"
                    />
                    <text
                      x={centerX}
                      y={hasSublabel ? node.y + 21 : centerY}
                      textAnchor="middle"
                      dominantBaseline="central"
                      fontSize="12"
                      fill="#0f172a"
                      fontWeight="600"
                    >
                      {node.label}
                    </text>
                    {node.sublabel && (
                      <text
                        x={centerX}
                        y={node.y + 37}
                        textAnchor="middle"
                        dominantBaseline="central"
                        fontSize="10.5"
                        fill="#475569"
                        fontWeight="400"
                      >
                        {node.sublabel}
                      </text>
                    )}
                  </g>
                );
              })}

              {diagram.edges.map((edge) => {
                if (
                  !edge.label ||
                  edge.labelX === undefined ||
                  edge.labelY === undefined
                ) {
                  return null;
                }
                const pillWidth = computePillWidth(edge.label, edge.labelWidth);
                const pillHeight = 20;
                return (
                  <g key={`${edge.id}-label`} className="edge-label">
                    <rect
                      x={edge.labelX - pillWidth / 2}
                      y={edge.labelY - pillHeight / 2}
                      width={pillWidth}
                      height={pillHeight}
                      rx="9"
                      fill="#ffffff"
                      stroke="rgba(148, 163, 184, 0.36)"
                      strokeWidth="1"
                    />
                    <text
                      x={edge.labelX}
                      y={edge.labelY}
                      textAnchor="middle"
                      dominantBaseline="central"
                      fontSize="10.5"
                      fill="#334155"
                      fontWeight="500"
                    >
                      {edge.label}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        </div>
        <div className="mt-1 flex h-5 items-center justify-end">
          {activeLabels.length > 0 && (
            <span className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-blue-50/95 border border-blue-200/80 px-2 py-0.5 text-[10px] font-medium leading-none text-blue-700 animate-fade-in">
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 rounded-full bg-blue-500 animate-pulse shrink-0"
              />
              <span className="truncate">
                Active now: {activeLabels.join(", ")}
              </span>
            </span>
          )}
        </div>
      </div>
    </figure>
  );
});
