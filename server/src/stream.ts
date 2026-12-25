import type { Response } from "express";
import type { StreamEmitter, StreamEvent } from "@agent-patterns/core";
import { sanitizeClientError } from "./utils/error-sanitizer.js";

const HEARTBEAT_INTERVAL_MS = 15_000;
export const DEFAULT_MAX_STREAM_DURATION_MS = 300_000;
export const DEFAULT_MAX_BUFFERED_BYTES = 1_048_576;

export interface SSEStreamEmitterOptions {
  shutdownSignal?: AbortSignal;
  maxDurationMs?: number;
  maxBufferedBytes?: number;
}

function isAbortSignal(
  value: AbortSignal | SSEStreamEmitterOptions | undefined,
): value is AbortSignal {
  return (
    value !== undefined &&
    typeof value === "object" &&
    "aborted" in value &&
    typeof value.addEventListener === "function"
  );
}

export class SSEStreamEmitter implements StreamEmitter {
  private closed = false;
  private readonly abortController = new AbortController();
  private readonly heartbeatTimer: ReturnType<typeof setInterval> | null;
  private readonly durationTimer: ReturnType<typeof setTimeout> | null;
  private readonly maxBufferedBytes: number;
  private readonly shutdownSignal: AbortSignal | undefined;
  private readonly onShutdownAbort: (() => void) | null;
  private readonly onResClose: (() => void) | null;
  private readonly onResError: (() => void) | null;

  readonly signal: AbortSignal;

  constructor(
    private readonly res: Response,
    shutdownOrOptions?: AbortSignal | SSEStreamEmitterOptions,
  ) {
    const options: SSEStreamEmitterOptions = isAbortSignal(shutdownOrOptions)
      ? { shutdownSignal: shutdownOrOptions }
      : (shutdownOrOptions ?? {});
    const shutdownSignal = options.shutdownSignal;
    const maxDurationMs =
      options.maxDurationMs ?? DEFAULT_MAX_STREAM_DURATION_MS;
    const maxBufferedBytes =
      options.maxBufferedBytes ?? DEFAULT_MAX_BUFFERED_BYTES;

    if (!Number.isFinite(maxDurationMs) || maxDurationMs <= 0) {
      throw new RangeError(
        `Invalid maxDurationMs (${maxDurationMs}): must be a finite number > 0`,
      );
    }
    if (!Number.isFinite(maxBufferedBytes) || maxBufferedBytes <= 0) {
      throw new RangeError(
        `Invalid maxBufferedBytes (${maxBufferedBytes}): must be a finite number > 0`,
      );
    }

    this.signal = this.abortController.signal;
    this.maxBufferedBytes = maxBufferedBytes;
    this.shutdownSignal = shutdownSignal;
    this.onShutdownAbort = null;
    this.onResClose = null;
    this.onResError = null;

    if (res.destroyed) {
      this.closed = true;
      this.heartbeatTimer = null;
      this.durationTimer = null;
      this.abortController.abort();
      return;
    }

    if (shutdownSignal?.aborted) {
      this.closed = true;
      this.heartbeatTimer = null;
      this.durationTimer = null;
      this.abortController.abort(shutdownSignal.reason);
      this.endResponse();
      return;
    }

    if (res.writableEnded) {
      this.closed = true;
      this.heartbeatTimer = null;
      this.durationTimer = null;
      return;
    }

    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders();

    this.heartbeatTimer = setInterval(() => {
      this.writeChunk(":heartbeat\n\n");
    }, HEARTBEAT_INTERVAL_MS);
    this.heartbeatTimer.unref();

    this.durationTimer = setTimeout(() => {
      this.handleTimeout();
    }, maxDurationMs);
    this.durationTimer.unref();

    this.onResClose = () => {
      if (!this.closed) {
        this.close(true);
      }
    };
    this.onResError = () => {
      if (!this.closed) {
        this.close(true);
      }
    };
    res.on("close", this.onResClose);
    res.on("error", this.onResError);

    if (shutdownSignal) {
      this.onShutdownAbort = () => {
        this.abort(shutdownSignal.reason);
      };
      shutdownSignal.addEventListener("abort", this.onShutdownAbort, { once: true });
    }
  }

