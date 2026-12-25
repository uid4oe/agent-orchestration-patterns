import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MAP_REDUCE_DEMO_TRACES } from "../data/demo-traces/map-reduce.ts";
import { useStream } from "../hooks/useStream.ts";
import {
  isValidStreamEvent,
  parseSSELines,
} from "../services/stream-transport.ts";
import {
  isAgentMessage,
  isHandoffMessage,
  isUserMessage,
  type RecordedStreamEvent,
  type StreamEvent,
} from "../types.ts";
import {
  buildReplaySchedule,
  computeStepEndOffset,
  createInitialState,
  finalizeUnexpectedEOF,
  getStepMilestoneIndices,
  reduceEvent,
  reduceTimelineToStep,
  SIBLING_ABORT_ERROR_MESSAGE,
} from "../utils/stream-engine.ts";

function makeSSEResponse(chunks: readonly string[]): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { "Content-Type": "text/event-stream" },
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("isValidStreamEvent & parseSSELines", () => {
  it("parses a single SSE data line", () => {
    const raw =
      'data: {"type":"agent_start","agent":"router","role":"classifier"}';
    const events = parseSSELines(raw);
    expect(events).toHaveLength(1);
    expect(events[0]).toEqual({
      type: "agent_start",
      agent: "router",
      role: "classifier",
    });
  });

  it("parses multiple SSE lines with both LF and CRLF line endings", () => {
    const raw = [
      'data: {"type":"agent_start","agent":"router","role":"classifier"}',
      ":heartbeat",
      'data: {"type":"chunk","agent":"router","content":"Hello"}',
    ].join("\r\n");
    const events = parseSSELines(raw);
    expect(events).toHaveLength(2);
    expect(events[0]?.type).toBe("agent_start");
    expect(events[1]?.type).toBe("chunk");
  });

  it("skips empty lines, comments, and [DONE] sentinel", () => {
    const raw = [
      "",
      ":heartbeat",
      "event: message",
      'data: {"type":"chunk","agent":"a","content":"x"}',
      "data: [DONE]",
      "",
    ].join("\n");
    const events = parseSSELines(raw);
    expect(events).toHaveLength(1);
    expect(events[0]?.type).toBe("chunk");
  });

  it("rejects malformed JSON and invalid non-StreamEvent JSON values", () => {
    const raw = [
      "data: {invalid json}",
      "data: 42",
      "data: null",
      'data: "just a string"',
      "data: []",
      'data: {"type":"unknown","foo":"bar"}',
      'data: {"type":"agent_start","agent":"router"}',
      'data: {"type":"agent_end","agent":"router","durationMs":-5,"usage":{"inputTokens":1,"outputTokens":1}}',
      'data: {"type":"done","totalUsage":{"inputTokens":"bad","outputTokens":2}}',
    ].join("\n");
    const events = parseSSELines(raw);
    expect(events).toHaveLength(0);
  });

  it("validates optional StreamEventMeta cleanly", () => {
    expect(
      isValidStreamEvent({
        type: "agent_start",
        agent: "mapper-1",
        role: "mapper",
        meta: { parallelGroup: "mappers", attempt: 1 },
      }),
    ).toBe(true);

    expect(
      isValidStreamEvent({
        type: "agent_start",
        agent: "mapper-1",
        role: "mapper",
        meta: { round: "bad" },
      }),
    ).toBe(false);
  });
});

