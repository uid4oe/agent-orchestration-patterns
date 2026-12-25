import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../App.tsx";
import { ErrorBoundary } from "../components/ErrorBoundary.tsx";
import { MessageBubble } from "../components/MessageBubble.tsx";
import { usePatternTraces } from "../hooks/usePatternTraces.ts";
import { useStream } from "../hooks/useStream.ts";
import type { AgentMessage } from "../types.ts";
import * as markdownUrl from "../utils/markdown-url.ts";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.history.replaceState(null, "", "/");
});

describe("Demo mode offline isolation and History resilience", () => {
  it("exercises pattern switching, playback controls, Trace Inspector tabs, and Compare Patterns with zero fetch() calls", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    render(<App demoMode={true} />);

    // 1. Switch pattern via BottomDock PatternSelector
    const patternGroup = screen.getByRole("group", {
      name: "Pattern selector",
    });
    fireEvent.click(within(patternGroup).getByRole("button", { name: "Pipeline" }));

    // 2. Start demo playback via Play Demo CTA
    const playButtons = screen.getAllByRole("button", { name: /Play Demo/i });
    expect(playButtons.length).toBeGreaterThan(0);
    fireEvent.click(playButtons[0]!);

    // 3. Wait for Trace Inspector playback bar to appear, then Pause -> Resume -> Skip -> Replay
    const pauseBtn = await screen.findByRole("button", { name: "Pause" });
    fireEvent.click(pauseBtn);
    const resumeBtn = await screen.findByRole("button", { name: "Resume" });
    fireEvent.click(resumeBtn);
    const skipBtn = await screen.findByRole("button", { name: "Skip" });
    fireEvent.click(skipBtn);

    const replayBtn = await screen.findByRole("button", { name: "Replay" });
    expect((replayBtn as HTMLButtonElement).disabled).toBe(false);

    // 4. Cycle through Trace Inspector tabs (Flow -> Waterfall -> Events -> Flow)
    fireEvent.click(screen.getByRole("tab", { name: "Waterfall" }));
    expect(
      screen.getByRole("tab", { name: "Waterfall" }).getAttribute("aria-selected"),
    ).toBe("true");
    const eventsTab = screen.getByRole("tab", { name: /^Events/i });
    fireEvent.click(eventsTab);
    expect(eventsTab.getAttribute("aria-selected")).toBe("true");
    fireEvent.click(screen.getByRole("tab", { name: "Flow" }));

    // Replay and skip again to confirm zero network calls during replay
    fireEvent.click(replayBtn);
    const skipAgain = await screen.findByRole("button", { name: "Skip" });
    fireEvent.click(skipAgain);

    // 5. Switch to Compare Patterns view, choose a curated preset, and click Run Trace
    const compareNavBtn = screen.getByRole("button", {
      name: "Compare Patterns",
    });
    fireEvent.click(compareNavBtn);

    const presetGroup = await screen.findByRole("group", {
      name: "Curated pattern comparisons",
    });
    const presetButtons = within(presetGroup).getAllByRole("button");
    expect(presetButtons.length).toBeGreaterThan(1);
    fireEvent.click(presetButtons[1]!);

    const runTraceButtons = await screen.findAllByRole("button", {
      name: /^Run Trace:/i,
    });
    expect(runTraceButtons.length).toBeGreaterThan(0);
    fireEvent.click(runTraceButtons[0]!);

    // Wait for Run Trace to return to Explore and start playing
    await screen.findByRole("button", { name: "Skip" });

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("survives window.history.replaceState and pushState throwing SecurityError without crashing", async () => {
    vi.spyOn(window.history, "replaceState").mockImplementation(() => {
      throw new DOMException("History API restricted", "SecurityError");
    });
    vi.spyOn(window.history, "pushState").mockImplementation(() => {
      throw new DOMException("History API restricted", "SecurityError");
    });

    render(<App demoMode={true} />);

    const patternGroup = screen.getByRole("group", {
      name: "Pattern selector",
    });
    fireEvent.click(
      within(patternGroup).getByRole("button", { name: "Debate" }),
    );
    expect(
      screen.getByRole("heading", { level: 2, name: "Debate" }),
    ).toBeDefined();

    fireEvent.click(screen.getByRole("button", { name: "Compare Patterns" }));
    await screen.findByRole("heading", {
      name: "Side-by-Side Trace Comparison",
    });
  });
});

describe("ErrorBoundary and MessageBubble fault containment", () => {
  it("renders custom fallback prop when provided", () => {
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});

    function Boom(): never {
      throw new Error("Custom fallback failure");
    }

    render(
      <ErrorBoundary
        name="Widget"
        fallback={<div data-testid="custom-fallback">Custom safe view</div>}
      >
        <Boom />
      </ErrorBoundary>,
    );

    expect(screen.getByTestId("custom-fallback").textContent).toBe(
      "Custom safe view",
    );
    consoleErrorSpy.mockRestore();
  });

  it("shows fallback copy for empty error.message, preserves touch-target classes, and recovers on Retry", () => {
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});

    let shouldFail = true;
    function FlakyChild() {
      if (shouldFail) {
        throw new Error("");
      }
      return <div>Recovered child content</div>;
    }

    render(
      <ErrorBoundary name="Inspector">
        <FlakyChild />
      </ErrorBoundary>,
    );

    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("Inspector encountered an error");
    expect(alert.textContent).toContain(
      "An unexpected rendering error occurred.",
    );

    const retryBtn = screen.getByRole("button", { name: "Retry" });
    const reloadBtn = screen.getByRole("button", { name: "Reload" });
    expect(retryBtn.className).toContain("min-h-[44px]");
    expect(retryBtn.className).toContain("lg:min-h-0");
    expect(reloadBtn.className).toContain("min-h-[44px]");
    expect(reloadBtn.className).toContain("lg:min-h-0");

    shouldFail = false;
    fireEvent.click(retryBtn);

    expect(screen.getByText("Recovered child content")).toBeDefined();
    consoleErrorSpy.mockRestore();
  });

  it("contains MarkdownRenderer crashes inside MessageBubble and recovers when Retry is clicked", async () => {
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});

    const urlSpy = vi
      .spyOn(markdownUrl, "sanitizeMarkdownUrl")
      .mockImplementation(() => {
        throw new Error("Simulated markdown renderer crash");
      });

    const message: AgentMessage = {
      id: "msg-crash-1",
      stepIndex: 0,
      agent: "writer",
      role: "content writer",
      content: "See [Recovered](https://example.com/docs) guide",
      isStreaming: false,
    };

    render(<MessageBubble message={message} isRunStreaming={false} />);

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(
      "Message formatting could not be rendered.",
    );

    const retryBtn = within(alert).getByRole("button", { name: "Retry" });
    expect(retryBtn.className).toContain("min-h-[44px]");

    urlSpy.mockRestore();
    fireEvent.click(retryBtn);

    await waitFor(() => {
      expect(screen.queryByRole("alert")).toBeNull();
      expect(
        screen.getByRole("link", { name: "Recovered (opens in a new tab)" }),
      ).toBeDefined();
    });

    consoleErrorSpy.mockRestore();
  });
});

