import { useRef, useState } from "react";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../App.tsx";
import { ArchitectureDiagram } from "../components/ArchitectureDiagram.tsx";
import { BottomDock } from "../components/BottomDock.tsx";
import { Chat } from "../components/Chat.tsx";
import { CollapsibleSection } from "../components/CollapsibleSection.tsx";
import { LearnView } from "../components/LearnView.tsx";
import { PATTERN_ORDER } from "../data/pattern-content.ts";
import {
  useExploreShortcuts,
  type UseExploreShortcutsOptions,
} from "../hooks/useExploreShortcuts.ts";
import type { ChatMessage, RecordedStreamEvent } from "../types.ts";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function ShortcutHarness(
  props: Partial<UseExploreShortcutsOptions> & {
    onTogglePause?: () => void;
    onReplay?: () => void;
    onPlayDefaultDemo?: () => void;
    onScrubToStep?: (step: number) => void;
    onSelectInspectorTab?: (tab: "flow" | "waterfall" | "events") => void;
  },
) {
  const inspectorContainerRef = useRef<HTMLDivElement>(null);

  useExploreShortcuts({
    enabled: props.enabled ?? true,
    activeView: props.activeView ?? "explore",
    mobileExplorePane: props.mobileExplorePane ?? "playground",
    demoMode: props.demoMode ?? true,
    selectedPattern: props.selectedPattern ?? "router",
    isStreaming: props.isStreaming ?? false,
    isPlaybackActive: props.isPlaybackActive ?? false,
    canReplay: props.canReplay ?? true,
    currentStep: props.currentStep ?? 1,
    totalSteps: props.totalSteps ?? 3,
    hasTrace: props.hasTrace ?? true,
    isInspectorOpen: props.isInspectorOpen ?? true,
    inspectorTab: props.inspectorTab ?? "flow",
    inspectorContainerRef,
    onTogglePause: props.onTogglePause ?? vi.fn(),
    onReplay: props.onReplay ?? vi.fn(),
    onPlayDefaultDemo: props.onPlayDefaultDemo ?? vi.fn(),
    onScrubToStep: props.onScrubToStep ?? vi.fn(),
    onSelectInspectorTab: props.onSelectInspectorTab ?? vi.fn(),
  });

  return (
    <div ref={inspectorContainerRef}>
      <div
        role="region"
        aria-label="Scrollable transcript"
        tabIndex={0}
        data-testid="scroll-region"
      >
        transcript
      </div>
      <pre tabIndex={0} aria-label="Standalone code" data-testid="scroll-pre">
        code
      </pre>
      <div role="tabpanel" tabIndex={0} data-testid="tab-panel">
        <div
          role="region"
          tabIndex={0}
          aria-label="Nested event log"
          data-testid="nested-tabpanel-region"
        >
          event log
        </div>
        <pre
          tabIndex={0}
          aria-label="Nested payload"
          data-testid="nested-payload-pre"
        >
          payload
        </pre>
      </div>
      <div data-arrow-nav="true" data-testid="arrow-nav-dock">
        <span data-testid="arrow-nav-child">dock item</span>
      </div>
    </div>
  );
}