describe("reduceEvent", () => {
  it("adds agent message, trace node with stepIndex, and activeAgents on agent_start", () => {
    const state = createInitialState();
    const next = reduceEvent(
      state,
      { type: "agent_start", agent: "router", role: "classifier" },
      120,
    );

    expect(next.messages).toHaveLength(1);
    const msg = next.messages[0];
    expect(msg && isAgentMessage(msg)).toBe(true);
    if (msg && isAgentMessage(msg)) {
      expect(msg.stepIndex).toBe(0);
      expect(msg.agent).toBe("router");
      expect(msg.isStreaming).toBe(true);
    }

    expect(next.traceNodes).toEqual([
      {
        stepIndex: 0,
        agent: "router",
        role: "classifier",
        status: "running",
        startOffsetMs: 120,
      },
    ]);
    expect(next.activeAgents).toEqual(["router"]);
    expect(next.recordedEvents).toHaveLength(1);
  });

  it("attributes interleaved parallel chunks cleanly across concurrent mappers", () => {
    let state = createInitialState();
    const events: StreamEvent[] = [
      {
        type: "agent_start",
        agent: "mapper-1",
        role: "mapper",
        meta: { parallelGroup: "mappers" },
      },
      {
        type: "agent_start",
        agent: "mapper-2",
        role: "mapper",
        meta: { parallelGroup: "mappers" },
      },
      { type: "chunk", agent: "mapper-1", content: "Alpha " },
      { type: "chunk", agent: "mapper-2", content: "Beta " },
      { type: "chunk", agent: "mapper-1", content: "one." },
      { type: "chunk", agent: "mapper-2", content: "two." },
      {
        type: "agent_end",
        agent: "mapper-2",
        durationMs: 400,
        usage: { inputTokens: 50, outputTokens: 20 },
      },
      {
        type: "agent_end",
        agent: "mapper-1",
        durationMs: 550,
        usage: { inputTokens: 60, outputTokens: 25 },
      },
    ];

    let elapsed = 100;
    for (const ev of events) {
      state = reduceEvent(state, ev, elapsed);
      elapsed += 50;
    }

    const agentMsgs = state.messages.filter(isAgentMessage);
    expect(agentMsgs).toHaveLength(2);
    expect(agentMsgs[0]?.agent).toBe("mapper-1");
    expect(agentMsgs[0]?.content).toBe("Alpha one.");
    expect(agentMsgs[0]?.isStreaming).toBe(false);
    expect(agentMsgs[1]?.agent).toBe("mapper-2");
    expect(agentMsgs[1]?.content).toBe("Beta two.");
    expect(agentMsgs[1]?.isStreaming).toBe(false);
    expect(state.activeAgents).toEqual([]);
  });

  it("records distinct stepIndex and edge endpoints across repeated agent runs", () => {
    let state = createInitialState();
    const events: StreamEvent[] = [
      { type: "agent_start", agent: "bull", role: "debater", meta: { round: 1 } },
      { type: "chunk", agent: "bull", content: "R1 bull" },
      {
        type: "agent_end",
        agent: "bull",
        durationMs: 300,
        usage: { inputTokens: 100, outputTokens: 50 },
      },
      { type: "handoff", from: "bull", to: "bear", reason: "round 1" },
      { type: "agent_start", agent: "bear", role: "debater", meta: { round: 1 } },
      { type: "chunk", agent: "bear", content: "R1 bear" },
      {
        type: "agent_end",
        agent: "bear",
        durationMs: 320,
        usage: { inputTokens: 150, outputTokens: 55 },
      },
      { type: "handoff", from: "bear", to: "bull", reason: "next round" },
      { type: "agent_start", agent: "bull", role: "debater", meta: { round: 2 } },
      { type: "chunk", agent: "bull", content: "R2 bull" },
      {
        type: "agent_end",
        agent: "bull",
        durationMs: 340,
        usage: { inputTokens: 210, outputTokens: 60 },
      },
      { type: "handoff", from: "bull", to: "bear", reason: "round 2" },
      { type: "agent_start", agent: "bear", role: "debater", meta: { round: 2 } },
      { type: "chunk", agent: "bear", content: "R2 bear" },
      {
        type: "agent_end",
        agent: "bear",
        durationMs: 350,
        usage: { inputTokens: 270, outputTokens: 65 },
      },
    ];

    for (const ev of events) {
      state = reduceEvent(state, ev);
    }

    expect(state.traceNodes.map((n) => n.stepIndex)).toEqual([0, 1, 2, 3]);
    expect(state.traceEdges).toEqual([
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
    ]);
    expect(state.messages.filter(isHandoffMessage)).toHaveLength(3);
  });

  it("clears isStreaming and marks running message & node on error", () => {
    let state = { ...createInitialState(), isStreaming: true };
    state = reduceEvent(state, {
      type: "agent_start",
      agent: "router",
      role: "classifier",
    });
    state = reduceEvent(state, {
      type: "error",
      agent: "router",
      message: "Provider quota exceeded",
    });

    expect(state.isStreaming).toBe(false);
    expect(state.error).toBe("Provider quota exceeded");
    expect(state.activeAgents).toEqual([]);
    expect(state.traceNodes[0]?.status).toBe("error");

    const msg = state.messages[0];
    expect(msg && isAgentMessage(msg)).toBe(true);
    if (msg && isAgentMessage(msg)) {
      expect(msg.isStreaming).toBe(false);
      expect(msg.hasError).toBe(true);
      expect(msg.errorMessage).toBe("Provider quota exceeded");
    }
  });

  it("finalizes all streaming messages on done even if agent_end was omitted", () => {
    let state = { ...createInitialState(), isStreaming: true };
    state = reduceEvent(state, {
      type: "agent_start",
      agent: "router",
      role: "classifier",
    });
    state = reduceEvent(
      state,
      { type: "done", totalUsage: { inputTokens: 80, outputTokens: 15 } },
      450,
    );

    expect(state.isStreaming).toBe(false);
    expect(state.activeAgents).toEqual([]);
    expect(state.runDurationMs).toBe(450);
    const msg = state.messages[0];
    if (msg && isAgentMessage(msg)) {
      expect(msg.isStreaming).toBe(false);
    }
  });

  it("finalizeUnexpectedEOF clears stuck streaming state cleanly", () => {
    let state = { ...createInitialState(), isStreaming: true };
    state = reduceEvent(state, {
      type: "agent_start",
      agent: "writer",
      role: "content writer",
    });
    const settled = finalizeUnexpectedEOF(state);

    expect(settled.isStreaming).toBe(false);
    expect(settled.error).toContain("unexpectedly");
    expect(settled.activeAgents).toEqual([]);
    expect(settled.traceNodes[0]?.status).toBe("error");
    const msg = settled.messages[0];
    if (msg && isAgentMessage(msg)) {
      expect(msg.isStreaming).toBe(false);
      expect(msg.hasError).toBe(true);
    }
  });

  it("tracks completedStepCount incrementally across reduceEvent and reduceTimelineToStep", () => {
    let state = createInitialState();
    expect(state.completedStepCount).toBe(0);

    const events: Array<{ elapsedMs: number; event: StreamEvent }> = [
      {
        elapsedMs: 10,
        event: { type: "agent_start", agent: "router", role: "classifier" },
      },
      {
        elapsedMs: 50,
        event: { type: "chunk", agent: "router", content: "BILLING" },
      },
      {
        elapsedMs: 110,
        event: {
          type: "agent_end",
          agent: "router",
          durationMs: 100,
          usage: { inputTokens: 10, outputTokens: 2 },
        },
      },
      {
        elapsedMs: 150,
        event: { type: "agent_start", agent: "billing", role: "specialist" },
      },
      {
        elapsedMs: 250,
        event: { type: "error", agent: "billing", message: "Timeout" },
      },
    ];

    for (const item of events) {
      state = reduceEvent(state, item.event, item.elapsedMs);
    }
    expect(state.completedStepCount).toBe(2);
    expect(getStepMilestoneIndices(events)).toEqual([2, 4]);
    expect(computeStepEndOffset(150, 100, 100)).toBe(200);
    expect(computeStepEndOffset(250, 100, 100)).toBe(250);
    expect(SIBLING_ABORT_ERROR_MESSAGE).toBe(
      "Aborted after sibling agent error",
    );

    const scrubbed = reduceTimelineToStep({
      baseMessages: [],
      timelineEvents: state.recordedEvents,
      stepCount: 1,
      demoNotice: null,
      lastInput: "test",
    });
    expect(scrubbed.completedStepCount).toBe(1);
    expect(scrubbed.scrubStep).toBe(1);
  });
});

