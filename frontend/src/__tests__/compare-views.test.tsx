import { useState } from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ComparePatternsView } from "../components/ComparePatternsView.tsx";
import { resolveMatrixRowTone } from "../components/PatternComparisonMatrix.tsx";
import { TraceComparisonLab } from "../components/TraceComparisonLab.tsx";
import * as demoTracesModule from "../data/demo-traces/index.ts";
import { MAP_REDUCE_DEMO_TRACES } from "../data/demo-traces/map-reduce.ts";
import type { DemoTrace } from "../data/demo-traces/types.ts";

function makeTrace(overrides: {
  id: string;
  pattern: string;
  label: string;
  prompt: string;
  durationMs?: number;
  inputTokens?: number;
  outputTokens?: number;
}): DemoTrace {
  const durationMs = overrides.durationMs ?? 1200;
  const inputTokens = overrides.inputTokens ?? 4798;
  const outputTokens = overrides.outputTokens ?? 800;
  return {
    id: overrides.id,
    pattern: overrides.pattern,
    label: overrides.label,
    prompt: overrides.prompt,
    keywords: [overrides.pattern],
    events: [
      {
        delayMs: 0,
        elapsedMs: 0,
        event: { type: "agent_start", agent: "worker", role: "specialist" },
      },
      {
        delayMs: 50,
        elapsedMs: 50,
        event: { type: "chunk", agent: "worker", content: "Sample output" },
      },
      {
        delayMs: 50,
        elapsedMs: durationMs,
        event: {
          type: "agent_end",
          agent: "worker",
          durationMs,
          usage: { inputTokens, outputTokens },
        },
      },
      {
        delayMs: 0,
        elapsedMs: durationMs,
        event: {
          type: "done",
          totalUsage: { inputTokens, outputTokens },
        },
      },
    ],
  };
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const PIPELINE_TRACES: readonly DemoTrace[] = [
  makeTrace({
    id: "pipeline-wasm",
    pattern: "pipeline",
    label: "Standard blog post",
    prompt: "Write a detailed blog post about WebAssembly on the web",
    durationMs: 1400,
    inputTokens: 4798,
    outputTokens: 800,
  }),
  makeTrace({
    id: "pipeline-edge",
    pattern: "pipeline",
    label: "Comparison piece",
    prompt: "Write a technical article comparing edge and cloud computing",
    durationMs: 1850,
    inputTokens: 5210,
    outputTokens: 940,
  }),
];

const SUPERVISOR_TRACES: readonly DemoTrace[] = [
  makeTrace({
    id: "supervisor-quantum",
    pattern: "supervisor",
    label: "Broad research",
    prompt: "Research the current state of quantum computing applications",
    durationMs: 2600,
    inputTokens: 6100,
    outputTokens: 1350,
  }),
  makeTrace({
    id: "supervisor-llm",
    pattern: "supervisor",
    label: "Analytical task",
    prompt: "Analyze the impact of large language models on engineering teams",
    durationMs: 2100,
    inputTokens: 5800,
    outputTokens: 1200,
  }),
];

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("TraceComparisonLab state, edge cases, and accessibility", () => {
  it("preserves Scenario A selection without snapping back while Pattern B is still loading and resolves the pair once loaded", async () => {
    const supervisorDeferred = createDeferred<readonly DemoTrace[]>();
    vi.spyOn(demoTracesModule, "loadDemoTracesForPattern").mockImplementation(
      (pattern) => {
        if (pattern === "pipeline") return Promise.resolve(PIPELINE_TRACES);
        if (pattern === "supervisor") return supervisorDeferred.promise;
        return Promise.resolve([]);
      },
    );

    const onChangeCompareTraces = vi.fn();

    function ControlledHarness() {
      const [compareTraces, setCompareTraces] = useState<
        readonly [string | null, string | null] | null
      >(null);
      return (
        <TraceComparisonLab
          leftPattern="pipeline"
          rightPattern="supervisor"
          compareTraces={compareTraces}
          onChangePair={vi.fn()}
          onChangeCompareTraces={(next) => {
            onChangeCompareTraces(next);
            setCompareTraces(next);
          }}
          onExplorePattern={vi.fn()}
        />
      );
    }

    render(<ControlledHarness />);

    const scenarioA = screen.getByLabelText("Scenario A") as HTMLSelectElement;
    const scenarioB = screen.getByLabelText("Scenario B") as HTMLSelectElement;

    await waitFor(() => {
      expect(scenarioA.disabled).toBe(false);
    });

    // Pattern B is still loading -> shows placeholder option instead of blank select
    expect(scenarioB.disabled).toBe(true);
    expect(
      Array.from(scenarioB.options).map((option) => option.textContent),
    ).toEqual(["Loading scenarios…"]);

    // Selecting Scenario A while Pattern B is loading must not snap back
    fireEvent.change(scenarioA, { target: { value: "pipeline-edge" } });
    expect(scenarioA.value).toBe("pipeline-edge");
    expect(onChangeCompareTraces).toHaveBeenCalledWith(["pipeline-edge", null]);

    // Once Pattern B loads, the [leftId, null] tuple resolves to [leftId, rightDefaultId]
    await act(async () => {
      supervisorDeferred.resolve(SUPERVISOR_TRACES);
    });

    await waitFor(() => {
      expect(onChangeCompareTraces).toHaveBeenLastCalledWith([
        "pipeline-edge",
        "supervisor-quantum",
      ]);
    });
    expect(scenarioA.value).toBe("pipeline-edge");
    expect(scenarioB.value).toBe("supervisor-quantum");
  });

  it("does not snap back when parent keeps compareTraces=null while opposite side is loading", async () => {
    const supervisorDeferred = createDeferred<readonly DemoTrace[]>();
    vi.spyOn(demoTracesModule, "loadDemoTracesForPattern").mockImplementation(
      (pattern) => {
        if (pattern === "pipeline") return Promise.resolve(PIPELINE_TRACES);
        if (pattern === "supervisor") return supervisorDeferred.promise;
        return Promise.resolve([]);
      },
    );

    const onChangeCompareTraces = vi.fn();
    render(
      <TraceComparisonLab
        leftPattern="pipeline"
        rightPattern="supervisor"
        compareTraces={null}
        onChangePair={vi.fn()}
        onChangeCompareTraces={onChangeCompareTraces}
        onExplorePattern={vi.fn()}
      />,
    );

    const scenarioA = screen.getByLabelText("Scenario A") as HTMLSelectElement;
    await waitFor(() => {
      expect(scenarioA.disabled).toBe(false);
    });

    fireEvent.change(scenarioA, { target: { value: "pipeline-edge" } });
    expect(scenarioA.value).toBe("pipeline-edge");
    expect(onChangeCompareTraces).toHaveBeenCalledWith(["pipeline-edge", null]);
  });

  it("reconciles invalid URL compareTraces once loaded (partial valid -> valid pair, all invalid -> null)", async () => {
    vi.spyOn(demoTracesModule, "loadDemoTracesForPattern").mockImplementation(
      (pattern) => {
        if (pattern === "pipeline") return Promise.resolve(PIPELINE_TRACES);
        if (pattern === "supervisor") return Promise.resolve(SUPERVISOR_TRACES);
        return Promise.resolve([]);
      },
    );

    const partialSpy = vi.fn();
    const { unmount } = render(
      <TraceComparisonLab
        leftPattern="pipeline"
        rightPattern="supervisor"
        compareTraces={["nonexistent-left", "supervisor-llm"]}
        onChangePair={vi.fn()}
        onChangeCompareTraces={partialSpy}
        onExplorePattern={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(partialSpy).toHaveBeenCalledWith([
        "pipeline-wasm",
        "supervisor-llm",
      ]);
    });
    unmount();

    const bothInvalidSpy = vi.fn();
    render(
      <TraceComparisonLab
        leftPattern="pipeline"
        rightPattern="supervisor"
        compareTraces={["bogus-left", "bogus-right"]}
        onChangePair={vi.fn()}
        onChangeCompareTraces={bothInvalidSpy}
        onExplorePattern={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(bothInvalidSpy).toHaveBeenCalledWith(null);
    });
    cleanup();

    // Invalid Left reconciles even when Right fails to load, preserving Right's slot
    vi.spyOn(demoTracesModule, "loadDemoTracesForPattern").mockImplementation(
      (pattern) => {
        if (pattern === "pipeline") return Promise.resolve(PIPELINE_TRACES);
        return Promise.reject(new Error("Supervisor offline"));
      },
    );
    const erroredRightSpy = vi.fn();
    render(
      <TraceComparisonLab
        leftPattern="pipeline"
        rightPattern="supervisor"
        compareTraces={["bogus-left", "supervisor-llm"]}
        onChangePair={vi.fn()}
        onChangeCompareTraces={erroredRightSpy}
        onExplorePattern={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(erroredRightSpy).toHaveBeenCalledWith([
        "pipeline-wasm",
        "supervisor-llm",
      ]);
    });
  });

  it("preserves Scenario B selection while Pattern A is still loading and collapses default partial pairs to null", async () => {
    const pipelineDeferred = createDeferred<readonly DemoTrace[]>();
    vi.spyOn(demoTracesModule, "loadDemoTracesForPattern").mockImplementation(
      (pattern) => {
        if (pattern === "pipeline") return pipelineDeferred.promise;
        if (pattern === "supervisor") return Promise.resolve(SUPERVISOR_TRACES);
        return Promise.resolve([]);
      },
    );

    const onChangeCompareTraces = vi.fn();

    function ControlledHarness() {
      const [compareTraces, setCompareTraces] = useState<
        readonly [string | null, string | null] | null
      >(null);
      return (
        <TraceComparisonLab
          leftPattern="pipeline"
          rightPattern="supervisor"
          compareTraces={compareTraces}
          onChangePair={vi.fn()}
          onChangeCompareTraces={(next) => {
            onChangeCompareTraces(next);
            setCompareTraces(next);
          }}
          onExplorePattern={vi.fn()}
        />
      );
    }

    render(<ControlledHarness />);

    const scenarioB = screen.getByLabelText("Scenario B") as HTMLSelectElement;
    await waitFor(() => {
      expect(scenarioB.disabled).toBe(false);
    });

    fireEvent.change(scenarioB, { target: { value: "supervisor-llm" } });
    expect(scenarioB.value).toBe("supervisor-llm");
    expect(onChangeCompareTraces).toHaveBeenCalledWith([
      null,
      "supervisor-llm",
    ]);

    // Switch back to default while Pattern A is still loading
    fireEvent.change(scenarioB, { target: { value: "supervisor-quantum" } });
    expect(onChangeCompareTraces).toHaveBeenLastCalledWith([
      null,
      "supervisor-quantum",
    ]);

    // Once Pattern A loads its default, both sides match defaults -> collapses to null
    await act(async () => {
      pipelineDeferred.resolve(PIPELINE_TRACES);
    });
    await waitFor(() => {
      expect(onChangeCompareTraces).toHaveBeenLastCalledWith(null);
    });
  });

  it("shows loading placeholders and renders both Pattern A and Pattern B errors simultaneously with working retries", async () => {
    const leftDeferred = createDeferred<readonly DemoTrace[]>();
    const rightDeferred = createDeferred<readonly DemoTrace[]>();
    let failLoads = true;

    vi.spyOn(demoTracesModule, "loadDemoTracesForPattern").mockImplementation(
      (pattern) => {
        if (failLoads) {
          if (pattern === "pipeline") return leftDeferred.promise;
          if (pattern === "supervisor") return rightDeferred.promise;
        }
        if (pattern === "pipeline") return Promise.resolve(PIPELINE_TRACES);
        if (pattern === "supervisor") return Promise.resolve(SUPERVISOR_TRACES);
        return Promise.resolve([]);
      },
    );

    render(
      <TraceComparisonLab
        leftPattern="pipeline"
        rightPattern="supervisor"
        onChangePair={vi.fn()}
        onExplorePattern={vi.fn()}
      />,
    );

    const scenarioA = screen.getByLabelText("Scenario A") as HTMLSelectElement;
    const scenarioB = screen.getByLabelText("Scenario B") as HTMLSelectElement;
    expect(scenarioA.options[0]?.textContent).toBe("Loading scenarios…");
    expect(scenarioB.options[0]?.textContent).toBe("Loading scenarios…");

    await act(async () => {
      leftDeferred.reject(new Error("Pipeline network timeout"));
      rightDeferred.reject(new Error("Supervisor bundle corrupt"));
    });

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Pipeline network timeout");
    expect(alert.textContent).toContain("Supervisor bundle corrupt");
    expect(
      screen.getByRole("button", { name: "Retry Pattern A" }),
    ).toBeDefined();
    expect(
      screen.getByRole("button", { name: "Retry Pattern B" }),
    ).toBeDefined();

    failLoads = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry All" }));

    await waitFor(() => {
      expect(screen.queryByRole("alert")).toBeNull();
      expect(
        screen.getByText(/Head-to-Head Telemetry Takeaways/i),
      ).toBeDefined();
    });
  });

  it("renders No scenarios available dropdown option and calm empty state panel when a pattern returns []", async () => {
    vi.spyOn(demoTracesModule, "loadDemoTracesForPattern").mockImplementation(
      (pattern) => {
        if (pattern === "pipeline") return Promise.resolve([]);
        if (pattern === "supervisor") return Promise.resolve(SUPERVISOR_TRACES);
        return Promise.resolve([]);
      },
    );

    render(
      <TraceComparisonLab
        leftPattern="pipeline"
        rightPattern="supervisor"
        onChangePair={vi.fn()}
        onExplorePattern={vi.fn()}
      />,
    );

    const scenarioA = screen.getByLabelText("Scenario A") as HTMLSelectElement;
    await waitFor(() => {
      expect(scenarioA.options[0]?.textContent).toBe("No scenarios available");
    });
    expect(scenarioA.disabled).toBe(true);
    expect(
      screen
        .getAllByRole("status")
        .some((el) =>
          el.textContent?.includes(
            "No recorded demo traces are available for Pattern A (Pipeline)",
          ),
        ),
    ).toBe(true);
  });

  it("shows a calm helper note instead of zero-delta comparisons when comparing the exact same scenario on both sides", async () => {
    vi.spyOn(demoTracesModule, "loadDemoTracesForPattern").mockResolvedValue(
      PIPELINE_TRACES,
    );

    render(
      <TraceComparisonLab
        leftPattern="pipeline"
        rightPattern="pipeline"
        onChangePair={vi.fn()}
        onExplorePattern={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(
        screen.getByText(/Comparing the same scenario on both sides/i),
      ).toBeDefined();
    });
    expect(screen.queryByText("Wall-Clock Latency")).toBeNull();

    // Switching Scenario B to a different scenario restores head-to-head bars
    const scenarioB = screen.getByLabelText("Scenario B");
    fireEvent.change(scenarioB, { target: { value: "pipeline-edge" } });

    await waitFor(() => {
      expect(
        screen.queryByText(/Comparing the same scenario on both sides/i),
      ).toBeNull();
      expect(screen.getByText("Wall-Clock Latency")).toBeDefined();
    });
  });

  it("exposes prompt title tooltip, wrapping token split, contextual Run Trace aria-labels, and shareStatus feedback", async () => {
    vi.spyOn(demoTracesModule, "loadDemoTracesForPattern").mockImplementation(
      (pattern) => {
        if (pattern === "pipeline") return Promise.resolve(PIPELINE_TRACES);
        if (pattern === "supervisor") return Promise.resolve(SUPERVISOR_TRACES);
        return Promise.resolve([]);
      },
    );

    const onExplorePattern = vi.fn();
    const { rerender } = render(
      <TraceComparisonLab
        leftPattern="pipeline"
        rightPattern="supervisor"
        onChangePair={vi.fn()}
        onExplorePattern={onExplorePattern}
        onCopyShareLink={vi.fn()}
        shareStatus="failed"
      />,
    );

    await waitFor(() => {
      expect(
        screen.getByText(/Head-to-Head Telemetry Takeaways/i),
      ).toBeDefined();
    });

    // Clipped prompt preview exposes full prompt via title attribute
    const leftPromptPreview = screen.getByTitle(
      "Write a detailed blog post about WebAssembly on the web",
    );
    expect(leftPromptPreview.className).toContain("line-clamp-1");

    // Token sub-label wraps cleanly without rigid whitespace-nowrap
    const tokenSplit = screen.getByText(/4,798 in · 800 out/i);
    expect(tokenSplit.className).not.toContain("whitespace-nowrap");

    // Contextual Run Trace aria-labels distinguish left and right actions (WCAG 2.5.3 Label in Name)
    const runLeft = screen.getByRole("button", {
      name: "Run Trace: Pipeline (Standard blog post)",
    });
    const runRight = screen.getByRole("button", {
      name: "Run Trace: Supervisor (Broad research)",
    });
    expect(runLeft).toBeDefined();
    expect(runRight).toBeDefined();
    fireEvent.click(runLeft);
    expect(onExplorePattern).toHaveBeenCalledWith(
      "pipeline",
      "pipeline-wasm",
      "Write a detailed blog post about WebAssembly on the web",
    );

    // shareStatus states: failed -> copied -> idle
    expect(screen.getByRole("button", { name: "Copy failed" })).toBeDefined();

    rerender(
      <TraceComparisonLab
        leftPattern="pipeline"
        rightPattern="supervisor"
        onChangePair={vi.fn()}
        onExplorePattern={onExplorePattern}
        onCopyShareLink={vi.fn()}
        shareStatus="copied"
      />,
    );
    expect(screen.getByRole("button", { name: "Copied!" })).toBeDefined();

    rerender(
      <TraceComparisonLab
        leftPattern="pipeline"
        rightPattern="supervisor"
        onChangePair={vi.fn()}
        onExplorePattern={onExplorePattern}
        onCopyShareLink={vi.fn()}
        shareStatus="idle"
      />,
    );
    expect(screen.getByRole("button", { name: "Copy link" })).toBeDefined();
  });
});

describe("ComparePatternsView accessibility, parity, and interactions", () => {
  it("replaces low-contrast opacity muting, shows desktop Recommended badges and Clear filter summary, and exposes contextual CTA labels", () => {
    vi.spyOn(demoTracesModule, "loadDemoTracesForPattern").mockResolvedValue(
      PIPELINE_TRACES,
    );

    const { container } = render(
      <ComparePatternsView
        selectedPattern="router"
        onSelectPattern={vi.fn()}
      />,
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Fast / Low Latency" }),
    );

    // Zero WCAG-failing opacity-55 or opacity-60 classes on muted rows or cards
    expect(container.querySelector(".opacity-55")).toBeNull();
    expect(container.querySelector(".opacity-60")).toBeNull();

    // Desktop comparison matrix shows non-color Recommended badges on recommended rows
    const table = container.querySelector("table");
    expect(table).not.toBeNull();
    if (table) {
      const desktopRecommendedBadges = within(table).getAllByText("Recommended");
      expect(desktopRecommendedBadges).toHaveLength(3);
    }

    // Active filter summary & Clear filter button reset activeGoal back to "all"
    expect(
      screen.getByText("Showing 3 recommended for Fast / Low Latency"),
    ).toBeDefined();

    // Contextual aria-labels for duplicate Compare and Explore CTAs
    expect(
      screen.getAllByRole("button", { name: "Compare Router vs Swarm" }).length,
    ).toBe(2); // Recommended card + mobile comparison card
    expect(
      screen.getAllByRole("button", { name: "Explore Router" }).length,
    ).toBe(3); // Recommended card + desktop matrix row + mobile comparison card
    expect(
      screen.getByRole("button", { name: "Compare Pipeline vs Reflection" }),
    ).toBeDefined();

    fireEvent.click(screen.getByRole("button", { name: "Clear filter" }));
    expect(
      screen.queryByText(/Showing \d+ recommended for/i),
    ).toBeNull();
    expect(
      screen
        .getByRole("button", { name: "All Patterns" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
  });

  it("exposes Latency and Context Growth parity rows on mobile comparison cards", () => {
    vi.spyOn(demoTracesModule, "loadDemoTracesForPattern").mockResolvedValue(
      PIPELINE_TRACES,
    );

    const { container } = render(
      <ComparePatternsView
        selectedPattern="router"
        onSelectPattern={vi.fn()}
      />,
    );

    const mobileCardGrid = container.querySelector<HTMLElement>(".lg\\:hidden");
    expect(mobileCardGrid).not.toBeNull();
    if (!mobileCardGrid) return;

    const latencyTerms = within(mobileCardGrid).getAllByText("Latency");
    const contextTerms = within(mobileCardGrid).getAllByText("Context Growth");
    expect(latencyTerms).toHaveLength(7);
    expect(contextTerms).toHaveLength(7);
    expect(mobileCardGrid.textContent).toContain("Low (2 short hops)");
    expect(mobileCardGrid.textContent).toContain("Constant (single prompt)");
    expect(mobileCardGrid.textContent).toContain("Cumulative full transcript");
  });

  it("suppresses desktop matrix row navigation when text is selected and navigates when selection is empty", () => {
    vi.spyOn(demoTracesModule, "loadDemoTracesForPattern").mockResolvedValue(
      PIPELINE_TRACES,
    );

    const onSelectPattern = vi.fn();
    const { container } = render(
      <ComparePatternsView
        selectedPattern="router"
        onSelectPattern={onSelectPattern}
      />,
    );

    const table = container.querySelector("table");
    expect(table).not.toBeNull();
    const firstBodyRow = table?.querySelector("tbody tr");
    expect(firstBodyRow).not.toBeNull();
    if (!firstBodyRow) return;

    const getSelectionSpy = vi
      .spyOn(window, "getSelection")
      .mockReturnValue({ toString: () => "Central classifier" } as Selection);

    fireEvent.click(firstBodyRow);
    expect(onSelectPattern).not.toHaveBeenCalled();

    getSelectionSpy.mockReturnValue({ toString: () => "" } as Selection);
    fireEvent.click(firstBodyRow);
    expect(onSelectPattern).toHaveBeenCalledWith("router");
  });

  it("moves focus to the comparison lab and announces the updated pair when clicking Compare", () => {
    vi.spyOn(demoTracesModule, "loadDemoTracesForPattern").mockResolvedValue(
      PIPELINE_TRACES,
    );

    const scrollIntoViewSpy = vi.fn();
    const origScrollIntoView = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scrollIntoViewSpy;

    try {
      const onChangeComparePair = vi.fn();
      const { container } = render(
        <ComparePatternsView
          selectedPattern="router"
          onSelectPattern={vi.fn()}
          comparePair={["pipeline", "supervisor"]}
          onChangeComparePair={onChangeComparePair}
        />,
      );

      // Persistently mounted polite live status region starts empty
      const liveRegion = container.querySelector(
        'span.sr-only[role="status"][aria-live="polite"]',
      );
      expect(liveRegion).not.toBeNull();
      expect(liveRegion?.textContent).toBe("");

      const labContainer = container.querySelector(
        'div[tabindex="-1"].focus\\:outline-none',
      ) as HTMLElement | null;
      expect(labContainer).not.toBeNull();
      const focusSpy = vi.spyOn(labContainer!, "focus");

      // Click Compare on a mobile card
      fireEvent.click(
        screen.getByRole("button", { name: "Compare Debate vs Map-Reduce" }),
      );
      expect(onChangeComparePair).toHaveBeenCalledWith("debate", "map-reduce");
      expect(scrollIntoViewSpy).toHaveBeenCalledTimes(1);
      expect(focusSpy).toHaveBeenCalledWith({ preventScroll: true });
      expect(document.activeElement).toBe(labContainer);
      expect(liveRegion?.textContent).toBe("Comparing Debate vs Map-Reduce");

      // Filter to a goal and click Compare on a Recommended card
      fireEvent.click(
        screen.getByRole("button", { name: "Quality Gate / Retry" }),
      );
      const compareSupervisorButtons = screen.getAllByRole("button", {
        name: "Compare Supervisor vs Pipeline",
      });
      expect(compareSupervisorButtons.length).toBeGreaterThanOrEqual(1);
      fireEvent.click(compareSupervisorButtons[0]!);

      expect(onChangeComparePair).toHaveBeenCalledWith(
        "supervisor",
        "pipeline",
      );
      expect(liveRegion?.textContent).toBe("Comparing Supervisor vs Pipeline");
    } finally {
      Element.prototype.scrollIntoView = origScrollIntoView;
    }
  });

  it("wraps waterfall card header badges cleanly without mid-pill breaks alongside the Run Trace CTA", async () => {
    vi.spyOn(demoTracesModule, "loadDemoTracesForPattern").mockImplementation(
      (pattern) => {
        if (pattern === "map-reduce") {
          return Promise.resolve(MAP_REDUCE_DEMO_TRACES);
        }
        if (pattern === "pipeline") return Promise.resolve(PIPELINE_TRACES);
        return Promise.resolve([]);
      },
    );

    render(
      <TraceComparisonLab
        leftPattern="map-reduce"
        rightPattern="pipeline"
        onChangePair={vi.fn()}
        onExplorePattern={vi.fn()}
        onCopyShareLink={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText(/× parallel/)).toBeDefined();
    });

    const parallelBadge = screen.getByText(/× parallel/);
    expect(parallelBadge.className).toContain("whitespace-nowrap");

    const badgeRow = parallelBadge.parentElement;
    expect(badgeRow?.className).toContain("flex-wrap");
    expect(badgeRow?.className).toContain("gap-x-2");
    expect(badgeRow?.className).toContain("gap-y-1");

    const sidePill = within(badgeRow!).getByText("Pattern A");
    expect(sidePill.className).toContain("whitespace-nowrap");

    const headerRow = badgeRow?.parentElement?.parentElement;
    expect(headerRow?.className).toContain("items-start");
    expect(headerRow?.className).toContain("justify-between");
    expect(
      within(headerRow!).getByRole("button", {
        name: /Run Trace: Map-Reduce/,
      }).className,
    ).toContain("shrink-0");
  });

  it("resolves unified desktop and mobile matrix tones across recommended, muted, and default selection states", () => {
    const recSelected = resolveMatrixRowTone(true, false, true);
    expect(recSelected.tableRowClass).toContain("inset_3px_0_0");
    expect(recSelected.mobileCardClass).toContain("ring-1");
    expect(recSelected.primaryText).toBe("text-[var(--color-text-primary)]");

    const recUnselected = resolveMatrixRowTone(true, false, false);
    expect(recUnselected.tableRowClass).not.toContain("inset_3px_0_0");
    expect(recUnselected.mobileCardClass).toContain("border-blue-300");

    const mutedSelected = resolveMatrixRowTone(false, true, true);
    expect(mutedSelected.tableRowClass).toContain("bg-slate-100/70");
    expect(mutedSelected.mobileCardClass).toContain("border-blue-300/90");
    expect(mutedSelected.primaryText).toBe("text-[var(--color-text-secondary)]");
    expect(mutedSelected.secondaryText).toBe(
      "text-[var(--color-text-tertiary)]",
    );

    const mutedUnselected = resolveMatrixRowTone(false, true, false);
    expect(mutedUnselected.tableRowClass).toContain("bg-slate-50/60");
    expect(mutedUnselected.mobileCardClass).toContain("border-slate-200/80");

    const defaultSelected = resolveMatrixRowTone(false, false, true);
    expect(defaultSelected.tableRowClass).toContain("bg-blue-50/40");
    expect(defaultSelected.mobileCardClass).toContain("glass-card");

    const defaultUnselected = resolveMatrixRowTone(false, false, false);
    expect(defaultUnselected.tableRowClass).toBe("hover:bg-white/70");
    expect(defaultUnselected.mobileCardClass).toBe(
      "border-[var(--color-border-light)] glass-card",
    );
  });

  it("announces goal filter result counts politely and restores focus to All Patterns on Clear filter", () => {
    vi.spyOn(demoTracesModule, "loadDemoTracesForPattern").mockResolvedValue(
      PIPELINE_TRACES,
    );

    const rafCallbacks: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      rafCallbacks.push(cb);
      return rafCallbacks.length;
    });
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});

    const { container } = render(
      <ComparePatternsView
        selectedPattern="router"
        onSelectPattern={vi.fn()}
      />,
    );

    const liveRegion = container.querySelector(
      'span.sr-only[role="status"][aria-live="polite"]',
    );
    expect(liveRegion).not.toBeNull();

    fireEvent.click(
      screen.getByRole("button", { name: "Parallel Execution" }),
    );
    expect(liveRegion?.textContent).toBe(
      "Showing 1 pattern for Parallel Execution",
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Fast / Low Latency" }),
    );
    expect(liveRegion?.textContent).toBe(
      "Showing 3 patterns for Fast / Low Latency",
    );

    const clearFilterBtn = screen.getByRole("button", { name: "Clear filter" });
    clearFilterBtn.focus();
    fireEvent.click(clearFilterBtn);

    expect(liveRegion?.textContent).toBe("Showing all 7 patterns");
    act(() => {
      while (rafCallbacks.length > 0) {
        rafCallbacks.shift()?.(0);
      }
    });
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "All Patterns" }),
    );
  });

  it("announces Swap A / B and preset switches, renders h3 waterfall card headings, and applies control borders", async () => {
    vi.spyOn(demoTracesModule, "loadDemoTracesForPattern").mockImplementation(
      (pattern) => {
        if (pattern === "pipeline") return Promise.resolve(PIPELINE_TRACES);
        if (pattern === "supervisor") return Promise.resolve(SUPERVISOR_TRACES);
        if (pattern === "map-reduce") {
          return Promise.resolve(MAP_REDUCE_DEMO_TRACES);
        }
        return Promise.resolve(PIPELINE_TRACES);
      },
    );

    const onChangePair = vi.fn();
    render(
      <TraceComparisonLab
        leftPattern="pipeline"
        rightPattern="supervisor"
        onChangePair={onChangePair}
        onExplorePattern={vi.fn()}
        demoMode={false}
      />,
    );

    await waitFor(() => {
      expect(
        screen.getByRole("heading", {
          level: 3,
          name: /Pattern A — Pipeline/i,
        }),
      ).toBeDefined();
    });

    expect(
      screen.getByRole("heading", {
        level: 3,
        name: /Pattern B — Supervisor/i,
      }),
    ).toBeDefined();

    // Live-mode WCAG 2.5.3 Label in Name CTA
    expect(
      screen.getByRole("button", {
        name: "Try Prompt: Pipeline (Standard blog post)",
      }),
    ).toBeDefined();

    // Selects carry shared --color-border-control border token
    expect(screen.getByLabelText("Pattern A").className).toContain(
      "border-[var(--color-border-control)]",
    );
    expect(screen.getByLabelText("Scenario A").className).toContain(
      "border-[var(--color-border-control)]",
    );

    const labStatus = screen.getByTestId("lab-announcement");
    expect(labStatus.getAttribute("role")).toBe("status");
    expect(labStatus.getAttribute("aria-live")).toBe("polite");

    fireEvent.click(screen.getByRole("button", { name: "Swap A / B" }));
    expect(onChangePair).toHaveBeenCalledWith("supervisor", "pipeline");
    expect(labStatus.textContent).toBe(
      "Swapped comparison: Supervisor vs Pipeline",
    );

    const presetGroup = screen.getByRole("group", {
      name: "Curated pattern comparisons",
    });
    const presetButtons = within(presetGroup).getAllByRole("button");
    fireEvent.click(presetButtons[0]!);
    expect(labStatus.textContent).toMatch(/^Comparing .+ vs .+$/);
  });

  it("exposes keyboard-scrollable desktop comparison matrix region and descriptive Explore row labels", () => {
    vi.spyOn(demoTracesModule, "loadDemoTracesForPattern").mockResolvedValue(
      PIPELINE_TRACES,
    );

    const onSelectPattern = vi.fn();
    render(
      <ComparePatternsView
        selectedPattern="router"
        onSelectPattern={onSelectPattern}
      />,
    );

    const matrixRegion = screen.getByRole("region", {
      name: "Pattern comparison matrix",
    });
    expect(matrixRegion.getAttribute("tabindex")).toBe("0");
    expect(matrixRegion.className).toContain("focus-visible:outline-offset-[-2px]");

    const routerRowBtn = within(matrixRegion).getByRole("button", {
      name: "Explore Router",
    });
    expect(routerRowBtn.textContent).toContain("Router");
    fireEvent.click(routerRowBtn);
    expect(onSelectPattern).toHaveBeenCalledWith("router");
  });
});
