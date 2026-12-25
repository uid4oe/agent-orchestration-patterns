import { Suspense, type ReactElement } from "react";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AgentFlowSummary } from "../components/AgentFlowSummary.tsx";
import {
  ArchitectureDiagram,
  isDiagramNodeActive,
} from "../components/ArchitectureDiagram.tsx";
import { ErrorBoundary, retryableLazy } from "../components/ErrorBoundary.tsx";
import { LearnView } from "../components/LearnView.tsx";
import { MarkdownRenderer } from "../components/MarkdownRenderer.tsx";
import { PatternSelector } from "../components/PatternSelector.tsx";
import { PATTERN_ORDER } from "../data/pattern-content.ts";
import { PATTERN_DIAGRAMS } from "../data/pattern-diagrams.ts";
import type { TraceNode } from "../types.ts";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("ArchitectureDiagram", () => {
  it("renders declarative SVG diagrams synchronously with viewBox, nodes, edges, and unique marker IDs for all 7 patterns", () => {
    const markerIds = new Set<string>();

    for (const patternName of PATTERN_ORDER) {
      const spec = PATTERN_DIAGRAMS[patternName];
      expect(spec).toBeDefined();

      const { container, unmount } = render(
        <ArchitectureDiagram
          patternName={patternName}
          title={`${patternName} architecture`}
        />,
      );

      const figure = screen.getByRole("figure", {
        name: `${patternName} architecture`,
      });
      expect(figure.querySelector("figcaption.sr-only")?.textContent).toBe(
        `${patternName} architecture`,
      );

      const svg = container.querySelector("svg") as SVGSVGElement | null;
      expect(svg).not.toBeNull();
      expect(svg?.getAttribute("viewBox")).toBe(
        `0 0 ${spec?.width} ${spec?.height}`,
      );
      expect(svg?.querySelectorAll("g.node")).toHaveLength(
        spec?.nodes.length ?? 0,
      );
      expect(svg?.querySelectorAll("path[marker-end]").length).toBe(
        spec?.edges.length ?? 0,
      );

      const markers = svg?.querySelectorAll("defs marker") ?? [];
      expect(markers).toHaveLength(2);
      for (const marker of markers) {
        const id = marker.getAttribute("id") ?? "";
        expect(id.length).toBeGreaterThan(0);
        markerIds.add(id);
      }

      unmount();
    }

    expect(markerIds.size).toBe(PATTERN_ORDER.length * 2);
  });

  it("defaults to Overview fit on mobile, toggles Readable zoom / Fit width, caps --diagram-max-w, and resets zoom on pattern changes", () => {
    const routerSpec = PATTERN_DIAGRAMS["router"];
    const supervisorSpec = PATTERN_DIAGRAMS["supervisor"];
    expect(routerSpec).toBeDefined();
    expect(supervisorSpec).toBeDefined();

    const { container, rerender } = render(
      <ArchitectureDiagram
        patternName="router"
        title="Router diagram"
        activeAgents={["billing"]}
      />,
    );

    const scrollFrame = container.querySelector(
      ".architecture-diagram-frame",
    ) as HTMLDivElement;
    expect(scrollFrame).not.toBeNull();
    expect(scrollFrame.className).toContain("px-2.5");
    expect(scrollFrame.className).toContain("py-2.5");

    const routerSvg = container.querySelector("svg") as SVGSVGElement;
    expect(routerSvg.style.getPropertyValue("--diagram-max-w")).toBe(
      `${Math.round((routerSpec?.width ?? 0) * 1.15)}px`,
    );
    expect(screen.getByText("Overview fit")).toBeDefined();
    const zoomButton = screen.getByRole("button", { name: "Readable zoom" });
    expect(zoomButton.getAttribute("aria-pressed")).toBeNull();
    expect(container.querySelector(".\\[\\&_svg\\]\\:w-full")).not.toBeNull();
    expect(
      container.querySelector(
        ".\\[\\&_svg\\]\\:max-w-\\[var\\(--diagram-max-w\\,none\\)\\]",
      ),
    ).not.toBeNull();
    expect(screen.getByText("Active now: billing")).toBeDefined();

    // Toggle to Readable zoom on mobile and scroll horizontally
    fireEvent.click(zoomButton);
    expect(
      screen.getByText("Swipe horizontally for full detail"),
    ).toBeDefined();
    const fitButton = screen.getByRole("button", { name: "Fit width" });
    expect(fitButton.getAttribute("aria-pressed")).toBeNull();
    expect(
      container.querySelector(".\\[\\&_svg\\]\\:min-w-\\[540px\\]"),
    ).not.toBeNull();
    expect(
      container.querySelector(".\\[\\&_svg\\]\\:max-w-none"),
    ).not.toBeNull();
    expect(
      container.querySelector(
        ".sm\\:\\[\\&_svg\\]\\:max-w-\\[var\\(--diagram-max-w\\,none\\)\\]",
      ),
    ).not.toBeNull();

    scrollFrame.scrollLeft = 180;

    // Toggle back to Fit width resets scrollLeft
    fireEvent.click(fitButton);
    expect(screen.getByText("Overview fit")).toBeDefined();
    expect(scrollFrame.scrollLeft).toBe(0);

    // Zoom again, scroll, and switch pattern -> resets zoom and scrollLeft
    fireEvent.click(screen.getByRole("button", { name: "Readable zoom" }));
    scrollFrame.scrollLeft = 240;

    rerender(
      <ArchitectureDiagram
        patternName="supervisor"
        title="Supervisor diagram"
      />,
    );

    expect(screen.getByText("Overview fit")).toBeDefined();
    expect(container.querySelector(".\\[\\&_svg\\]\\:w-full")).not.toBeNull();
    expect(scrollFrame.scrollLeft).toBe(0);
    const supervisorSvg = container.querySelector("svg") as SVGSVGElement;
    expect(supervisorSvg.style.getPropertyValue("--diagram-max-w")).toBe(
      `${Math.round((supervisorSpec?.width ?? 0) * 1.15)}px`,
    );

    // Switching back to router stays in Overview fit (no stale zoom restored)
    rerender(
      <ArchitectureDiagram patternName="router" title="Router diagram" />,
    );
    expect(screen.getByText("Overview fit")).toBeDefined();
  });

  it("highlights active nodes accurately, disambiguates Supervisor planner vs reviewer, and never highlights terminals", () => {
    expect(isDiagramNodeActive("billing", ["billing"])).toBe(true);
    expect(isDiagramNodeActive("mapper1", ["mapper-1"])).toBe(true);
    expect(isDiagramNodeActive("mapper1", ["mapper_1"])).toBe(true);
    expect(isDiagramNodeActive("mapper2", ["mapper-1"])).toBe(false);
    expect(isDiagramNodeActive("Input", ["Input"], undefined, "terminal")).toBe(
      false,
    );
    expect(isDiagramNodeActive("Output", ["output"])).toBe(false);

    expect(isDiagramNodeActive("supervisor", ["supervisor"])).toBe(true);
    expect(isDiagramNodeActive("reviewer", ["supervisor"])).toBe(true);
    expect(
      isDiagramNodeActive("supervisor", ["supervisor"], [
        { agent: "supervisor", role: "planner" },
      ]),
    ).toBe(true);
    expect(
      isDiagramNodeActive("reviewer", ["supervisor"], [
        { agent: "supervisor", role: "planner" },
      ]),
    ).toBe(false);
    expect(
      isDiagramNodeActive("supervisor", ["supervisor"], [
        { agent: "supervisor", role: "reviewer" },
      ]),
    ).toBe(false);
    expect(
      isDiagramNodeActive("reviewer", ["supervisor"], [
        { agent: "supervisor", role: "reviewer" },
      ]),
    ).toBe(true);

    const { container, rerender } = render(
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
    expect(
      container
        .querySelector('g.node[data-id="Input"]')
        ?.classList.contains("diagram-node-active"),
    ).toBe(false);
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByText("Active now: supervisor")).toBeDefined();

    rerender(
      <ArchitectureDiagram
        patternName="supervisor"
        activeAgents={["supervisor"]}
        activeAgentRoles={[{ agent: "supervisor", role: "planner" }]}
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
    ).toBe(false);
    expect(screen.getByText("Active now: supervisor (planner)")).toBeDefined();

    rerender(
      <ArchitectureDiagram
        patternName="supervisor"
        activeAgents={[]}
        activeAgentRoles={[]}
      />,
    );
    expect(container.querySelectorAll(".diagram-node-active")).toHaveLength(0);
    expect(screen.queryByText(/Active now:/i)).toBeNull();
  });

  it("renders a graceful fallback for unknown or prototype pattern names", () => {
    for (const invalidName of ["unknown-pattern", "__proto__"]) {
      const { container, unmount } = render(
        <ArchitectureDiagram
          patternName={invalidName}
          title="Fallback diagram"
        />,
      );
      expect(container.querySelector("svg")).toBeNull();
      expect(container.querySelector("pre")?.textContent).toContain(
        invalidName,
      );
      unmount();
    }
  });

  it("forwards activeAgentRoles from LearnView to ArchitectureDiagram and memoizes both components", () => {
    expect(
      (ArchitectureDiagram as unknown as { $$typeof?: symbol }).$$typeof,
    ).toBe(Symbol.for("react.memo"));
    expect((LearnView as unknown as { $$typeof?: symbol }).$$typeof).toBe(
      Symbol.for("react.memo"),
    );

    const { container } = render(
      <LearnView
        selectedPattern="supervisor"
        onTryPrompt={vi.fn()}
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
    expect(
      screen.getByText("Active now: supervisor (reviewer)"),
    ).toBeDefined();
  });
});

describe("ErrorBoundary and retryableLazy", () => {
  it("catches render errors and recovers cleanly when Retry is clicked", () => {
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});

    let shouldThrow = true;
    function FlakyChild() {
      if (shouldThrow) {
        throw new Error("Simulated subtree crash");
      }
      return <div>Recovered view</div>;
    }

    render(
      <ErrorBoundary name="Comparison panel">
        <FlakyChild />
      </ErrorBoundary>,
    );

    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("Comparison panel encountered an error");
    expect(alert.textContent).toContain("Simulated subtree crash");

    shouldThrow = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    expect(screen.getByText("Recovered view")).toBeDefined();
    expect(screen.queryByRole("alert")).toBeNull();

    consoleErrorSpy.mockRestore();
  });

  it("renders both Retry and Reload controls in compact mode", () => {
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});

    let shouldThrow = true;
    function CompactFlaky() {
      if (shouldThrow) {
        throw new Error("Chunk failure");
      }
      return <div>Compact recovered</div>;
    }

    render(
      <ErrorBoundary name="Trace Inspector" compact>
        <CompactFlaky />
      </ErrorBoundary>,
    );

    expect(screen.getByRole("alert").textContent).toContain(
      "Trace Inspector could not be rendered.",
    );
    expect(screen.getByRole("button", { name: "Retry" })).toBeDefined();
    expect(screen.getByRole("button", { name: "Reload" })).toBeDefined();

    shouldThrow = false;
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(screen.getByText("Compact recovered")).toBeDefined();

    consoleErrorSpy.mockRestore();
  });

  it("retryableLazy automatically retries once on transient import failure without tripping ErrorBoundary", async () => {
    const loader = vi
      .fn<() => Promise<{ default: () => ReactElement }>>()
      .mockRejectedValueOnce(new Error("Transient network blip"))
      .mockResolvedValueOnce({
        default: () => <div>Loaded after auto retry</div>,
      });

    const LazyWidget = retryableLazy(loader);

    render(
      <ErrorBoundary name="Widget">
        <Suspense fallback={<div>Loading…</div>}>
          <LazyWidget />
        </Suspense>
      </ErrorBoundary>,
    );

    expect(
      await screen.findByText("Loaded after auto retry"),
    ).toBeDefined();
    expect(loader).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("retryableLazy clears failed state so clicking ErrorBoundary Retry triggers a fresh import", async () => {
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});

    const loader = vi
      .fn<() => Promise<{ default: () => ReactElement }>>()
      .mockRejectedValueOnce(new Error("Offline attempt 1"))
      .mockRejectedValueOnce(new Error("Offline attempt 2"))
      .mockResolvedValueOnce({
        default: () => <div>Recovered after manual retry</div>,
      });

    const LazyWidget = retryableLazy(loader);

    render(
      <ErrorBoundary name="Lazy panel" compact>
        <Suspense fallback={<div>Loading…</div>}>
          <LazyWidget />
        </Suspense>
      </ErrorBoundary>,
    );

    expect(await screen.findByRole("alert")).toBeDefined();
    expect(loader).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    expect(
      await screen.findByText("Recovered after manual retry"),
    ).toBeDefined();
    expect(loader).toHaveBeenCalledTimes(3);

    consoleErrorSpy.mockRestore();
  });

  it("retryableLazy retries cleanly when a fresh ErrorBoundary remounts after a failed import", async () => {
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});

    const loader = vi
      .fn<() => Promise<{ default: () => ReactElement }>>()
      .mockRejectedValueOnce(new Error("Offline mount 1 attempt 1"))
      .mockRejectedValueOnce(new Error("Offline mount 1 attempt 2"))
      .mockResolvedValueOnce({
        default: () => <div>Recovered on remount</div>,
      });

    const LazyWidget = retryableLazy(loader);

    const firstMount = render(
      <ErrorBoundary name="Remount panel" compact>
        <Suspense fallback={<div>Loading…</div>}>
          <LazyWidget />
        </Suspense>
      </ErrorBoundary>,
    );

    expect(await screen.findByRole("alert")).toBeDefined();
    expect(loader).toHaveBeenCalledTimes(2);

    firstMount.unmount();

    render(
      <ErrorBoundary name="Remount panel" compact>
        <Suspense fallback={<div>Loading…</div>}>
          <LazyWidget />
        </Suspense>
      </ErrorBoundary>,
    );

    expect(await screen.findByText("Recovered on remount")).toBeDefined();
    expect(loader).toHaveBeenCalledTimes(3);
    expect(screen.queryByRole("alert")).toBeNull();

    consoleErrorSpy.mockRestore();
  });

  it("retryableLazy allocates unique tokens across sibling ErrorBoundary instances sharing one lazy component", async () => {
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});

    const loader = vi
      .fn<() => Promise<{ default: () => ReactElement }>>()
      .mockRejectedValueOnce(new Error("Initial failure 1"))
      .mockRejectedValueOnce(new Error("Initial failure 2"))
      .mockRejectedValueOnce(new Error("Boundary 1 retry failure 1"))
      .mockRejectedValueOnce(new Error("Boundary 1 retry failure 2"))
      .mockResolvedValueOnce({
        default: () => <div>Sibling recovered widget</div>,
      });

    const SharedLazyWidget = retryableLazy(loader);

    render(
      <div>
        <ErrorBoundary name="Panel A" compact>
          <Suspense fallback={<div>Loading A…</div>}>
            <SharedLazyWidget />
          </Suspense>
        </ErrorBoundary>
        <ErrorBoundary name="Panel B" compact>
          <Suspense fallback={<div>Loading B…</div>}>
            <SharedLazyWidget />
          </Suspense>
        </ErrorBoundary>
      </div>,
    );

    await waitFor(() => {
      expect(screen.getAllByRole("alert")).toHaveLength(2);
    });
    expect(loader).toHaveBeenCalledTimes(2);

    const getAlertByLabel = (label: string) => {
      const alert = screen
        .getAllByRole("alert")
        .find((el) => el.textContent?.includes(label));
      expect(alert).toBeDefined();
      return alert!;
    };

    // Boundary #1 retries while network is still failing
    fireEvent.click(
      within(getAlertByLabel("Panel A")).getByRole("button", { name: "Retry" }),
    );

    await waitFor(() => {
      expect(loader).toHaveBeenCalledTimes(4);
      expect(screen.getAllByRole("alert")).toHaveLength(2);
    });

    // Network recovers; Boundary #2 retries and must receive a token !== failedGeneration
    fireEvent.click(
      within(getAlertByLabel("Panel B")).getByRole("button", { name: "Retry" }),
    );

    expect(
      await screen.findByText("Sibling recovered widget"),
    ).toBeDefined();
    expect(loader).toHaveBeenCalledTimes(5);
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(screen.getByRole("alert").textContent).toContain("Panel A");

    // Retrying Panel A now reuses the resolved module without another loader() call
    fireEvent.click(
      within(getAlertByLabel("Panel A")).getByRole("button", { name: "Retry" }),
    );
    await waitFor(() => {
      expect(screen.getAllByText("Sibling recovered widget")).toHaveLength(2);
    });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(loader).toHaveBeenCalledTimes(5);

    consoleErrorSpy.mockRestore();
  });
});