describe("useStream and usePatternTraces resilience", () => {
  it("surfaces a friendly error message when live fetch fails with TimeoutError", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(
      new DOMException("The operation timed out.", "TimeoutError"),
    );

    const { result } = renderHook(() =>
      useStream("router", { demoMode: false }),
    );

    act(() => {
      result.current.send("router", "Hello timeout");
    });

    await waitFor(() => {
      expect(result.current.isStreaming).toBe(false);
      expect(result.current.error).toBe(
        "Request timed out — the server took too long to respond",
      );
    });
  });

  it("handles Object.prototype pattern keys safely in useStream and usePatternTraces", async () => {
    for (const protoPattern of ["__proto__", "toString", "constructor"]) {
      const { result, unmount } = renderHook(() =>
        useStream(protoPattern, { demoMode: true }),
      );

      expect(result.current.messages).toEqual([]);
      expect(result.current.traceNodes).toEqual([]);
      expect(result.current.isStreaming).toBe(false);

      act(() => {
        result.current.reset();
        result.current.replay();
        result.current.togglePause();
      });

      expect(result.current.messages).toEqual([]);
      unmount();

      const { result: tracesResult, unmount: unmountTraces } = renderHook(() =>
        usePatternTraces(protoPattern),
      );
      await waitFor(() => {
        expect(tracesResult.current.state.loading).toBe(false);
      });
      expect(tracesResult.current.state.traces).toEqual([]);
      expect(tracesResult.current.state.error).toContain(protoPattern);
      unmountTraces();
    }
  });

  it("aborts in-flight live SSE fetch and clears active demo playback timers on unmount", async () => {
    let capturedSignal: AbortSignal | undefined;
    vi.spyOn(globalThis, "fetch").mockImplementationOnce((_url, init) => {
      capturedSignal = init?.signal ?? undefined;
      return new Promise<Response>(() => {
        // Keep pending to verify unmount abort behavior
      });
    });

    const { result: liveResult, unmount: unmountLive } = renderHook(() =>
      useStream("router", { demoMode: false }),
    );

    act(() => {
      liveResult.current.send("router", "Long running prompt");
    });

    await waitFor(() => {
      expect(capturedSignal).toBeDefined();
    });
    expect(capturedSignal?.aborted).toBe(false);

    unmountLive();
    expect(capturedSignal?.aborted).toBe(true);

    // Demo mode playback timer cleanup on unmount
    const clearTimeoutSpy = vi.spyOn(globalThis, "clearTimeout");
    const { result: demoResult, unmount: unmountDemo } = renderHook(() =>
      useStream("router", { demoMode: true }),
    );

    act(() => {
      demoResult.current.send("router", "My invoice shows the wrong amount");
    });

    await waitFor(() => {
      expect(demoResult.current.isPlaybackActive).toBe(true);
    });

    clearTimeoutSpy.mockClear();
    unmountDemo();
    expect(clearTimeoutSpy).toHaveBeenCalled();
  });
});
