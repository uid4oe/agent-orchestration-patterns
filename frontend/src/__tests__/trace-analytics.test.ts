import { afterEach, describe, expect, it, vi } from "vitest";
import { loadDemoTracesForPattern } from "../data/demo-traces/index.ts";
import { PATTERN_ORDER } from "../data/pattern-content.ts";
import type { RecordedStreamEvent } from "../types.ts";
import { formatDurationCompact } from "../utils/format.ts";
import {
  analyzeDemoTrace,
  analyzeRecordedEvents,
  compareTraceTelemetry,
  CURATED_COMPARISON_PRESETS,
  extractFinalOutput,
  formatStepDisambiguator,
} from "../utils/trace-analytics.ts";
import {
  buildExportFilename,
  buildTraceExportPayload,
  buildTraceJsonExport,
  buildTraceMarkdownExport,
} from "../utils/trace-export.ts";

describe("trace-analytics", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("computes deterministic telemetry across all 21 recorded demo traces", async () => {
    for (const pattern of PATTERN_ORDER) {
      const traces = await loadDemoTracesForPattern(pattern);
      for (const trace of traces) {
        const first = analyzeDemoTrace(trace);
        const second = analyzeDemoTrace(trace);
        expect(first).toEqual(second);

        expect(first.pattern).toBe(pattern);
        expect(first.llmCalls).toBeGreaterThanOrEqual(2);
        expect(first.wallClockMs).toBeGreaterThan(0);
        expect(first.totalTokens).toBe(first.inputTokens + first.outputTokens);
        expect(first.totalTokens).toBeGreaterThan(0);
        expect(first.errorCount).toBe(0);
        expect(first.finalOutput.trim().length).toBeGreaterThan(0);
        expect(first.finalOutputAgent).not.toBeNull();
      }
    }
  });

  it("identifies genuine parallelism speedup in Map-Reduce vs 1.0x in serial patterns", async () => {
    const [mrTrace] = await loadDemoTracesForPattern("map-reduce");
    const [pipeTrace] = await loadDemoTracesForPattern("pipeline");
    expect(mrTrace).toBeDefined();
    expect(pipeTrace).toBeDefined();
    if (!mrTrace || !pipeTrace) return;

    const mr = analyzeDemoTrace(mrTrace);
    const pipe = analyzeDemoTrace(pipeTrace);

    expect(mr.hasParallelism).toBe(true);
    expect(mr.parallelismFactor).toBeGreaterThan(1.3);
    expect(mr.timeSavedMs).toBeGreaterThan(0);
    expect(mr.cumulativeAgentMs).toBeGreaterThan(mr.wallClockMs);

    expect(pipe.hasParallelism).toBe(false);
    expect(pipe.parallelismFactor).toBe(1);
    expect(pipe.timeSavedMs).toBe(0);
  });

  it("extracts final output from the last worker for Supervisor and last generator for Reflection", async () => {
    const [supTrace] = await loadDemoTracesForPattern("supervisor");
    const [refTrace] = await loadDemoTracesForPattern("reflection");
    expect(supTrace).toBeDefined();
    expect(refTrace).toBeDefined();
    if (!supTrace || !refTrace) return;

    const sup = analyzeDemoTrace(supTrace);
    const ref = analyzeDemoTrace(refTrace);

    // Supervisor ends with supervisor reviewer, so finalOutputAgent must be a worker
    expect(sup.steps[sup.steps.length - 1]?.agent).toBe("supervisor");
    expect(sup.finalOutputAgent).not.toBe("supervisor");
    expect(sup.retryCount).toBeGreaterThanOrEqual(1);

    // Reflection ends with critic pass, so finalOutputAgent must be generator
    expect(ref.steps[ref.steps.length - 1]?.agent).toBe("critic");
    expect(ref.finalOutputAgent).toBe("generator");
    expect(ref.critiqueLoopCount).toBeGreaterThanOrEqual(1);
  });

  it("handles empty streams, errored steps without agent_end, and fallback extraction", () => {
    const empty = analyzeRecordedEvents([]);
    expect(empty.llmCalls).toBe(0);
    expect(empty.wallClockMs).toBe(0);
    expect(empty.finalOutput).toBe("");
    expect(empty.finalOutputAgent).toBeNull();

    const erroredEvents: RecordedStreamEvent[] = [
      {
        index: 0,
        elapsedMs: 10,
        event: { type: "agent_start", agent: "researcher", role: "research expert" },
      },
      {
        index: 1,
        elapsedMs: 150,
        event: { type: "chunk", agent: "researcher", content: "Partial research" },
      },
      {
        index: 2,
        elapsedMs: 410,
        event: { type: "error", agent: "researcher", message: "Rate limit exceeded" },
      },
      {
        index: 3,
        elapsedMs: 420,
        event: { type: "done", totalUsage: { inputTokens: 80, outputTokens: 20 } },
      },
    ];

    const summary = analyzeRecordedEvents(erroredEvents, { pattern: "pipeline" });
    expect(summary.errorCount).toBe(1);
    expect(summary.steps[0]?.status).toBe("error");
    expect(summary.steps[0]?.durationMs).toBe(400);
    expect(summary.steps[0]?.errorMessage).toBe("Rate limit exceeded");
    expect(summary.inputTokens).toBe(80);
    expect(summary.outputTokens).toBe(20);
    expect(extractFinalOutput("pipeline", summary.steps).agent).toBe("researcher");
  });

  it("compares every curated preset pair with shared scale and human-readable insights", async () => {
    expect(CURATED_COMPARISON_PRESETS.length).toBeGreaterThanOrEqual(4);

    for (const preset of CURATED_COMPARISON_PRESETS) {
      const [leftTrace] = await loadDemoTracesForPattern(preset.leftPattern);
      const [rightTrace] = await loadDemoTracesForPattern(preset.rightPattern);
      expect(leftTrace).toBeDefined();
      expect(rightTrace).toBeDefined();
      if (!leftTrace || !rightTrace) continue;

      const left = analyzeDemoTrace(leftTrace);
      const right = analyzeDemoTrace(rightTrace);
      const result = compareTraceTelemetry(left, right);

      expect(result.maxWallClockMs).toBe(
        Math.max(left.wallClockMs, right.wallClockMs),
      );
      expect(result.maxTotalTokens).toBe(
        Math.max(left.totalTokens, right.totalTokens),
      );
      expect(result.llmCallsDelta).toBe(left.llmCalls - right.llmCalls);
      expect(result.wallClockDeltaMs).toBe(left.wallClockMs - right.wallClockMs);
      expect(result.insights.length).toBeGreaterThanOrEqual(2);
    }
  });

  it("avoids misleading 1.0x token ratio when the leaner trace recorded zero tokens", () => {
    const emptyTrace = analyzeRecordedEvents([], { pattern: "router" });
    const populatedTrace = analyzeRecordedEvents(
      [
        {
          index: 0,
          elapsedMs: 0,
          event: { type: "agent_start", agent: "researcher", role: "research expert" },
        },
        {
          index: 1,
          elapsedMs: 500,
          event: {
            type: "agent_end",
            agent: "researcher",
            durationMs: 500,
            usage: { inputTokens: 400, outputTokens: 200 },
          },
        },
        {
          index: 2,
          elapsedMs: 510,
          event: { type: "done", totalUsage: { inputTokens: 400, outputTokens: 200 } },
        },
      ],
      { pattern: "pipeline" },
    );

    const comparison = compareTraceTelemetry(emptyTrace, populatedTrace);
    const tokenInsight = comparison.insights.find((line) =>
      line.includes("600"),
    );
    expect(tokenInsight).toBeDefined();
    expect(tokenInsight).not.toContain("1.0×");
    expect(tokenInsight).toContain("vs 0 recorded");
  });

  it("formats parallel speedup insight with an em-dash and zero adjacent parentheticals", async () => {
    const [mrTrace] = await loadDemoTracesForPattern("map-reduce");
    const [pipeTrace] = await loadDemoTracesForPattern("pipeline");
    expect(mrTrace).toBeDefined();
    expect(pipeTrace).toBeDefined();
    if (!mrTrace || !pipeTrace) return;

    const comparison = compareTraceTelemetry(
      analyzeDemoTrace(mrTrace),
      analyzeDemoTrace(pipeTrace),
    );
    const latencyInsight = comparison.insights[0] ?? "";
    expect(latencyInsight).toContain("—");
    expect(latencyInsight).toContain("parallel fan-out saves");
    expect(latencyInsight).not.toContain(") (");
  });

  it("formats compact step disambiguators for rounds, iterations, retries, and supervisor roles", () => {
    expect(formatStepDisambiguator("bull", "debater", { round: 2 })).toBe("R2");
    expect(formatStepDisambiguator("critic", "content critic", { iteration: 2 })).toBe(
      "Iter 2",
    );
    expect(formatStepDisambiguator("analysis", "analyst", { attempt: 1 })).toBeNull();
    expect(formatStepDisambiguator("analysis", "analyst", { attempt: 2 })).toBe(
      "Try 2",
    );
    expect(formatStepDisambiguator("supervisor", "planner")).toBe("planner");
    expect(formatStepDisambiguator("supervisor", "reviewer")).toBe("reviewer");
    expect(formatStepDisambiguator("worker", "planner")).toBeNull();
  });

  it("formats compact durations safely for non-finite, negative, and 999.6ms boundary values", () => {
    expect(formatDurationCompact(0)).toBe("0ms");
    expect(formatDurationCompact(-42)).toBe("0ms");
    expect(formatDurationCompact(Number.NaN)).toBe("0ms");
    expect(formatDurationCompact(Number.POSITIVE_INFINITY)).toBe("0ms");
    expect(formatDurationCompact(Number.NEGATIVE_INFINITY)).toBe("0ms");
    expect(formatDurationCompact(999.4)).toBe("999ms");
    expect(formatDurationCompact(999.5)).toBe("1.0s");
    expect(formatDurationCompact(999.6)).toBe("1.0s");
    expect(formatDurationCompact(1000)).toBe("1.0s");
    expect(formatDurationCompact(1540)).toBe("1.5s");
  });

  it("marks sibling parallel mappers as errored rather than done when one mapper fails before done", () => {
    const events: RecordedStreamEvent[] = [
      {
        index: 0,
        elapsedMs: 100,
        event: {
          type: "agent_start",
          agent: "mapper-1",
          role: "mapper",
          meta: { parallelGroup: "mappers" },
        },
      },
      {
        index: 1,
        elapsedMs: 112,
        event: {
          type: "agent_start",
          agent: "mapper-2",
          role: "mapper",
          meta: { parallelGroup: "mappers" },
        },
      },
      {
        index: 2,
        elapsedMs: 124,
        event: {
          type: "agent_start",
          agent: "mapper-3",
          role: "mapper",
          meta: { parallelGroup: "mappers" },
        },
      },
      {
        index: 3,
        elapsedMs: 420,
        event: {
          type: "error",
          agent: "mapper-2",
          message: "Provider 503",
        },
      },
      {
        index: 4,
        elapsedMs: 450,
        event: {
          type: "done",
          totalUsage: { inputTokens: 120, outputTokens: 20 },
        },
      },
    ];

    const summary = analyzeRecordedEvents(events, { pattern: "map-reduce" });
    expect(summary.errorCount).toBe(1);
    expect(summary.steps.map((s) => s.status)).toEqual([
      "error",
      "error",
      "error",
    ]);
    expect(summary.steps[0]?.errorMessage).toBe(
      "Aborted after sibling agent error",
    );
    expect(summary.steps[0]?.durationMs).toBe(320);
    expect(summary.steps[1]?.errorMessage).toBe("Provider 503");
    expect(summary.steps[1]?.durationMs).toBe(308);
    expect(summary.steps[2]?.errorMessage).toBe(
      "Aborted after sibling agent error",
    );
    expect(summary.steps[2]?.durationMs).toBe(296);
  });

  it("avoids awkward 0% faster and 1.0x token ratio insights for near-identical traces", () => {
    const makeSummary = (
      pattern: string,
      durationMs: number,
      inputTokens: number,
      outputTokens: number,
    ) =>
      analyzeRecordedEvents(
        [
          {
            index: 0,
            elapsedMs: 0,
            event: { type: "agent_start", agent: "worker", role: "worker" },
          },
          {
            index: 1,
            elapsedMs: durationMs,
            event: {
              type: "agent_end",
              agent: "worker",
              durationMs,
              usage: { inputTokens, outputTokens },
            },
          },
          {
            index: 2,
            elapsedMs: durationMs,
            event: {
              type: "done",
              totalUsage: { inputTokens, outputTokens },
            },
          },
        ],
        { pattern },
      );

    // < 2% latency diff (5000ms vs 5080ms) and < 1.05x token ratio (1000 vs 1040)
    const nearComparison = compareTraceTelemetry(
      makeSummary("pipeline", 5000, 600, 400),
      makeSummary("reflection", 5080, 620, 420),
    );
    expect(nearComparison.insights[0]).toBe(
      "Pipeline and Reflection have nearly identical wall-clock latency (5.0s vs 5.1s).",
    );
    expect(nearComparison.insights[1]).toBe(
      "Pipeline and Reflection use nearly identical tokens (1,000 vs 1,040).",
    );
    expect(nearComparison.insights.join(" ")).not.toContain("0% faster");
    expect(nearComparison.insights.join(" ")).not.toContain("1.0\u00D7");

    // Equal formatted durations (1000ms vs 1040ms both format to 1.0s) also avoid "% faster"
    const equalDisplayDur = compareTraceTelemetry(
      makeSummary("router", 1000, 500, 500),
      makeSummary("swarm", 1040, 530, 530),
    );
    expect(equalDisplayDur.insights[0]).toBe(
      "Router and Swarm have nearly identical wall-clock latency (1.0s vs 1.0s).",
    );
    expect(equalDisplayDur.insights[1]).toContain("1.1\u00D7 the tokens");
  });
});