describe("Skip link, landmarks, and heading hierarchy", () => {
  it("renders skip link first and exposes complete ARIA landmarks across Explore and Compare views", async () => {
    window.history.replaceState(null, "", "/?pattern=router");
    const { container } = render(<App demoMode={true} />);

    const focusable = container.querySelectorAll<HTMLElement>(
      'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]',
    );
    expect(focusable[0]?.tagName).toBe("A");
    expect(focusable[0]?.textContent).toBe("Skip to main content");
    expect(focusable[0]?.getAttribute("href")).toBe("#main-content");

    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("banner")).toBeDefined();
    expect(
      screen.getByRole("navigation", { name: "Primary view" }),
    ).toBeDefined();
    expect(
      screen.getByRole("navigation", { name: "Mobile view switcher" }),
    ).toBeDefined();

    const exploreMain = screen.getByRole("main");
    expect(exploreMain.id).toBe("main-content");
    expect(exploreMain.getAttribute("tabindex")).toBe("-1");

    const footer = screen.getByRole("contentinfo", {
      name: "Pattern dock and prompt controls",
    });
    expect(footer.tagName).toBe("FOOTER");

    const githubLink = screen.getByRole("link", {
      name: "View on GitHub (opens in a new tab)",
    });
    expect(githubLink.getAttribute("target")).toBe("_blank");
    expect(githubLink.className).toContain("h-11");
    expect(githubLink.className).toContain("w-11");
    expect(githubLink.className).toContain("lg:h-8");
    expect(githubLink.className).toContain("lg:w-8");

    fireEvent.click(screen.getByRole("button", { name: "Compare Patterns" }));
    expect(
      await screen.findByText(/Which pattern fits your use case/i),
    ).toBeDefined();

    const compareMain = screen.getByRole("main");
    expect(compareMain.id).toBe("main-content");
    expect(compareMain.getAttribute("tabindex")).toBe("-1");
    expect(
      screen.getByRole("link", { name: "Skip to main content" }),
    ).toBeDefined();
  });

  it("includes an sr-only Playground h2 and keeps a single h1 when agent messages contain markdown headings", async () => {
    const messages: ChatMessage[] = [
      { id: "u-1", content: "Summarize architecture", isUser: true },
      {
        id: "a-1",
        stepIndex: 0,
        agent: "router",
        role: "classifier",
        content: "# Top Summary\n\n## Details\n\n### Sub-detail",
        isStreaming: false,
      },
    ];

    const { container } = render(
      <div>
        <h1>Agent Orchestration Patterns</h1>
        <Chat
          messages={messages}
          isStreaming={false}
          error={null}
          selectedPattern="router"
        />
      </div>,
    );

    const playgroundHeading = screen.getByRole("heading", {
      level: 2,
      name: "Playground",
    });
    expect(playgroundHeading.className).toContain("sr-only");

    expect(
      screen.getByRole("heading", { level: 3, name: "router" }),
    ).toBeDefined();

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { level: 4, name: "Top Summary" }),
      ).toBeDefined();
    });

    const levels = Array.from(
      container.querySelectorAll("h1, h2, h3, h4, h5, h6"),
    ).map((el) => Number(el.tagName.slice(1)));
    expect(levels.filter((level) => level === 1)).toHaveLength(1);
    for (let i = 1; i < levels.length; i += 1) {
      const prev = levels[i - 1]!;
      const curr = levels[i]!;
      expect(curr - prev).toBeLessThanOrEqual(1);
    }
  });
});

