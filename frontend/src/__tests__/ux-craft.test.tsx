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
import { AgentFlowSummary } from "../components/AgentFlowSummary.tsx";
import { ComparePatternsView } from "../components/ComparePatternsView.tsx";
import { TraceInspector } from "../components/TraceInspector.tsx";
import {
  TokenSplitBar,
  WaterfallBarTrack,
} from "../components/TracePrimitives.tsx";
import type { RecordedStreamEvent, TraceNode } from "../types.ts";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("ComparePatternsView reduced-motion scrolling", () => {
  it("uses auto scroll behavior when prefers-reduced-motion matches and smooth otherwise", () => {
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

      render(
        <ComparePatternsView
          selectedPattern="router"
          onSelectPattern={vi.fn()}
          comparePair={["pipeline", "supervisor"]}
          onChangeComparePair={vi.fn()}
        />,
      );

      fireEvent.click(
        screen.getByRole("button", { name: "Quality Gate / Retry" }),
      );
      const compareButtons = screen.getAllByRole("button", {
        name: /^Compare\b/i,
      });
      expect(compareButtons.length).toBeGreaterThanOrEqual(1);
      if (compareButtons[0]) {
        fireEvent.click(compareButtons[0]);
      }

      expect(scrollIntoViewSpy).toHaveBeenCalledWith({
        behavior: "auto",
        block: "start",
      });

      scrollIntoViewSpy.mockClear();
      Object.defineProperty(window, "matchMedia", {
        writable: true,
        configurable: true,
        value: vi.fn().mockReturnValue({ matches: false }),
      });

      if (compareButtons[0]) {
        fireEvent.click(compareButtons[0]);
      }

      expect(scrollIntoViewSpy).toHaveBeenCalledWith({
        behavior: "smooth",
        block: "start",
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

describe("TraceInspector accessibility and focus management", () => {
  const sampleNodes: TraceNode[] = [
    {
      stepIndex: 0,
      agent: "router",
      role: "classifier",
      status: "done",
      startOffsetMs: 0,
      endOffsetMs: 250,
      durationMs: 250,
      usage: { inputTokens: 90, outputTokens: 12 },
    },
    {
      stepIndex: 1,
      agent: "billing",
      role: "specialist",
      status: "done",
      startOffsetMs: 280,
      endOffsetMs: 1180,
      durationMs: 900,
      usage: { inputTokens: 160, outputTokens: 140 },
    },
  ];

  const sampleEvents: RecordedStreamEvent[] = [
    {
      index: 0,
      elapsedMs: 0,
      event: { type: "agent_start", agent: "router", role: "classifier" },
    },
    {
      index: 1,
      elapsedMs: 250,
      event: {
        type: "agent_end",
        agent: "router",
        durationMs: 250,
        usage: { inputTokens: 90, outputTokens: 12 },
      },
    },
    {
      index: 2,
      elapsedMs: 280,
      event: { type: "agent_start", agent: "billing", role: "specialist" },
    },
    {
      index: 3,
      elapsedMs: 1180,
      event: {
        type: "agent_end",
        agent: "billing",
        durationMs: 900,
        usage: { inputTokens: 160, outputTokens: 140 },
      },
    },
  ];

  it("exposes aria-expanded on Payload button, tabIndex=0 on Events panel, and restores focus on Escape", () => {
    render(
      <TraceInspector
        pattern="router"
        traceNodes={sampleNodes}
        traceEdges={[]}
        recordedEvents={sampleEvents}
        isStreaming={false}
        totalUsage={{ inputTokens: 250, outputTokens: 152 }}
        runDurationMs={1180}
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
        onScrubToStep={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("tab", { name: "Waterfall" }));

    const billingRow = screen.getByRole("button", {
      name: /Step 2, billing, completed/i,
    });
    fireEvent.click(billingRow);

    const payloadBtn = screen.getByRole("button", { name: /Payload \(2\)/i });
    expect(payloadBtn.getAttribute("aria-expanded")).toBe("false");

    payloadBtn.focus();
    fireEvent.click(payloadBtn);
    expect(
      screen
        .getByRole("button", { name: "Hide payload" })
        .getAttribute("aria-expanded"),
    ).toBe("true");

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("waterfall-span-detail")).toBeNull();
    expect(document.activeElement).toBe(billingRow);

    fireEvent.click(screen.getByRole("tab", { name: /Events/i }));
    const eventsPanel = screen.getByRole("tabpanel", { name: /Events/i });
    const eventLog = within(eventsPanel).getByRole("region", {
      name: "Protocol event log",
    });
    expect(eventLog.getAttribute("tabindex")).toBe("0");
    expect(
      within(eventsPanel).getByLabelText("Filter protocol events"),
    ).toBeDefined();
    expect(within(eventsPanel).getByLabelText("Filter by agent")).toBeDefined();
    expect(
      within(eventsPanel).getByLabelText("Filter by event type"),
    ).toBeDefined();
    expect(within(eventsPanel).getByLabelText("Raw chunks")).toBeDefined();
  });

  it("restores focus when clicking Close span details and ignores Escape off the Waterfall tab or when collapsed", () => {
    render(
      <TraceInspector
        pattern="router"
        traceNodes={sampleNodes}
        traceEdges={[]}
        recordedEvents={sampleEvents}
        isStreaming={false}
        totalUsage={{ inputTokens: 250, outputTokens: 152 }}
        runDurationMs={1180}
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
        onScrubToStep={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("tab", { name: "Waterfall" }));

    // Sticky Waterfall column header shares the scrollable container with rows
    const headerRow = screen.getByText("Agent").closest("div");
    expect(headerRow?.className).toContain("sticky");
    expect(headerRow?.className).toContain("top-0");
    expect(headerRow?.parentElement?.className).toContain("overflow-y-auto");

    const routerRow = screen.getByRole("button", {
      name: /Step 1, router, completed/i,
    });
    fireEvent.click(routerRow);

    const closeBtn = screen.getByRole("button", {
      name: "Close span details",
    });
    closeBtn.focus();
    fireEvent.click(closeBtn);
    expect(screen.queryByTestId("waterfall-span-detail")).toBeNull();
    expect(document.activeElement).toBe(routerRow);

    // Re-open span detail, switch to Events tab, and press Escape -> must not clear or hijack focus
    fireEvent.click(routerRow);
    expect(screen.getByTestId("waterfall-span-detail")).toBeDefined();

    fireEvent.click(screen.getByRole("tab", { name: /Events/i }));
    const eventLog = screen.getByRole("region", {
      name: "Protocol event log",
    });
    eventLog.focus();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(document.activeElement).toBe(eventLog);

    // Switching back to Waterfall preserves the open span detail
    fireEvent.click(screen.getByRole("tab", { name: "Waterfall" }));
    expect(screen.getByTestId("waterfall-span-detail")).toBeDefined();

    // Collapsing TraceInspector disables Escape handling as well
    const toggleBtn = screen.getByRole("button", { name: /Trace Inspector/i });
    fireEvent.click(toggleBtn);
    toggleBtn.focus();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(document.activeElement).toBe(toggleBtn);

    fireEvent.click(toggleBtn);
    expect(screen.getByTestId("waterfall-span-detail")).toBeDefined();
  });

  it("scopes Escape handling across external editable inputs, unrelated controls, and the Waterfall panel", () => {
    render(
      <div>
        <textarea aria-label="Prompt composer" />
        <button type="button">External action</button>
        <TraceInspector
          pattern="router"
          traceNodes={sampleNodes}
          traceEdges={[]}
          recordedEvents={sampleEvents}
          isStreaming={false}
          totalUsage={{ inputTokens: 250, outputTokens: 152 }}
          runDurationMs={1180}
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
          onScrubToStep={vi.fn()}
        />
      </div>,
    );

    fireEvent.click(screen.getByRole("tab", { name: "Waterfall" }));

    const routerRow = screen.getByRole("button", {
      name: /Step 1, router, completed/i,
    });
    const promptComposer = screen.getByRole("textbox", {
      name: "Prompt composer",
    });
    const externalButton = screen.getByRole("button", {
      name: "External action",
    });

    fireEvent.click(routerRow);
    expect(screen.getByTestId("waterfall-span-detail")).toBeDefined();
    expect(routerRow.getAttribute("aria-expanded")).toBe("true");

    promptComposer.focus();
    fireEvent.keyDown(promptComposer, { key: "Escape" });
    expect(screen.getByTestId("waterfall-span-detail")).toBeDefined();
    expect(document.activeElement).toBe(promptComposer);

    externalButton.focus();
    fireEvent.keyDown(externalButton, { key: "Escape" });
    expect(screen.queryByTestId("waterfall-span-detail")).toBeNull();
    expect(routerRow.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(externalButton);

    fireEvent.click(routerRow);
    const payloadBtn = screen.getByRole("button", { name: /Payload \(2\)/i });
    payloadBtn.focus();
    fireEvent.keyDown(payloadBtn, { key: "Escape" });
    expect(screen.queryByTestId("waterfall-span-detail")).toBeNull();
    expect(document.activeElement).toBe(routerRow);
  });

  it("hides Play/Pause and Step shortcut legends during active live SSE streaming while keeping Tabs", () => {
    const { rerender } = render(
      <TraceInspector
        pattern="router"
        traceNodes={sampleNodes}
        traceEdges={[]}
        recordedEvents={sampleEvents}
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

    expect(screen.queryByText("Space")).toBeNull();
    expect(screen.queryByText("Play / Pause")).toBeNull();
    expect(screen.queryByText("←/→")).toBeNull();
    expect(screen.queryByText("Step")).toBeNull();
    expect(screen.getByText("1–3")).toBeDefined();
    expect(screen.getByText("Tabs")).toBeDefined();

    rerender(
      <TraceInspector
        pattern="router"
        traceNodes={sampleNodes}
        traceEdges={[]}
        recordedEvents={sampleEvents}
        isStreaming={false}
        totalUsage={{ inputTokens: 250, outputTokens: 152 }}
        runDurationMs={1180}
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
        onScrubToStep={vi.fn()}
      />,
    );

    expect(screen.getByText("Space")).toBeDefined();
    expect(screen.getByText("←/→")).toBeDefined();
    expect(screen.getByText("1–3")).toBeDefined();
  });
});

describe("AgentFlowSummary accessibility attributes", () => {
  it("exposes aria-pressed on flow nodes and marks decorative status dots aria-hidden without aria-label", () => {
    const nodes: TraceNode[] = [
      {
        stepIndex: 0,
        agent: "researcher",
        role: "research expert",
        status: "done",
        startOffsetMs: 0,
        endOffsetMs: 420,
        durationMs: 420,
        usage: { inputTokens: 120, outputTokens: 80 },
      },
      {
        stepIndex: 1,
        agent: "writer",
        role: "content writer",
        status: "running",
        startOffsetMs: 440,
      },
    ];

    render(
      <AgentFlowSummary
        traceNodes={nodes}
        traceEdges={[]}
        selectedStepIndex={0}
      />,
    );

    const firstNode = screen.getByRole("button", {
      name: /Step 1, researcher, completed/i,
    });
    const secondNode = screen.getByRole("button", {
      name: /Step 2, writer, running/i,
    });

    expect(firstNode.getAttribute("aria-pressed")).toBe("true");
    expect(secondNode.getAttribute("aria-pressed")).toBe("false");

    const firstDot = firstNode.querySelector("span.rounded-full");
    const secondDot = secondNode.querySelector("span.rounded-full");
    expect(firstDot?.getAttribute("aria-hidden")).toBe("true");
    expect(firstDot?.getAttribute("aria-label")).toBeNull();
    expect(secondDot?.getAttribute("aria-hidden")).toBe("true");
    expect(secondDot?.getAttribute("aria-label")).toBeNull();
  });
});

describe("TraceInspector filtering, scrubber semantics, and export resilience", () => {
  const richNodes: TraceNode[] = [
    {
      stepIndex: 0,
      agent: "router",
      role: "classifier",
      status: "done",
      startOffsetMs: 0,
      endOffsetMs: 250,
      durationMs: 250,
      usage: { inputTokens: 90, outputTokens: 12 },
    },
    {
      stepIndex: 1,
      agent: "billing",
      role: "specialist",
      status: "done",
      startOffsetMs: 280,
      endOffsetMs: 1180,
      durationMs: 900,
      usage: { inputTokens: 160, outputTokens: 140 },
    },
  ];

  const richEvents: RecordedStreamEvent[] = [
    {
      index: 0,
      elapsedMs: 0,
      event: { type: "agent_start", agent: "router", role: "classifier" },
    },
    {
      index: 1,
      elapsedMs: 120,
      event: { type: "chunk", agent: "router", content: "BILLING" },
    },
    {
      index: 2,
      elapsedMs: 250,
      event: {
        type: "agent_end",
        agent: "router",
        durationMs: 250,
        usage: { inputTokens: 90, outputTokens: 12 },
      },
    },
    {
      index: 3,
      elapsedMs: 260,
      event: {
        type: "handoff",
        from: "router",
        to: "billing",
        reason: "invoice dispute detected",
      },
    },
    {
      index: 4,
      elapsedMs: 280,
      event: { type: "agent_start", agent: "billing", role: "specialist" },
    },
    {
      index: 5,
      elapsedMs: 600,
      event: {
        type: "chunk",
        agent: "billing",
        content: "Applied credit adjustment to your invoice.",
      },
    },
    {
      index: 6,
      elapsedMs: 1180,
      event: {
        type: "agent_end",
        agent: "billing",
        durationMs: 900,
        usage: { inputTokens: 160, outputTokens: 140 },
      },
    },
    {
      index: 7,
      elapsedMs: 1200,
      event: {
        type: "done",
        totalUsage: { inputTokens: 250, outputTokens: 152 },
      },
    },
  ];

  it("filters Events by search query, agent, and event type with distinct empty-filter state and Reset filters", () => {
    render(
      <TraceInspector
        pattern="router"
        traceNodes={richNodes}
        traceEdges={[]}
        recordedEvents={richEvents}
        isStreaming={false}
        totalUsage={{ inputTokens: 250, outputTokens: 152 }}
        runDurationMs={1200}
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
        onScrubToStep={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("tab", { name: /Events/i }));

    const searchInput = screen.getByLabelText("Filter protocol events");
    const agentSelect = screen.getByLabelText("Filter by agent");
    const typeSelect = screen.getByLabelText("Filter by event type");
    const eventLog = screen.getByRole("region", {
      name: "Protocol event log",
    });

    expect(eventLog.querySelectorAll(".grid")).toHaveLength(8);

    // Filter by agent "billing" includes handoff into billing + billing's 3 events = 4
    fireEvent.change(agentSelect, { target: { value: "billing" } });
    expect(screen.getByText("Showing 4 of 8")).toBeDefined();
    expect(eventLog.querySelectorAll(".grid")).toHaveLength(4);

    // Combine with event type "handoff"
    fireEvent.change(typeSelect, { target: { value: "handoff" } });
    expect(screen.getByText("Showing 1 of 8")).toBeDefined();
    expect(eventLog.textContent).toContain("invoice dispute detected");

    // Combine with case-insensitive search matching reason
    fireEvent.change(searchInput, { target: { value: "DISPUTE" } });
    expect(screen.getByText("Showing 1 of 8")).toBeDefined();

    // Non-matching search shows distinct empty-filter message (never "No protocol events yet.")
    fireEvent.change(searchInput, { target: { value: "zzznomatch" } });
    expect(screen.getByText("Showing 0 of 8")).toBeDefined();
    expect(
      within(eventLog).getByText("No events match your current filters."),
    ).toBeDefined();
    expect(within(eventLog).queryByText("No protocol events yet.")).toBeNull();

    // Reset filters restores all rows and clears inputs
    fireEvent.click(screen.getByRole("button", { name: "Reset filters" }));
    expect(eventLog.querySelectorAll(".grid")).toHaveLength(8);
    expect((searchInput as HTMLInputElement).value).toBe("");
    expect((agentSelect as HTMLSelectElement).value).toBe("all");
    expect((typeSelect as HTMLSelectElement).value).toBe("all");
    expect(screen.queryByText(/Showing \d+ of/)).toBeNull();
  });

  it("exposes descriptive scrubber aria-valuetext, links Payload aria-controls, keeps Span Detail closed after scrub-away and scrub-back, and bounds mobile heights", async () => {
    const onScrubToStep = vi.fn();
    const { container, rerender } = render(
      <TraceInspector
        pattern="router"
        traceNodes={richNodes}
        traceEdges={[]}
        recordedEvents={richEvents}
        isStreaming={false}
        totalUsage={{ inputTokens: 250, outputTokens: 152 }}
        runDurationMs={1200}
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

    const slider = screen.getByRole("slider", { name: "Scrub execution steps" });
    expect(slider.getAttribute("aria-valuetext")).toBe("Step 2 of 2 — billing");

    // Collapsible inspector body uses responsive dvh cap so Chat is never crushed
    const bodyEl = container.querySelector('[id$="-body"]');
    expect(bodyEl?.className).toContain("max-h-[42dvh]");
    expect(bodyEl?.className).toContain("[@media(max-height:560px)]:max-h-[28dvh]");
    expect(bodyEl?.className).toContain("lg:max-h-[50dvh]");

    // Open Waterfall, inspect step 2, verify Payload aria-controls links to <pre id>
    fireEvent.click(screen.getByRole("tab", { name: "Waterfall" }));
    const waterfallScroller = container.querySelector(
      '[role="tabpanel"] > div',
    );
    expect(waterfallScroller?.className).toContain("max-h-36");
    expect(waterfallScroller?.className).toContain("sm:max-h-56");

    fireEvent.click(
      screen.getByRole("button", { name: /Step 2, billing, completed/i }),
    );
    const payloadBtn = screen.getByRole("button", { name: /Payload \(2\)/i });
    const controlsId = payloadBtn.getAttribute("aria-controls");
    expect(controlsId).toBeTruthy();
    const hiddenPayloadPre = controlsId
      ? document.getElementById(controlsId)
      : null;
    expect(hiddenPayloadPre?.tagName).toBe("PRE");
    expect(hiddenPayloadPre?.hidden).toBe(true);

    fireEvent.click(payloadBtn);
    const payloadPre = controlsId ? document.getElementById(controlsId) : null;
    expect(payloadPre?.tagName).toBe("PRE");
    expect(payloadPre?.hidden).toBe(false);

    // Scrub backward via UI control -> Span Detail closes and stays closed when scrubbing back
    fireEvent.click(screen.getByRole("button", { name: "Step backward" }));
    expect(onScrubToStep).toHaveBeenCalledWith(1);
    expect(screen.queryByTestId("waterfall-span-detail")).toBeNull();

    rerender(
      <TraceInspector
        pattern="router"
        traceNodes={[richNodes[0]!]}
        traceEdges={[]}
        recordedEvents={richEvents.slice(0, 3)}
        isStreaming={false}
        totalUsage={null}
        runDurationMs={250}
        isScrubbed={true}
        isPlaybackActive={false}
        isPaused={false}
        speed={1}
        canReplay={true}
        currentStep={1}
        totalSteps={2}
        onTogglePause={vi.fn()}
        onSpeedChange={vi.fn()}
        onSkipToEnd={vi.fn()}
        onReplay={vi.fn()}
        onScrubToStep={onScrubToStep}
      />,
    );
    expect(
      screen
        .getByRole("slider", { name: "Scrub execution steps" })
        .getAttribute("aria-valuetext"),
    ).toBe("Step 1 of 2 — router");

    rerender(
      <TraceInspector
        pattern="router"
        traceNodes={richNodes}
        traceEdges={[]}
        recordedEvents={richEvents}
        isStreaming={false}
        totalUsage={{ inputTokens: 250, outputTokens: 152 }}
        runDurationMs={1200}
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
    expect(screen.queryByTestId("waterfall-span-detail")).toBeNull();

    // Parent-driven scrub (e.g. ArrowLeft shortcut shrinking traceNodes) also clears Span Detail
    fireEvent.click(
      screen.getByRole("button", { name: /Step 2, billing, completed/i }),
    );
    expect(screen.getByTestId("waterfall-span-detail")).toBeDefined();

    rerender(
      <TraceInspector
        pattern="router"
        traceNodes={[richNodes[0]!]}
        traceEdges={[]}
        recordedEvents={richEvents.slice(0, 3)}
        isStreaming={false}
        totalUsage={null}
        runDurationMs={250}
        isScrubbed={true}
        isPlaybackActive={false}
        isPaused={false}
        speed={1}
        canReplay={true}
        currentStep={1}
        totalSteps={2}
        onTogglePause={vi.fn()}
        onSpeedChange={vi.fn()}
        onSkipToEnd={vi.fn()}
        onReplay={vi.fn()}
        onScrubToStep={onScrubToStep}
      />,
    );
    await waitFor(() => {
      expect(screen.queryByTestId("waterfall-span-detail")).toBeNull();
    });

    rerender(
      <TraceInspector
        pattern="router"
        traceNodes={richNodes}
        traceEdges={[]}
        recordedEvents={richEvents}
        isStreaming={false}
        totalUsage={{ inputTokens: 250, outputTokens: 152 }}
        runDurationMs={1200}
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
    expect(screen.queryByTestId("waterfall-span-detail")).toBeNull();
  });

  it("keeps export live region persistently mounted, reports Export failed on download error, includes partial metadata when scrubbed, and displays Share failure state", async () => {
    const capturedBlobs: Blob[] = [];
    const createObjectUrlSpy = vi
      .spyOn(URL, "createObjectURL")
      .mockImplementation((obj: Blob | MediaSource) => {
        if (obj instanceof Blob) capturedBlobs.push(obj);
        return "blob:partial-test";
      });
    const revokeSpy = vi
      .spyOn(URL, "revokeObjectURL")
      .mockImplementation(() => {});
    const anchorClickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});

    const { rerender } = render(
      <TraceInspector
        pattern="router"
        traceNodes={[richNodes[0]!]}
        traceEdges={[]}
        recordedEvents={richEvents.slice(0, 3)}
        isStreaming={false}
        totalUsage={null}
        runDurationMs={250}
        isScrubbed={true}
        onCopyShareLink={vi.fn()}
        shareStatus="failed"
        isPlaybackActive={false}
        isPaused={false}
        speed={1}
        canReplay={true}
        currentStep={1}
        totalSteps={2}
        onTogglePause={vi.fn()}
        onSpeedChange={vi.fn()}
        onSkipToEnd={vi.fn()}
        onReplay={vi.fn()}
        onScrubToStep={vi.fn()}
      />,
    );

    // Persistently mounted status live region exists even before export
    const statusRegion = screen.getByRole("status");
    expect(statusRegion.getAttribute("aria-live")).toBe("polite");
    expect(statusRegion.textContent).toBe("");

    // Share button displays Failed when shareStatus is "failed" with Label-in-Name accessible label
    expect(
      screen.getByRole("button", { name: "Failed to copy shareable link" })
        .textContent,
    ).toBe("Failed");

    // Partial export includes isPartial + scrubNote in both JSON and Markdown
    fireEvent.click(
      screen.getByRole("button", { name: "Export trace as JSON" }),
    );
    expect(statusRegion.textContent).toBe("JSON exported");
    fireEvent.click(
      screen.getByRole("button", { name: "Export MD trace summary" }),
    );
    expect(statusRegion.textContent).toBe("Markdown exported");

    expect(capturedBlobs).toHaveLength(2);
    const jsonText = await capturedBlobs[0]!.text();
    const parsed = JSON.parse(jsonText) as {
      isPartial?: boolean;
      scrubNote?: string;
    };
    expect(parsed.isPartial).toBe(true);
    expect(parsed.scrubNote).toContain("step 1 of 2");

    const mdText = await capturedBlobs[1]!.text();
    expect(mdText).toContain("Partial snapshot at step 1 of 2");

    // Simulate download failure -> flashes "Export failed" without throwing
    createObjectUrlSpy.mockImplementation(() => {
      throw new Error("Blob URL quota exceeded");
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Export trace as JSON" }),
    );
    expect(statusRegion.textContent).toBe("Export failed");

    rerender(
      <TraceInspector
        pattern="router"
        traceNodes={[richNodes[0]!]}
        traceEdges={[]}
        recordedEvents={richEvents.slice(0, 3)}
        isStreaming={false}
        totalUsage={null}
        runDurationMs={250}
        isScrubbed={true}
        onCopyShareLink={vi.fn()}
        shareStatus="copied"
        isPlaybackActive={false}
        isPaused={false}
        speed={1}
        canReplay={true}
        currentStep={1}
        totalSteps={2}
        onTogglePause={vi.fn()}
        onSpeedChange={vi.fn()}
        onSkipToEnd={vi.fn()}
        onReplay={vi.fn()}
        onScrubToStep={vi.fn()}
      />,
    );
    expect(
      screen.getByRole("button", { name: "Copied! Shareable link copied" })
        .textContent,
    ).toBe("Copied!");

    fireEvent.click(
      screen.getByRole("button", { name: "Export MD trace summary" }),
    );
    expect(statusRegion.textContent).toBe("Export failed");

    rerender(
      <TraceInspector
        pattern="router"
        traceNodes={[richNodes[0]!]}
        traceEdges={[]}
        recordedEvents={richEvents.slice(0, 3)}
        isStreaming={false}
        totalUsage={null}
        runDurationMs={250}
        isScrubbed={true}
        onCopyShareLink={vi.fn()}
        shareStatus="idle"
        isPlaybackActive={false}
        isPaused={false}
        speed={1}
        canReplay={true}
        currentStep={1}
        totalSteps={2}
        onTogglePause={vi.fn()}
        onSpeedChange={vi.fn()}
        onSkipToEnd={vi.fn()}
        onReplay={vi.fn()}
        onScrubToStep={vi.fn()}
      />,
    );
    expect(
      screen.getByRole("button", { name: "Share link" }).textContent,
    ).toBe("Share");

    anchorClickSpy.mockRestore();
    revokeSpy.mockRestore();
  });

  it("marks Live mid-stream exports as partial with stream-in-progress metadata", async () => {
    const capturedBlobs: Blob[] = [];
    const anchorClickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});
    const createObjectUrlSpy = vi
      .spyOn(URL, "createObjectURL")
      .mockImplementation((obj: Blob | MediaSource) => {
        if (obj instanceof Blob) capturedBlobs.push(obj);
        return "blob:live-partial";
      });
    const revokeSpy = vi
      .spyOn(URL, "revokeObjectURL")
      .mockImplementation(() => {});

    try {
      const { rerender } = render(
        <TraceInspector
          pattern="router"
          demoMode={false}
          traceNodes={[richNodes[0]!]}
          traceEdges={[]}
          recordedEvents={richEvents.slice(0, 3)}
          isStreaming={true}
          totalUsage={null}
          runDurationMs={null}
          isScrubbed={false}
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

      // Decorative pulsing dot on Live badge is aria-hidden
      const liveBadge = screen.getByText("Live");
      const liveDot = liveBadge.querySelector("span.rounded-full");
      expect(liveDot?.getAttribute("aria-hidden")).toBe("true");

      fireEvent.click(
        screen.getByRole("button", { name: "Export trace as JSON" }),
      );
      fireEvent.click(
        screen.getByRole("button", { name: "Export MD trace summary" }),
      );

      expect(capturedBlobs).toHaveLength(2);
      const liveJson = JSON.parse(await capturedBlobs[0]!.text()) as {
        isPartial?: boolean;
        scrubNote?: string;
        mode?: string;
      };
      expect(liveJson.mode).toBe("live");
      expect(liveJson.isPartial).toBe(true);
      expect(liveJson.scrubNote).toBe("Partial snapshot (stream in progress)");

      const liveMd = await capturedBlobs[1]!.text();
      expect(liveMd).toContain("Partial snapshot (stream in progress)");

      // During mid-run playback where clampedStep < totalSteps, preserve step-specific note
      rerender(
        <TraceInspector
          pattern="router"
          demoMode={true}
          traceNodes={[richNodes[0]!]}
          traceEdges={[]}
          recordedEvents={richEvents.slice(0, 3)}
          isStreaming={true}
          totalUsage={null}
          runDurationMs={null}
          isScrubbed={false}
          isPlaybackActive={true}
          isPaused={false}
          speed={1}
          canReplay={false}
          currentStep={1}
          totalSteps={2}
          onTogglePause={vi.fn()}
          onSpeedChange={vi.fn()}
          onSkipToEnd={vi.fn()}
          onReplay={vi.fn()}
          onScrubToStep={vi.fn()}
        />,
      );

      fireEvent.click(
        screen.getByRole("button", { name: "Export trace as JSON" }),
      );
      expect(capturedBlobs).toHaveLength(3);
      const playbackJson = JSON.parse(await capturedBlobs[2]!.text()) as {
        isPartial?: boolean;
        scrubNote?: string;
      };
      expect(playbackJson.isPartial).toBe(true);
      expect(playbackJson.scrubNote).toBe("Partial snapshot at step 1 of 2");
    } finally {
      createObjectUrlSpy.mockRestore();
      anchorClickSpy.mockRestore();
      revokeSpy.mockRestore();
    }
  });

  it("supports full WAI-ARIA tablist navigation and avoids dangling aria-controls on inactive tabs or collapsed body", () => {
    render(
      <TraceInspector
        pattern="router"
        traceNodes={richNodes}
        traceEdges={[]}
        recordedEvents={richEvents}
        isStreaming={false}
        totalUsage={{ inputTokens: 250, outputTokens: 152 }}
        runDurationMs={1200}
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
        onScrubToStep={vi.fn()}
      />,
    );

    const toggleBtn = screen.getByRole("button", { name: /Trace Inspector/i });
    const bodyId = toggleBtn.getAttribute("aria-controls");
    expect(bodyId).toBeTruthy();
    expect(document.getElementById(bodyId!)).not.toBeNull();

    const flowTab = screen.getByRole("tab", { name: "Flow" });
    const waterfallTab = screen.getByRole("tab", { name: "Waterfall" });
    const eventsTab = screen.getByRole("tab", { name: /Events/i });

    // Initial state: Flow selected; inactive tabs must not carry dangling aria-controls
    expect(flowTab.getAttribute("aria-selected")).toBe("true");
    expect(flowTab.getAttribute("tabindex")).toBe("0");
    expect(document.getElementById(flowTab.getAttribute("aria-controls")!)).not.toBeNull();
    expect(waterfallTab.getAttribute("aria-controls")).toBeNull();
    expect(waterfallTab.getAttribute("tabindex")).toBe("-1");
    expect(eventsTab.getAttribute("aria-controls")).toBeNull();
    expect(eventsTab.getAttribute("tabindex")).toBe("-1");

    // ArrowRight: Flow -> Waterfall -> Events -> wrap to Flow
    flowTab.focus();
    fireEvent.keyDown(flowTab, { key: "ArrowRight" });
    expect(waterfallTab.getAttribute("aria-selected")).toBe("true");
    expect(waterfallTab.getAttribute("tabindex")).toBe("0");
    expect(document.activeElement).toBe(waterfallTab);
    expect(document.getElementById(waterfallTab.getAttribute("aria-controls")!)).not.toBeNull();
    expect(flowTab.getAttribute("aria-controls")).toBeNull();

    fireEvent.keyDown(waterfallTab, { key: "ArrowRight" });
    expect(eventsTab.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(eventsTab);
    expect(document.getElementById(eventsTab.getAttribute("aria-controls")!)).not.toBeNull();

    fireEvent.keyDown(eventsTab, { key: "ArrowRight" });
    expect(flowTab.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(flowTab);

    // ArrowLeft wraps Flow -> Events
    fireEvent.keyDown(flowTab, { key: "ArrowLeft" });
    expect(eventsTab.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(eventsTab);

    // Home jumps to Flow, End jumps to Events
    fireEvent.keyDown(eventsTab, { key: "Home" });
    expect(flowTab.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(flowTab);

    fireEvent.keyDown(flowTab, { key: "End" });
    expect(eventsTab.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(eventsTab);

    // Collapsing body removes aria-controls so it never points to an unmounted body
    fireEvent.click(toggleBtn);
    expect(toggleBtn.getAttribute("aria-expanded")).toBe("false");
    expect(toggleBtn.getAttribute("aria-controls")).toBeNull();
  });

  it("renders Shortcuts On/Off toggle when onToggleShortcuts is provided and reflects aria-pressed", () => {
    const onToggleShortcuts = vi.fn();
    const { rerender } = render(
      <TraceInspector
        pattern="router"
        traceNodes={richNodes}
        traceEdges={[]}
        recordedEvents={richEvents}
        isStreaming={false}
        totalUsage={{ inputTokens: 250, outputTokens: 152 }}
        runDurationMs={1200}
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
        onScrubToStep={vi.fn()}
        shortcutsEnabled={true}
        onToggleShortcuts={onToggleShortcuts}
      />,
    );

    const onBtn = screen.getByRole("button", { name: "Shortcuts: On" });
    expect(onBtn.getAttribute("aria-pressed")).toBe("true");
    expect(onBtn.className).toContain("min-h-[44px]");
    expect(onBtn.parentElement?.className).toContain("flex");
    expect(onBtn.parentElement?.className).not.toContain("hidden");
    fireEvent.click(onBtn);
    expect(onToggleShortcuts).toHaveBeenCalledTimes(1);

    rerender(
      <TraceInspector
        pattern="router"
        traceNodes={richNodes}
        traceEdges={[]}
        recordedEvents={richEvents}
        isStreaming={false}
        totalUsage={{ inputTokens: 250, outputTokens: 152 }}
        runDurationMs={1200}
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
        onScrubToStep={vi.fn()}
        shortcutsEnabled={false}
        onToggleShortcuts={onToggleShortcuts}
      />,
    );

    const offBtn = screen.getByRole("button", { name: "Shortcuts: Off" });
    expect(offBtn.getAttribute("aria-pressed")).toBe("false");
  });

  it("preserves visible focus outlines, announces event filter counts politely, and restores focus to search on Reset filters", async () => {
    const rafCallbacks: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      rafCallbacks.push(cb);
      return rafCallbacks.length;
    });
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});

    render(
      <TraceInspector
        pattern="router"
        traceNodes={richNodes}
        traceEdges={[]}
        recordedEvents={richEvents}
        isStreaming={false}
        totalUsage={{ inputTokens: 250, outputTokens: 152 }}
        runDurationMs={1200}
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
        onScrubToStep={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("tab", { name: /Events/i }));

    const searchInput = screen.getByLabelText("Filter protocol events");
    const agentSelect = screen.getByLabelText("Filter by agent");
    const typeSelect = screen.getByLabelText("Filter by event type");
    const eventLog = screen.getByRole("region", {
      name: "Protocol event log",
    });

    for (const control of [searchInput, agentSelect, typeSelect]) {
      expect(control.className).not.toContain("focus:outline-none");
      expect(control.className).toContain("border-[var(--color-border-control)]");
    }
    expect(agentSelect.className).toContain("cursor-pointer");
    expect(typeSelect.className).toContain("cursor-pointer");
    expect(eventLog.className).toContain("focus-visible:outline-offset-[-2px]");

    // Persistently mounted polite live status region inside Events panel
    const statusRegions = screen.getAllByRole("status");
    const filterStatus = statusRegions.find(
      (el) => el.getAttribute("aria-live") === "polite" && el.className.includes("sr-only"),
    );
    expect(filterStatus).toBeDefined();

    fireEvent.change(agentSelect, { target: { value: "billing" } });
    expect(
      screen
        .getAllByRole("status")
        .some((el) => el.textContent === "Showing 4 of 8 events"),
    ).toBe(true);

    const toolbarResetBtn = screen.getByRole("button", { name: "Reset filters" });
    toolbarResetBtn.focus();
    fireEvent.click(toolbarResetBtn);

    act(() => {
      while (rafCallbacks.length > 0) {
        rafCallbacks.shift()?.(0);
      }
    });
    expect(document.activeElement).toBe(searchInput);

    // Zero-match state announces politely and restores focus from empty-state Reset filters too
    fireEvent.change(searchInput, { target: { value: "no-such-event" } });
    expect(
      screen
        .getAllByRole("status")
        .some((el) => el.textContent === "No events match current filters"),
    ).toBe(true);

    const emptyResetBtn = screen.getByRole("button", { name: "Reset filters" });
    emptyResetBtn.focus();
    fireEvent.click(emptyResetBtn);

    act(() => {
      while (rafCallbacks.length > 0) {
        rafCallbacks.shift()?.(0);
      }
    });
    expect(document.activeElement).toBe(searchInput);
  });

  it("exposes span detail region landmark, scrolls into view, and ignores defaultPrevented Escape events", () => {
    const scrollIntoViewSpy = vi.fn();
    const origScrollIntoView = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scrollIntoViewSpy;

    try {
      render(
        <TraceInspector
          pattern="router"
          traceNodes={richNodes}
          traceEdges={[]}
          recordedEvents={richEvents}
          isStreaming={false}
          totalUsage={{ inputTokens: 250, outputTokens: 152 }}
          runDurationMs={1200}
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
          onScrubToStep={vi.fn()}
        />,
      );

      fireEvent.click(screen.getByRole("tab", { name: "Waterfall" }));
      fireEvent.click(
        screen.getByRole("button", { name: /Step 2, billing, completed/i }),
      );

      const region = screen.getByRole("region", {
        name: "Step 2 billing span details",
      });
      expect(region.getAttribute("data-testid")).toBe("waterfall-span-detail");
      expect(scrollIntoViewSpy).toHaveBeenCalledWith(
        expect.objectContaining({ block: "nearest" }),
      );

      // Escape with defaultPrevented=true must NOT close span details
      const preventedEscape = new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      });
      preventedEscape.preventDefault();
      act(() => {
        window.dispatchEvent(preventedEscape);
      });
      expect(screen.getByTestId("waterfall-span-detail")).toBeDefined();
    } finally {
      Element.prototype.scrollIntoView = origScrollIntoView;
    }
  });

  it("restores focus to Replay when Skip is activated or Pause unmounts on completion", () => {
    const rafCallbacks: FrameRequestCallback[] = [];
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      rafCallbacks.push(cb);
      return rafCallbacks.length;
    });
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});

    function ReplayFocusHarness() {
      const [isPlaybackActive, setIsPlaybackActive] = useState(true);
      return (
        <div>
          <button
            type="button"
            onClick={() => setIsPlaybackActive(false)}
          >
            Complete naturally
          </button>
          <TraceInspector
            pattern="router"
            traceNodes={richNodes}
            traceEdges={[]}
            recordedEvents={richEvents}
            isStreaming={isPlaybackActive}
            totalUsage={{ inputTokens: 250, outputTokens: 152 }}
            runDurationMs={1200}
            isPlaybackActive={isPlaybackActive}
            isPaused={false}
            speed={1}
            canReplay={!isPlaybackActive}
            currentStep={isPlaybackActive ? 1 : 2}
            totalSteps={2}
            onTogglePause={vi.fn()}
            onSpeedChange={vi.fn()}
            onSkipToEnd={() => setIsPlaybackActive(false)}
            onReplay={() => setIsPlaybackActive(true)}
            onScrubToStep={vi.fn()}
          />
        </div>
      );
    }

    render(<ReplayFocusHarness />);

    const skipBtn = screen.getByRole("button", { name: "Skip" });
    skipBtn.focus();
    fireEvent.click(skipBtn);

    act(() => {
      while (rafCallbacks.length > 0) {
        rafCallbacks.shift()?.(0);
      }
    });
    const replayBtn = screen.getByRole("button", { name: "Replay" });
    expect(document.activeElement).toBe(replayBtn);

    // Trigger Replay again, focus Pause, and complete playback naturally -> focus returns to Replay
    fireEvent.click(replayBtn);
    act(() => {
      while (rafCallbacks.length > 0) {
        rafCallbacks.shift()?.(0);
      }
    });
    const pauseBtn = screen.getByRole("button", { name: "Pause" });
    pauseBtn.focus();
    fireEvent.click(screen.getByRole("button", { name: "Complete naturally" }));

    act(() => {
      while (rafCallbacks.length > 0) {
        rafCallbacks.shift()?.(0);
      }
    });
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Replay" }),
    );
  });

  it("maintains WCAG 1.4.11 non-text contrast in TracePrimitives and minimum node width in AgentFlowSummary", () => {
    const { container } = render(
      <div>
        <TokenSplitBar inputTokens={60} outputTokens={40} />
        <WaterfallBarTrack
          leftPct={10}
          widthPct={50}
          barClassName="bg-blue-600"
          isRunning={false}
        />
        <AgentFlowSummary
          traceNodes={[
            {
              stepIndex: 0,
              agent: "bull",
              role: "debater",
              status: "done",
              startOffsetMs: 0,
              endOffsetMs: 100,
              durationMs: 100,
            },
          ]}
          traceEdges={[]}
        />
      </div>,
    );

    expect(container.querySelector(".bg-emerald-500")).toBeNull();
    expect(container.querySelector(".opacity-90")).toBeNull();
    expect(container.querySelector(".opacity-80")).toBeNull();
    expect(container.querySelector(".bg-emerald-600")).not.toBeNull();
    expect(container.querySelector(".bg-blue-600")).not.toBeNull();

    const bullBtn = screen.getByRole("button", {
      name: /Step 1, bull, completed/i,
    });
    expect(bullBtn.className).toContain("min-w-[52px]");
  });

  it("omits redundant Resume at Step 0 and sets --range-pct on the .trace-range scrubber", () => {
    const { rerender } = render(
      <TraceInspector
        pattern="router"
        traceNodes={[]}
        traceEdges={[]}
        recordedEvents={[]}
        isStreaming={false}
        totalUsage={null}
        runDurationMs={null}
        isScrubbed={true}
        isPlaybackActive={false}
        isPaused={false}
        speed={1}
        canReplay={true}
        currentStep={0}
        totalSteps={2}
        onTogglePause={vi.fn()}
        onSpeedChange={vi.fn()}
        onSkipToEnd={vi.fn()}
        onReplay={vi.fn()}
        onScrubToStep={vi.fn()}
      />,
    );

    expect(screen.queryByRole("button", { name: "Resume" })).toBeNull();
    expect(screen.getByRole("button", { name: "Replay" })).toBeDefined();

    const scrubberAtZero = screen.getByRole("slider", {
      name: "Scrub execution steps",
    }) as HTMLInputElement;
    expect(scrubberAtZero.className).toContain("trace-range");
    expect(scrubberAtZero.style.getPropertyValue("--range-pct")).toBe("0%");

    rerender(
      <TraceInspector
        pattern="router"
        traceNodes={[richNodes[0]!]}
        traceEdges={[]}
        recordedEvents={richEvents.slice(0, 3)}
        isStreaming={false}
        totalUsage={null}
        runDurationMs={250}
        isScrubbed={true}
        isPlaybackActive={false}
        isPaused={false}
        speed={1}
        canReplay={true}
        currentStep={1}
        totalSteps={2}
        onTogglePause={vi.fn()}
        onSpeedChange={vi.fn()}
        onSkipToEnd={vi.fn()}
        onReplay={vi.fn()}
        onScrubToStep={vi.fn()}
      />,
    );

    expect(screen.getByRole("button", { name: "Resume" })).toBeDefined();
    const scrubberMid = screen.getByRole("slider", {
      name: "Scrub execution steps",
    }) as HTMLInputElement;
    expect(scrubberMid.style.getPropertyValue("--range-pct")).toBe("50%");

    rerender(
      <TraceInspector
        pattern="router"
        traceNodes={richNodes}
        traceEdges={[]}
        recordedEvents={richEvents}
        isStreaming={false}
        totalUsage={{ inputTokens: 250, outputTokens: 152 }}
        runDurationMs={1200}
        isScrubbed={false}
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
        onScrubToStep={vi.fn()}
      />,
    );

    expect(screen.queryByRole("button", { name: "Resume" })).toBeNull();
    const scrubberEnd = screen.getByRole("slider", {
      name: "Scrub execution steps",
    }) as HTMLInputElement;
    expect(scrubberEnd.style.getPropertyValue("--range-pct")).toBe("100%");
  });
});
