import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { Response } from "express";
import type { StreamEvent } from "@agent-patterns/core";
import { SSEStreamEmitter } from "../stream.js";

interface MockResponseExtras {
  written: string[];
  ended: boolean;
  writableEnded: boolean;
  destroyed: boolean;
  writableLength?: number;
  headers: Record<string, string>;
  closeHandler: (() => void) | null;
  errorHandler: (() => void) | null;
  off: ReturnType<typeof vi.fn>;
  destroy: ReturnType<typeof vi.fn>;
  endCallCount: number;
  writeImpl?: (data: string) => boolean;
}

function createMockResponse(
  overrides?: Partial<
    Pick<
      MockResponseExtras,
      "writableEnded" | "destroyed" | "writableLength" | "writeImpl"
    >
  >,
): Response & MockResponseExtras {
  const mock = {
    written: [] as string[],
    ended: false,
    writableEnded: overrides?.writableEnded ?? false,
    destroyed: overrides?.destroyed ?? false,
    writableLength: overrides?.writableLength,
    headers: {} as Record<string, string>,
    closeHandler: null as (() => void) | null,
    errorHandler: null as (() => void) | null,
    off: vi.fn(),
    destroy: vi.fn((_err?: Error) => {
      mock.destroyed = true;
      return mock;
    }),
    endCallCount: 0,
    writeImpl: overrides?.writeImpl,
    setHeader(name: string, value: string) {
      mock.headers[name] = value;
      return mock;
    },
    flushHeaders: vi.fn(),
    write(data: string) {
      if (mock.writeImpl) {
        return mock.writeImpl(data);
      }
      mock.written.push(data);
      return true;
    },
    end() {
      mock.ended = true;
      mock.writableEnded = true;
      mock.endCallCount += 1;
    },
    on(event: string, handler: () => void) {
      if (event === "close") {
        mock.closeHandler = handler;
      } else if (event === "error") {
        mock.errorHandler = handler;
      }
      return mock;
    },
  };
  return mock as unknown as Response & MockResponseExtras;
}

