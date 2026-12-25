import { StrictMode } from "react";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../App.tsx";
import { AgentFlowSummary } from "../components/AgentFlowSummary.tsx";
import { ArchitectureDiagram } from "../components/ArchitectureDiagram.tsx";
import { Chat } from "../components/Chat.tsx";
import { CollapsibleSection } from "../components/CollapsibleSection.tsx";
import { ComparePatternsView } from "../components/ComparePatternsView.tsx";
import { ErrorBoundary } from "../components/ErrorBoundary.tsx";
import { MarkdownRenderer } from "../components/MarkdownRenderer.tsx";
import { MessageBubble } from "../components/MessageBubble.tsx";
import { PatternSelector } from "../components/PatternSelector.tsx";
import { TraceComparisonLab } from "../components/TraceComparisonLab.tsx";
import { TraceInspector } from "../components/TraceInspector.tsx";
import * as demoTracesModule from "../data/demo-traces/index.ts";
import type {
  AgentMessage,
  ChatMessage,
  RecordedStreamEvent,
  TraceEdge,
  TraceNode,
} from "../types.ts";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("AgentFlowSummary", () => {
  it("groups concurrent parallel Map-Reduce mappers into a parallel lane and emits step selection", () => {
    const nodes: TraceNode[] = [
      {
        stepIndex: 0,
        agent: "splitter",
        role: "splitter",
        status: "done",
        startOffsetMs: 0,
        endOffsetMs: 500,
        durationMs: 500,
        usage: { inputTokens: 100, outputTokens: 50 },
      },
      {
        stepIndex: 1,
        agent: "mapper-1",
        role: "mapper",
        status: "done",
        startOffsetMs: 520,
        endOffsetMs: 1800,
        durationMs: 1280,
        usage: { inputTokens: 120, outputTokens: 90 },
        meta: { parallelGroup: "mappers" },
      },
      {
        stepIndex: 2,
        agent: "mapper-2",
        role: "mapper",
        status: "done",
        startOffsetMs: 530,
        endOffsetMs: 2100,
        durationMs: 1570,
        usage: { inputTokens: 120, outputTokens: 95 },
        meta: { parallelGroup: "mappers" },
      },
      {
        stepIndex: 3,
        agent: "reducer",
        role: "reducer",
        status: "done",
        startOffsetMs: 2140,
        endOffsetMs: 3200,
        durationMs: 1060,
        usage: { inputTokens: 400, outputTokens: 160 },
      },
    ];
    const edges: TraceEdge[] = [
      {
        index: 0,
        from: "splitter",
        to: "mapper-1",
        reason: "subtask 1 of 2",
        fromStepIndex: 0,
        toStepIndex: 1,
        meta: { parallelGroup: "mappers" },
      },
      {
        index: 1,
        from: "splitter",
        to: "mapper-2",
        reason: "subtask 2 of 2",
        fromStepIndex: 0,
        toStepIndex: 2,
        meta: { parallelGroup: "mappers" },
      },
      {
        index: 2,
        from: "mappers",
        to: "reducer",
        reason: "2 analyses complete",
        toStepIndex: 3,
        meta: { parallelGroup: "mappers" },
      },
    ];

    const onSelectStep = vi.fn();
    render(
      <AgentFlowSummary
        traceNodes={nodes}
        traceEdges={edges}
        onSelectStep={onSelectStep}
      />,
    );

    expect(screen.getByTestId("parallel-lane")).toBeDefined();
    expect(screen.getByText("2 analyses complete")).toBeDefined();
    expect(
      screen.getByRole("button", { name: /Step 2, mapper-1, completed/i }),
    ).toBeDefined();

    fireEvent.click(screen.getByRole("button", { name: /Step 3, mapper-2/i }));
    expect(onSelectStep).toHaveBeenCalledWith(2);
  });

  it("distinguishes repeated-agent edges by stepIndex in Debate rounds", () => {
    const nodes: TraceNode[] = [
      {
        stepIndex: 0,
        agent: "bull",
        role: "debater",
        status: "done",
        startOffsetMs: 0,
        durationMs: 300,
      },
      {
        stepIndex: 1,
        agent: "bear",
        role: "debater",
        status: "done",
        startOffsetMs: 320,
        durationMs: 300,
      },
      {
        stepIndex: 2,
        agent: "bull",
        role: "debater",
        status: "done",
        startOffsetMs: 650,
        durationMs: 300,
      },
      {
        stepIndex: 3,
        agent: "bear",
        role: "debater",
        status: "done",
        startOffsetMs: 980,
        durationMs: 300,
      },
    ];
    const edges: TraceEdge[] = [
      {
        index: 0,
        from: "bull",
        to: "bear",
        reason: "round 1",
        fromStepIndex: 0,
        toStepIndex: 1,
      },
      {
        index: 1,
        from: "bear",
        to: "bull",
        reason: "next round",
        fromStepIndex: 1,
        toStepIndex: 2,
      },
      {
        index: 2,
        from: "bull",
        to: "bear",
        reason: "round 2",
        fromStepIndex: 2,
        toStepIndex: 3,
      },
    ];

    render(
      <AgentFlowSummary
        traceNodes={nodes}
        traceEdges={edges}
      />,
    );

    expect(screen.getByText("round 1")).toBeDefined();
    expect(screen.getByText("next round")).toBeDefined();
    expect(screen.getByText("round 2")).toBeDefined();
  });

  it("shows planner and reviewer micro-tags on Supervisor nodes", () => {
    const nodes: TraceNode[] = [
      {
        stepIndex: 0,
        agent: "supervisor",
        role: "planner",
        status: "done",
        startOffsetMs: 0,
        durationMs: 400,
      },
      {
        stepIndex: 1,
        agent: "analysis",
        role: "analyst",
        status: "done",
        startOffsetMs: 420,
        durationMs: 900,
        meta: { attempt: 2 },
      },
      {
        stepIndex: 2,
        agent: "supervisor",
        role: "reviewer",
        status: "done",
        startOffsetMs: 1340,
        durationMs: 450,
      },
    ];

    render(
      <AgentFlowSummary
        traceNodes={nodes}
        traceEdges={[]}
      />,
    );

    expect(screen.getByText("planner")).toBeDefined();
    expect(screen.getByText("Try 2")).toBeDefined();
    expect(screen.getByText("reviewer")).toBeDefined();
  });
});

describe("TraceInspector", () => {
  it("switches between Flow, Waterfall, and Events tabs and wires replay controls", () => {
    const nodes: TraceNode[] = [
      {
        stepIndex: 0,
        agent: "splitter",
        role: "splitter",
        status: "done",
        startOffsetMs: 0,
        endOffsetMs: 500,
        durationMs: 500,
        usage: { inputTokens: 100, outputTokens: 50 },
      },
      {
        stepIndex: 1,
        agent: "mapper-1",
        role: "mapper",
        status: "done",
        startOffsetMs: 500,
        endOffsetMs: 2000,
        durationMs: 1500,
        usage: { inputTokens: 140, outputTokens: 110 },
        meta: { parallelGroup: "mappers" },
      },
      {
        stepIndex: 2,
        agent: "mapper-2",
        role: "mapper",
        status: "done",
        startOffsetMs: 500,
        endOffsetMs: 1900,
        durationMs: 1400,
        usage: { inputTokens: 140, outputTokens: 105 },
        meta: { parallelGroup: "mappers" },
      },
    ];
    const events: RecordedStreamEvent[] = [
      {
        index: 0,
        elapsedMs: 0,
        event: { type: "agent_start", agent: "splitter", role: "splitter" },
      },
      {
        index: 1,
        elapsedMs: 120,
        event: { type: "chunk", agent: "splitter", content: "Part A " },
      },
      {
        index: 2,
        elapsedMs: 240,
        event: { type: "chunk", agent: "splitter", content: "Part B" },
      },
      {
        index: 3,
        elapsedMs: 500,
        event: {
          type: "agent_end",
          agent: "splitter",
          durationMs: 500,
          usage: { inputTokens: 100, outputTokens: 50 },
        },
      },
      {
        index: 4,
        elapsedMs: 500,
        event: {
          type: "agent_start",
          agent: "mapper-1",
          role: "mapper",
          meta: { parallelGroup: "mappers" },
        },
      },
      {
        index: 5,
        elapsedMs: 500,
        event: {
          type: "agent_start",
          agent: "mapper-2",
          role: "mapper",
          meta: { parallelGroup: "mappers" },
        },
      },
      {
        index: 6,
        elapsedMs: 1900,
        event: {
          type: "agent_end",
          agent: "mapper-2",
          durationMs: 1400,
          usage: { inputTokens: 140, outputTokens: 105 },
          meta: { parallelGroup: "mappers" },
        },
      },
      {
        index: 7,
        elapsedMs: 2000,
        event: {
          type: "agent_end",
          agent: "mapper-1",
          durationMs: 1500,
          usage: { inputTokens: 140, outputTokens: 110 },
          meta: { parallelGroup: "mappers" },
        },
      },
    ];

    const onReplay = vi.fn();
    const onSpeedChange = vi.fn();
    const onScrubToStep = vi.fn();

    render(
      <TraceInspector
        traceNodes={nodes}
        traceEdges={[]}
        recordedEvents={events}
        isStreaming={false}
        totalUsage={{ inputTokens: 380, outputTokens: 265 }}
        runDurationMs={2000}
        isPlaybackActive={false}
        isPaused={false}
        speed={1}
        canReplay={true}
        currentStep={3}
        totalSteps={3}
        onTogglePause={vi.fn()}
        onSpeedChange={onSpeedChange}
        onSkipToEnd={vi.fn()}
        onReplay={onReplay}
        onScrubToStep={onScrubToStep}
      />,
    );

    // Parallel speedup badge shown when parallel work exceeds wall clock
    expect(screen.getByText(/1\.7× parallel/i)).toBeDefined();

    // Replay & speed controls
    fireEvent.click(screen.getByRole("button", { name: /Replay/i }));
    expect(onReplay).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "2×" }));
    expect(onSpeedChange).toHaveBeenCalledWith(2);

    fireEvent.change(screen.getByLabelText("Scrub execution steps"), {
      target: { value: "1" },
    });
    expect(onScrubToStep).toHaveBeenCalledWith(1);

    // Switch to Waterfall tab
    fireEvent.click(screen.getByRole("tab", { name: "Waterfall" }));
    expect(
      screen.getByRole("tab", { name: "Waterfall" }).getAttribute("aria-selected"),
    ).toBe("true");
    expect(screen.getByText("140/110")).toBeDefined();

    // Switch to Events tab (collapsed chunks by default -> chunk ×2)
    fireEvent.click(screen.getByRole("tab", { name: /Events/i }));
    expect(screen.getByText("chunk ×2")).toBeDefined();

    // Toggle raw chunks shows individual chunk badges
    fireEvent.click(screen.getByLabelText("Raw chunks"));
    const eventLog = screen.getByRole("region", { name: "Protocol event log" });
    expect(within(eventLog).getAllByText("chunk")).toHaveLength(2);
  });

  it("renders Waterfall column header, step disambiguator tags, plain-text Span Detail preview, and clean Events chunk previews", () => {
    const nodes: TraceNode[] = [
      {
        stepIndex: 0,
        agent: "supervisor",
        role: "planner",
        status: "done",
        startOffsetMs: 0,
        endOffsetMs: 400,
        durationMs: 400,
        usage: { inputTokens: 120, outputTokens: 40 },
      },
      {
        stepIndex: 1,
        agent: "analysis",
        role: "analyst",
        status: "done",
        startOffsetMs: 420,
        endOffsetMs: 1420,
        durationMs: 1000,
        usage: { inputTokens: 300, outputTokens: 180 },
        meta: { attempt: 2 },
      },
      {
        stepIndex: 2,
        agent: "supervisor",
        role: "reviewer",
        status: "done",
        startOffsetMs: 1440,
        endOffsetMs: 1900,
        durationMs: 460,
        usage: { inputTokens: 500, outputTokens: 50 },
      },
    ];
    const events: RecordedStreamEvent[] = [
      {
        index: 0,
        elapsedMs: 0,
        event: { type: "agent_start", agent: "supervisor", role: "planner" },
      },
      {
        index: 1,
        elapsedMs: 400,
        event: {
          type: "agent_end",
          agent: "supervisor",
          durationMs: 400,
          usage: { inputTokens: 120, outputTokens: 40 },
        },
      },
      {
        index: 2,
        elapsedMs: 420,
        event: {
          type: "agent_start",
          agent: "analysis",
          role: "analyst",
          meta: { attempt: 2 },
        },
      },
      {
        index: 3,
        elapsedMs: 650,
        event: {
          type: "chunk",
          agent: "analysis",
          content: "### Quick Verification Steps\n",
        },
      },
      {
        index: 4,
        elapsedMs: 950,
        event: {
          type: "chunk",
          agent: "analysis",
          content: "1. **Check the billing cycle** carefully",
        },
      },
      {
        index: 5,
        elapsedMs: 1420,
        event: {
          type: "agent_end",
          agent: "analysis",
          durationMs: 1000,
          usage: { inputTokens: 300, outputTokens: 180 },
          meta: { attempt: 2 },
        },
      },
      {
        index: 6,
        elapsedMs: 1440,
        event: { type: "agent_start", agent: "supervisor", role: "reviewer" },
      },
      {
        index: 7,
        elapsedMs: 1900,
        event: {
          type: "agent_end",
          agent: "supervisor",
          durationMs: 460,
          usage: { inputTokens: 500, outputTokens: 50 },
        },
      },
    ];

    render(
      <TraceInspector
        pattern="supervisor"
        traceNodes={nodes}
        traceEdges={[]}
        recordedEvents={events}
        isStreaming={false}
        totalUsage={{ inputTokens: 920, outputTokens: 270 }}
        runDurationMs={1900}
        isPlaybackActive={false}
        isPaused={false}
        speed={1}
        canReplay={true}
        currentStep={3}
        totalSteps={3}
        onTogglePause={vi.fn()}
        onSpeedChange={vi.fn()}
        onSkipToEnd={vi.fn()}
        onReplay={vi.fn()}
        onScrubToStep={vi.fn()}
      />,
    );

    // Waterfall column header and disambiguator tags
    fireEvent.click(screen.getByRole("tab", { name: "Waterfall" }));
    expect(screen.getByText("Agent")).toBeDefined();
    expect(screen.getByText("Timeline")).toBeDefined();
    const scaleLabel = screen.getByText(/0 – 1\.9s/);
    expect(scaleLabel.className).toContain("hidden");
    expect(scaleLabel.className).toContain("sm:inline");
    expect(screen.getByText("Time")).toBeDefined();
    expect(screen.getByText("In / Out")).toBeDefined();
    expect(screen.getByText("planner")).toBeDefined();
    expect(screen.getByText("Try 2")).toBeDefined();
    expect(screen.getByText("reviewer")).toBeDefined();

    // Span Detail strips raw markdown syntax in prose preview while preserving raw JSON payload
    fireEvent.click(screen.getByRole("button", { name: /Step 2, analysis/i }));
    const detail = screen.getByTestId("waterfall-span-detail");
    expect(detail.textContent).toContain(
      "Quick Verification Steps 1. Check the billing cycle carefully",
    );
    expect(detail.textContent).not.toContain("###");
    expect(detail.textContent).not.toContain("**");

    fireEvent.click(screen.getByRole("button", { name: /Payload \(2\)/i }));
    expect(detail.textContent).toContain('"type": "agent_start"');
    expect(detail.textContent).toContain('"attempt": 2');

    // Events tab strips raw markdown in collapsed chunk previews and uses flexible minmax badge column
    fireEvent.click(screen.getByRole("tab", { name: /Events/i }));
    expect(screen.getByText("chunk ×2")).toBeDefined();
    const eventLog = screen.getByRole("region", { name: "Protocol event log" });
    const firstEventRow = eventLog.querySelector(".grid");
    expect(firstEventRow?.className).toContain(
      "grid-cols-[54px_minmax(76px,auto)_minmax(0,1fr)]",
    );
    expect(eventLog.textContent).toContain("Quick Verification Steps");
    expect(eventLog.textContent).not.toContain("###");
    expect(eventLog.textContent).not.toContain("**");
  });
});