describe("MarkdownRenderer, LearnView, PatternSelector, and AgentFlowSummary accessibility", () => {
  it("opens external links in a new tab with noopener noreferrer and exposes keyboard-scrollable table and code blocks", () => {
    const { container } = render(
      <MarkdownRenderer
        content={[
          "Visit [Docs](https://example.com/docs) or [Jump](#section).",
          "",
          "| Pattern | Calls |",
          "| --- | --- |",
          "| Router | 2 |",
          "",
          "```ts",
          "const ok = true;",
          "```",
        ].join("\n")}
      />,
    );

    const externalLink = screen.getByRole("link", {
      name: "Docs (opens in a new tab)",
    });
    expect(externalLink.getAttribute("target")).toBe("_blank");
    expect(externalLink.getAttribute("rel")).toBe("noopener noreferrer");

    const fragmentLink = screen.getByRole("link", { name: "Jump" });
    expect(fragmentLink.getAttribute("target")).toBeNull();
    expect(fragmentLink.getAttribute("rel")).toBeNull();

    const tableRegion = screen.getByRole("region", { name: "Scrollable table" });
    expect(tableRegion.getAttribute("tabindex")).toBe("0");

    const pre = container.querySelector("pre");
    expect(pre?.getAttribute("tabindex")).toBe("0");
    expect(pre?.getAttribute("aria-label")).toBe("Code block");

    // MarkdownRenderer is wrapped in React.memo
    expect(
      (MarkdownRenderer as unknown as { $$typeof?: symbol }).$$typeof,
    ).toBe(Symbol.for("react.memo"));
  });

  it("renders crisp GFM tables via remark-gfm while separator rows are still streaming", () => {
    const partialTables = [
      "| Plan | Best For |\n|",
      "| Plan | Best For |\n| --",
      "| Plan | Best For |\n| --- | ",
      "| Criterion | Bull | Bear | Notes |\n| :--- | ---",
      "| Plan | Best For |\n| --- | --- |\n| **Starter",
    ];

    for (const sample of partialTables) {
      const { container, unmount } = render(
        <MarkdownRenderer content={sample} isStreaming={true} />,
      );
      expect(container.querySelector("table")).not.toBeNull();
      expect(container.textContent).not.toContain("| ---");
      unmount();
    }
  });

  it("maintains unbroken h2 -> h3 -> h4 heading hierarchy, table scopes, and focusable Event Flow in LearnView", () => {
    const { container } = render(
      <LearnView
        selectedPattern="router"
        onTryPrompt={vi.fn()}
        demoMode={true}
      />,
    );

    expect(
      screen.getByRole("heading", { level: 2, name: "Router" }),
    ).toBeDefined();
    expect(
      screen.getByRole("heading", { level: 3, name: "When to Use" }),
    ).toBeDefined();
    expect(
      screen.getByRole("heading", { level: 3, name: "Compare with…" }),
    ).toBeDefined();
    expect(
      screen.getByRole("heading", { level: 3, name: "Play a Demo Scenario" }),
    ).toBeDefined();

    // Open collapsed sections to verify h4 Pros/Cons, th scope="col", and Event Flow tabIndex
    fireEvent.click(screen.getByRole("button", { name: "Event Flow" }));
    const eventFlowPre = container.querySelector(
      'pre[aria-label="Event flow protocol example"]',
    );
    expect(eventFlowPre?.getAttribute("tabindex")).toBe("0");

    fireEvent.click(screen.getByRole("button", { name: "Agent Roles" }));
    const headers = container.querySelectorAll("table th");
    expect(headers).toHaveLength(3);
    for (const th of headers) {
      expect(th.getAttribute("scope")).toBe("col");
    }

    fireEvent.click(screen.getByRole("button", { name: "Tradeoffs" }));
    expect(
      screen.getByRole("heading", { level: 4, name: "Pros" }),
    ).toBeDefined();
    expect(
      screen.getByRole("heading", { level: 4, name: "Cons" }),
    ).toBeDefined();
    expect(container.querySelector("h5")).toBeNull();
  });

  it("invokes onInitialSelect on Live load and when selected resets to null, and renders h-7 Retry target on error", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockRejectedValueOnce(new Error("Offline"))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify([
            { name: "router", description: "Routes" },
            { name: "pipeline", description: "Chains" },
          ]),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );

    const onSelect = vi.fn();
    const onInitialSelect = vi.fn();

    const { rerender } = render(
      <PatternSelector
        selected={null}
        onSelect={onSelect}
        onInitialSelect={onInitialSelect}
        demoMode={false}
      />,
    );

    const retryBtn = await screen.findByRole("button", { name: "Retry" });
    expect(retryBtn.className).toContain("h-7");
    expect(retryBtn.className).toContain("px-2.5");

    fireEvent.click(retryBtn);

    await waitFor(() => {
      expect(onInitialSelect).toHaveBeenCalledWith("router");
    });
    expect(onSelect).not.toHaveBeenCalled();

    // Selecting pipeline explicitly invokes onSelect, then returning selected to null re-selects via onInitialSelect
    rerender(
      <PatternSelector
        selected="router"
        onSelect={onSelect}
        onInitialSelect={onInitialSelect}
        demoMode={false}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Pipeline" }));
    expect(onSelect).toHaveBeenCalledWith("pipeline");

    onInitialSelect.mockClear();
    rerender(
      <PatternSelector
        selected={null}
        onSelect={onSelect}
        onInitialSelect={onInitialSelect}
        demoMode={false}
      />,
    );
    await waitFor(() => {
      expect(onInitialSelect).toHaveBeenCalledWith("router");
    });
  });

  it("applies inset focus-visible offset on AgentFlowSummary flow nodes", () => {
    const nodes: TraceNode[] = [
      {
        stepIndex: 0,
        agent: "router",
        role: "classifier",
        status: "done",
        startOffsetMs: 0,
        durationMs: 250,
      },
    ];
    render(<AgentFlowSummary traceNodes={nodes} traceEdges={[]} />);
    const btn = screen.getByRole("button", { name: /Step 1, router/i });
    expect(btn.className).toContain("focus-visible:outline-offset-[-2px]");
  });
});