describe("SSEStreamEmitter", () => {
  let res: ReturnType<typeof createMockResponse>;
  let emitter: SSEStreamEmitter;

  beforeEach(() => {
    vi.useFakeTimers();
    res = createMockResponse();
    emitter = new SSEStreamEmitter(res);
  });

  afterEach(() => {
    emitter.end();
    vi.useRealTimers();
  });

  it("sets SSE headers including charset, no-transform, and X-Accel-Buffering on construction", () => {
    expect(res.headers["Content-Type"]).toBe("text/event-stream; charset=utf-8");
    expect(res.headers["Cache-Control"]).toBe("no-cache, no-transform");
    expect(res.headers["Connection"]).toBe("keep-alive");
    expect(res.headers["X-Accel-Buffering"]).toBe("no");
    expect(res.flushHeaders).toHaveBeenCalled();
  });

  it("writes events in SSE data format", () => {
    const event: StreamEvent = {
      type: "chunk",
      agent: "test",
      content: "hello",
    };
    emitter.emit(event);

    expect(res.written).toHaveLength(1);
    expect(res.written[0]).toBe(`data: ${JSON.stringify(event)}\n\n`);
  });

  it("ends response on done event and makes subsequent emit calls safe no-ops", () => {
    const done: StreamEvent = {
      type: "done",
      totalUsage: { inputTokens: 10, outputTokens: 5 },
    };
    emitter.emit(done);

    expect(res.written).toHaveLength(1);
    expect(res.ended).toBe(true);
    expect(emitter.signal.aborted).toBe(false);

    // Subsequent writes after done must not write after end or throw
    emitter.emit({ type: "chunk", agent: "test", content: "late chunk" });
    emitter.emit(done);
    expect(res.written).toHaveLength(1);
    expect(res.endCallCount).toBe(1);

    // Close firing after clean done must not abort the signal
    res.closeHandler?.();
    expect(emitter.signal.aborted).toBe(false);
  });

  it("does not end response on non-done events", () => {
    emitter.emit({ type: "chunk", agent: "test", content: "hi" });
    expect(res.ended).toBe(false);
  });

  it("aborts signal and no-ops after premature client disconnect", () => {
    expect(emitter.signal.aborted).toBe(false);
    res.closeHandler?.();

    expect(emitter.signal.aborted).toBe(true);
    emitter.emit({ type: "chunk", agent: "test", content: "should not write" });
    expect(res.written).toHaveLength(0);
  });

  it("streams multiple events in order", () => {
    const events: StreamEvent[] = [
      { type: "agent_start", agent: "a", role: "worker" },
      { type: "chunk", agent: "a", content: "hello" },
      { type: "agent_end", agent: "a", durationMs: 100, usage: { inputTokens: 5, outputTokens: 3 } },
      { type: "done", totalUsage: { inputTokens: 5, outputTokens: 3 } },
    ];

    for (const event of events) {
      emitter.emit(event);
    }

    expect(res.written).toHaveLength(4);
    for (let i = 0; i < events.length; i++) {
      expect(res.written[i]).toBe(`data: ${JSON.stringify(events[i])}\n\n`);
    }
  });

  it("emits periodic heartbeats while open and stops cleanly after done or end", () => {
    vi.advanceTimersByTime(15_000);
    expect(res.written).toEqual([":heartbeat\n\n"]);

    vi.advanceTimersByTime(15_000);
    expect(res.written).toEqual([":heartbeat\n\n", ":heartbeat\n\n"]);

    emitter.emit({ type: "done", totalUsage: { inputTokens: 0, outputTokens: 0 } });
    const countAfterDone = res.written.length;

    vi.advanceTimersByTime(60_000);
    expect(res.written).toHaveLength(countAfterDone);
  });

  it("stops heartbeats and is idempotent when end() is called directly", () => {
    emitter.end();
    emitter.end();

    expect(res.ended).toBe(true);
    expect(res.endCallCount).toBe(1);
    expect(emitter.signal.aborted).toBe(false);

    vi.advanceTimersByTime(45_000);
    expect(res.written).toHaveLength(0);
  });

  it("handles write errors cleanly by closing, clearing heartbeats, and aborting signal", () => {
    const failingRes = createMockResponse({
      writeImpl: () => {
        throw new Error("EPIPE");
      },
    });
    const failingEmitter = new SSEStreamEmitter(failingRes);

    expect(() =>
      failingEmitter.emit({ type: "chunk", agent: "a", content: "boom" }),
    ).not.toThrow();

    expect(failingEmitter.signal.aborted).toBe(true);
    vi.advanceTimersByTime(30_000);
    expect(failingRes.written).toHaveLength(0);
  });

  it("skips writes when response is already ended or destroyed", () => {
    const endedRes = createMockResponse({ writableEnded: true });
    const endedEmitter = new SSEStreamEmitter(endedRes);
    endedEmitter.emit({ type: "chunk", agent: "a", content: "skip" });
    expect(endedRes.written).toHaveLength(0);
    expect(endedEmitter.signal.aborted).toBe(false);
    expect(endedRes.flushHeaders).not.toHaveBeenCalled();
    endedEmitter.end();

    const destroyedRes = createMockResponse({ destroyed: true });
    const destroyedEmitter = new SSEStreamEmitter(destroyedRes);
    destroyedEmitter.emit({ type: "chunk", agent: "a", content: "skip" });
    expect(destroyedRes.written).toHaveLength(0);
    expect(destroyedEmitter.signal.aborted).toBe(true);
    expect(destroyedRes.flushHeaders).not.toHaveBeenCalled();
    destroyedEmitter.end();
  });

  it("aborts signal and stops heartbeats on response error event or late destroy", () => {
    res.errorHandler?.();
    expect(emitter.signal.aborted).toBe(true);
    vi.advanceTimersByTime(30_000);
    expect(res.written).toHaveLength(0);

    const lateDestroyRes = createMockResponse();
    const lateEmitter = new SSEStreamEmitter(lateDestroyRes);
    lateDestroyRes.destroyed = true;
    lateEmitter.emit({ type: "chunk", agent: "a", content: "drop" });
    expect(lateDestroyRes.written).toHaveLength(0);
    expect(lateEmitter.signal.aborted).toBe(true);
    vi.advanceTimersByTime(30_000);
    expect(lateDestroyRes.written).toHaveLength(0);
  });

  it("stops writes and heartbeats without aborting when response becomes writableEnded mid-stream", () => {
    const midEndRes = createMockResponse();
    const midEmitter = new SSEStreamEmitter(midEndRes);

    midEmitter.emit({ type: "chunk", agent: "a", content: "before-end" });
    expect(midEndRes.written).toHaveLength(1);

    midEndRes.writableEnded = true;
    midEmitter.emit({ type: "chunk", agent: "a", content: "after-end" });

    expect(midEndRes.written).toHaveLength(1);
    expect(midEmitter.signal.aborted).toBe(false);

    vi.advanceTimersByTime(45_000);
    expect(midEndRes.written).toHaveLength(1);
  });

  it("aborts signal, stops heartbeats, and ends response when abort() is called", () => {
    const abortRes = createMockResponse();
    const abortEmitter = new SSEStreamEmitter(abortRes);
    const reason = new Error("server shutdown");

    abortEmitter.abort(reason);

    expect(abortEmitter.signal.aborted).toBe(true);
    expect(abortEmitter.signal.reason).toBe(reason);
    expect(abortRes.ended).toBe(true);
    expect(abortRes.endCallCount).toBe(1);

    abortEmitter.emit({ type: "chunk", agent: "a", content: "ignored" });
    abortEmitter.abort();
    expect(abortRes.written).toHaveLength(0);
    expect(abortRes.endCallCount).toBe(1);

    vi.advanceTimersByTime(45_000);
    expect(abortRes.written).toHaveLength(0);
  });

  it("links an external shutdown AbortSignal and removes its listener on normal end", () => {
    const shutdownController = new AbortController();
    const removeSpy = vi.spyOn(shutdownController.signal, "removeEventListener");

    const normalRes = createMockResponse();
    const normalEmitter = new SSEStreamEmitter(normalRes, shutdownController.signal);
    normalEmitter.end();
    expect(removeSpy).toHaveBeenCalledWith("abort", expect.any(Function));

    const activeRes = createMockResponse();
    const activeEmitter = new SSEStreamEmitter(activeRes, shutdownController.signal);
    const shutdownReason = new Error("SIGTERM");
    shutdownController.abort(shutdownReason);

    expect(activeEmitter.signal.aborted).toBe(true);
    expect(activeEmitter.signal.reason).toBe(shutdownReason);
    expect(activeRes.ended).toBe(true);

    const lateRes = createMockResponse();
    const lateEmitter = new SSEStreamEmitter(lateRes, shutdownController.signal);
    expect(lateEmitter.signal.aborted).toBe(true);
    expect(lateRes.flushHeaders).not.toHaveBeenCalled();
    expect(lateRes.ended).toBe(true);
  });

  it("emits timeout error + done and aborts signal when maxDurationMs elapses", () => {
    const timedRes = createMockResponse();
    const timedEmitter = new SSEStreamEmitter(timedRes, {
      maxDurationMs: 10_000,
    });

    vi.advanceTimersByTime(9_999);
    expect(timedEmitter.signal.aborted).toBe(false);
    expect(timedRes.ended).toBe(false);

    vi.advanceTimersByTime(1);
    expect(timedEmitter.signal.aborted).toBe(true);
    expect(timedRes.ended).toBe(true);
    expect(timedRes.written).toEqual([
      `data: ${JSON.stringify({ type: "error", agent: "system", message: "Stream timed out" })}\n\n`,
      `data: ${JSON.stringify({ type: "done", totalUsage: { inputTokens: 0, outputTokens: 0 } })}\n\n`,
    ]);

    // Subsequent emissions and timers are no-ops
    vi.advanceTimersByTime(60_000);
    expect(timedRes.written).toHaveLength(2);
  });

  it("aborts and destroys stalled consumers when writableLength exceeds maxBufferedBytes", () => {
    const stalledRes = createMockResponse({ writableLength: 2_048 });
    const stalledEmitter = new SSEStreamEmitter(stalledRes, {
      maxBufferedBytes: 1_024,
    });

    stalledEmitter.emit({ type: "chunk", agent: "a", content: "dropped" });

    expect(stalledEmitter.signal.aborted).toBe(true);
    expect(stalledRes.destroy).toHaveBeenCalledTimes(1);
    expect(stalledRes.destroyed).toBe(true);
    expect(stalledRes.written).toHaveLength(0);
  });

  it("detaches close and error listeners on close()", () => {
    const cleanRes = createMockResponse();
    const cleanEmitter = new SSEStreamEmitter(cleanRes);

    cleanEmitter.end();

    expect(cleanRes.off).toHaveBeenCalledWith("close", cleanRes.closeHandler);
    expect(cleanRes.off).toHaveBeenCalledWith("error", cleanRes.errorHandler);
  });

  it("sanitizes error events and catches JSON serialization failures safely", () => {
    emitter.emit({
      type: "error",
      agent: "worker",
      message: "Failed with sk-secret-abc at /etc/shadow\n    at foo (/app/x.ts:1:1)",
    });

    expect(res.written).toHaveLength(1);
    expect(res.written[0]).not.toContain("sk-secret-abc");
    expect(res.written[0]).not.toContain("/etc/shadow");
    expect(res.written[0]).not.toContain("/app/x.ts");

    const circular: Record<string, unknown> = {
      type: "chunk",
      agent: "a",
      content: "x",
    };
    circular["self"] = circular;
    expect(() =>
      emitter.emit(circular as unknown as StreamEvent),
    ).not.toThrow();
    expect(res.written).toHaveLength(2);
    expect(res.written[1]).toContain("Failed to serialize stream event");
  });
});
