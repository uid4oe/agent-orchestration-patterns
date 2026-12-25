import { describe, expect, it } from "vitest";
import {
  DEFAULT_AGENT_COLORS,
  getAgentColors,
  getAgentMonogram,
} from "../components/AgentAvatar.tsx";
import { isDiagramNodeActive } from "../components/ArchitectureDiagram.tsx";
import {
  findDemoTrace,
  loadDemoTracesForPattern,
} from "../data/demo-traces/index.ts";
import {
  DEFAULT_COMPARE_PAIR,
  formatPatternLabel,
  getPatternContent,
  ORDERED_PATTERNS,
  PATTERN_CONTENT,
  PATTERN_ORDER,
} from "../data/pattern-content.ts";
import {
  getPatternDiagram,
  PATTERN_DIAGRAMS,
} from "../data/pattern-diagrams.ts";
import { isValidStreamEvent } from "../services/stream-transport.ts";

describe("Pattern catalog & Demo traces integrity", () => {
  it("contains all 7 patterns in PATTERN_ORDER and PATTERN_CONTENT", () => {
    expect(PATTERN_ORDER).toHaveLength(7);
    for (const name of PATTERN_ORDER) {
      const content = PATTERN_CONTENT[name];
      expect(content).toBeDefined();
      expect(content?.suggestedPrompts).toHaveLength(3);
    }
  });

  it("has 3 traces per pattern matching all 3 suggestedPrompts verbatim", async () => {
    for (const name of PATTERN_ORDER) {
      const content = PATTERN_CONTENT[name];
      expect(content).toBeDefined();
      const traces = await loadDemoTracesForPattern(name);
      expect(traces).toHaveLength(3);

      const expectedPrompts = content?.suggestedPrompts.map((p) => p.prompt);
      const tracePrompts = traces.map((t) => t.prompt);
      expect(tracePrompts).toEqual(expectedPrompts);
    }
  });

  it("gives every runtime agent role/name a non-default color and distinct sibling monograms", async () => {
    for (const name of PATTERN_ORDER) {
      const traces = await loadDemoTracesForPattern(name);
      for (const trace of traces) {
        for (const item of trace.events) {
          if (item.event.type === "agent_start") {
            const colors = getAgentColors(item.event.role, item.event.agent);
            expect(colors).not.toEqual(DEFAULT_AGENT_COLORS);
          }
        }
      }
    }

    expect(getAgentMonogram("bull")).not.toBe(getAgentMonogram("bear"));
    expect(getAgentMonogram("search")).not.toBe(getAgentMonogram("summary"));
    expect(getAgentMonogram("sales")).not.toBe(getAgentMonogram("support"));
    expect(getAgentMonogram("mapper-1")).toBe("M1");
    expect(getAgentMonogram("mapper-2")).toBe("M2");
    expect(getAgentMonogram("mapper-3")).toBe("M3");
  });

  it("enforces strict streaming protocol invariants across all 21 recorded traces", async () => {
    for (const name of PATTERN_ORDER) {
      const traces = await loadDemoTracesForPattern(name);
      for (const trace of traces) {
        expect(trace.events.length).toBeGreaterThan(3);

        const activeCounts = new Map<string, number>();
        let sumInput = 0;
        let sumOutput = 0;
        let doneCount = 0;

        for (let idx = 0; idx < trace.events.length; idx += 1) {
          const entry = trace.events[idx];
          expect(entry).toBeDefined();
          if (!entry) continue;

          expect(entry.delayMs).toBeGreaterThanOrEqual(0);
          expect(entry.elapsedMs).toBeGreaterThanOrEqual(0);
          expect(isValidStreamEvent(entry.event)).toBe(true);

          const ev = entry.event;
          if (ev.type === "agent_start") {
            activeCounts.set(ev.agent, (activeCounts.get(ev.agent) ?? 0) + 1);
          } else if (ev.type === "chunk") {
            expect(activeCounts.get(ev.agent) ?? 0).toBeGreaterThan(0);
            expect(entry.delayMs).toBeGreaterThanOrEqual(70);
            expect(entry.delayMs).toBeLessThanOrEqual(140);
          } else if (ev.type === "handoff") {
            expect(entry.delayMs).toBeGreaterThanOrEqual(200);
            expect(entry.delayMs).toBeLessThanOrEqual(600);
          } else if (ev.type === "agent_end") {
            const current = activeCounts.get(ev.agent) ?? 0;
            expect(current).toBeGreaterThan(0);
            activeCounts.set(ev.agent, current - 1);
            expect(ev.durationMs).toBeGreaterThan(0);
            expect(ev.usage.inputTokens).toBeGreaterThan(0);
            expect(ev.usage.outputTokens).toBeGreaterThan(0);
            sumInput += ev.usage.inputTokens;
            sumOutput += ev.usage.outputTokens;
          } else if (ev.type === "done") {
            doneCount += 1;
            expect(idx).toBe(trace.events.length - 1);
            expect(ev.totalUsage).toEqual({
              inputTokens: sumInput,
              outputTokens: sumOutput,
            });
          }
        }

        expect(doneCount).toBe(1);
        for (const [, count] of activeCounts) {
          expect(count).toBe(0);
        }
      }
    }
  });

  it("verifies signature mechanics for each pattern", async () => {
    // Map-Reduce: genuine parallel overlap (>= 2 concurrent agent_starts before agent_end + interleaved chunks)
    const mrTraces = await loadDemoTracesForPattern("map-reduce");
    for (const trace of mrTraces) {
      let concurrentMappers = 0;
      let maxConcurrent = 0;
      let chunkSwitches = 0;
      let prevChunkAgent: string | null = null;

      for (const { event } of trace.events) {
        if (event.type === "agent_start" && event.role === "mapper") {
          concurrentMappers += 1;
          expect(event.meta?.parallelGroup).toBe("mappers");
          if (concurrentMappers > maxConcurrent) {
            maxConcurrent = concurrentMappers;
          }
        } else if (event.type === "agent_end" && event.agent.startsWith("mapper-")) {
          concurrentMappers -= 1;
        } else if (event.type === "chunk" && event.agent.startsWith("mapper-")) {
          if (prevChunkAgent && prevChunkAgent !== event.agent) {
            chunkSwitches += 1;
          }
          prevChunkAgent = event.agent;
        }
      }

      expect(maxConcurrent).toBeGreaterThanOrEqual(3);
      expect(chunkSwitches).toBeGreaterThan(2);
      expect(
        trace.events.some(
          ({ event }) =>
            event.type === "handoff" &&
            event.from === "mappers" &&
            event.to === "reducer",
        ),
      ).toBe(true);
    }

    // Supervisor: includes inadequate review + Retry 2/3 loop
    const supTraces = await loadDemoTracesForPattern("supervisor");
    for (const trace of supTraces) {
      expect(
        trace.events.some(
          ({ event }) =>
            event.type === "handoff" && event.reason.includes("Retry 2/3"),
        ),
      ).toBe(true);
    }

    // Reflection: includes JSON revise + pass early exit
    const refTraces = await loadDemoTracesForPattern("reflection");
    for (const trace of refTraces) {
      const criticText = trace.events
        .filter(({ event }) => event.type === "chunk" && event.agent === "critic")
        .map(({ event }) => (event.type === "chunk" ? event.content : ""))
        .join("");
      expect(criticText).toContain('"verdict": "revise"');
      expect(criticText).toContain('"verdict": "pass"');
    }

    // Swarm: multi-hop chain with zero leaked [HANDOFF:...] tags
    const swarmTraces = await loadDemoTracesForPattern("swarm");
    expect(
      swarmTraces.some(
        (t) => t.events.filter(({ event }) => event.type === "handoff").length >= 2,
      ),
    ).toBe(true);
    for (const trace of swarmTraces) {
      for (const { event } of trace.events) {
        if (event.type === "chunk") {
          expect(event.content).not.toMatch(/\[HANDOFF:/i);
        }
      }
    }

    // Pipeline: growing inputTokens across researcher -> writer -> editor
    const pipeTraces = await loadDemoTracesForPattern("pipeline");
    for (const trace of pipeTraces) {
      const inputs = trace.events
        .filter(({ event }) => event.type === "agent_end")
        .map(({ event }) =>
          event.type === "agent_end" ? event.usage.inputTokens : 0,
        );
      expect(inputs).toHaveLength(3);
      expect((inputs[1] ?? 0) > (inputs[0] ?? 0)).toBe(true);
      expect((inputs[2] ?? 0) > (inputs[1] ?? 0)).toBe(true);
    }

    // Debate: 2 rounds + judge = 5 agent_end events with growing context
    const debateTraces = await loadDemoTracesForPattern("debate");
    for (const trace of debateTraces) {
      const ends = trace.events.filter(({ event }) => event.type === "agent_end");
      expect(ends).toHaveLength(5);
    }
  });

  it("matches exact prompts first and falls back cleanly by keyword overlap", async () => {
    const exact = await findDemoTrace(
      "router",
      "My invoice shows the wrong amount",
    );
    expect(exact.isExactMatch).toBe(true);
    expect(exact.trace.id).toBe("router-billing-invoice");

    const custom = await findDemoTrace(
      "router",
      "App crashes when uploading a giant file",
    );
    expect(custom.isExactMatch).toBe(false);
    expect(custom.trace.id).toBe("router-technical-upload");
  });

  it("exposes prototype-safe getPatternContent, canonical formatPatternLabel, DEFAULT_COMPARE_PAIR, and ORDERED_PATTERNS", () => {
    expect(ORDERED_PATTERNS.map((p) => p.name)).toEqual([...PATTERN_ORDER]);
    expect(DEFAULT_COMPARE_PAIR).toEqual(["pipeline", "supervisor"]);
    expect(getPatternContent("map-reduce")?.name).toBe("map-reduce");
    expect(getPatternContent("__proto__")).toBeUndefined();
    expect(getPatternContent("constructor")).toBeUndefined();
    expect(getPatternContent("toString")).toBeUndefined();
    expect(getPatternContent(null)).toBeUndefined();

    expect(getPatternDiagram("__proto__")).toBeUndefined();
    expect(getPatternDiagram("constructor")).toBeUndefined();
    expect(getPatternDiagram("toString")).toBeUndefined();

    expect(formatPatternLabel("router")).toBe("Router");
    expect(formatPatternLabel("map-reduce")).toBe("Map-Reduce");
    expect(formatPatternLabel("supervisor")).toBe("Supervisor");
  });

  it("validates structural integrity of all 7 declarative SVG architecture diagrams in PATTERN_DIAGRAMS", () => {
    const MIN_MARGIN = 16;

    for (const pattern of ORDERED_PATTERNS) {
      const diagram = PATTERN_DIAGRAMS[pattern.name];
      expect(diagram).toBeDefined();
      if (!diagram) continue;

      expect(diagram.pattern).toBe(pattern.name);
      expect(Number.isFinite(diagram.width) && diagram.width > 0).toBe(true);
      expect(Number.isFinite(diagram.height) && diagram.height > 0).toBe(true);
      expect(diagram.nodes.length).toBeGreaterThan(0);
      expect(diagram.edges.length).toBeGreaterThan(0);

      const validEndpoints = new Set<string>();
      for (const cluster of diagram.clusters) {
        expect(validEndpoints.has(cluster.id)).toBe(false);
        validEndpoints.add(cluster.id);
        expect(cluster.x).toBeGreaterThanOrEqual(MIN_MARGIN);
        expect(cluster.y).toBeGreaterThanOrEqual(MIN_MARGIN);
        expect(cluster.x + cluster.width).toBeLessThanOrEqual(
          diagram.width - MIN_MARGIN,
        );
        expect(cluster.y + cluster.height).toBeLessThanOrEqual(
          diagram.height - MIN_MARGIN,
        );
      }

      for (const node of diagram.nodes) {
        expect(validEndpoints.has(node.id)).toBe(false);
        validEndpoints.add(node.id);
        expect(node.x).toBeGreaterThanOrEqual(MIN_MARGIN);
        expect(node.y).toBeGreaterThanOrEqual(MIN_MARGIN);
        expect(node.x + node.width).toBeLessThanOrEqual(
          diagram.width - MIN_MARGIN,
        );
        expect(node.y + node.height).toBeLessThanOrEqual(
          diagram.height - MIN_MARGIN,
        );
        if (node.kind === "terminal") {
          expect(
            isDiagramNodeActive(node.id, [node.id], undefined, node.kind),
          ).toBe(false);
        }
      }

      for (const edge of diagram.edges) {
        expect(validEndpoints.has(edge.from)).toBe(true);
        expect(validEndpoints.has(edge.to)).toBe(true);
        expect(edge.path.trim().length).toBeGreaterThan(0);
      }

      for (const agent of pattern.agents) {
        const matchesNode = diagram.nodes.some(
          (node) =>
            node.kind === "agent" &&
            isDiagramNodeActive(node.id, [agent.name], undefined, node.kind),
        );
        expect(matchesNode).toBe(true);
      }
    }

    const supervisorDiagram = getPatternDiagram("supervisor");
    expect(
      supervisorDiagram?.clusters.some((cluster) => cluster.id === "Workers"),
    ).toBe(true);
    const supervisorNodeIds = new Set(
      supervisorDiagram?.nodes.map((node) => node.id),
    );
    for (const nodeId of [
      "supervisor",
      "search",
      "analysis",
      "summary",
      "reviewer",
    ]) {
      expect(supervisorNodeIds.has(nodeId)).toBe(true);
    }

    const swarmDiagram = getPatternDiagram("swarm");
    expect(
      swarmDiagram?.clusters.some((cluster) => cluster.id === "Specialists"),
    ).toBe(true);
    expect(
      swarmDiagram?.edges.filter((edge) => edge.bidirectional === true),
    ).toHaveLength(3);
  });
});
