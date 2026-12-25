import { describe, it, expect } from "vitest";
import {
  addUsage,
  isErrorEmitted,
  markErrorEmitted,
  OutputParseError,
  throwIfAborted,
} from "../stream/types.js";
import { runPatternLifecycle } from "../stream/lifecycle.js";
import type {
  StreamEvent,
  StreamEventMeta,
  StreamEmitter,
  TokenUsage,
} from "../stream/types.js";

describe("StreamEvent types", () => {
  it("accepts valid agent_start event", () => {
    const event: StreamEvent = {
      type: "agent_start",
      agent: "router",
      role: "classifier",
    };
    expect(event.type).toBe("agent_start");
  });

  it("accepts valid chunk event", () => {
    const event: StreamEvent = {
      type: "chunk",
      agent: "router",
      content: "Hello",
    };
    expect(event.type).toBe("chunk");
  });

  it("accepts valid handoff event", () => {
    const event: StreamEvent = {
      type: "handoff",
      from: "router",
      to: "billing",
      reason: "billing intent detected",
    };
    expect(event.type).toBe("handoff");
  });

  it("accepts valid agent_end event", () => {
    const usage: TokenUsage = { inputTokens: 100, outputTokens: 50 };
    const event: StreamEvent = {
      type: "agent_end",
      agent: "router",
      durationMs: 500,
      usage,
    };
    expect(event.type).toBe("agent_end");
  });

  it("accepts valid error event", () => {
    const event: StreamEvent = {
      type: "error",
      agent: "router",
      message: "Something went wrong",
    };
    expect(event.type).toBe("error");
  });

  it("accepts valid done event", () => {
    const event: StreamEvent = {
      type: "done",
      totalUsage: { inputTokens: 200, outputTokens: 100 },
    };
    expect(event.type).toBe("done");
  });
});

describe("StreamEmitter", () => {
  it("collects events via emit", () => {
    const events: StreamEvent[] = [];
    const emitter: StreamEmitter = {
      emit: (event: StreamEvent) => events.push(event),
    };

    emitter.emit({ type: "agent_start", agent: "test", role: "worker" });
    emitter.emit({ type: "chunk", agent: "test", content: "hello" });
    emitter.emit({ type: "agent_end", agent: "test", durationMs: 100, usage: { inputTokens: 5, outputTokens: 3 } });
    emitter.emit({ type: "done", totalUsage: { inputTokens: 5, outputTokens: 3 } });

    expect(events).toHaveLength(4);
    expect(events.map((e) => e.type)).toEqual([
      "agent_start",
      "chunk",
      "agent_end",
      "done",
    ]);
  });

  it("maintains correct event ordering for multi-agent flow", () => {
    const events: StreamEvent[] = [];
    const emitter: StreamEmitter = {
      emit: (event: StreamEvent) => events.push(event),
    };

    // Simulate a router -> specialist flow
    emitter.emit({ type: "agent_start", agent: "router", role: "classifier" });
    emitter.emit({ type: "chunk", agent: "router", content: "Classifying..." });
    emitter.emit({ type: "agent_end", agent: "router", durationMs: 200, usage: { inputTokens: 50, outputTokens: 10 } });
    emitter.emit({ type: "handoff", from: "router", to: "billing", reason: "billing intent" });
    emitter.emit({ type: "agent_start", agent: "billing", role: "specialist" });
    emitter.emit({ type: "chunk", agent: "billing", content: "Here is your invoice..." });
    emitter.emit({ type: "agent_end", agent: "billing", durationMs: 400, usage: { inputTokens: 100, outputTokens: 80 } });
    emitter.emit({ type: "done", totalUsage: { inputTokens: 150, outputTokens: 90 } });

    const types = events.map((e) => e.type);
    expect(types).toEqual([
      "agent_start",
      "chunk",
      "agent_end",
      "handoff",
      "agent_start",
      "chunk",
      "agent_end",
      "done",
    ]);

    // Verify handoff fires between agent executions
    const handoffIndex = types.indexOf("handoff");
    expect(types[handoffIndex - 1]).toBe("agent_end");
    expect(types[handoffIndex + 1]).toBe("agent_start");
  });

  it("supports optional meta on agent_start, handoff, and agent_end", () => {
    const meta: StreamEventMeta = {
      round: 2,
      iteration: 1,
      attempt: 1,
      parallelGroup: "mappers",
    };
    const events: StreamEvent[] = [
      { type: "agent_start", agent: "bull", role: "debater", meta },
      { type: "handoff", from: "bull", to: "bear", reason: "turn", meta },
      {
        type: "agent_end",
        agent: "bull",
        durationMs: 120,
        usage: { inputTokens: 10, outputTokens: 20 },
        meta,
      },
    ];
    expect(events).toHaveLength(3);
  });

  it("accumulates token usage with addUsage", () => {
    const total: TokenUsage = { inputTokens: 10, outputTokens: 5 };
    addUsage(total, { inputTokens: 25, outputTokens: 15 });
    expect(total).toEqual({ inputTokens: 35, outputTokens: 20 });
  });

  it("tracks emitted error objects and safely ignores non-object values", () => {
    const err = new Error("boom");
    expect(isErrorEmitted(err)).toBe(false);
    markErrorEmitted(err);
    expect(isErrorEmitted(err)).toBe(true);

    markErrorEmitted("string error");
    markErrorEmitted(null);
    markErrorEmitted(undefined);
    expect(isErrorEmitted("string error")).toBe(false);
    expect(isErrorEmitted(null)).toBe(false);
    expect(isErrorEmitted(undefined)).toBe(false);
  });
});