describe("ComparePatternsView", () => {
  it("filters recommended patterns by goal and navigates on selection", () => {
    const onSelectPattern = vi.fn();
    render(
      <ComparePatternsView
        selectedPattern="router"
        onSelectPattern={onSelectPattern}
      />,
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Parallel Execution" }),
    );
    expect(screen.getAllByText("Recommended").length).toBeGreaterThanOrEqual(1);

    const exploreButtons = screen.getAllByRole("button", {
      name: /Explore/i,
    });
    const firstExplore = exploreButtons[0];
    expect(firstExplore).toBeDefined();
    if (firstExplore) {
      fireEvent.click(firstExplore);
    }
    expect(onSelectPattern).toHaveBeenCalledWith("map-reduce");
  });

  it("balances 2-card recommended grid without an orphan 3rd column and uses lg responsive matrix classes", () => {
    const { container } = render(
      <ComparePatternsView
        selectedPattern="supervisor"
        onSelectPattern={vi.fn()}
      />,
    );

    // Desktop matrix uses lg:block; mobile/tablet cards use lg:hidden
    const tableWrapper = container.querySelector("table")?.parentElement;
    expect(tableWrapper?.className).toContain("hidden");
    expect(tableWrapper?.className).toContain("lg:block");
    expect(tableWrapper?.className).not.toContain("md:block");

    const cardGrid = container.querySelector(".grid.grid-cols-1.md\\:grid-cols-2.lg\\:hidden");
    expect(cardGrid).not.toBeNull();

    // Quality Gate / Retry matches exactly 2 patterns -> md:grid-cols-2 without lg:grid-cols-3
    fireEvent.click(
      screen.getByRole("button", { name: "Quality Gate / Retry" }),
    );
    const decisionSection = screen
      .getByRole("heading", { name: /Which pattern fits your use case/i })
      .closest("section");
    expect(decisionSection).not.toBeNull();
    const recommendedBadges = within(decisionSection!).getAllByText(
      "Recommended",
    );
    expect(recommendedBadges).toHaveLength(2);

    const recommendedGrid =
      recommendedBadges[0]?.closest(".rounded-xl")?.parentElement;
    expect(recommendedGrid?.className).toContain("md:grid-cols-2");
    expect(recommendedGrid?.className).not.toContain("lg:grid-cols-3");
  });
});

describe("MessageBubble", () => {
  it("displays always-visible duration, input/output token split, meta badge, copy button, and error state", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    const msg: AgentMessage = {
      id: "m-1",
      stepIndex: 0,
      agent: "bull",
      role: "debater",
      content: "Strong thesis argument",
      isStreaming: false,
      durationMs: 1240,
      usage: { inputTokens: 113, outputTokens: 363 },
      meta: { round: 1 },
      hasError: true,
      errorMessage: "Partial timeout",
    };

    render(<MessageBubble message={msg} isHighlighted />);

    expect(screen.getByText("1.2s")).toBeDefined();
    expect(screen.getByText(/113 in/i)).toBeDefined();
    expect(screen.getByText(/363 out/i)).toBeDefined();
    expect(screen.getByText("Round 1")).toBeDefined();
    expect(screen.getByText("Error")).toBeDefined();
    expect(screen.getByText("Partial timeout")).toBeDefined();

    fireEvent.click(
      screen.getByRole("button", { name: "Copy bull response" }),
    );
    expect(writeText).toHaveBeenCalledWith("Strong thesis argument");
    await waitFor(() => {
      expect(screen.getByText("Copied")).toBeDefined();
    });
  });

  it("deduplicates identical agent and role chips, marks streaming dots with role=img, and applies inline streaming caret", async () => {
    const streamingEmpty: AgentMessage = {
      id: "m-2",
      stepIndex: 1,
      agent: "judge",
      role: "judge",
      content: "",
      isStreaming: true,
    };

    const { container, rerender } = render(
      <MessageBubble message={streamingEmpty} isHighlighted />,
    );

    expect(screen.getAllByText("judge")).toHaveLength(1);
    expect(container.querySelector('[title="judge"]')).not.toBeNull();
    expect(
      screen.getByRole("img", { name: "Agent generating response" }),
    ).toBeDefined();
    expect(container.querySelector("article")?.className).toContain(
      "rounded-r-xl",
    );

    rerender(
      <MessageBubble
        message={{
          ...streamingEmpty,
          content: "Verdict in progress",
        }}
      />,
    );

    await waitFor(() => {
      expect(container.querySelector(".prose-chat-streaming")).not.toBeNull();
    });
    expect(container.querySelector(".animate-cursor-pulse")).toBeNull();
  });
});

describe("PatternSelector", () => {
  it("renders all 7 patterns in Demo mode with icons, blue active pill, streaming indicator, and reduced-motion fallback", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const onSelect = vi.fn();
    const origMatchMedia = window.matchMedia;

    try {
      Object.defineProperty(window, "matchMedia", {
        writable: true,
        configurable: true,
        value: vi.fn().mockReturnValue({ matches: false }),
      });

      const { rerender } = render(
        <PatternSelector
          selected="router"
          onSelect={onSelect}
          demoMode={true}
        />,
      );

      expect(fetchSpy).not.toHaveBeenCalled();
      const buttons = screen.getAllByRole("button");
      expect(buttons).toHaveLength(7);
      for (const btn of buttons) {
        expect(btn.querySelector("svg")).not.toBeNull();
      }

      const routerBtn = screen.getByRole("button", { name: "Router" });
      expect(routerBtn.className).toContain("bg-[var(--color-accent)]");
      expect(routerBtn.className).toContain("text-white");
      expect(routerBtn.className).toContain("shadow-blue-500/20");
      expect(screen.getByRole("button", { name: "Map-Reduce" })).toBeDefined();

      fireEvent.click(screen.getByRole("button", { name: "Pipeline" }));
      expect(onSelect).toHaveBeenCalledWith("pipeline");

      rerender(
        <PatternSelector
          selected="router"
          onSelect={onSelect}
          isStreaming={true}
          demoMode={true}
        />,
      );
      expect(routerBtn.querySelector(".animate-spin-slow")).not.toBeNull();

      Object.defineProperty(window, "matchMedia", {
        writable: true,
        configurable: true,
        value: vi.fn().mockReturnValue({ matches: true }),
      });
      rerender(
        <PatternSelector
          selected="pipeline"
          onSelect={onSelect}
          isStreaming={true}
          demoMode={true}
        />,
      );
      const pipelineBtn = screen.getByRole("button", { name: "Pipeline" });
      expect(pipelineBtn.querySelector(".animate-spin-slow")).toBeNull();
      expect(pipelineBtn.querySelector("span.bg-white\\/90")).not.toBeNull();
    } finally {
      Object.defineProperty(window, "matchMedia", {
        writable: true,
        configurable: true,
        value: origMatchMedia,
      });
    }
  });

  it("supports roving ArrowLeft/ArrowRight/Home/End navigation and marks scroller with data-arrow-nav", () => {
    render(
      <PatternSelector
        selected="router"
        onSelect={vi.fn()}
        demoMode={true}
      />,
    );

    const group = screen.getByRole("group", { name: "Pattern selector" });
    expect(group.getAttribute("data-arrow-nav")).toBe("true");

    const buttons = within(group).getAllByRole("button");
    const first = buttons[0]!;
    const second = buttons[1]!;
    const last = buttons[buttons.length - 1]!;

    expect(first.getAttribute("tabindex")).toBe("0");
    expect(second.getAttribute("tabindex")).toBe("-1");

    first.focus();
    fireEvent.keyDown(first, { key: "ArrowRight" });
    expect(document.activeElement).toBe(second);
    expect(second.getAttribute("tabindex")).toBe("0");
    expect(first.getAttribute("tabindex")).toBe("-1");

    fireEvent.keyDown(second, { key: "ArrowLeft" });
    expect(document.activeElement).toBe(first);

    // Wraps around from first to last on ArrowLeft
    fireEvent.keyDown(first, { key: "ArrowLeft" });
    expect(document.activeElement).toBe(last);

    // Wraps around from last to first on ArrowRight
    fireEvent.keyDown(last, { key: "ArrowRight" });
    expect(document.activeElement).toBe(first);

    fireEvent.keyDown(first, { key: "End" });
    expect(document.activeElement).toBe(last);

    fireEvent.keyDown(last, { key: "Home" });
    expect(document.activeElement).toBe(first);
  });

  it("shows error alert with working Retry button in Live mode", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValueOnce(new Error("Network offline"))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify([{ name: "router", description: "Routes requests" }]),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );

    render(
      <PatternSelector
        selected={null}
        onSelect={vi.fn()}
        demoMode={false}
      />,
    );

    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeDefined();
    });

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Router" })).toBeDefined();
    });
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("honors prefers-reduced-motion when scrolling the active pattern button into view", () => {
    const scrollIntoViewSpy = vi.fn();
    const origScrollIntoView = Element.prototype.scrollIntoView;
    const origMatchMedia = window.matchMedia;
    Element.prototype.scrollIntoView = scrollIntoViewSpy;

    try {
      Object.defineProperty(window, "matchMedia", {
        writable: true,
        configurable: true,
        value: vi.fn().mockReturnValue({ matches: true }),
      });

      const { rerender } = render(
        <PatternSelector
          selected="router"
          onSelect={vi.fn()}
          demoMode={true}
        />,
      );
      expect(scrollIntoViewSpy).toHaveBeenCalledWith({
        behavior: "auto",
        block: "nearest",
        inline: "center",
      });

      scrollIntoViewSpy.mockClear();
      Object.defineProperty(window, "matchMedia", {
        writable: true,
        configurable: true,
        value: vi.fn().mockReturnValue({ matches: false }),
      });

      rerender(
        <PatternSelector
          selected="pipeline"
          onSelect={vi.fn()}
          demoMode={true}
        />,
      );
      expect(scrollIntoViewSpy).toHaveBeenCalledWith({
        behavior: "smooth",
        block: "nearest",
        inline: "center",
      });
    } finally {
      Element.prototype.scrollIntoView = origScrollIntoView;
      Object.defineProperty(window, "matchMedia", {
        writable: true,
        configurable: true,
        value: origMatchMedia,
      });
    }
  });
});