describe("useStream hook (Live SSE & Demo Replay)", () => {
  it("streams live SSE with CRLF framing and heartbeats", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      makeSSEResponse([
        ":heartbeat\r\n\r\n",
        'data: {"type":"agent_start","agent":"router","role":"classifier"}\r\n\r\n',
        'data: {"type":"chunk","agent":"router","content":"BILLING"}\r\n\r\n',
        'data: {"type":"agent_end","agent":"router","durationMs":120,"usage":{"inputTokens":40,"outputTokens":2}}\r\n\r\n',
        'data: {"type":"done","totalUsage":{"inputTokens":40,"outputTokens":2}}\r\n\r\n',
      ]),
    );

    const { result } = renderHook(() => useStream("router", { demoMode: false }));

    act(() => {
      result.current.send("router", "My invoice is wrong");
    });

    await waitFor(() => {
      expect(result.current.isStreaming).toBe(false);
      expect(result.current.totalUsage).toEqual({
        inputTokens: 40,
        outputTokens: 2,
      });
    });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(result.current.error).toBeNull();
    expect(result.current.traceNodes).toHaveLength(1);
    expect(result.current.canReplay).toBe(true);
  });

  it("handles unexpected SSE EOF without done event cleanly", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      makeSSEResponse([
        'data: {"type":"agent_start","agent":"router","role":"classifier"}\n\n',
        'data: {"type":"chunk","agent":"router","content":"partial"}\n\n',
      ]),
    );

    const { result } = renderHook(() => useStream("router", { demoMode: false }));

    act(() => {
      result.current.send("router", "Test EOF");
    });

    await waitFor(() => {
      expect(result.current.isStreaming).toBe(false);
      expect(result.current.error).toContain("unexpectedly");
    });

    expect(result.current.traceNodes[0]?.status).toBe("error");
  });

  it("preserves per-pattern state when switching patterns", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      makeSSEResponse([
        'data: {"type":"agent_start","agent":"router","role":"classifier"}\n\n',
        'data: {"type":"agent_end","agent":"router","durationMs":100,"usage":{"inputTokens":20,"outputTokens":2}}\n\n',
        'data: {"type":"done","totalUsage":{"inputTokens":20,"outputTokens":2}}\n\n',
      ]),
    );

    const { result, rerender } = renderHook(
      ({ pattern }: { pattern: string | null }) =>
        useStream(pattern, { demoMode: false }),
      { initialProps: { pattern: "router" } },
    );

    act(() => {
      result.current.send("router", "Hello router");
    });

    await waitFor(() => {
      expect(result.current.traceNodes).toHaveLength(1);
    });

    rerender({ pattern: "pipeline" });
    expect(result.current.messages).toHaveLength(0);
    expect(result.current.traceNodes).toHaveLength(0);

    rerender({ pattern: "router" });
    expect(result.current.traceNodes).toHaveLength(1);
    expect(result.current.messages.length).toBeGreaterThanOrEqual(2);
  });

  it("plays recorded Demo traces with zero fetch calls, skipToEnd, scrubToStep, and replay", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    const { result } = renderHook(() => useStream("router", { demoMode: true }));

    act(() => {
      result.current.send("router", "My invoice shows the wrong amount");
    });

    await waitFor(() => {
      expect(result.current.isPlaybackActive).toBe(true);
    });

    // Toggle pause and speed during active playback
    act(() => {
      result.current.togglePause();
      result.current.setSpeed(4);
    });
    expect(result.current.isPaused).toBe(true);
    expect(result.current.speed).toBe(4);

    // Skip to end completes immediately and deterministically
    act(() => {
      result.current.skipToEnd();
    });

    expect(result.current.isStreaming).toBe(false);
    expect(result.current.isPlaybackActive).toBe(false);
    expect(result.current.traceNodes).toHaveLength(2);
    expect(result.current.totalSteps).toBe(2);
    expect(result.current.demoNotice).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();

    // Scrub backward to step 1 and forward back to step 2
    act(() => {
      result.current.scrubToStep(1);
    });
    expect(result.current.traceNodes).toHaveLength(1);
    expect(result.current.currentStep).toBe(1);
    expect(result.current.isScrubbed).toBe(true);

    act(() => {
      result.current.scrubToStep(2);
    });
    expect(result.current.traceNodes).toHaveLength(2);
    expect(result.current.isScrubbed).toBe(false);

    // Replay restarts scheduled playback and can be canceled cleanly
    act(() => {
      result.current.replay();
    });
    expect(result.current.isPlaybackActive).toBe(true);
    expect(result.current.isStreaming).toBe(true);

    act(() => {
      result.current.cancel();
    });
    expect(result.current.isPlaybackActive).toBe(false);
    expect(result.current.isStreaming).toBe(false);
    expect(result.current.error).toBeNull();
  });

  it("shows transparent demoNotice when a custom prompt matches closest demo trace", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    const { result } = renderHook(() => useStream("router", { demoMode: true }));

    act(() => {
      result.current.send("router", "Why does uploading a PDF fail in Safari?");
    });

    await waitFor(() => {
      expect(result.current.isPlaybackActive).toBe(true);
    });

    act(() => {
      result.current.skipToEnd();
    });

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(result.current.demoNotice).toContain("Static Demo Mode");
    expect(result.current.traceNodes[1]?.agent).toBe("technical");
  });

  it("finalizes active stream cleanly on rapid pattern switch without leaking playback state", async () => {
    const { result, rerender } = renderHook(
      ({ pattern }: { pattern: string | null }) =>
        useStream(pattern, { demoMode: true }),
      { initialProps: { pattern: "router" } },
    );

    act(() => {
      result.current.send("router", "My invoice shows the wrong amount");
    });

    await waitFor(() => {
      expect(result.current.isPlaybackActive).toBe(true);
    });

    rerender({ pattern: "pipeline" });
    expect(result.current.isStreaming).toBe(false);
    expect(result.current.isPlaybackActive).toBe(false);
    expect(result.current.isPaused).toBe(false);

    rerender({ pattern: "router" });
    expect(result.current.isStreaming).toBe(false);
    expect(result.current.isPlaybackActive).toBe(false);
    expect(result.current.activeAgents).toEqual([]);
  });

  it("cancels cleanly mid-demo-load before dynamic trace resolves", async () => {
    const { result } = renderHook(() =>
      useStream("reflection", { demoMode: true }),
    );

    act(() => {
      result.current.send(
        "reflection",
        "Write a persuasive pitch for a startup that uses AI to reduce food waste in restaurants",
      );
      result.current.cancel();
    });

    await new Promise((resolve) => setTimeout(resolve, 40));

    expect(result.current.isStreaming).toBe(false);
    expect(result.current.isPlaybackActive).toBe(false);
    expect(result.current.traceNodes).toHaveLength(0);
  });

  it("replays and skips incomplete EOF live timelines without hanging in isStreaming", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      makeSSEResponse([
        'data: {"type":"agent_start","agent":"router","role":"classifier"}\n\n',
        'data: {"type":"chunk","agent":"router","content":"PARTIAL"}\n\n',
      ]),
    );

    const { result } = renderHook(() =>
      useStream("router", { demoMode: false }),
    );

    act(() => {
      result.current.send("router", "Trigger EOF");
    });

    await waitFor(() => {
      expect(result.current.isStreaming).toBe(false);
      expect(result.current.canReplay).toBe(true);
    });

    act(() => {
      result.current.replay();
    });
    expect(result.current.isPlaybackActive).toBe(true);

    act(() => {
      result.current.skipToEnd();
    });

    expect(result.current.isPlaybackActive).toBe(false);
    expect(result.current.isStreaming).toBe(false);
    expect(result.current.activeAgents).toEqual([]);
    expect(result.current.canReplay).toBe(true);
  });

  it("archives prior turns cleanly in multi-turn chat so scrub and replay never duplicate messages", async () => {
    const { result } = renderHook(() => useStream("router", { demoMode: true }));

    // Turn 1
    act(() => {
      result.current.send("router", "My invoice shows the wrong amount");
    });
    await waitFor(() => {
      expect(result.current.isPlaybackActive).toBe(true);
    });
    act(() => {
      result.current.skipToEnd();
    });

    const turn1Count = result.current.messages.length;
    expect(turn1Count).toBeGreaterThanOrEqual(3);

    // Scrub Turn 1 backward, then send Turn 2 — Turn 1 should be archived intact
    act(() => {
      result.current.scrubToStep(1);
    });
    expect(result.current.isScrubbed).toBe(true);

    act(() => {
      result.current.send(
        "router",
        "The app crashes when I try to upload a file",
      );
    });
    await waitFor(() => {
      expect(result.current.isPlaybackActive).toBe(true);
    });
    act(() => {
      result.current.skipToEnd();
    });

    const agentMsgs = result.current.messages.filter(isAgentMessage);
    expect(agentMsgs).toHaveLength(4);
    expect(agentMsgs[0]?.isHistorical).toBe(true);
    expect(agentMsgs[1]?.isHistorical).toBe(true);
    expect(agentMsgs[2]?.isHistorical).toBeUndefined();
    expect(agentMsgs[2]?.stepIndex).toBe(0);
    expect(agentMsgs[3]?.isHistorical).toBeUndefined();
    expect(agentMsgs[3]?.stepIndex).toBe(1);

    // Scrubbing Turn 2 to step 0 preserves Turn 1 + Turn 2's user prompt cleanly
    act(() => {
      result.current.scrubToStep(0);
    });
    expect(result.current.messages).toHaveLength(turn1Count + 1);
    expect(result.current.traceNodes).toHaveLength(0);

    // Replaying Turn 2 restores Turn 2 cleanly without duplicating Turn 1
    act(() => {
      result.current.replay();
    });
    act(() => {
      result.current.skipToEnd();
    });
    expect(result.current.messages.filter(isAgentMessage)).toHaveLength(4);
    expect(result.current.traceNodes).toHaveLength(2);
    expect(result.current.traceNodes[1]?.agent).toBe("technical");
  });

  it("plays exact demo trace by traceId deterministically and preserves activeTraceId across scrub and replay", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const { result } = renderHook(() =>
      useStream("map-reduce", { demoMode: true }),
    );

    act(() => {
      result.current.playDemoTrace("map-reduce", "0");
    });

    await waitFor(() => {
      expect(result.current.isPlaybackActive).toBe(true);
    });

    act(() => {
      result.current.skipToEnd();
    });

    const resolvedTraceId = result.current.activeTraceId;
    expect(resolvedTraceId).not.toBeNull();
    expect(result.current.activeTraceLabel).not.toBeNull();
    expect(result.current.traceNodes.length).toBeGreaterThanOrEqual(4);
    expect(fetchSpy).not.toHaveBeenCalled();

    const fullSnapshot = result.current.traceNodes.map((n) => ({
      agent: n.agent,
      durationMs: n.durationMs,
      usage: n.usage,
    }));

    act(() => {
      result.current.scrubToStep(2);
    });
    expect(result.current.activeTraceId).toBe(resolvedTraceId);

    act(() => {
      result.current.replay();
    });
    act(() => {
      result.current.skipToEnd();
    });

    expect(result.current.activeTraceId).toBe(resolvedTraceId);
    expect(
      result.current.traceNodes.map((n) => ({
        agent: n.agent,
        durationMs: n.durationMs,
        usage: n.usage,
      })),
    ).toEqual(fullSnapshot);
  });

  it("finalizes cleanly when playDemoTrace receives an unknown traceId without leaving isStreaming stuck", async () => {
    const onNotFound = vi.fn();
    const { result } = renderHook(() => useStream("router", { demoMode: true }));

    act(() => {
      result.current.send("router", "My invoice shows the wrong amount");
    });
    await waitFor(() => {
      expect(result.current.isPlaybackActive).toBe(true);
    });

    act(() => {
      result.current.playDemoTrace("router", "nonexistent-trace-id", onNotFound);
    });

    await waitFor(() => {
      expect(onNotFound).toHaveBeenCalledTimes(1);
    });
    expect(result.current.isStreaming).toBe(false);
    expect(result.current.isPlaybackActive).toBe(false);
    expect(result.current.activeAgents).toEqual([]);
  });

  it("sets isStreaming immediately on playDemoTrace and computes baseMessages functionally after reset()", async () => {
    const { result } = renderHook(() => useStream("router", { demoMode: true }));

    // Play an initial turn to completion
    act(() => {
      result.current.send("router", "My invoice shows the wrong amount");
    });
    await waitFor(() => {
      expect(result.current.isPlaybackActive).toBe(true);
    });
    act(() => {
      result.current.skipToEnd();
    });
    expect(result.current.messages.length).toBeGreaterThanOrEqual(3);

    // Call reset() and playDemoTrace() in the same tick; isStreaming must flip immediately
    // and pre-reset messages must NOT leak into baseMessages across async resolution
    act(() => {
      result.current.reset();
      result.current.playDemoTrace("router", "router-technical-upload");
    });
    expect(result.current.isStreaming).toBe(true);

    await waitFor(() => {
      expect(result.current.isPlaybackActive).toBe(true);
    });
    act(() => {
      result.current.skipToEnd();
    });

    const userMsgs = result.current.messages.filter(isUserMessage);
    expect(userMsgs).toHaveLength(1);
    expect(userMsgs[0]?.content).toBe(
      "The app crashes when I try to upload a file",
    );
    expect(result.current.messages.filter(isAgentMessage)).toHaveLength(2);
  });

  it("preserves playback controller on scrub while active/paused and resumes forward on togglePause", async () => {
    const { result } = renderHook(() => useStream("router", { demoMode: true }));

    act(() => {
      result.current.setSpeed(4);
      result.current.send("router", "My invoice shows the wrong amount");
    });

    await waitFor(() => {
      expect(result.current.isPlaybackActive).toBe(true);
    });

    // Pause and scrub directly to step 1 while controller is active
    act(() => {
      result.current.togglePause();
      result.current.scrubToStep(1);
    });

    expect(result.current.isPlaybackActive).toBe(true);
    expect(result.current.isPaused).toBe(true);
    expect(result.current.currentStep).toBe(1);
    expect(result.current.traceNodes).toHaveLength(1);

    // Resume continues forward from step 1 through completion without duplicating step 0
    act(() => {
      result.current.togglePause();
    });
    expect(result.current.isPaused).toBe(false);
    expect(result.current.isPlaybackActive).toBe(true);

    await waitFor(
      () => {
        expect(result.current.isStreaming).toBe(false);
        expect(result.current.isPlaybackActive).toBe(false);
      },
      { timeout: 4000 },
    );

    expect(result.current.traceNodes).toHaveLength(2);
    expect(result.current.traceNodes[0]?.agent).toBe("router");
    expect(result.current.traceNodes[1]?.agent).toBe("billing");
    expect(result.current.messages.filter(isAgentMessage)).toHaveLength(2);
  });

  it("resumes forward from a scrubbed step on a completed Demo trace via togglePause", async () => {
    const { result } = renderHook(() => useStream("router", { demoMode: true }));

    act(() => {
      result.current.setSpeed(4);
      result.current.send("router", "My invoice shows the wrong amount");
    });

    await waitFor(() => {
      expect(result.current.isPlaybackActive).toBe(true);
    });
    act(() => {
      result.current.skipToEnd();
    });

    expect(result.current.isPlaybackActive).toBe(false);
    expect(result.current.totalSteps).toBe(2);

    // Scrub backward to step 1 on completed trace
    act(() => {
      result.current.scrubToStep(1);
    });
    expect(result.current.isScrubbed).toBe(true);
    expect(result.current.currentStep).toBe(1);
    expect(result.current.traceNodes).toHaveLength(1);

    // togglePause resumes forward from step 1 cleanly
    act(() => {
      result.current.togglePause();
    });
    expect(result.current.isPlaybackActive).toBe(true);
    expect(result.current.isStreaming).toBe(true);

    await waitFor(
      () => {
        expect(result.current.isStreaming).toBe(false);
        expect(result.current.isPlaybackActive).toBe(false);
      },
      { timeout: 4000 },
    );

    expect(result.current.traceNodes).toHaveLength(2);
    expect(result.current.currentStep).toBe(2);
    expect(result.current.isScrubbed).toBe(false);
    expect(result.current.messages.filter(isAgentMessage)).toHaveLength(2);
  });

  it("ignores Error and DOMException AbortError instances without leaving isStreaming stuck", async () => {
    const abortErr = new Error("Aborted");
    abortErr.name = "AbortError";
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(abortErr);

    const { result } = renderHook(() =>
      useStream("router", { demoMode: false }),
    );

    act(() => {
      result.current.send("router", "Abort test");
    });

    await waitFor(() => {
      expect(result.current.isStreaming).toBe(false);
    });
    expect(result.current.error).toBeNull();
    expect(result.current.activeAgents).toEqual([]);

    const domAbort = new DOMException("The operation was aborted.", "AbortError");
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(domAbort);

    act(() => {
      result.current.send("router", "DOMException abort test");
    });

    await waitFor(() => {
      expect(result.current.isStreaming).toBe(false);
    });
    expect(result.current.error).toBeNull();
    expect(result.current.activeAgents).toEqual([]);
  });

  it("ignores scrubToStep during active Live SSE streaming without aborting the request", async () => {
    let capturedSignal: AbortSignal | undefined;
    let releaseStream: (() => void) | undefined;
    const encoder = new TextEncoder();

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          encoder.encode(
            `data: ${JSON.stringify({ type: "agent_start", agent: "researcher", role: "research" })}\n\n` +
              `data: ${JSON.stringify({ type: "agent_end", agent: "researcher", durationMs: 120, usage: { inputTokens: 10, outputTokens: 20 } })}\n\n` +
              `data: ${JSON.stringify({ type: "agent_start", agent: "writer", role: "writer" })}\n\n`,
          ),
        );
        releaseStream = () => {
          controller.enqueue(
            encoder.encode(
              `data: ${JSON.stringify({ type: "agent_end", agent: "writer", durationMs: 150, usage: { inputTokens: 15, outputTokens: 25 } })}\n\n` +
                `data: ${JSON.stringify({ type: "done", totalUsage: { inputTokens: 25, outputTokens: 45 } })}\n\n`,
            ),
          );
          controller.close();
        };
      },
    });

    vi.spyOn(globalThis, "fetch").mockImplementationOnce((_input, init) => {
      capturedSignal = init?.signal ?? undefined;
      return Promise.resolve(
        new Response(stream, {
          status: 200,
          headers: { "Content-Type": "text/event-stream" },
        }),
      );
    });

    const { result } = renderHook(() =>
      useStream("pipeline", { demoMode: false }),
    );

    act(() => {
      result.current.send("pipeline", "Live scrub test");
    });

    await waitFor(() => {
      expect(result.current.isStreaming).toBe(true);
      expect(result.current.totalSteps).toBe(1);
    });

    // Attempt to scrub mid-stream: must NOT abort fetch or mutate state
    act(() => {
      result.current.scrubToStep(0);
    });

    expect(capturedSignal?.aborted).toBe(false);
    expect(result.current.isStreaming).toBe(true);
    expect(result.current.traceNodes).toHaveLength(2);

    // Let live stream finish cleanly
    act(() => {
      releaseStream?.();
    });

    await waitFor(() => {
      expect(result.current.isStreaming).toBe(false);
    });
    expect(result.current.traceNodes).toHaveLength(2);
    expect(result.current.totalSteps).toBe(2);
  });

  it("records endOffsetMs and durationMs on errored TraceNodes even when done arrives later", () => {
    const startState = reduceEvent(
      createInitialState(),
      { type: "agent_start", agent: "researcher", role: "research" },
      100,
    );
    const errState = reduceEvent(
      startState,
      { type: "error", agent: "system", message: "Upstream timeout" },
      500,
    );
    const doneState = reduceEvent(
      errState,
      { type: "done", totalUsage: { inputTokens: 0, outputTokens: 0 } },
      580,
    );

    const node = doneState.traceNodes[0];
    expect(node).toBeDefined();
    expect(node?.status).toBe("error");
    expect(node?.startOffsetMs).toBe(100);
    expect(node?.endOffsetMs).toBe(500);
    expect(node?.durationMs).toBe(400);
  });

  it("finalizes all parallel sibling mappers on error and computes durationMs on done", () => {
    let state = { ...createInitialState(), isStreaming: true };
    state = reduceEvent(
      state,
      {
        type: "agent_start",
        agent: "mapper-1",
        role: "mapper",
        meta: { parallelGroup: "mappers" },
      },
      100,
    );
    state = reduceEvent(
      state,
      {
        type: "agent_start",
        agent: "mapper-2",
        role: "mapper",
        meta: { parallelGroup: "mappers" },
      },
      112,
    );
    state = reduceEvent(
      state,
      {
        type: "agent_start",
        agent: "mapper-3",
        role: "mapper",
        meta: { parallelGroup: "mappers" },
      },
      124,
    );
    state = reduceEvent(
      state,
      { type: "chunk", agent: "mapper-1", content: "Part 1" },
      200,
    );
    state = reduceEvent(
      state,
      { type: "error", agent: "mapper-2", message: "Provider 503" },
      450,
    );

    expect(state.isStreaming).toBe(false);
    expect(state.activeAgents).toEqual([]);
    expect(state.error).toBe("Provider 503");
    expect(state.traceNodes.map((n) => n.status)).toEqual([
      "error",
      "error",
      "error",
    ]);
    expect(state.traceNodes[0]?.durationMs).toBe(350);
    expect(state.traceNodes[1]?.durationMs).toBe(338);
    expect(state.traceNodes[2]?.durationMs).toBe(326);

    const msgs = state.messages.filter(isAgentMessage);
    expect(msgs.every((m) => !m.isStreaming && m.hasError)).toBe(true);
    expect(msgs[1]?.errorMessage).toBe("Provider 503");
    expect(msgs[0]?.errorMessage).toBe("Aborted after sibling agent error");
    expect(msgs[2]?.errorMessage).toBe("Aborted after sibling agent error");

    // Trailing done must not overwrite errored sibling mappers back to "done"
    const afterDone = reduceEvent(
      state,
      { type: "done", totalUsage: { inputTokens: 120, outputTokens: 30 } },
      480,
    );
    expect(afterDone.traceNodes.map((n) => n.status)).toEqual([
      "error",
      "error",
      "error",
    ]);

    // Done closing a still-running node without agent_end computes durationMs
    let unclosed = { ...createInitialState(), isStreaming: true };
    unclosed = reduceEvent(
      unclosed,
      { type: "agent_start", agent: "router", role: "classifier" },
      80,
    );
    unclosed = reduceEvent(
      unclosed,
      { type: "done", totalUsage: { inputTokens: 10, outputTokens: 2 } },
      330,
    );
    expect(unclosed.traceNodes[0]?.status).toBe("done");
    expect(unclosed.traceNodes[0]?.endOffsetMs).toBe(330);
    expect(unclosed.traceNodes[0]?.durationMs).toBe(250);
  });

  it("finalizeUnexpectedEOF triggers on stranded activeAgents/open messages and preserves existing error", () => {
    let state = { ...createInitialState(), isStreaming: false };
    state = reduceEvent(
      state,
      { type: "agent_start", agent: "mapper-1", role: "mapper" },
      50,
    );
    state = reduceEvent(
      state,
      { type: "chunk", agent: "mapper-1", content: "partial" },
      180,
    );
    state = { ...state, isStreaming: false, error: "Backend timeout" };

    const settled = finalizeUnexpectedEOF(state);
    expect(settled.error).toBe("Backend timeout");
    expect(settled.activeAgents).toEqual([]);
    expect(settled.endedWithUnexpectedEof).toBe(true);
    expect(settled.traceNodes[0]?.status).toBe("error");
    expect(settled.traceNodes[0]?.endOffsetMs).toBe(180);
    expect(settled.traceNodes[0]?.durationMs).toBe(130);
    const msg = settled.messages.filter(isAgentMessage)[0];
    expect(msg?.isStreaming).toBe(false);
    expect(msg?.hasError).toBe(true);
    expect(msg?.errorMessage).toBe("Backend timeout");
  });

  it("preserves exact authored Map-Reduce demo cadence in buildReplaySchedule and falls back cleanly for Live SSE", () => {
    const mrTrace = MAP_REDUCE_DEMO_TRACES[0];
    expect(mrTrace).toBeDefined();
    if (!mrTrace) return;

    const demoTimeline: RecordedStreamEvent[] = mrTrace.events.map(
      (item, index) => ({
        index,
        elapsedMs: item.elapsedMs,
        delayMs: item.delayMs,
        event: item.event,
      }),
    );

    const schedule = buildReplaySchedule(demoTimeline);
    expect(schedule.map((item) => item.delayMs)).toEqual(
      mrTrace.events.map((item) => item.delayMs),
    );

    const fanOutDelays = schedule
      .filter(
        (item) =>
          item.event.type === "handoff" && item.event.from === "splitter",
      )
      .map((item) => item.delayMs);
    expect(fanOutDelays).toEqual([260, 200, 200]);

    const gatherDelay = schedule.find(
      (item) => item.event.type === "handoff" && item.event.from === "mappers",
    )?.delayMs;
    expect(gatherDelay).toBe(560);

    const mapperStartDelays = schedule
      .filter(
        (item) =>
          item.event.type === "agent_start" && item.event.role === "mapper",
      )
      .map((item) => item.delayMs);
    expect(mapperStartDelays).toEqual([220, 110, 110]);

    // Live SSE fallback without authored delayMs uses bounded calm cadence
    const liveTimeline: RecordedStreamEvent[] = [
      {
        index: 0,
        elapsedMs: 0,
        event: { type: "agent_start", agent: "router", role: "classifier" },
      },
      {
        index: 1,
        elapsedMs: 160,
        event: { type: "chunk", agent: "router", content: "BILLING" },
      },
      {
        index: 2,
        elapsedMs: 260,
        event: {
          type: "agent_end",
          agent: "router",
          durationMs: 260,
          usage: { inputTokens: 20, outputTokens: 2 },
        },
      },
      {
        index: 3,
        elapsedMs: 300,
        event: {
          type: "handoff",
          from: "router",
          to: "billing",
          reason: "billing",
        },
      },
      {
        index: 4,
        elapsedMs: 350,
        event: { type: "done", totalUsage: { inputTokens: 20, outputTokens: 2 } },
      },
    ];
    const liveSchedule = buildReplaySchedule(liveTimeline);
    expect(liveSchedule.map((item) => item.delayMs)).toEqual([
      220, 96, 180, 520, 220,
    ]);
  });

  it("resumes forward cleanly via togglePause after cancel() or pattern switch mid-playback without duplicating partial steps", async () => {
    const { result, rerender } = renderHook(
      ({ pattern }: { pattern: string | null }) =>
        useStream(pattern, { demoMode: true }),
      { initialProps: { pattern: "router" } },
    );

    act(() => {
      result.current.setSpeed(4);
      result.current.send("router", "My invoice shows the wrong amount");
    });

    // Wait until step 1 (router) finishes and step 2 (billing) has started streaming
    await waitFor(
      () => {
        expect(result.current.currentStep).toBe(1);
        expect(result.current.traceNodes.length).toBe(2);
      },
      { timeout: 4000 },
    );

    // Stop mid-playback during billing
    act(() => {
      result.current.cancel();
    });
    expect(result.current.isStreaming).toBe(false);
    expect(result.current.isPlaybackActive).toBe(false);
    expect(result.current.isScrubbed).toBe(false);
    expect(result.current.currentStep).toBe(1);
    expect(result.current.totalSteps).toBe(2);
    expect(result.current.traceNodes[1]?.durationMs).toBeGreaterThanOrEqual(0);
    expect(result.current.traceNodes[1]?.endOffsetMs).toBeGreaterThanOrEqual(
      result.current.traceNodes[1]?.startOffsetMs ?? 0,
    );

    // Resume from canceled mid-step state via togglePause
    act(() => {
      result.current.togglePause();
    });
    expect(result.current.isPlaybackActive).toBe(true);
    expect(result.current.isStreaming).toBe(true);

    await waitFor(
      () => {
        expect(result.current.isStreaming).toBe(false);
        expect(result.current.isPlaybackActive).toBe(false);
      },
      { timeout: 4000 },
    );

    expect(result.current.traceNodes).toHaveLength(2);
    expect(result.current.messages.filter(isAgentMessage)).toHaveLength(2);
    expect(result.current.currentStep).toBe(2);

    // Replay and switch pattern mid-run, then switch back and resume via togglePause
    act(() => {
      result.current.replay();
    });
    await waitFor(
      () => {
        expect(result.current.currentStep).toBe(1);
      },
      { timeout: 4000 },
    );

    rerender({ pattern: "pipeline" });
    rerender({ pattern: "router" });
    expect(result.current.isStreaming).toBe(false);
    expect(result.current.currentStep).toBe(1);

    act(() => {
      result.current.togglePause();
    });
    expect(result.current.isPlaybackActive).toBe(true);

    await waitFor(
      () => {
        expect(result.current.isStreaming).toBe(false);
        expect(result.current.isPlaybackActive).toBe(false);
      },
      { timeout: 4000 },
    );
    expect(result.current.traceNodes).toHaveLength(2);
    expect(result.current.messages.filter(isAgentMessage)).toHaveLength(2);
  });

  it("keeps statesRef synchronously updated across same-tick scrubToStep -> togglePause and skipToEnd -> replay", async () => {
    const { result } = renderHook(() => useStream("router", { demoMode: true }));

    act(() => {
      result.current.setSpeed(4);
      result.current.send("router", "My invoice shows the wrong amount");
    });
    await waitFor(() => {
      expect(result.current.isPlaybackActive).toBe(true);
    });

    // Same-tick skipToEnd() followed immediately by replay()
    act(() => {
      result.current.skipToEnd();
      result.current.replay();
    });
    expect(result.current.isPlaybackActive).toBe(true);
    expect(result.current.isStreaming).toBe(true);

    act(() => {
      result.current.skipToEnd();
    });
    expect(result.current.isPlaybackActive).toBe(false);
    expect(result.current.traceNodes).toHaveLength(2);

    // Same-tick scrubToStep(1) followed immediately by togglePause()
    act(() => {
      result.current.scrubToStep(1);
      result.current.togglePause();
    });
    expect(result.current.isPlaybackActive).toBe(true);
    expect(result.current.isStreaming).toBe(true);

    await waitFor(
      () => {
        expect(result.current.isStreaming).toBe(false);
        expect(result.current.isPlaybackActive).toBe(false);
      },
      { timeout: 4000 },
    );
    expect(result.current.traceNodes).toHaveLength(2);
    expect(result.current.messages.filter(isAgentMessage)).toHaveLength(2);
  });

  it("preserves unexpected-EOF error status on replay completion, skipToEnd, and scrubToStep", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      makeSSEResponse([
        'data: {"type":"agent_start","agent":"router","role":"classifier"}\n\n',
        'data: {"type":"agent_end","agent":"router","durationMs":100,"usage":{"inputTokens":10,"outputTokens":2}}\n\n',
        'data: {"type":"agent_start","agent":"billing","role":"specialist"}\n\n',
        'data: {"type":"chunk","agent":"billing","content":"Partial"}\n\n',
      ]),
    );

    const { result } = renderHook(() =>
      useStream("router", { demoMode: false }),
    );

    act(() => {
      result.current.setSpeed(4);
      result.current.send("router", "Trigger EOF replay");
    });

    await waitFor(() => {
      expect(result.current.isStreaming).toBe(false);
      expect(result.current.error).toContain("unexpectedly");
    });
    expect(result.current.traceNodes[1]?.status).toBe("error");

    // Natural replay completion preserves unexpected EOF error
    act(() => {
      result.current.replay();
    });
    await waitFor(
      () => {
        expect(result.current.isPlaybackActive).toBe(false);
        expect(result.current.isStreaming).toBe(false);
      },
      { timeout: 4000 },
    );
    expect(result.current.error).toContain("unexpectedly");
    expect(result.current.traceNodes[1]?.status).toBe("error");

    // Scrub to step 0 clears error, scrub back to totalSteps restores EOF error
    act(() => {
      result.current.scrubToStep(0);
    });
    expect(result.current.error).toBeNull();

    act(() => {
      result.current.scrubToStep(1);
    });
    expect(result.current.error).toContain("unexpectedly");
    expect(result.current.traceNodes[1]?.status).toBe("error");
  });

  it("applies [error, done] atomically during replay without desyncing isStreaming from isPlaybackActive", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      makeSSEResponse([
        'data: {"type":"agent_start","agent":"router","role":"classifier"}\n\n',
        'data: {"type":"chunk","agent":"router","content":"Checking..."}\n\n',
        'data: {"type":"error","agent":"router","message":"Model overloaded"}\n\n',
        'data: {"type":"done","totalUsage":{"inputTokens":25,"outputTokens":4}}\n\n',
      ]),
    );

    const { result } = renderHook(() =>
      useStream("router", { demoMode: false }),
    );

    act(() => {
      result.current.send("router", "Error then done");
    });

    await waitFor(() => {
      expect(result.current.isStreaming).toBe(false);
      expect(result.current.error).toBe("Model overloaded");
      expect(result.current.totalUsage).toEqual({
        inputTokens: 25,
        outputTokens: 4,
      });
    });

    vi.useFakeTimers();
    try {
      act(() => {
        result.current.replay();
      });
      expect(result.current.isPlaybackActive).toBe(true);
      expect(result.current.isStreaming).toBe(true);

      for (let i = 0; i < 6 && result.current.isPlaybackActive; i += 1) {
        act(() => {
          vi.advanceTimersByTime(300);
        });
        expect(result.current.isStreaming).toBe(result.current.isPlaybackActive);
      }

      expect(result.current.isPlaybackActive).toBe(false);
      expect(result.current.isStreaming).toBe(false);
      expect(result.current.error).toBe("Model overloaded");
      expect(result.current.totalUsage).toEqual({
        inputTokens: 25,
        outputTokens: 4,
      });
      expect(result.current.traceNodes[0]?.status).toBe("error");
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not overwrite a recorded backend SSE error when the underlying stream throws on close", async () => {
    const encoder = new TextEncoder();
    let pulled = false;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (!pulled) {
          pulled = true;
          controller.enqueue(
            encoder.encode(
              'data: {"type":"agent_start","agent":"router","role":"classifier"}\n\n' +
                'data: {"type":"error","agent":"router","message":"Backend quota exceeded"}\n\n',
            ),
          );
          return;
        }
        controller.error(new Error("Socket closed unexpectedly"));
      },
    });

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(stream, {
        status: 200,
        headers: { "Content-Type": "text/event-stream" },
      }),
    );

    const { result } = renderHook(() =>
      useStream("router", { demoMode: false }),
    );

    act(() => {
      result.current.send("router", "Backend error before socket drop");
    });

    await waitFor(() => {
      expect(result.current.isStreaming).toBe(false);
      expect(result.current.error).toBe("Backend quota exceeded");
    });
  });

  it("guards scrubToStep against NaN/Infinity and skips timer reset on redundant setSpeed", async () => {
    const { result } = renderHook(() => useStream("router", { demoMode: true }));

    act(() => {
      result.current.send("router", "My invoice shows the wrong amount");
    });
    await waitFor(() => {
      expect(result.current.isPlaybackActive).toBe(true);
    });

    // Clicking the already-active speed (1x) must not clear or reschedule the timer
    const clearSpy = vi.spyOn(globalThis, "clearTimeout");
    const setSpy = vi.spyOn(globalThis, "setTimeout");
    act(() => {
      result.current.setSpeed(1);
    });
    expect(clearSpy).not.toHaveBeenCalled();
    expect(setSpy).not.toHaveBeenCalled();

    // Non-finite scrubToStep inputs clamp cleanly to step 0 without producing NaN
    act(() => {
      result.current.scrubToStep(Number.NaN);
    });
    expect(result.current.currentStep).toBe(0);
    expect(Number.isFinite(result.current.currentStep)).toBe(true);

    act(() => {
      result.current.scrubToStep(Number.POSITIVE_INFINITY);
    });
    expect(result.current.currentStep).toBe(0);

    act(() => {
      result.current.scrubToStep(1.9);
    });
    expect(result.current.currentStep).toBe(1);
    expect(result.current.traceNodes).toHaveLength(1);
  });

  it("restores open parallel Map-Reduce mappers cleanly on scrubToStep(2) -> cancel() -> togglePause()", async () => {
    const mrTrace = MAP_REDUCE_DEMO_TRACES[0];
    expect(mrTrace).toBeDefined();
    if (!mrTrace) return;

    const expectedTextByAgent = new Map<string, string>();
    const expectedEndByAgent = new Map<
      string,
      { durationMs: number; inputTokens: number; outputTokens: number }
    >();
    for (const item of mrTrace.events) {
      if (item.event.type === "chunk") {
        expectedTextByAgent.set(
          item.event.agent,
          (expectedTextByAgent.get(item.event.agent) ?? "") +
            item.event.content,
        );
      } else if (item.event.type === "agent_end") {
        expectedEndByAgent.set(item.event.agent, {
          durationMs: item.event.durationMs,
          inputTokens: item.event.usage.inputTokens,
          outputTokens: item.event.usage.outputTokens,
        });
      }
    }

    const { result } = renderHook(() =>
      useStream("map-reduce", { demoMode: true }),
    );

    act(() => {
      result.current.setSpeed(4);
      result.current.playDemoTrace("map-reduce", mrTrace.id);
    });

    await waitFor(() => {
      expect(result.current.isPlaybackActive).toBe(true);
    });

    // Scrub to step 2 (splitter + mapper-1 finished; mapper-2 and mapper-3 in flight)
    act(() => {
      result.current.scrubToStep(2);
    });
    expect(result.current.isScrubbed).toBe(true);
    expect(result.current.isPaused).toBe(true);
    expect(result.current.currentStep).toBe(2);
    expect(result.current.activeAgents).toEqual(
      expect.arrayContaining(["mapper-2", "mapper-3"]),
    );

    // Cancel clears scrubStep while preserving derived milestone currentStep = 2
    act(() => {
      result.current.cancel();
    });
    expect(result.current.isStreaming).toBe(false);
    expect(result.current.isPlaybackActive).toBe(false);
    expect(result.current.isScrubbed).toBe(false);
    expect(result.current.currentStep).toBe(2);
    expect(result.current.totalSteps).toBe(5);
    expect(result.current.activeAgents).toEqual([]);

    // togglePause restores mapper-2 and mapper-3 to running/isStreaming before resuming
    act(() => {
      result.current.togglePause();
    });
    expect(result.current.isPlaybackActive).toBe(true);
    expect(result.current.isStreaming).toBe(true);
    expect(result.current.isScrubbed).toBe(false);
    expect(result.current.activeAgents).toEqual(
      expect.arrayContaining(["mapper-2", "mapper-3"]),
    );

    await waitFor(
      () => {
        expect(result.current.isStreaming).toBe(false);
        expect(result.current.isPlaybackActive).toBe(false);
      },
      { timeout: 6000 },
    );

    const assertAllFiveAgentsComplete = () => {
      expect(result.current.currentStep).toBe(5);
      expect(result.current.totalSteps).toBe(5);
      expect(result.current.isScrubbed).toBe(false);
      expect(result.current.traceNodes).toHaveLength(5);

      const agentMessages = result.current.messages.filter(isAgentMessage);
      expect(agentMessages).toHaveLength(5);

      for (const agent of [
        "splitter",
        "mapper-1",
        "mapper-2",
        "mapper-3",
        "reducer",
      ]) {
        const node = result.current.traceNodes.find((n) => n.agent === agent);
        const msg = agentMessages.find((m) => m.agent === agent);
        const expectedEnd = expectedEndByAgent.get(agent);
        const expectedText = expectedTextByAgent.get(agent);

        expect(node?.status).toBe("done");
        expect(node?.durationMs).toBe(expectedEnd?.durationMs);
        expect(node?.usage).toEqual({
          inputTokens: expectedEnd?.inputTokens,
          outputTokens: expectedEnd?.outputTokens,
        });

        expect(msg?.isStreaming).toBe(false);
        expect(msg?.content).toBe(expectedText);
        expect(msg?.durationMs).toBe(expectedEnd?.durationMs);
        expect(msg?.usage).toEqual({
          inputTokens: expectedEnd?.inputTokens,
          outputTokens: expectedEnd?.outputTokens,
        });
      }
    };

    assertAllFiveAgentsComplete();

    // Also verify completed-trace scrubToStep(2) -> cancel() -> togglePause()
    act(() => {
      result.current.scrubToStep(2);
    });
    expect(result.current.isScrubbed).toBe(true);
    expect(result.current.activeAgents).toEqual(
      expect.arrayContaining(["mapper-2", "mapper-3"]),
    );

    act(() => {
      result.current.cancel();
    });
    expect(result.current.isScrubbed).toBe(false);
    expect(result.current.currentStep).toBe(2);
    expect(result.current.activeAgents).toEqual([]);

    act(() => {
      result.current.togglePause();
    });
    expect(result.current.isPlaybackActive).toBe(true);

    await waitFor(
      () => {
        expect(result.current.isStreaming).toBe(false);
        expect(result.current.isPlaybackActive).toBe(false);
      },
      { timeout: 6000 },
    );

    assertAllFiveAgentsComplete();
  });

  it("preserves partial output and EOF/canceled state on scrubToStep(0) for non-empty 0-milestone recordings", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      makeSSEResponse([
        'data: {"type":"agent_start","agent":"router","role":"classifier"}\n\n',
        'data: {"type":"chunk","agent":"router","content":"Partial live response"}\n\n',
      ]),
    );

    const { result } = renderHook(() =>
      useStream("router", { demoMode: false }),
    );

    act(() => {
      result.current.send("router", "Zero-milestone EOF");
    });

    await waitFor(() => {
      expect(result.current.isStreaming).toBe(false);
      expect(result.current.error).toContain("unexpectedly");
    });

    expect(result.current.totalSteps).toBe(0);
    expect(result.current.currentStep).toBe(0);
    expect(result.current.traceNodes).toHaveLength(1);
    expect(result.current.traceNodes[0]?.status).toBe("error");

    act(() => {
      result.current.scrubToStep(0);
    });

    expect(result.current.totalSteps).toBe(0);
    expect(result.current.currentStep).toBe(0);
    expect(result.current.isScrubbed).toBe(false);
    expect(result.current.error).toContain("unexpectedly");
    expect(result.current.recordedEvents).toHaveLength(2);
    expect(result.current.traceNodes).toHaveLength(1);
    expect(result.current.traceNodes[0]?.status).toBe("error");

    const eofMsg = result.current.messages.filter(isAgentMessage)[0];
    expect(eofMsg?.content).toBe("Partial live response");
    expect(eofMsg?.isStreaming).toBe(false);
    expect(eofMsg?.hasError).toBe(true);

    // Also verify 0-milestone canceled Live stream preserves partial output on scrubToStep(0)
    const encoder = new TextEncoder();
    const openStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          encoder.encode(
            'data: {"type":"agent_start","agent":"router","role":"classifier"}\n\n' +
              'data: {"type":"chunk","agent":"router","content":"Canceled partial"}\n\n',
          ),
        );
      },
    });
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(openStream, {
        status: 200,
        headers: { "Content-Type": "text/event-stream" },
      }),
    );

    act(() => {
      result.current.reset();
      result.current.send("router", "Zero-milestone cancel");
    });

    await waitFor(() => {
      expect(result.current.messages.filter(isAgentMessage)[0]?.content).toBe(
        "Canceled partial",
      );
    });

    act(() => {
      result.current.cancel();
    });
    expect(result.current.isStreaming).toBe(false);
    expect(result.current.totalSteps).toBe(0);
    expect(result.current.traceNodes[0]?.status).toBe("done");

    act(() => {
      result.current.scrubToStep(0);
    });
    expect(result.current.error).toBeNull();
    expect(result.current.traceNodes).toHaveLength(1);
    expect(result.current.traceNodes[0]?.status).toBe("done");
    expect(result.current.messages.filter(isAgentMessage)[0]?.content).toBe(
      "Canceled partial",
    );
  });
});