describe("ArchitectureDiagram accessibility and non-text contrast", () => {
  it("exposes accessible SVG title/desc, meets >=3:1 stroke contrast, omits duplicate live region, and enables keyboard scroll when zoomed", () => {
    for (const patternName of PATTERN_ORDER) {
      const { container, unmount } = render(
        <ArchitectureDiagram
          patternName={patternName}
          title={`${patternName} architecture diagram`}
          activeAgents={["router"]}
        />,
      );

      const svg = container.querySelector("svg") as SVGSVGElement;
      expect(svg).not.toBeNull();
      expect(svg.getAttribute("aria-hidden")).toBeNull();
      expect(svg.getAttribute("role")).toBe("img");

      const labelledBy = (svg.getAttribute("aria-labelledby") ?? "")
        .trim()
        .split(/\s+/);
      expect(labelledBy).toHaveLength(2);
      const titleEl = container.querySelector(`#${labelledBy[0]}`);
      const descEl = container.querySelector(`#${labelledBy[1]}`);
      expect(titleEl?.tagName.toLowerCase()).toBe("title");
      expect(titleEl?.textContent).toBe(`${patternName} architecture diagram`);
      expect(descEl?.tagName.toLowerCase()).toBe("desc");
      expect(descEl?.textContent).toContain("Agents:");
      expect(descEl?.textContent).toContain("Flow:");

      for (const edgePath of svg.querySelectorAll("path[marker-end]")) {
        expect(edgePath.getAttribute("stroke")).toBe("#64748b");
      }
      for (const nodeRect of svg.querySelectorAll("g.node rect")) {
        expect(nodeRect.getAttribute("stroke")).toBe("#7c8ea3");
      }
      for (const clusterRect of svg.querySelectorAll("g.cluster rect")) {
        expect(clusterRect.getAttribute("stroke")).toBe("#7c8ea3");
      }

      expect(screen.queryByRole("status")).toBeNull();

      unmount();
    }

    render(
      <ArchitectureDiagram patternName="router" title="Router diagram" />,
    );
    expect(
      screen.queryByRole("region", {
        name: "router architecture diagram scroll area",
      }),
    ).toBeNull();

    const zoomBtn = screen.getByRole("button", { name: "Readable zoom" });
    expect(zoomBtn.className).toContain("min-h-[44px]");
    fireEvent.click(zoomBtn);

    const scrollRegion = screen.getByRole("region", {
      name: "router architecture diagram scroll area",
    });
    expect(scrollRegion.getAttribute("tabindex")).toBe("0");

    fireEvent.click(screen.getByRole("button", { name: "Fit width" }));
    expect(
      screen.queryByRole("region", {
        name: "router architecture diagram scroll area",
      }),
    ).toBeNull();
  });
});