describe("MarkdownRenderer", () => {
  it("ignores mixed-character closing lines inside fenced code blocks when computing heading depth", () => {
    const backtickSample = [
      "```",
      "```~~~",
      "# Not a real heading",
      "```",
      "",
      "## Actual Section",
    ].join("\n");

    const { unmount } = render(<MarkdownRenderer content={backtickSample} />);
    expect(
      screen.getByRole("heading", { level: 4, name: "Actual Section" }),
    ).toBeDefined();
    expect(
      screen.queryByRole("heading", { name: "Not a real heading" }),
    ).toBeNull();
    unmount();

    const tildeSample = [
      "~~~",
      "~~~```",
      "# Also not a heading",
      "~~~",
      "",
      "### Deep Section",
    ].join("\n");

    render(<MarkdownRenderer content={tildeSample} />);
    expect(
      screen.getByRole("heading", { level: 4, name: "Deep Section" }),
    ).toBeDefined();
    expect(
      screen.queryByRole("heading", { name: "Also not a heading" }),
    ).toBeNull();
  });

  it("does not leak the HAST node prop onto rendered table elements", () => {
    const { container } = render(
      <MarkdownRenderer
        content={"| Pattern | Latency |\n| --- | --- |\n| Router | Low |"}
      />,
    );

    const table = container.querySelector("table");
    expect(table).not.toBeNull();
    expect(table?.getAttribute("node")).toBeNull();
    expect(table?.parentElement?.className).toContain("overflow-x-auto");
  });

  it("parses stabilized partial inline code backticks cleanly as CommonMark code elements", () => {
    const cases: Array<[string, string]> = [
      ["Use ``foo`bar`", "foo`bar"],
      ["Use ``code`", "code"],
      ["Check `a``", "a``"],
    ];

    for (const [input, expectedCode] of cases) {
      const { container, unmount } = render(
        <MarkdownRenderer content={input} isStreaming={true} />,
      );
      const code = container.querySelector("code");
      expect(code).not.toBeNull();
      expect(code?.textContent?.trim()).toBe(expectedCode);
      unmount();
    }
  });
});

describe("Chat", () => {
  it("renders Play Demo CTA in empty demo state and alert banner with Retry on error", () => {
    const onPlayDemo = vi.fn();
    const { rerender } = render(
      <Chat
        messages={[]}
        isStreaming={false}
        error={null}
        selectedPattern="router"
        demoMode={true}
        onPlayDemo={onPlayDemo}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Play Demo/i }));
    expect(onPlayDemo).toHaveBeenCalledTimes(1);

    const onRetry = vi.fn();
    const messages: ChatMessage[] = [
      { id: "u-1", content: "Hello", isUser: true },
      {
        id: "h-1",
        from: "router",
        to: "billing",
        reason: "billing intent detected",
        isHandoff: true,
      },
    ];

    rerender(
      <Chat
        messages={messages}
        isStreaming={false}
        error="Upstream failure"
        canRetry={true}
        onRetry={onRetry}
      />,
    );

    expect(screen.getByText(/billing intent detected/i)).toBeDefined();
    expect(screen.getByRole("alert").textContent).toContain("Upstream failure");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});

describe("CollapsibleSection", () => {
  it("toggles aria-expanded and associates region via aria-labelledby", () => {
    render(
      <CollapsibleSection title="Architecture" icon={<span />} defaultOpen={false}>
        <p>Diagram content</p>
      </CollapsibleSection>,
    );

    const trigger = screen.getByRole("button", { name: "Architecture" });
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("region")).toBeNull();

    fireEvent.click(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    const region = screen.getByRole("region", { name: "Architecture" });
    expect(region.textContent).toContain("Diagram content");
  });
});

describe("ArchitectureDiagram active node highlighting", () => {
  it("highlights exact router, mapper, and supervisor nodes and clears stale classes when stopped", () => {
    const { container, rerender } = render(
      <ArchitectureDiagram
        patternName="router"
        activeAgents={["billing"]}
      />,
    );

    expect(
      container
        .querySelector('g.node[data-id="billing"]')
        ?.classList.contains("diagram-node-active"),
    ).toBe(true);
    expect(
      container
        .querySelector('g.node[data-id="router"]')
        ?.classList.contains("diagram-node-active"),
    ).toBe(false);
    expect(
      container
        .querySelector('g.node[data-id="Input"]')
        ?.classList.contains("diagram-node-active"),
    ).toBe(false);

    rerender(
      <ArchitectureDiagram
        patternName="map-reduce"
        activeAgents={["mapper-1", "mapper-3"]}
      />,
    );
    expect(
      container
        .querySelector('g.node[data-id="mapper1"]')
        ?.classList.contains("diagram-node-active"),
    ).toBe(true);
    expect(
      container
        .querySelector('g.node[data-id="mapper2"]')
        ?.classList.contains("diagram-node-active"),
    ).toBe(false);
    expect(
      container
        .querySelector('g.node[data-id="mapper3"]')
        ?.classList.contains("diagram-node-active"),
    ).toBe(true);
    expect(
      container
        .querySelector('g.node[data-id="Input"]')
        ?.classList.contains("diagram-node-active"),
    ).toBe(false);

    rerender(
      <ArchitectureDiagram
        patternName="supervisor"
        activeAgents={["supervisor"]}
      />,
    );
    expect(
      container
        .querySelector('g.node[data-id="supervisor"]')
        ?.classList.contains("diagram-node-active"),
    ).toBe(true);
    expect(
      container
        .querySelector('g.node[data-id="reviewer"]')
        ?.classList.contains("diagram-node-active"),
    ).toBe(true);

    rerender(
      <ArchitectureDiagram
        patternName="supervisor"
        activeAgents={["supervisor"]}
        activeAgentRoles={[{ agent: "supervisor", role: "reviewer" }]}
      />,
    );
    expect(
      container
        .querySelector('g.node[data-id="supervisor"]')
        ?.classList.contains("diagram-node-active"),
    ).toBe(false);
    expect(
      container
        .querySelector('g.node[data-id="reviewer"]')
        ?.classList.contains("diagram-node-active"),
    ).toBe(true);

    rerender(
      <ArchitectureDiagram
        patternName="supervisor"
        activeAgents={[]}
        activeAgentRoles={[]}
      />,
    );
    expect(container.querySelectorAll(".diagram-node-active")).toHaveLength(0);
  });
});