describe("throwIfAborted", () => {
  it("does nothing when signal is undefined or not aborted", () => {
    const controller = new AbortController();
    expect(() => throwIfAborted(undefined)).not.toThrow();
    expect(() => throwIfAborted(controller.signal)).not.toThrow();
  });

  it("throws the signal reason when aborted with an explicit reason", () => {
    const controller = new AbortController();
    const reason = new Error("client gone");
    controller.abort(reason);

    let caught: unknown;
    try {
      throwIfAborted(controller.signal);
    } catch (err) {
      caught = err;
    }
    expect(caught).toBe(reason);
  });

  it("falls back to Error('Aborted') when aborted signal has undefined reason", () => {
    const fakeSignal = { aborted: true, reason: undefined } as unknown as AbortSignal;
    expect(() => throwIfAborted(fakeSignal)).toThrow("Aborted");
  });
});

describe("runPatternLifecycle", () => {
  it("returns output and emits done with accumulated usage on success", async () => {
    const events: StreamEvent[] = [];
    const emitter: StreamEmitter = { emit: (e) => events.push(e) };

    const result = await runPatternLifecycle(emitter, async (totalUsage) => {
      addUsage(totalUsage, { inputTokens: 12, outputTokens: 8 });
      return "final output";
    });

    expect(result).toEqual({
      output: "final output",
      totalUsage: { inputTokens: 12, outputTokens: 8 },
    });
    expect(events).toEqual([
      { type: "done", totalUsage: { inputTokens: 12, outputTokens: 8 } },
    ]);
  });

  it("attributes unhandled errors using getErrorAgent and defaults to 'system'", async () => {
    const defaultEvents: StreamEvent[] = [];
    await runPatternLifecycle(
      { emit: (e) => defaultEvents.push(e) },
      async () => {
        throw new Error("boom");
      },
    );
    expect(defaultEvents).toEqual([
      { type: "error", agent: "system", message: "boom" },
      { type: "done", totalUsage: { inputTokens: 0, outputTokens: 0 } },
    ]);

    let activeAgent = "triage";
    const customEvents: StreamEvent[] = [];
    await runPatternLifecycle(
      { emit: (e) => customEvents.push(e) },
      async () => {
        activeAgent = "billing";
        throw new Error("billing down");
      },
      { getErrorAgent: () => activeAgent },
    );
    expect(customEvents).toEqual([
      { type: "error", agent: "billing", message: "billing down" },
      { type: "done", totalUsage: { inputTokens: 0, outputTokens: 0 } },
    ]);
  });

  it("preserves OutputParseError usage and skips duplicate error events", async () => {
    const events: StreamEvent[] = [];
    const emitter: StreamEmitter = { emit: (e) => events.push(e) };

    const result = await runPatternLifecycle(emitter, async (totalUsage) => {
      addUsage(totalUsage, { inputTokens: 10, outputTokens: 5 });
      const err = new OutputParseError("bad json", { inputTokens: 20, outputTokens: 10 });
      emitter.emit({ type: "error", agent: "splitter", message: err.message });
      markErrorEmitted(err);
      throw err;
    });

    expect(result).toEqual({
      output: "",
      totalUsage: { inputTokens: 30, outputTokens: 15 },
    });
    expect(events).toEqual([
      { type: "error", agent: "splitter", message: "bad json" },
      { type: "done", totalUsage: { inputTokens: 30, outputTokens: 15 } },
    ]);
  });

  it("suppresses error and done events and skips fn when signal is aborted", async () => {
    const controller = new AbortController();
    controller.abort(new Error("cancelled"));
    const events: StreamEvent[] = [];
    let fnCalled = false;

    const result = await runPatternLifecycle(
      { signal: controller.signal, emit: (e) => events.push(e) },
      async () => {
        fnCalled = true;
        return "unreachable";
      },
    );

    expect(fnCalled).toBe(false);
    expect(events).toHaveLength(0);
    expect(result).toEqual({
      output: "",
      totalUsage: { inputTokens: 0, outputTokens: 0 },
    });
  });
});