describe("trace-export", () => {
  it("builds valid JSON and Markdown trace exports preserving final output and handoffs", async () => {
    const [supTrace] = await loadDemoTracesForPattern("supervisor");
    expect(supTrace).toBeDefined();
    if (!supTrace) return;

    const recorded: RecordedStreamEvent[] = supTrace.events.map((e, index) => ({
      index,
      elapsedMs: e.elapsedMs,
      event: e.event,
    }));
    const summary = analyzeDemoTrace(supTrace);

    const payload = buildTraceExportPayload(summary, recorded, {
      mode: "demo",
      exportedAt: "2026-12-23T22:00:00.000Z",
    });
    expect(payload.schema).toBe("agent-orchestration-trace.v1");
    expect(payload.summary.llmCalls).toBe(summary.llmCalls);
    expect(payload.summary.finalOutputAgent).toBe(summary.finalOutputAgent);
    expect(payload.steps).toHaveLength(summary.steps.length);
    expect(payload.events).toHaveLength(recorded.length);

    const json = buildTraceJsonExport(summary, recorded, {
      mode: "demo",
      exportedAt: "2026-12-23T22:00:00.000Z",
    });
    expect(JSON.parse(json)).toEqual(payload);

    const md = buildTraceMarkdownExport(summary, {
      mode: "demo",
      exportedAt: "2026-12-23T22:00:00.000Z",
    });
    expect(md).toContain("# SUPERVISOR Orchestration Trace");
    expect(md).toContain("## Telemetry Summary");
    expect(md).toContain("## Execution Steps");
    expect(md).toContain("## Handoffs");
    expect(md).toContain(`## Final Output (${summary.finalOutputAgent})`);

    expect(buildExportFilename("map-reduce", "json")).toBe(
      "map-reduce-trace.json",
    );
    expect(buildExportFilename("Supervisor!", "md")).toBe(
      "supervisor-trace.md",
    );
  });

  it("marks all currently running steps as errored when a system-level error occurs", () => {
    const events: RecordedStreamEvent[] = [
      {
        index: 0,
        elapsedMs: 0,
        event: {
          type: "agent_start",
          agent: "mapper-1",
          role: "mapper",
          meta: { parallelGroup: "mappers" },
        },
      },
      {
        index: 1,
        elapsedMs: 10,
        event: {
          type: "agent_start",
          agent: "mapper-2",
          role: "mapper",
          meta: { parallelGroup: "mappers" },
        },
      },
      {
        index: 2,
        elapsedMs: 250,
        event: {
          type: "error",
          agent: "system",
          message: "Upstream gateway timeout",
        },
      },
    ];

    const summary = analyzeRecordedEvents(events, { pattern: "map-reduce" });
    expect(summary.errorCount).toBe(1);
    expect(summary.steps).toHaveLength(2);
    expect(summary.steps[0]?.status).toBe("error");
    expect(summary.steps[0]?.errorMessage).toBe("Upstream gateway timeout");
    expect(summary.steps[1]?.status).toBe("error");
    expect(summary.steps[1]?.errorMessage).toBe("Upstream gateway timeout");
  });

  it("disambiguates same-pattern (A) vs (B) labels across comparison result and insights", async () => {
    const traces = await loadDemoTracesForPattern("pipeline");
    expect(traces.length).toBeGreaterThanOrEqual(2);
    const first = traces[0];
    const second = traces[1];
    if (!first || !second) return;

    const result = compareTraceTelemetry(
      analyzeDemoTrace(first),
      analyzeDemoTrace(second),
    );
    expect(result.leftDisplayName).toBe("Pipeline (A)");
    expect(result.rightDisplayName).toBe("Pipeline (B)");
    expect(result.insights.some((i) => i.includes("Pipeline (A)"))).toBe(true);
    expect(result.insights.some((i) => i.includes("Pipeline (B)"))).toBe(true);
    expect(
      result.insights.every(
        (i) => !/Pipeline finishes \d+% faster than Pipeline\b(?! \()/.test(i),
      ),
    ).toBe(true);
  });

  it("sanitizes adversarial markdown cells, multiline inline fields, and empty steps cleanly", () => {
    const adversarialEvents: RecordedStreamEvent[] = [
      {
        index: 0,
        elapsedMs: 0,
        event: {
          type: "agent_start",
          agent: "agent\\| `one`\nnext",
          role: "role|with`ticks`\\slash\r\nline2",
        },
      },
      {
        index: 1,
        elapsedMs: 50,
        event: {
          type: "chunk",
          agent: "agent\\| `one`\nnext",
          content: "Final text",
        },
      },
      {
        index: 2,
        elapsedMs: 120,
        event: {
          type: "agent_end",
          agent: "agent\\| `one`\nnext",
          durationMs: 120,
          usage: { inputTokens: 1234, outputTokens: 5678 },
        },
      },
      {
        index: 3,
        elapsedMs: 140,
        event: {
          type: "handoff",
          from: "a\n# BadFrom",
          to: "b`tick`",
          reason: "Line 1\n## Injected Handoff\nLine 2",
        },
      },
    ];

    const summary = analyzeRecordedEvents(adversarialEvents, {
      pattern: "router",
      label: "Scenario\n## Injected Label",
      prompt: "First line\n# Injected Prompt Heading\nThird line",
    });

    const md = buildTraceMarkdownExport(summary, {
      mode: "live",
      exportedAt: "2026-12-23T22:00:00.000Z",
    });

    // No injected markdown headings on their own lines
    expect(md).not.toMatch(/^# Injected Prompt Heading$/m);
    expect(md).not.toMatch(/^## Injected Label$/m);
    expect(md).not.toMatch(/^## Injected Handoff$/m);
    // Table cell escapes backslashes, pipes, backticks, and newlines
    expect(md).toContain("agent\\\\\\| \\`one\\` next");
    expect(md).toContain("role\\|with\\`ticks\\`\\\\slash line2");
    // Unified locale number formatting in step table
    expect(md).toContain(
      `${(1234).toLocaleString()}/${(5678).toLocaleString()}`,
    );

    // Empty steps renders explicit placeholder instead of empty table
    const emptySummary = analyzeRecordedEvents([], { pattern: "router" });
    const emptyMd = buildTraceMarkdownExport(emptySummary, {
      mode: "demo",
      exportedAt: "2026-12-23T22:00:00.000Z",
    });
    expect(emptyMd).toContain("_No execution steps recorded._");
    expect(emptyMd).not.toContain("| # | Agent | Role |");
  });

  it("includes error diagnostics and optional partial/scrub context in Markdown and JSON exports", () => {
    const events: RecordedStreamEvent[] = [
      {
        index: 0,
        elapsedMs: 10,
        event: { type: "agent_start", agent: "researcher", role: "research" },
      },
      {
        index: 1,
        elapsedMs: 310,
        event: {
          type: "error",
          agent: "researcher",
          message: "Provider 429 | retry `soon`",
        },
      },
    ];

    const summary = analyzeRecordedEvents(events, { pattern: "pipeline" });

    const md = buildTraceMarkdownExport(summary, {
      mode: "live",
      exportedAt: "2026-12-25T12:00:00.000Z",
      isPartial: true,
      scrubNote: "Scrubbed to step 1 of 3",
    });
    expect(md).toContain("- **Scope:** Scrubbed to step 1 of 3");
    expect(md).toContain("| Errors | 1 |");
    expect(md).toContain(
      "| error: Provider 429 \\| retry \\`soon\\` |",
    );

    const payload = buildTraceExportPayload(summary, events, {
      mode: "live",
      exportedAt: "2026-12-25T12:00:00.000Z",
      isPartial: true,
      scrubNote: "Scrubbed to step 1 of 3",
    });
    expect(payload.isPartial).toBe(true);
    expect(payload.scrubNote).toBe("Scrubbed to step 1 of 3");

    // Default scope note when isPartial is true without custom scrubNote
    const defaultPartialMd = buildTraceMarkdownExport(summary, {
      mode: "demo",
      exportedAt: "2026-12-25T12:00:00.000Z",
      isPartial: true,
    });
    expect(defaultPartialMd).toContain("- **Scope:** Partial trace snapshot");
  });
});