describe("Multi-turn Chat & TraceInspector edge cases", () => {
  it("assigns step DOM IDs and highlight rings only to current-run messages", () => {
    const messages: ChatMessage[] = [
      { id: "u-1", content: "Turn 1", isUser: true },
      {
        id: "a-1",
        stepIndex: 0,
        agent: "router",
        role: "classifier",
        content: "Turn 1 output",
        isStreaming: false,
        isHistorical: true,
      },
      { id: "u-2", content: "Turn 2", isUser: true },
      {
        id: "a-2",
        stepIndex: 0,
        agent: "router",
        role: "classifier",
        content: "Turn 2 output",
        isStreaming: false,
      },
    ];

    const { container } = render(
      <Chat
        messages={messages}
        isStreaming={false}
        error={null}
        highlightedStepIndex={0}
      />,
    );

    const stepZeroEls = container.querySelectorAll("#step-0");
    expect(stepZeroEls).toHaveLength(1);
    expect(stepZeroEls[0]?.textContent).toContain("Turn 2 output");
    expect(stepZeroEls[0]?.classList.contains("message-highlight-ring")).toBe(
      true,
    );
    expect(container.querySelectorAll(".message-highlight-ring")).toHaveLength(
      1,
    );
  });

  it("handles Waterfall zero-duration and running nodes and supports Arrow-key tab navigation", () => {
    const nodes: TraceNode[] = [
      {
        stepIndex: 0,
        agent: "router",
        role: "classifier",
        status: "done",
        startOffsetMs: 0,
        endOffsetMs: 0,
        durationMs: 0,
      },
      {
        stepIndex: 1,
        agent: "billing",
        role: "specialist",
        status: "running",
        startOffsetMs: 0,
      },
    ];

    render(
      <TraceInspector
        traceNodes={nodes}
        traceEdges={[]}
        recordedEvents={[
          {
            index: 0,
            elapsedMs: 0,
            event: { type: "agent_start", agent: "router", role: "classifier" },
          },
        ]}
        isStreaming={true}
        totalUsage={null}
        runDurationMs={null}
        isPlaybackActive={false}
        isPaused={false}
        speed={1}
        canReplay={false}
        currentStep={1}
        totalSteps={1}
        onTogglePause={vi.fn()}
        onSpeedChange={vi.fn()}
        onSkipToEnd={vi.fn()}
        onReplay={vi.fn()}
        onScrubToStep={vi.fn()}
      />,
    );

    const flowTab = screen.getByRole("tab", { name: "Flow" });
    fireEvent.keyDown(flowTab, { key: "ArrowRight" });
    expect(
      screen.getByRole("tab", { name: "Waterfall" }).getAttribute("aria-selected"),
    ).toBe("true");
    expect(screen.getByText("0ms")).toBeDefined();
    expect(screen.getByText("…")).toBeDefined();
    expect(screen.queryByText("1ms")).toBeNull();
  });

  it("keeps desktop and mobile Compare view toggles synchronized", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify([{ name: "router", description: "Routes requests" }]),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    render(<App />);

    // Click mobile Compare tab, then desktop Explore button
    fireEvent.click(screen.getByRole("button", { name: "Compare" }));
    expect(
      await screen.findByText(/Which pattern fits your use case/i),
    ).toBeDefined();

    fireEvent.click(screen.getByRole("button", { name: "Explore" }));
    await waitFor(() => {
      expect(
        screen.queryByText(/Which pattern fits your use case/i),
      ).toBeNull();
    });
  });

  it("expands Waterfall span details with payload & handoff trigger and wires step/export/share buttons", () => {
    const nodes: TraceNode[] = [
      {
        stepIndex: 0,
        agent: "router",
        role: "classifier",
        status: "done",
        startOffsetMs: 0,
        endOffsetMs: 300,
        durationMs: 300,
        usage: { inputTokens: 110, outputTokens: 2 },
      },
      {
        stepIndex: 1,
        agent: "billing",
        role: "specialist",
        status: "done",
        startOffsetMs: 340,
        endOffsetMs: 1440,
        durationMs: 1100,
        usage: { inputTokens: 150, outputTokens: 180 },
      },
    ];
    const events: RecordedStreamEvent[] = [
      {
        index: 0,
        elapsedMs: 0,
        event: { type: "agent_start", agent: "router", role: "classifier" },
      },
      {
        index: 1,
        elapsedMs: 150,
        event: { type: "chunk", agent: "router", content: "BILLING" },
      },
      {
        index: 2,
        elapsedMs: 300,
        event: {
          type: "agent_end",
          agent: "router",
          durationMs: 300,
          usage: { inputTokens: 110, outputTokens: 2 },
        },
      },
      {
        index: 3,
        elapsedMs: 320,
        event: {
          type: "handoff",
          from: "router",
          to: "billing",
          reason: "billing intent detected",
        },
      },
      {
        index: 4,
        elapsedMs: 340,
        event: { type: "agent_start", agent: "billing", role: "specialist" },
      },
      {
        index: 5,
        elapsedMs: 900,
        event: {
          type: "chunk",
          agent: "billing",
          content: "Invoice adjusted.",
        },
      },
      {
        index: 6,
        elapsedMs: 1440,
        event: {
          type: "agent_end",
          agent: "billing",
          durationMs: 1100,
          usage: { inputTokens: 150, outputTokens: 180 },
        },
      },
      {
        index: 7,
        elapsedMs: 1460,
        event: {
          type: "done",
          totalUsage: { inputTokens: 260, outputTokens: 182 },
        },
      },
    ];

    const onScrubToStep = vi.fn();
    const onCopyShareLink = vi.fn();
    const createObjectUrlSpy = vi
      .spyOn(URL, "createObjectURL")
      .mockReturnValue("blob:test");
    const revokeObjectUrlSpy = vi
      .spyOn(URL, "revokeObjectURL")
      .mockImplementation(() => {});
    const anchorClickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});

    render(
      <TraceInspector
        pattern="router"
        prompt="My invoice shows the wrong amount"
        demoMode={true}
        traceNodes={nodes}
        traceEdges={[]}
        recordedEvents={events}
        isStreaming={false}
        totalUsage={{ inputTokens: 260, outputTokens: 182 }}
        runDurationMs={1460}
        onCopyShareLink={onCopyShareLink}
        isPlaybackActive={false}
        isPaused={false}
        speed={1}
        canReplay={true}
        currentStep={2}
        totalSteps={2}
        onTogglePause={vi.fn()}
        onSpeedChange={vi.fn()}
        onSkipToEnd={vi.fn()}
        onReplay={vi.fn()}
        onScrubToStep={onScrubToStep}
      />,
    );

    // Step backward button scrubs down by 1
    fireEvent.click(screen.getByRole("button", { name: "Step backward" }));
    expect(onScrubToStep).toHaveBeenCalledWith(1);

    // Share button invokes callback
    fireEvent.click(screen.getByRole("button", { name: "Share link" }));
    expect(onCopyShareLink).toHaveBeenCalledTimes(1);

    // Export JSON and Markdown buttons trigger blob downloads
    fireEvent.click(
      screen.getByRole("button", { name: "Export trace as JSON" }),
    );
    expect(screen.getByText("JSON exported")).toBeDefined();
    fireEvent.click(
      screen.getByRole("button", { name: "Export MD trace summary" }),
    );
    expect(screen.getByText("Markdown exported")).toBeDefined();
    expect(createObjectUrlSpy).toHaveBeenCalledTimes(2);
    expect(anchorClickSpy).toHaveBeenCalledTimes(2);
    anchorClickSpy.mockRestore();
    revokeObjectUrlSpy.mockRestore();

    // Open Waterfall tab and inspect the billing span
    fireEvent.click(screen.getByRole("tab", { name: "Waterfall" }));
    fireEvent.click(screen.getByRole("button", { name: /billing/i }));

    const detail = screen.getByTestId("waterfall-span-detail");
    expect(detail.textContent).toContain("Step 2: billing");
    expect(detail.textContent).toContain("billing intent detected");
    expect(detail.textContent).toContain("Invoice adjusted.");

    // Toggle raw payload view & close drawer (count matches lifecycle events excluding chunks: agent_start + agent_end = 2)
    const payloadBtn = screen.getByRole("button", { name: /Payload \(2\)/i });
    expect(payloadBtn).toBeDefined();
    fireEvent.click(payloadBtn);
    expect(detail.textContent).toContain('"agent_end"');
    fireEvent.click(
      screen.getByRole("button", { name: "Close span details" }),
    );
    expect(screen.queryByTestId("waterfall-span-detail")).toBeNull();
  });

  it("renders TraceComparisonLab with curated presets, synchronized telemetry, swap, and Run Trace action", async () => {
    const onChangePair = vi.fn();
    const onExplorePattern = vi.fn();

    render(
      <TraceComparisonLab
        leftPattern="map-reduce"
        rightPattern="pipeline"
        onChangePair={onChangePair}
        onExplorePattern={onExplorePattern}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText(/Head-to-Head Telemetry Takeaways/i)).toBeDefined();
    });
    expect(screen.getAllByText(/Synchronized Waterfall/i)).toHaveLength(2);
    expect(screen.getByText(/^\d\.\d× parallel$/i)).toBeDefined();

    fireEvent.click(screen.getByRole("button", { name: /Swap A \/ B/i }));
    expect(onChangePair).toHaveBeenCalledWith("pipeline", "map-reduce");

    fireEvent.click(screen.getByRole("button", { name: "Debate vs Reflection" }));
    expect(onChangePair).toHaveBeenCalledWith("debate", "reflection");

    const runButtons = screen.getAllByRole("button", {
      name: /^Run Trace:/i,
    });
    expect(runButtons.length).toBe(2);
    if (runButtons[0]) {
      fireEvent.click(runButtons[0]);
    }
    expect(onExplorePattern).toHaveBeenCalledWith(
      "map-reduce",
      expect.any(String),
      expect.any(String),
    );
  });

  it("renders TraceComparisonLab with violet Pattern B accents, token split labels, and Supervisor step disambiguators", async () => {
    const { container } = render(
      <TraceComparisonLab
        leftPattern="pipeline"
        rightPattern="supervisor"
        onChangePair={vi.fn()}
        onExplorePattern={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText(/Head-to-Head Telemetry Takeaways/i)).toBeDefined();
    });

    // Pattern B uses violet accents across legend dot and Head-to-Head bars, plus writer's WCAG-upgraded bar
    expect(container.querySelectorAll(".bg-violet-600").length).toBeGreaterThanOrEqual(4);
    expect(screen.getByText("Pattern B", { selector: "span" }).className).toContain(
      "bg-violet-100",
    );
    expect(container.querySelector(".border-violet-200\\/80")).not.toBeNull();
    // Head-to-Head metric grid uses lg:grid-cols-3 so Tablet doesn't crush bars
    expect(container.querySelector(".grid.grid-cols-1.lg\\:grid-cols-3")).not.toBeNull();
    // Total Tokens tile renders explicit input/output split
    expect(screen.getAllByText(/in · .* out/i)).toHaveLength(2);
    // Synchronized Waterfall disambiguates Supervisor roles and retry attempts
    expect(screen.getByText("planner")).toBeDefined();
    expect(screen.getAllByText("reviewer").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("Try 2")).toBeDefined();
  });

  it("ignores global keyboard shortcuts while typing inside the prompt textarea", async () => {
    window.history.replaceState(null, "", "/");
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify([{ name: "router", description: "Routes requests" }]),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    render(<App />);
    const textarea = screen.getByLabelText("Prompt input");
    textarea.focus();
    fireEvent.keyDown(textarea, { key: " ", code: "Space" });
    fireEvent.keyDown(textarea, { key: "ArrowLeft" });
    // No errors and no unexpected view transitions
    expect(screen.getByLabelText("Prompt input")).toBeDefined();
  });

  it("recommends matching patterns for every Decision Helper goal filter and wires Compare shortcut", () => {
    const onChangeComparePair = vi.fn();
    render(
      <ComparePatternsView
        selectedPattern="router"
        onSelectPattern={vi.fn()}
        comparePair={["pipeline", "supervisor"]}
        onChangeComparePair={onChangeComparePair}
      />,
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Quality Gate / Retry" }),
    );
    expect(screen.getAllByText("Recommended").length).toBeGreaterThanOrEqual(2);

    const compareButtons = screen.getAllByRole("button", {
      name: /^Compare\b/i,
    });
    expect(compareButtons.length).toBeGreaterThanOrEqual(1);
    if (compareButtons[0]) {
      fireEvent.click(compareButtons[0]);
    }
    expect(onChangeComparePair).toHaveBeenCalledTimes(1);
  });

  it("hydrates deep-linked ?trace=... reliably under React StrictMode without stripping URL params", async () => {
    window.history.replaceState(
      null,
      "",
      "/?pattern=router&trace=router-billing-invoice&tab=waterfall",
    );

    render(
      <StrictMode>
        <App demoMode={true} />
      </StrictMode>,
    );

    await waitFor(
      () => {
        expect(
          screen.getByText("My invoice shows the wrong amount"),
        ).toBeDefined();
      },
      { timeout: 3000 },
    );
    expect(window.location.search).toContain("pattern=router");
    expect(window.location.search).toContain("trace=router-billing-invoice");
    expect(window.location.search).toContain("tab=waterfall");
  });

  it("does not hijack Space on focused buttons or double-fire ArrowRight tab navigation into step scrubbing", async () => {
    window.history.replaceState(null, "", "/");
    render(<App demoMode={true} />);

    // Focused Compare Patterns button receiving Space must NOT start demo playback
    const compareBtn = screen.getByRole("button", { name: "Compare Patterns" });
    compareBtn.focus();
    fireEvent.keyDown(compareBtn, { key: " ", code: "Space" });
    expect(screen.queryByText("My invoice shows the wrong amount")).toBeNull();

    // Verify ArrowRight on TraceInspector Flow tab switches tab without scrubbing
    const onScrubToStep = vi.fn();
    cleanup();
    render(
      <TraceInspector
        pattern="router"
        traceNodes={[
          {
            stepIndex: 0,
            agent: "router",
            role: "classifier",
            status: "done",
            startOffsetMs: 0,
            endOffsetMs: 200,
            durationMs: 200,
          },
        ]}
        traceEdges={[]}
        recordedEvents={[
          {
            index: 0,
            elapsedMs: 0,
            event: { type: "agent_start", agent: "router", role: "classifier" },
          },
        ]}
        isStreaming={false}
        totalUsage={null}
        runDurationMs={200}
        isPlaybackActive={false}
        isPaused={false}
        speed={1}
        canReplay={true}
        currentStep={0}
        totalSteps={1}
        onTogglePause={vi.fn()}
        onSpeedChange={vi.fn()}
        onSkipToEnd={vi.fn()}
        onReplay={vi.fn()}
        onScrubToStep={onScrubToStep}
      />,
    );

    const flowTab = screen.getByRole("tab", { name: "Flow" });
    flowTab.focus();
    fireEvent.keyDown(flowTab, { key: "ArrowRight" });
    expect(
      screen.getByRole("tab", { name: "Waterfall" }).getAttribute("aria-selected"),
    ).toBe("true");
    expect(onScrubToStep).not.toHaveBeenCalled();
  });

  it("labels comparison CTA 'Try Prompt →' in Live mode and passes prompt to explore callback", async () => {
    const onExplorePattern = vi.fn();
    render(
      <TraceComparisonLab
        leftPattern="router"
        rightPattern="pipeline"
        onChangePair={vi.fn()}
        onExplorePattern={onExplorePattern}
        demoMode={false}
      />,
    );

    const tryButtons = await screen.findAllByRole("button", {
      name: /Try Prompt/i,
    });
    expect(tryButtons).toHaveLength(2);
    if (tryButtons[0]) {
      fireEvent.click(tryButtons[0]);
    }
    expect(onExplorePattern).toHaveBeenCalledWith(
      "router",
      expect.any(String),
      expect.any(String),
    );
  });

  it("handles browser Back/Forward (popstate) navigation without pushing duplicate history entries", async () => {
    window.history.replaceState(null, "", "/");
    const pushSpy = vi.spyOn(window.history, "pushState");

    render(<App demoMode={true} />);

    // Major navigation: switch pattern -> pushes history
    fireEvent.click(screen.getByRole("button", { name: "Pipeline" }));
    await waitFor(() => {
      expect(window.location.search).toBe("?pattern=pipeline");
    });
    const pushesAfterPattern = pushSpy.mock.calls.length;
    expect(pushesAfterPattern).toBeGreaterThanOrEqual(1);

    // Major navigation: switch to Compare view -> pushes history
    fireEvent.click(screen.getByRole("button", { name: "Compare Patterns" }));
    expect(
      await screen.findByText(/Which pattern fits your use case/i),
    ).toBeDefined();
    expect(window.location.search).toContain("view=compare");
    const pushesAfterCompare = pushSpy.mock.calls.length;
    expect(pushesAfterCompare).toBeGreaterThan(pushesAfterPattern);

    // Minor tweak: Goal filter uses replaceState (no new pushState)
    fireEvent.click(screen.getByRole("button", { name: "Parallel Execution" }));
    await waitFor(() => {
      expect(window.location.search).toContain("goal=parallel");
    });
    expect(pushSpy.mock.calls.length).toBe(pushesAfterCompare);

    // Simulate Browser Back via popstate to ?pattern=pipeline
    window.history.replaceState(null, "", "/?pattern=pipeline");
    fireEvent(window, new PopStateEvent("popstate"));

    await waitFor(() => {
      expect(
        screen.queryByText(/Which pattern fits your use case/i),
      ).toBeNull();
    });
    expect(
      screen.getByRole("button", { name: "Pipeline" }).getAttribute("aria-pressed"),
    ).toBe("true");
    // popstate must NOT push a duplicate entry back into history
    expect(pushSpy.mock.calls.length).toBe(pushesAfterCompare);
  });

  it("cancels active playback cleanly when switching to Compare view mid-run", async () => {
    window.history.replaceState(null, "", "/");
    render(<App demoMode={true} />);

    const playButtons = screen.getAllByRole("button", { name: /Play Demo/i });
    const firstPlay = playButtons[0];
    expect(firstPlay).toBeDefined();
    if (firstPlay) {
      fireEvent.click(firstPlay);
    }

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Stop streaming" }),
      ).toBeDefined();
    });

    // Switch to Compare Patterns mid-playback
    fireEvent.click(screen.getByRole("button", { name: "Compare Patterns" }));
    expect(
      await screen.findByText(/Which pattern fits your use case/i),
    ).toBeDefined();

    // Return to Explore -> stream must already be stopped cleanly
    fireEvent.click(screen.getByRole("button", { name: "Explore" }));
    await waitFor(() => {
      expect(
        screen.queryByRole("button", { name: "Stop streaming" }),
      ).toBeNull();
    });
  });

  it("renders Waterfall red error bar, Error pill, alert errorMessage, Escape close, and no onSelectStep on close", () => {
    const nodes: TraceNode[] = [
      {
        stepIndex: 0,
        agent: "researcher",
        role: "research expert",
        status: "error",
        startOffsetMs: 0,
        endOffsetMs: 320,
        durationMs: 320,
      },
    ];
    const events: RecordedStreamEvent[] = [
      {
        index: 0,
        elapsedMs: 0,
        event: {
          type: "agent_start",
          agent: "researcher",
          role: "research expert",
        },
      },
      {
        index: 1,
        elapsedMs: 320,
        event: {
          type: "error",
          agent: "system",
          message: "Model provider unavailable",
        },
      },
    ];

    const onSelectStep = vi.fn();
    const { container } = render(
      <TraceInspector
        pattern="pipeline"
        traceNodes={nodes}
        traceEdges={[]}
        recordedEvents={events}
        isStreaming={false}
        totalUsage={null}
        runDurationMs={320}
        onSelectStep={onSelectStep}
        isPlaybackActive={false}
        isPaused={false}
        speed={1}
        canReplay={true}
        currentStep={1}
        totalSteps={1}
        onTogglePause={vi.fn()}
        onSpeedChange={vi.fn()}
        onSkipToEnd={vi.fn()}
        onReplay={vi.fn()}
        onScrubToStep={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("tab", { name: "Waterfall" }));

    // Span button exposes error status in accessible label + visible Error pill + red bar
    const spanBtn = screen.getByRole("button", {
      name: /Step 1, researcher, error/i,
    });
    expect(spanBtn.textContent).toContain("Error");
    expect(container.querySelector(".bg-red-600")).not.toBeNull();

    // Opening span invokes onSelectStep(0) and renders red alert errorMessage
    fireEvent.click(spanBtn);
    expect(onSelectStep).toHaveBeenCalledTimes(1);
    expect(onSelectStep).toHaveBeenCalledWith(0);

    const detail = screen.getByTestId("waterfall-span-detail");
    expect(detail.textContent).toContain("Model provider unavailable");
    expect(screen.getByRole("alert").textContent).toContain(
      "Model provider unavailable",
    );

    // Clicking again closes without re-calling onSelectStep
    fireEvent.click(spanBtn);
    expect(screen.queryByTestId("waterfall-span-detail")).toBeNull();
    expect(onSelectStep).toHaveBeenCalledTimes(1);

    // Re-open and dismiss with Escape key
    fireEvent.click(spanBtn);
    expect(screen.getByTestId("waterfall-span-detail")).toBeDefined();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("waterfall-span-detail")).toBeNull();
  });

  it("ignores global 1/2/3 shortcuts on interactive elements and when TraceInspector is collapsed", async () => {
    window.history.replaceState(null, "", "/");
    render(<App demoMode={true} />);

    // Start a demo trace so TraceInspector renders
    const playBtn = screen.getAllByRole("button", { name: /Play Demo/i })[0];
    if (playBtn) fireEvent.click(playBtn);

    const flowTab = await screen.findByRole("tab", { name: "Flow" });
    expect(flowTab.getAttribute("aria-selected")).toBe("true");

    // Pressing "2" on a focused button (interactive target) must be ignored
    const compareBtn = screen.getByRole("button", { name: "Compare Patterns" });
    compareBtn.focus();
    fireEvent.keyDown(compareBtn, { key: "2" });
    expect(
      screen.getByRole("tab", { name: "Flow" }).getAttribute("aria-selected"),
    ).toBe("true");

    // Pressing "2" on document body switches to Waterfall when inspector is expanded
    fireEvent.keyDown(document.body, { key: "2" });
    expect(
      screen
        .getByRole("tab", { name: "Waterfall" })
        .getAttribute("aria-selected"),
    ).toBe("true");

    // Collapse TraceInspector -> pressing "3" on body must be ignored
    const collapseBtn = screen.getByRole("button", {
      name: /Trace Inspector/i,
    });
    fireEvent.click(collapseBtn);
    expect(collapseBtn.getAttribute("aria-expanded")).toBe("false");

    fireEvent.keyDown(document.body, { key: "3" });
    // Expand again -> should still be on Waterfall (not Events)
    fireEvent.click(collapseBtn);
    expect(
      screen
        .getByRole("tab", { name: "Waterfall" })
        .getAttribute("aria-selected"),
    ).toBe("true");
  });

  it("disambiguates same-pattern (A)/(B) in TraceComparisonLab, uses canonical dropdown labels, and recovers from load failures via Retry", async () => {
    const loadSpy = vi
      .spyOn(demoTracesModule, "loadDemoTracesForPattern")
      .mockRejectedValueOnce(new Error("Simulated chunk failure"));

    render(
      <TraceComparisonLab
        leftPattern="pipeline"
        rightPattern="pipeline"
        onChangePair={vi.fn()}
        onExplorePattern={vi.fn()}
      />,
    );

    // Wait for alert with working Retry button
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Simulated chunk failure");
    const retryBtn = screen.getByRole("button", { name: "Retry" });

    // Confirm Pattern A dropdown uses canonical display names ("Map-Reduce", not "map-reduce")
    const patternASelect = screen.getByLabelText("Pattern A");
    const optionTexts = Array.from(patternASelect.querySelectorAll("option")).map(
      (opt) => opt.textContent,
    );
    expect(optionTexts).toContain("Map-Reduce");
    expect(optionTexts).toContain("Router");
    expect(optionTexts).not.toContain("map-reduce");

    // Restore real loader and click Retry -> recovers cleanly and disambiguates Pipeline (A) vs Pipeline (B)
    loadSpy.mockRestore();
    fireEvent.click(retryBtn);

    await waitFor(() => {
      expect(screen.getAllByText("Pipeline (A)").length).toBeGreaterThanOrEqual(
        2,
      );
      expect(screen.getAllByText("Pipeline (B)").length).toBeGreaterThanOrEqual(
        2,
      );
    });
  });

  it("does not re-fire a failed pattern load when the sibling pattern loads in TraceComparisonLab", async () => {
    const realLoader = demoTracesModule.loadDemoTracesForPattern;
    let failedCalls = 0;
    const loadSpy = vi
      .spyOn(demoTracesModule, "loadDemoTracesForPattern")
      .mockImplementation(async (pattern: string) => {
        if (pattern === "debate") {
          failedCalls += 1;
          throw new Error("Debate chunk offline");
        }
        return realLoader(pattern);
      });

    render(
      <TraceComparisonLab
        leftPattern="debate"
        rightPattern="router"
        onChangePair={vi.fn()}
        onExplorePattern={vi.fn()}
      />,
    );

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Debate chunk offline");

    // Wait briefly to confirm router completing does not re-trigger debate fetch
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(failedCalls).toBe(1);

    // Explicit Retry triggers a fresh load and recovers
    loadSpy.mockRestore();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => {
      expect(screen.queryByRole("alert")).toBeNull();
      expect(
        screen.getByText(/Head-to-Head Telemetry Takeaways/i),
      ).toBeDefined();
    });
  });

  it("persists Compare scenario selections in URL and Copy link", async () => {
    window.history.replaceState(
      null,
      "",
      "/?view=compare&compare=pipeline,supervisor",
    );
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    render(<App demoMode={true} />);

    const scenarioB = await screen.findByLabelText("Scenario B");
    await waitFor(() => {
      expect(scenarioB.querySelectorAll("option").length).toBeGreaterThanOrEqual(
        2,
      );
    });

    const secondOption = scenarioB.querySelectorAll("option")[1];
    expect(secondOption).toBeDefined();
    if (secondOption) {
      fireEvent.change(scenarioB, { target: { value: secondOption.value } });
    }

    await waitFor(() => {
      expect(window.location.search).toContain("traces=");
    });

    fireEvent.click(screen.getByRole("button", { name: /Copy link/i }));
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining("traces="));
  });

  it("preserves static Demo UX (scenario buttons + Pattern Dock, zero #prompt-input/textarea) and Live UX (#prompt-input)", async () => {
    window.history.replaceState(null, "", "/");
    const { container, unmount } = render(<App demoMode={true} />);

    // Demo mode: NEVER renders #prompt-input or any <textarea>
    expect(container.querySelector("#prompt-input")).toBeNull();
    expect(container.querySelector("textarea")).toBeNull();
    expect(screen.queryByLabelText("Prompt input")).toBeNull();
    expect(
      screen.getByRole("group", { name: "Pattern selector" }),
    ).toBeDefined();
    expect(
      screen.getAllByRole("button", { name: /Play Demo/i }).length,
    ).toBeGreaterThanOrEqual(1);
    expect(
      screen.getAllByRole("button", { name: "Clean billing route" }).length,
    ).toBeGreaterThanOrEqual(1);

    unmount();

    // Live mode: renders #prompt-input textarea alongside Pattern Dock
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify([{ name: "router", description: "Routes requests" }]),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    const liveView = render(<App demoMode={false} />);
    expect(liveView.container.querySelector("#prompt-input")).not.toBeNull();
    expect(liveView.container.querySelector("textarea")).not.toBeNull();
    expect(
      await screen.findByRole("group", { name: "Pattern selector" }),
    ).toBeDefined();
  });

  it("resyncs PatternSelector catalog when demoMode prop changes dynamically", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify([{ name: "router", description: "Live router" }]),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const { rerender } = render(
      <PatternSelector
        selected="router"
        onSelect={vi.fn()}
        demoMode={false}
      />,
    );

    await waitFor(() => {
      expect(screen.getAllByRole("button")).toHaveLength(1);
    });

    // Switching dynamically to demoMode={true} exposes all 7 catalog patterns
    rerender(
      <PatternSelector selected="router" onSelect={vi.fn()} demoMode={true} />,
    );
    expect(screen.getAllByRole("button")).toHaveLength(7);
  });

  it("clears Jump to bottom automatically when messages shrink back into view", async () => {
    const initialMessages: ChatMessage[] = [
      { id: "u-1", content: "Prompt", isUser: true },
      {
        id: "a-1",
        stepIndex: 0,
        agent: "router",
        role: "classifier",
        content: "Long output 1",
        isStreaming: false,
      },
      {
        id: "a-2",
        stepIndex: 1,
        agent: "billing",
        role: "specialist",
        content: "Long output 2",
        isStreaming: false,
      },
    ];

    const { container, rerender } = render(
      <Chat
        messages={initialMessages}
        isStreaming={false}
        error={null}
        selectedPattern="router"
      />,
    );

    const scroller = container.querySelector(".overflow-y-auto");
    expect(scroller).not.toBeNull();
    if (!scroller) return;

    // Simulate tall overflow scrolled near top -> Jump to bottom appears
    Object.defineProperty(scroller, "scrollHeight", {
      value: 1000,
      configurable: true,
    });
    Object.defineProperty(scroller, "clientHeight", {
      value: 400,
      configurable: true,
    });
    Object.defineProperty(scroller, "scrollTop", {
      value: 0,
      writable: true,
      configurable: true,
    });
    fireEvent.scroll(scroller);
    expect(screen.getByRole("button", { name: "Jump to bottom" })).toBeDefined();

    // Simulate scrubbing backward so messages fit without overflow
    Object.defineProperty(scroller, "scrollHeight", {
      value: 350,
      configurable: true,
    });
    rerender(
      <Chat
        messages={[initialMessages[0]!]}
        isStreaming={false}
        error={null}
        selectedPattern="router"
      />,
    );

    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Jump to bottom" })).toBeNull();
    });
  });

  it("clears Chat Jump to bottom across A -> B -> A pattern switches", async () => {
    const messages: ChatMessage[] = [
      { id: "u-1", content: "Question", isUser: true },
      {
        id: "a-1",
        stepIndex: 0,
        agent: "router",
        role: "classifier",
        content: "Long answer",
        isStreaming: false,
      },
    ];

    const { container, rerender } = render(
      <Chat
        messages={messages}
        isStreaming={false}
        error={null}
        selectedPattern="router"
      />,
    );

    const scroller = container.querySelector(".overflow-y-auto");
    expect(scroller).not.toBeNull();
    if (!scroller) return;

    Object.defineProperty(scroller, "scrollHeight", {
      value: 1000,
      configurable: true,
    });
    Object.defineProperty(scroller, "clientHeight", {
      value: 400,
      configurable: true,
    });
    Object.defineProperty(scroller, "scrollTop", {
      value: 0,
      writable: true,
      configurable: true,
    });
    fireEvent.scroll(scroller);
    expect(screen.getByRole("button", { name: "Jump to bottom" })).toBeDefined();

    // Switch router -> pipeline -> router without firing a scroll event
    rerender(
      <Chat
        messages={messages}
        isStreaming={false}
        error={null}
        selectedPattern="pipeline"
      />,
    );
    rerender(
      <Chat
        messages={messages}
        isStreaming={false}
        error={null}
        selectedPattern="router"
      />,
    );

    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Jump to bottom" })).toBeNull();
    });
  });

  it("disables TraceInspector step scrubber controls during active Live SSE streaming", () => {
    const nodes: TraceNode[] = [
      {
        stepIndex: 0,
        agent: "researcher",
        role: "research",
        status: "done",
        startOffsetMs: 0,
        endOffsetMs: 120,
        durationMs: 120,
      },
      {
        stepIndex: 1,
        agent: "writer",
        role: "writer",
        status: "running",
        startOffsetMs: 130,
      },
    ];
    const events: RecordedStreamEvent[] = [
      {
        index: 0,
        elapsedMs: 0,
        event: { type: "agent_start", agent: "researcher", role: "research" },
      },
      {
        index: 1,
        elapsedMs: 120,
        event: {
          type: "agent_end",
          agent: "researcher",
          durationMs: 120,
          usage: { inputTokens: 10, outputTokens: 20 },
        },
      },
      {
        index: 2,
        elapsedMs: 130,
        event: { type: "agent_start", agent: "writer", role: "writer" },
      },
    ];

    render(
      <TraceInspector
        pattern="pipeline"
        traceNodes={nodes}
        traceEdges={[]}
        recordedEvents={events}
        isStreaming={true}
        totalUsage={null}
        runDurationMs={130}
        activeTab="flow"
        onTabChange={vi.fn()}
        isPlaybackActive={false}
        isPaused={false}
        canReplay={false}
        speed={1}
        currentStep={1}
        totalSteps={1}
        onTogglePause={vi.fn()}
        onReplay={vi.fn()}
        onSkipToEnd={vi.fn()}
        onSpeedChange={vi.fn()}
        onScrubToStep={vi.fn()}
      />,
    );

    const stepBack = screen.getByRole("button", { name: "Step backward" });
    const stepForward = screen.getByRole("button", { name: "Step forward" });
    const slider = screen.getByRole("slider", { name: "Scrub execution steps" });
    expect((stepBack as HTMLButtonElement).disabled).toBe(true);
    expect((stepForward as HTMLButtonElement).disabled).toBe(true);
    expect((slider as HTMLInputElement).disabled).toBe(true);
  });

  it("closes Waterfall span detail drawer when replaying via global Space shortcut", async () => {
    window.history.replaceState(
      null,
      "",
      "/?pattern=router&trace=router-billing-invoice&tab=waterfall",
    );
    render(<App demoMode={true} />);

    // Wait for playback to start, then skip to completion
    const skipBtn = await screen.findByRole("button", { name: "Skip" });
    fireEvent.click(skipBtn);

    const spanBtn = await screen.findByRole("button", {
      name: /Step 1, router, completed/i,
    });
    fireEvent.click(spanBtn);
    expect(screen.getByTestId("waterfall-span-detail")).toBeDefined();

    // Blur the span button so Space triggers global replay shortcut
    spanBtn.blur();
    fireEvent.keyDown(document.body, { key: " ", code: "Space" });

    await waitFor(() => {
      expect(screen.queryByTestId("waterfall-span-detail")).toBeNull();
    });
  });

  it("clears pendingHydrationTrace on popstate back to already-loaded trace and on Stop", async () => {
    window.history.replaceState(
      null,
      "",
      "/?pattern=router&trace=router-billing-invoice",
    );
    render(<App demoMode={true} />);

    // Click Stop while streaming -> must clear ?trace= from URL cleanly
    const stopBtn = await screen.findByRole("button", { name: "Stop streaming" });
    fireEvent.click(stopBtn);

    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Stop streaming" })).toBeNull();
    });

    // Now run trace to completion, switch to pipeline, then popstate back to router+trace
    fireEvent.click(
      screen.getAllByRole("button", { name: "Clean billing route" })[0]!,
    );
    const skipBtn = await screen.findByRole("button", { name: "Skip" });
    fireEvent.click(skipBtn);
    await waitFor(() => {
      expect(window.location.search).toContain("trace=router-billing-invoice");
    });

    fireEvent.click(screen.getByRole("button", { name: "Pipeline" }));
    await waitFor(() => {
      expect(window.location.search).toBe("?pattern=pipeline");
    });

    window.history.replaceState(
      null,
      "",
      "/?pattern=router&trace=router-billing-invoice",
    );
    fireEvent(window, new PopStateEvent("popstate"));

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Router" }).getAttribute("aria-pressed"),
      ).toBe("true");
    });

    // Playing a different scenario afterward must not be hijacked back to router-billing-invoice
    fireEvent.click(
      screen.getAllByRole("button", { name: "Technical issue" })[0]!,
    );
    await waitFor(() => {
      expect(window.location.search).toContain("trace=router-technical-upload");
    });
  });
});