describe("CollapsibleSection ARIA validity", () => {
  it("omits aria-controls when collapsed and links to the mounted panel when expanded", () => {
    render(
      <CollapsibleSection title="Event Flow" icon={<span />} defaultOpen={false}>
        <p>Protocol details</p>
      </CollapsibleSection>,
    );

    const trigger = screen.getByRole("button", { name: "Event Flow" });
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(trigger.getAttribute("aria-controls")).toBeNull();

    fireEvent.click(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    const controlsId = trigger.getAttribute("aria-controls");
    expect(controlsId).not.toBeNull();
    const panel = controlsId ? document.getElementById(controlsId) : null;
    expect(panel).not.toBeNull();
    expect(panel?.getAttribute("role")).toBe("region");

    fireEvent.click(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(trigger.getAttribute("aria-controls")).toBeNull();
  });
});

describe("useExploreShortcuts guards and toggle", () => {
  it("ignores Shift-modified keys, respects enabled=false, and guards 1/2/3 on non-tabpanel scroll containers", () => {
    const onTogglePause = vi.fn();
    const onScrubToStep = vi.fn();
    const onSelectInspectorTab = vi.fn();

    const { rerender } = render(
      <ShortcutHarness
        enabled={true}
        onTogglePause={onTogglePause}
        onScrubToStep={onScrubToStep}
        onSelectInspectorTab={onSelectInspectorTab}
      />,
    );

    // Shift-modified shortcuts must never be hijacked
    fireEvent.keyDown(document.body, {
      key: " ",
      code: "Space",
      shiftKey: true,
    });
    fireEvent.keyDown(document.body, { key: "ArrowLeft", shiftKey: true });
    fireEvent.keyDown(document.body, { key: "ArrowRight", shiftKey: true });
    expect(onTogglePause).not.toHaveBeenCalled();
    expect(onScrubToStep).not.toHaveBeenCalled();

    // Non-tabpanel scrollable containers block 1/2/3, including nested <pre tabindex="0">
    const scrollRegion = screen.getByTestId("scroll-region");
    const scrollPre = screen.getByTestId("scroll-pre");
    const nestedPayloadPre = screen.getByTestId("nested-payload-pre");
    const tabPanel = screen.getByTestId("tab-panel");

    fireEvent.keyDown(scrollRegion, { key: "2" });
    fireEvent.keyDown(scrollPre, { key: "2" });
    fireEvent.keyDown(nestedPayloadPre, { key: "3" });
    expect(onSelectInspectorTab).not.toHaveBeenCalled();

    // Direct focus inside [role="tabpanel"] or a scrollable region nested in [role="tabpanel"] supports 1/2/3
    fireEvent.keyDown(tabPanel, { key: "2" });
    expect(onSelectInspectorTab).toHaveBeenCalledWith("waterfall");
    onSelectInspectorTab.mockClear();

    const nestedTabPanelRegion = screen.getByTestId("nested-tabpanel-region");
    fireEvent.keyDown(nestedTabPanelRegion, { key: "1" });
    expect(onSelectInspectorTab).toHaveBeenCalledWith("flow");

    // ArrowLeft/ArrowRight inside [data-arrow-nav="true"] never triggers trace scrubbing
    const arrowNavDock = screen.getByTestId("arrow-nav-dock");
    const arrowNavChild = screen.getByTestId("arrow-nav-child");
    fireEvent.keyDown(arrowNavDock, { key: "ArrowRight" });
    fireEvent.keyDown(arrowNavChild, { key: "ArrowLeft" });
    expect(onScrubToStep).not.toHaveBeenCalled();

    // enabled=false disables all single-key shortcuts (WCAG 2.1.4)
    onTogglePause.mockClear();
    onScrubToStep.mockClear();
    onSelectInspectorTab.mockClear();

    rerender(
      <ShortcutHarness
        enabled={false}
        onTogglePause={onTogglePause}
        onScrubToStep={onScrubToStep}
        onSelectInspectorTab={onSelectInspectorTab}
      />,
    );

    fireEvent.keyDown(document.body, { key: " ", code: "Space" });
    fireEvent.keyDown(document.body, { key: "ArrowLeft" });
    fireEvent.keyDown(document.body, { key: "ArrowRight" });
    fireEvent.keyDown(document.body, { key: "1" });
    fireEvent.keyDown(document.body, { key: "2" });
    fireEvent.keyDown(document.body, { key: "3" });

    expect(onTogglePause).not.toHaveBeenCalled();
    expect(onScrubToStep).not.toHaveBeenCalled();
    expect(onSelectInspectorTab).not.toHaveBeenCalled();
  });

  it("toggles global shortcuts off and back on from the App TraceInspector shortcut button", async () => {
    window.history.replaceState(
      null,
      "",
      "/?pattern=router&trace=router-billing-invoice",
    );
    render(<App demoMode={true} />);

    const skipBtn = await screen.findByRole("button", { name: "Skip" });
    fireEvent.click(skipBtn);

    const toggleBtn = await screen.findByRole("button", {
      name: "Shortcuts: On",
    });
    expect(toggleBtn.getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(toggleBtn);
    expect(toggleBtn.textContent).toBe("Shortcuts: Off");
    expect(toggleBtn.getAttribute("aria-pressed")).toBe("false");
    toggleBtn.blur();

    // Pressing "2" or Space on body while disabled must do nothing
    fireEvent.keyDown(document.body, { key: "2" });
    fireEvent.keyDown(document.body, { key: " ", code: "Space" });
    expect(
      screen.getByRole("tab", { name: "Flow" }).getAttribute("aria-selected"),
    ).toBe("true");
    expect(screen.queryByRole("button", { name: "Pause" })).toBeNull();

    // Re-enabling restores global shortcuts
    fireEvent.click(toggleBtn);
    expect(toggleBtn.textContent).toBe("Shortcuts: On");
    toggleBtn.blur();

    fireEvent.keyDown(document.body, { key: "2" });
    expect(
      screen
        .getByRole("tab", { name: "Waterfall" })
        .getAttribute("aria-selected"),
    ).toBe("true");
  });
});

describe("BottomDock keyboard flows and focus restoration", () => {
  it("handles Live composer Enter/Shift+Enter/IME/whitespace/maxLength and restores focus after Clear and Stop", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify([{ name: "router", description: "Routes requests" }]),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const onSend = vi.fn();

    function LiveDockWrapper() {
      const [isStreaming, setIsStreaming] = useState(false);
      const [hasMessages, setHasMessages] = useState(true);

      return (
        <BottomDock
          demoMode={false}
          selectedPattern="router"
          isStreaming={isStreaming}
          hasMessages={hasMessages}
          onSelectPattern={vi.fn()}
          onInitialSelectPattern={vi.fn()}
          onSend={(prompt) => {
            onSend(prompt);
            setIsStreaming(true);
            setHasMessages(true);
          }}
          onPlayDefaultDemo={vi.fn()}
          onCancel={() => setIsStreaming(false)}
          onReset={() => setHasMessages(false)}
        />
      );
    }

    render(<LiveDockWrapper />);

    const textarea = screen.getByLabelText("Prompt input") as HTMLTextAreaElement;
    expect(textarea.maxLength).toBe(16_000);
    expect(textarea.className).toContain("text-sm");
    expect(textarea.className).not.toContain("text-base");

    // Whitespace-only input is blocked
    fireEvent.change(textarea, { target: { value: "   \n  " } });
    expect(
      (screen.getByRole("button", { name: "Send" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    fireEvent.keyDown(textarea, { key: "Enter" });
    expect(onSend).not.toHaveBeenCalled();

    // Shift+Enter does not submit
    fireEvent.change(textarea, { target: { value: "  Hello agents  " } });
    fireEvent.keyDown(textarea, { key: "Enter", shiftKey: true });
    expect(onSend).not.toHaveBeenCalled();

    // IME composing Enter does not submit
    fireEvent.keyDown(textarea, { key: "Enter", isComposing: true });
    expect(onSend).not.toHaveBeenCalled();

    // Clear restores focus to #prompt-input
    const clearBtn = screen.getByRole("button", { name: "Clear chat" });
    clearBtn.focus();
    fireEvent.click(clearBtn);
    await waitFor(() => {
      expect(document.activeElement).toBe(textarea);
    });

    // Plain Enter submits trimmed prompt, clears textarea, and mounts high-contrast Stop
    fireEvent.keyDown(textarea, { key: "Enter" });
    expect(onSend).toHaveBeenCalledWith("Hello agents");
    expect(textarea.value).toBe("");

    const stopBtn = screen.getByRole("button", { name: "Stop streaming" });
    expect(stopBtn.className).toContain("bg-rose-700");
    stopBtn.focus();
    fireEvent.click(stopBtn);

    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Stop streaming" })).toBeNull();
      expect(document.activeElement).toBe(textarea);
    });
  });

  it("restores focus to Play Demo after Clear and Stop in Demo mode", async () => {
    function DemoDockWrapper() {
      const [isStreaming, setIsStreaming] = useState(false);
      const [hasMessages, setHasMessages] = useState(true);

      return (
        <BottomDock
          demoMode={true}
          selectedPattern="router"
          isStreaming={isStreaming}
          hasMessages={hasMessages}
          onSelectPattern={vi.fn()}
          onInitialSelectPattern={vi.fn()}
          onSend={vi.fn()}
          onPlayDefaultDemo={() => setIsStreaming(true)}
          onCancel={() => setIsStreaming(false)}
          onReset={() => setHasMessages(false)}
        />
      );
    }

    render(<DemoDockWrapper />);

    const clearBtn = screen.getByRole("button", { name: "Clear chat" });
    clearBtn.focus();
    fireEvent.click(clearBtn);

    const playDemoBtn = screen.getByRole("button", { name: "Play Demo" });
    await waitFor(() => {
      expect(document.activeElement).toBe(playDemoBtn);
    });

    fireEvent.click(playDemoBtn);
    const stopBtn = screen.getByRole("button", { name: "Stop streaming" });
    expect(stopBtn.className).toContain("bg-rose-700");
    stopBtn.focus();
    fireEvent.click(stopBtn);

    await waitFor(() => {
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Play Demo" }),
      );
    });
  });
});

describe("Chat and LearnView keyboard scrollability, contrast, and handoff live announcements", () => {
  it("exposes keyboard-scrollable Chat transcript, restores focus on Jump to bottom, and announces handoffs without flicker", () => {
    const messages: ChatMessage[] = [
      { id: "u-1", content: "My invoice is wrong", isUser: true },
      {
        id: "a-1",
        stepIndex: 0,
        agent: "router",
        role: "classifier",
        content: "BILLING",
        isStreaming: false,
      },
      {
        id: "h-1",
        from: "router",
        to: "billing",
        reason: "billing intent detected",
        isHandoff: true,
      },
    ];

    const handoffEvents: RecordedStreamEvent[] = [
      {
        index: 0,
        elapsedMs: 0,
        event: { type: "agent_start", agent: "router", role: "classifier" },
      },
      {
        index: 1,
        elapsedMs: 280,
        event: {
          type: "agent_end",
          agent: "router",
          durationMs: 280,
          usage: { inputTokens: 100, outputTokens: 2 },
        },
      },
    ];

    const { container, rerender } = render(
      <Chat
        messages={messages.slice(0, 2)}
        events={handoffEvents}
        isStreaming={true}
        activeAgents={[]}
        error={null}
        selectedPattern="router"
      />,
    );

    const status = () => container.querySelector('div[role="status"]')!;
    // Transient agent_end gap stays quiet instead of flickering back to "Running router pattern"
    expect(status().textContent).toBe("");

    // Handoff event announces "Handoff: router to billing"
    rerender(
      <Chat
        messages={messages}
        events={[
          ...handoffEvents,
          {
            index: 2,
            elapsedMs: 325,
            event: {
              type: "handoff",
              from: "router",
              to: "billing",
              reason: "billing intent detected",
            },
          },
        ]}
        isStreaming={true}
        activeAgents={[]}
        error={null}
        selectedPattern="router"
      />,
    );
    expect(status().textContent).toBe("Handoff: router to billing");

    // Transcript region is keyboard-scrollable and receives focus on Jump to bottom
    const transcript = screen.getByRole("region", {
      name: "Agent conversation transcript",
    });
    expect(transcript.getAttribute("tabindex")).toBe("0");

    Object.defineProperty(transcript, "scrollHeight", {
      value: 1000,
      configurable: true,
    });
    Object.defineProperty(transcript, "clientHeight", {
      value: 400,
      configurable: true,
    });
    Object.defineProperty(transcript, "scrollTop", {
      value: 0,
      writable: true,
      configurable: true,
    });
    fireEvent.scroll(transcript);

    const jumpBtn = screen.getByRole("button", { name: "Jump to bottom" });
    jumpBtn.focus();
    fireEvent.click(jumpBtn);
    expect(document.activeElement).toBe(transcript);
  });

  it("uses WCAG AA step number contrast, 44px Full matrix touch target, and keyboard-scrollable Agent Roles table in LearnView", () => {
    const { container } = render(
      <LearnView
        selectedPattern="router"
        onTryPrompt={vi.fn()}
        onOpenCompare={vi.fn()}
        demoMode={true}
      />,
    );

    const stepNumbers = container.querySelectorAll("ol li span.text-blue-700");
    expect(stepNumbers.length).toBeGreaterThan(0);

    const fullMatrixBtn = screen.getByRole("button", { name: /Full matrix/i });
    expect(fullMatrixBtn.className).toContain("min-h-[44px]");

    fireEvent.click(screen.getByRole("button", { name: "Agent Roles" }));
    const tableRegion = screen.getByRole("region", {
      name: "Agent roles table",
    });
    expect(tableRegion.getAttribute("tabindex")).toBe("0");
  });
});