  private handleTimeout(): void {
    if (this.closed) {
      return;
    }
    this.emit({
      type: "error",
      agent: "system",
      message: "Stream timed out",
    });
    if (!this.closed) {
      const doneEvent: StreamEvent = {
        type: "done",
        totalUsage: { inputTokens: 0, outputTokens: 0 },
      };
      this.writeChunk(`data: ${JSON.stringify(doneEvent)}\n\n`);
    }
    this.abort(new Error("Stream timed out"));
  }

  private endResponse(): void {
    if (!this.res.writableEnded && !this.res.destroyed) {
      try {
        this.res.end();
      } catch {
        // Response already closed
      }
    }
  }

  private destroyResponse(reason?: Error): void {
    if (this.res.destroyed) {
      return;
    }
    if (typeof this.res.destroy === "function") {
      try {
        this.res.destroy(reason);
        return;
      } catch {
        // Fall back to endResponse if destroy throws
      }
    }
    this.endResponse();
  }

  private abortOnBackpressure(): void {
    const err = new Error("Stream backpressure limit exceeded");
    this.close(true, err);
    this.destroyResponse(err);
  }

  private close(abort: boolean, reason?: unknown): void {
    if (this.closed) {
      return;
    }
    this.closed = true;
    if (this.heartbeatTimer !== null) {
      clearInterval(this.heartbeatTimer);
    }
    if (this.durationTimer !== null) {
      clearTimeout(this.durationTimer);
    }
    if (this.onResClose) {
      this.res.off?.("close", this.onResClose);
    }
    if (this.onResError) {
      this.res.off?.("error", this.onResError);
    }
    if (this.shutdownSignal && this.onShutdownAbort) {
      this.shutdownSignal.removeEventListener("abort", this.onShutdownAbort);
    }
    if (abort && !this.abortController.signal.aborted) {
      if (reason !== undefined) {
        this.abortController.abort(reason);
      } else {
        this.abortController.abort();
      }
    }
  }

  private writeChunk(data: string): boolean {
    if (this.closed) {
      return false;
    }
    if (this.res.destroyed) {
      this.close(true);
      return false;
    }
    if (this.res.writableEnded) {
      this.close(false);
      return false;
    }
    if (
      typeof this.res.writableLength === "number" &&
      this.res.writableLength > this.maxBufferedBytes
    ) {
      this.abortOnBackpressure();
      return false;
    }
    try {
      this.res.write(data);
    } catch {
      this.close(true);
      return false;
    }
    if (
      !this.closed &&
      typeof this.res.writableLength === "number" &&
      this.res.writableLength > this.maxBufferedBytes
    ) {
      this.abortOnBackpressure();
      return false;
    }
    return true;
  }

  emit(event: StreamEvent): void {
    if (this.closed) {
      return;
    }
    const outgoing: StreamEvent =
      event.type === "error"
        ? {
            ...event,
            message: sanitizeClientError(event.message, "Stream error"),
          }
        : event;

    let serialized: string;
    try {
      serialized = JSON.stringify(outgoing);
    } catch {
      const fallbackError: StreamEvent = {
        type: "error",
        agent: "system",
        message: "Failed to serialize stream event",
      };
      this.writeChunk(`data: ${JSON.stringify(fallbackError)}\n\n`);
      return;
    }

    this.writeChunk(`data: ${serialized}\n\n`);
    if (outgoing.type === "done") {
      this.end();
    }
  }

  abort(reason?: unknown): void {
    if (this.closed) {
      return;
    }
    this.close(true, reason);
    this.endResponse();
  }

  end(): void {
    if (this.closed) {
      return;
    }
    this.close(false);
    this.endResponse();
  }
}