describe("Chat, TraceInspector, and App shell interactions", () => {
  it("resumes mid-run from current step via Resume button and global Space after Stop instead of restarting", async () => {
    window.history.replaceState(null, "", "/?pattern=pipeline");
    vi.useFakeTimers();

    try {
      render(<App demoMode={true} />);

      const playButtons = screen.getAllByRole("button", { name: /Play Demo/i });
      fireEvent.click(playButtons[0]!);

      // Wait for async demo trace loader to resolve and advance until step 1/3 completes
      await vi.advanceTimersByTimeAsync(2600);

      expect(screen.getByText(/Step [12]\/3/)).toBeDefined();
      const stepBeforeStop = screen.getByText(/Step [12]\/3/).textContent;

      // Click Stop mid-run
      fireEvent.click(screen.getByRole("button", { name: "Stop streaming" }));
      expect(screen.queryByRole("button", { name: "Stop streaming" })).toBeNull();

      // Resume button appears alongside Replay; clicking Resume continues from current step (not 0/3)
      const resumeBtn = screen.getByRole("button", { name: "Resume" });
      fireEvent.click(resumeBtn);
      expect(screen.getByText(stepBeforeStop!)).toBeDefined();
      expect(screen.getByRole("button", { name: "Pause" })).toBeDefined();

      // Stop again, blur controls, and press Space -> must resume from current step (not reset to Step 0/3)
      fireEvent.click(screen.getByRole("button", { name: "Stop streaming" }));
      expect(screen.getByRole("button", { name: "Resume" })).toBeDefined();
      (document.activeElement as HTMLElement | null)?.blur?.();

      fireEvent.keyDown(document.body, { key: " ", code: "Space" });
      expect(screen.getByRole("button", { name: "Pause" })).toBeDefined();
      expect(screen.queryByText("Step 0/3")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not push spurious history on Live initial auto-select and does not re-inject stale trace on popstate back to trace-less Explore URL", async () => {
    // Part 1: Live-mode initial auto-select uses replaceState, never pushState
    window.history.replaceState(null, "", "/");
    const pushSpy = vi.spyOn(window.history, "pushState");
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify([
          { name: "router", description: "Routes requests" },
          { name: "pipeline", description: "Sequential stages" },
        ]),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const live = render(<App demoMode={false} />);
    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Router" }).getAttribute("aria-pressed"),
      ).toBe("true");
    });
    expect(pushSpy).not.toHaveBeenCalled();
    expect(window.location.search).toBe("?pattern=router");
    live.unmount();
    pushSpy.mockClear();

    // Part 2: popstate back to trace-less Explore URL never re-injects stale activeTraceId
    window.history.replaceState(null, "", "/");
    render(<App demoMode={true} />);

    fireEvent.click(
      screen.getAllByRole("button", { name: "Clean billing route" })[0]!,
    );
    const skipBtn = await screen.findByRole("button", { name: "Skip" });
    fireEvent.click(skipBtn);

    await waitFor(() => {
      expect(window.location.search).toContain("trace=router-billing-invoice");
    });

    fireEvent.click(screen.getByRole("button", { name: "Pipeline" }));
    await waitFor(() => {
      expect(window.location.search).toBe("?pattern=pipeline");
    });

    // Browser Back to trace-less Explore URL /?pattern=router
    window.history.replaceState(null, "", "/?pattern=router");
    fireEvent(window, new PopStateEvent("popstate"));

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Router" }).getAttribute("aria-pressed"),
      ).toBe("true");
    });
    expect(window.location.search).toBe("?pattern=router");
    expect(window.location.search).not.toContain("trace=");

    // Subsequent minor tweak (switching inspector tab) still syncs URL cleanly
    fireEvent.click(screen.getByRole("tab", { name: "Waterfall" }));
    await waitFor(() => {
      expect(window.location.search).toContain("tab=waterfall");
    });
  });

  it("ignores Space/ArrowLeft inside focused Events tabpanel and on hidden mobile Learn pane, and moves focus on 1-3 tab switch from inside tabpanel", async () => {
    const origInnerWidth = window.innerWidth;
    window.history.replaceState(
      null,
      "",
      "/?pattern=router&trace=router-billing-invoice&tab=events",
    );

    try {
      Object.defineProperty(window, "innerWidth", {
        value: 1280,
        writable: true,
        configurable: true,
      });

      render(<App demoMode={true} />);

      const skipBtn = await screen.findByRole("button", { name: "Skip" });
      fireEvent.click(skipBtn);

      await waitFor(() => {
        expect(screen.getByText("Step 2/2")).toBeDefined();
      });

      const eventsPanel = screen.getByRole("tabpanel", { name: /Events/i });
      const eventLog = within(eventsPanel).getByRole("region", {
        name: "Protocol event log",
      });
      eventLog.focus();

      // Space & ArrowLeft inside focused Events log must NOT replay or scrub
      fireEvent.keyDown(eventLog, { key: " ", code: "Space" });
      fireEvent.keyDown(eventLog, { key: "ArrowLeft" });
      expect(screen.queryByRole("button", { name: "Pause" })).toBeNull();
      expect(screen.getByText("Step 2/2")).toBeDefined();

      // ArrowLeft inside PatternSelector [data-arrow-nav="true"] moves dock focus without scrubbing trace steps
      const patternGroup = screen.getByRole("group", {
        name: "Pattern selector",
      });
      const routerDockBtn = within(patternGroup).getByRole("button", {
        name: "Router",
      });
      routerDockBtn.focus();
      fireEvent.keyDown(routerDockBtn, { key: "ArrowRight" });
      expect(document.activeElement).toBe(
        within(patternGroup).getByRole("button", { name: "Pipeline" }),
      );
      expect(screen.getByText("Step 2/2")).toBeDefined();

      // Pressing "2" directly on the focused Events log region switches to Waterfall and moves focus to Waterfall tab
      eventLog.focus();
      fireEvent.keyDown(eventLog, { key: "2" });
      const waterfallTab = screen.getByRole("tab", { name: "Waterfall" });
      expect(waterfallTab.getAttribute("aria-selected")).toBe("true");
      await waitFor(() => {
        expect(document.activeElement).toBe(waterfallTab);
      });

      // On narrow mobile viewport (<1024px) while Learn pane is active, Space must NOT trigger hidden Playground replay
      Object.defineProperty(window, "innerWidth", {
        value: 375,
        writable: true,
        configurable: true,
      });
      fireEvent.click(screen.getByRole("button", { name: "Learn" }));
      (document.activeElement as HTMLElement | null)?.blur?.();

      fireEvent.keyDown(document.body, { key: " ", code: "Space" });
      fireEvent.keyDown(document.body, { key: "ArrowLeft" });
      expect(screen.queryByRole("button", { name: "Pause" })).toBeNull();
      expect(screen.getByText("Step 2/2")).toBeDefined();
      expect(
        screen.getByRole("button", { name: "Learn" }).getAttribute("aria-pressed"),
      ).toBe("true");
    } finally {
      Object.defineProperty(window, "innerWidth", {
        value: origInnerWidth,
        writable: true,
        configurable: true,
      });
    }
  });

  it("handles MessageBubble clipboard fallback, copy failure feedback, and calm Paused badge when paused mid-stream", async () => {
    const origClipboard = navigator.clipboard;
    const origExecCommand = document.execCommand;

    try {
      // Clipboard API rejects -> falls back to execCommand("copy")
      Object.defineProperty(navigator, "clipboard", {
        value: {
          writeText: vi.fn().mockRejectedValue(new Error("Permission denied")),
        },
        configurable: true,
      });
      const execCommandMock = vi.fn().mockReturnValue(true);
      Object.defineProperty(document, "execCommand", {
        value: execCommandMock,
        configurable: true,
      });

      const msg: AgentMessage = {
        id: "m-fallback",
        stepIndex: 0,
        agent: "billing",
        role: "specialist",
        content: "Refund approved",
        isStreaming: false,
      };

      const { rerender, container } = render(<MessageBubble message={msg} />);

      fireEvent.click(
        screen.getByRole("button", { name: "Copy billing response" }),
      );
      await waitFor(() => {
        expect(screen.getByText("Copied")).toBeDefined();
        expect(screen.getByRole("status").textContent).toBe(
          "Copied billing response to clipboard",
        );
      });
      expect(execCommandMock).toHaveBeenCalledWith("copy");

      // Both clipboard API and execCommand fail -> shows visible Failed + SR announcement
      execCommandMock.mockReturnValue(false);
      fireEvent.click(
        screen.getByRole("button", { name: "Copy billing response" }),
      );
      await waitFor(() => {
        expect(screen.getByText("Failed")).toBeDefined();
        expect(screen.getByRole("status").textContent).toBe(
          "Unable to copy billing response",
        );
      });

      // Paused mid-stream on parallel trace -> shows calm Paused badge, NO blinking caret or pulse dots
      rerender(
        <MessageBubble
          message={{
            ...msg,
            id: "m-paused",
            content: "Partial parallel output",
            isStreaming: true,
          }}
          isRunStreaming={false}
        />,
      );
      expect(screen.getByText("Paused")).toBeDefined();
      expect(container.querySelector(".prose-chat-streaming")).toBeNull();
      expect(container.querySelector(".animate-pulse")).toBeNull();
    } finally {
      Object.defineProperty(navigator, "clipboard", {
        value: origClipboard,
        configurable: true,
      });
      Object.defineProperty(document, "execCommand", {
        value: origExecCommand,
        configurable: true,
      });
    }
  });

  it("handles App Share link fallback and failure feedback, resets share status on pattern/view change, and restores focus on cross-view CTAs", async () => {
    const origClipboard = navigator.clipboard;
    const origExecCommand = document.execCommand;
    window.history.replaceState(
      null,
      "",
      "/?pattern=router&trace=router-billing-invoice",
    );

    try {
      Object.defineProperty(navigator, "clipboard", {
        value: {
          writeText: vi.fn().mockRejectedValue(new Error("Clipboard blocked")),
        },
        configurable: true,
      });
      const execCommandMock = vi.fn().mockReturnValue(false);
      Object.defineProperty(document, "execCommand", {
        value: execCommandMock,
        configurable: true,
      });

      render(<App demoMode={true} />);

      const skipBtn = await screen.findByRole("button", { name: "Skip" });
      fireEvent.click(skipBtn);

      const shareBtn = await screen.findByRole("button", {
        name: "Share link",
      });
      fireEvent.click(shareBtn);

      await waitFor(() => {
        expect(shareBtn.textContent).toBe("Failed");
      });
      expect(
        screen
          .getAllByRole("status")
          .some((el) => el.textContent === "Unable to copy shareable link"),
      ).toBe(true);

      // Switching pattern resets shareStatus back to idle
      fireEvent.click(screen.getByRole("button", { name: "Pipeline" }));
      await waitFor(() => {
        expect(
          screen
            .getAllByRole("status")
            .every((el) => el.textContent !== "Unable to copy shareable link"),
        ).toBe(true);
      });

      // Fallback succeeds via execCommand when clipboard API rejects
      execCommandMock.mockReturnValue(true);
      fireEvent.click(screen.getByRole("button", { name: "Router" }));
      const shareBtnAfterReturn = await screen.findByRole("button", {
        name: "Share link",
      });
      expect(shareBtnAfterReturn.textContent).toBe("Share");
      fireEvent.click(shareBtnAfterReturn);
      await waitFor(() => {
        expect(shareBtnAfterReturn.textContent).toBe("Copied!");
        expect(
          screen
            .getAllByRole("status")
            .some((el) => el.textContent === "Shareable link copied to clipboard"),
        ).toBe(true);
      });

      // Cross-view CTA from LearnView ("vs. ...") enters Compare and moves focus to Compare <main>
      const vsButton = screen.getAllByRole("button", { name: /^vs\./i })[0]!;
      vsButton.focus();
      fireEvent.click(vsButton);
      expect(
        await screen.findByText(/Which pattern fits your use case/i),
      ).toBeDefined();
      await waitFor(() => {
        expect(document.activeElement?.tagName).toBe("MAIN");
      });

      // Cross-view CTA from ComparePatternsView ("Explore ...") returns to Explore and moves focus to Explore <main>
      fireEvent.click(
        screen.getByRole("button", { name: "Parallel Execution" }),
      );
      const exploreBtn = screen.getAllByRole("button", {
        name: /^Explore /i,
      })[0]!;
      exploreBtn.focus();
      fireEvent.click(exploreBtn);
      await waitFor(() => {
        expect(
          screen.queryByText(/Which pattern fits your use case/i),
        ).toBeNull();
        expect(document.activeElement?.tagName).toBe("MAIN");
      });
    } finally {
      Object.defineProperty(navigator, "clipboard", {
        value: origClipboard,
        configurable: true,
      });
      Object.defineProperty(document, "execCommand", {
        value: origExecCommand,
        configurable: true,
      });
    }
  });

  it("preserves unchanged Compare slot trace when changing only one pattern in App", async () => {
    window.history.replaceState(
      null,
      "",
      "/?view=compare&compare=pipeline,supervisor",
    );

    render(<App demoMode={true} />);

    const scenarioA = (await screen.findByLabelText(
      "Scenario A",
    )) as HTMLSelectElement;
    const scenarioB = (await screen.findByLabelText(
      "Scenario B",
    )) as HTMLSelectElement;
    await waitFor(() => {
      expect(scenarioA.options.length).toBeGreaterThanOrEqual(2);
      expect(scenarioB.options.length).toBeGreaterThanOrEqual(2);
    });

    const chosenLeftTrace = scenarioA.options[1]!.value;
    fireEvent.change(scenarioA, { target: { value: chosenLeftTrace } });

    await waitFor(() => {
      expect(window.location.search).toContain(chosenLeftTrace);
    });

    // Change only Pattern B -> Pattern A's selected scenario must remain preserved
    const patternBSelect = screen.getByLabelText("Pattern B");
    fireEvent.change(patternBSelect, { target: { value: "router" } });

    await waitFor(() => {
      expect(
        new URLSearchParams(window.location.search).get("compare"),
      ).toBe("pipeline,router");
    });
    expect(
      (screen.getByLabelText("Scenario A") as HTMLSelectElement).value,
    ).toBe(chosenLeftTrace);
  });

  it("resets Compare view Copy link feedback immediately when compare pair, swap, scenario, or goal changes", async () => {
    const origClipboard = navigator.clipboard;
    window.history.replaceState(
      null,
      "",
      "/?view=compare&compare=pipeline,supervisor",
    );

    try {
      const writeText = vi.fn().mockResolvedValue(undefined);
      Object.defineProperty(navigator, "clipboard", {
        value: { writeText },
        configurable: true,
      });

      render(<App demoMode={true} />);

      const scenarioA = (await screen.findByLabelText(
        "Scenario A",
      )) as HTMLSelectElement;
      const scenarioB = (await screen.findByLabelText(
        "Scenario B",
      )) as HTMLSelectElement;
      await waitFor(() => {
        expect(scenarioA.options.length).toBeGreaterThanOrEqual(2);
        expect(scenarioB.options.length).toBeGreaterThanOrEqual(2);
      });

      // Copy link -> Copied!, then changing Pattern B immediately resets to Copy link
      fireEvent.click(screen.getByRole("button", { name: "Copy link" }));
      await waitFor(() => {
        expect(screen.getByRole("button", { name: "Copied!" })).toBeDefined();
      });

      fireEvent.change(screen.getByLabelText("Pattern B"), {
        target: { value: "router" },
      });
      expect(screen.getByRole("button", { name: "Copy link" })).toBeDefined();
      expect(screen.queryByRole("button", { name: "Copied!" })).toBeNull();

      // Copy link -> Copied!, then Swap A / B immediately resets to Copy link
      fireEvent.click(screen.getByRole("button", { name: "Copy link" }));
      await waitFor(() => {
        expect(screen.getByRole("button", { name: "Copied!" })).toBeDefined();
      });

      fireEvent.click(screen.getByRole("button", { name: /Swap A \/ B/i }));
      expect(screen.getByRole("button", { name: "Copy link" })).toBeDefined();
      expect(screen.queryByRole("button", { name: "Copied!" })).toBeNull();

      // Copy link -> Copied!, then changing Goal filter immediately resets to Copy link
      fireEvent.click(screen.getByRole("button", { name: "Copy link" }));
      await waitFor(() => {
        expect(screen.getByRole("button", { name: "Copied!" })).toBeDefined();
      });

      fireEvent.click(
        screen.getByRole("button", { name: "Parallel Execution" }),
      );
      expect(screen.getByRole("button", { name: "Copy link" })).toBeDefined();
      expect(screen.queryByRole("button", { name: "Copied!" })).toBeNull();

      // Copy link -> Copied!, then changing Scenario A immediately resets to Copy link
      const updatedScenarioA = screen.getByLabelText(
        "Scenario A",
      ) as HTMLSelectElement;
      await waitFor(() => {
        expect(updatedScenarioA.options.length).toBeGreaterThanOrEqual(2);
      });
      const alternateScenario = Array.from(updatedScenarioA.options).find(
        (opt) => opt.value !== updatedScenarioA.value,
      );
      expect(alternateScenario).toBeDefined();

      fireEvent.click(screen.getByRole("button", { name: "Copy link" }));
      await waitFor(() => {
        expect(screen.getByRole("button", { name: "Copied!" })).toBeDefined();
      });

      fireEvent.change(updatedScenarioA, {
        target: { value: alternateScenario!.value },
      });
      expect(screen.getByRole("button", { name: "Copy link" })).toBeDefined();
      expect(screen.queryByRole("button", { name: "Copied!" })).toBeNull();
    } finally {
      Object.defineProperty(navigator, "clipboard", {
        value: origClipboard,
        configurable: true,
      });
    }
  });

  it("preserves Live-mode unsent prompt draft across Explore -> Compare Patterns -> Explore", async () => {
    window.history.replaceState(null, "", "/?pattern=router");
    vi.spyOn(globalThis, "fetch").mockImplementation(() =>
      Promise.resolve(
        new Response(
          JSON.stringify([
            { name: "router", description: "Routes requests" },
            { name: "pipeline", description: "Sequential stages" },
          ]),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );

    render(<App demoMode={false} />);

    const textarea = (await screen.findByLabelText(
      "Prompt input",
    )) as HTMLTextAreaElement;
    fireEvent.change(textarea, {
      target: { value: "Unsent live draft about billing routing" },
    });
    expect(textarea.value).toBe("Unsent live draft about billing routing");

    fireEvent.click(screen.getByRole("button", { name: "Compare Patterns" }));
    expect(
      await screen.findByText(/Which pattern fits your use case/i),
    ).toBeDefined();
    expect(screen.queryByLabelText("Prompt input")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Explore" }));
    const restoredTextarea = (await screen.findByLabelText(
      "Prompt input",
    )) as HTMLTextAreaElement;
    expect(restoredTextarea.value).toBe(
      "Unsent live draft about billing routing",
    );
  });

  it("keeps Chat empty-state error visible without scrolling, disables empty buttons while streaming, hardens auto-scroll, and emits accurate lifecycle status announcements", async () => {
    // 1. Empty state + error: wrapper uses min-h-full flex-col (not h-full pushing alert off-screen)
    const { container, rerender } = render(
      <Chat
        messages={[]}
        isStreaming={false}
        error="Could not load trace"
        selectedPattern="router"
        demoMode={true}
        onPlayDemo={vi.fn()}
        onTryPrompt={vi.fn()}
      />,
    );

    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("Could not load trace");
    expect(container.querySelector(".min-h-full.flex.flex-col")).not.toBeNull();
    // Status region does NOT double-announce error
    expect(screen.getByRole("status").textContent).toBe("");

    // 2. Empty state while isStreaming=true: Play Demo & scenario buttons disabled, shows calm loading text
    rerender(
      <Chat
        messages={[]}
        isStreaming={true}
        error={null}
        selectedPattern="router"
        demoMode={true}
        onPlayDemo={vi.fn()}
        onTryPrompt={vi.fn()}
      />,
    );
    expect(screen.getByText("Starting demo trace…")).toBeDefined();
    expect(
      (screen.getByRole("button", { name: /Play Demo/i }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(
      (
        screen.getByRole("button", {
          name: "Clean billing route",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);

    // 3. Auto-scroll on error arrival & disengagement during highlightedStepIndex
    const chatMessages: ChatMessage[] = [
      { id: "u-1", content: "Hello", isUser: true },
      {
        id: "a-1",
        stepIndex: 0,
        agent: "router",
        role: "classifier",
        content: "Initial response",
        isStreaming: true,
      },
    ];
    rerender(
      <Chat
        messages={chatMessages}
        isStreaming={true}
        error={null}
        selectedPattern="router"
        currentStep={0}
        totalSteps={2}
      />,
    );

    const scroller = container.querySelector(".overflow-y-auto")!;
    Object.defineProperty(scroller, "clientHeight", {
      value: 400,
      configurable: true,
    });
    Object.defineProperty(scroller, "scrollHeight", {
      value: 900,
      configurable: true,
    });
    Object.defineProperty(scroller, "scrollTop", {
      value: 500,
      writable: true,
      configurable: true,
    });

    // Click step in TraceInspector -> highlightedStepIndex disengages auto-scroll so streaming chunk doesn't yank back to bottom
    Object.defineProperty(scroller, "scrollTop", {
      value: 100,
      writable: true,
      configurable: true,
    });
    Object.defineProperty(scroller, "scrollHeight", {
      value: 1050,
      configurable: true,
    });
    rerender(
      <Chat
        messages={[
          chatMessages[0]!,
          {
            ...(chatMessages[1] as AgentMessage),
            content: "Initial response + chunk",
          },
        ]}
        isStreaming={true}
        error={null}
        selectedPattern="router"
        highlightedStepIndex={0}
        currentStep={0}
        totalSteps={2}
      />,
    );
    expect(scroller.scrollTop).toBe(100);

    // Re-engage near bottom, then error arrives -> scrolls error banner into view
    Object.defineProperty(scroller, "scrollTop", {
      value: 650,
      writable: true,
      configurable: true,
    });
    fireEvent.scroll(scroller);
    Object.defineProperty(scroller, "scrollHeight", {
      value: 1200,
      configurable: true,
    });
    const chatStatus = () => container.querySelector('div[role="status"]')!;

    rerender(
      <Chat
        messages={chatMessages}
        isStreaming={false}
        error="Stream timed out"
        selectedPattern="router"
        highlightedStepIndex={null}
        currentStep={1}
        totalSteps={2}
      />,
    );
    expect(scroller.scrollTop).toBe(1200);
    expect(chatStatus().textContent).toBe("");

    // 4. Lifecycle status announcements: Run stopped, Paused at step X of Y, Run complete, no false Run complete on switch
    rerender(
      <Chat
        messages={chatMessages}
        isStreaming={true}
        error={null}
        selectedPattern="router"
        activeAgents={["router"]}
        currentStep={0}
        totalSteps={2}
      />,
    );
    expect(chatStatus().textContent).toBe("Running router");

    // Stop early at step 1 of 2 -> "Run stopped"
    rerender(
      <Chat
        messages={chatMessages}
        isStreaming={false}
        error={null}
        selectedPattern="router"
        currentStep={1}
        totalSteps={2}
      />,
    );
    await waitFor(() => {
      expect(chatStatus().textContent).toBe("Run stopped");
    });

    // Scrubbed / paused -> "Paused at step 1 of 2"
    rerender(
      <Chat
        messages={chatMessages}
        isStreaming={false}
        error={null}
        selectedPattern="router"
        isScrubbed={true}
        currentStep={1}
        totalSteps={2}
      />,
    );
    expect(chatStatus().textContent).toBe("Paused at step 1 of 2");

    // Resume and complete cleanly -> "Run complete"
    rerender(
      <Chat
        messages={chatMessages}
        isStreaming={true}
        error={null}
        selectedPattern="router"
        currentStep={1}
        totalSteps={2}
      />,
    );
    rerender(
      <Chat
        messages={chatMessages}
        isStreaming={false}
        error={null}
        selectedPattern="router"
        currentStep={2}
        totalSteps={2}
      />,
    );
    await waitFor(() => {
      expect(chatStatus().textContent).toBe("Run complete");
    });

    // Switching to another previously completed pattern must NOT falsely announce "Run complete"
    rerender(
      <Chat
        messages={chatMessages}
        isStreaming={false}
        error={null}
        selectedPattern="pipeline"
        currentStep={3}
        totalSteps={3}
      />,
    );
    expect(chatStatus().textContent).toBe("");
  });

  it("resets ErrorBoundary cleanly when keyed by selectedPattern", () => {
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});

    function FlakyInspector({ pattern }: { pattern: string }) {
      if (pattern === "broken") {
        throw new Error("Simulated inspector crash");
      }
      return <div>Inspector healthy for {pattern}</div>;
    }

    try {
      const { rerender } = render(
        <ErrorBoundary key="broken" name="Trace Inspector" compact>
          <FlakyInspector pattern="broken" />
        </ErrorBoundary>,
      );

      expect(screen.getByRole("alert").textContent).toContain(
        "Trace Inspector could not be rendered.",
      );

      rerender(
        <ErrorBoundary key="router" name="Trace Inspector" compact>
          <FlakyInspector pattern="router" />
        </ErrorBoundary>,
      );

      expect(screen.queryByRole("alert")).toBeNull();
      expect(screen.getByText("Inspector healthy for router")).toBeDefined();
    } finally {
      consoleErrorSpy.mockRestore();
    }
  });
});
