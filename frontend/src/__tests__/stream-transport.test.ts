import { afterEach, describe, expect, it, vi } from "vitest";
import {
  fetchPatterns,
  formatHttpErrorMessage,
  getDemoCatalog,
  runLivePatternStream,
} from "../services/stream-transport.ts";
import type { StreamEvent } from "../types.ts";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("formatHttpErrorMessage", () => {
  it("replaces text/html error bodies with a concise status message", () => {
    const html =
      "<!DOCTYPE html><html><head><title>502 Bad Gateway</title></head><body><h1>502 Bad Gateway</h1></body></html>";
    const response = new Response(html, {
      status: 502,
      statusText: "Bad Gateway",
      headers: { "Content-Type": "text/html; charset=utf-8" },
    });

    const formatted = formatHttpErrorMessage(response, html);
    expect(formatted).toBe("HTTP 502: Bad Gateway");
    expect(formatted).not.toContain("<html");
  });

  it("falls back to a generic HTML message when statusText is empty and detects HTML bodies without text/html header", () => {
    const doctypeBody = "  <!doctype html><html><body>Error</body></html>";
    const res1 = new Response(doctypeBody, {
      status: 500,
      statusText: "",
      headers: { "Content-Type": "text/plain" },
    });
    expect(formatHttpErrorMessage(res1, doctypeBody)).toBe(
      "HTTP 500: Unexpected HTML error response",
    );

    const htmlTagBody = "<HTML lang='en'><body>Proxy failed</body></HTML>";
    const res2 = new Response(htmlTagBody, {
      status: 503,
      statusText: "Service Unavailable",
    });
    expect(formatHttpErrorMessage(res2, htmlTagBody)).toBe(
      "HTTP 503: Service Unavailable",
    );
  });

  it("caps long plain-text error responses to 240 characters with an ellipsis", () => {
    const longDetail = "E".repeat(400);
    const response = new Response(longDetail, {
      status: 500,
      headers: { "Content-Type": "text/plain" },
    });

    const formatted = formatHttpErrorMessage(response, longDetail);
    expect(formatted.startsWith("HTTP 500: ")).toBe(true);
    const detailPart = formatted.slice("HTTP 500: ".length);
    expect(detailPart.length).toBeLessThanOrEqual(240);
    expect(detailPart.endsWith("\u2026")).toBe(true);
  });

  it("extracts JSON { error } detail and preserves numeric or HTTP-date Retry-After headers", () => {
    const resNumeric = new Response(
      JSON.stringify({ error: "Rate limit exceeded" }),
      {
        status: 429,
        headers: {
          "Content-Type": "application/json",
          "Retry-After": "45",
        },
      },
    );
    expect(
      formatHttpErrorMessage(
        resNumeric,
        JSON.stringify({ error: "Rate limit exceeded" }),
      ),
    ).toBe("HTTP 429: Rate limit exceeded (retry after 45s)");

    const resDate = new Response("Slow down", {
      status: 429,
      headers: { "Retry-After": "Wed, 21 Oct 2026 07:28:00 GMT" },
    });
    expect(formatHttpErrorMessage(resDate, "Slow down")).toBe(
      "HTTP 429: Slow down (retry after Wed, 21 Oct 2026 07:28:00 GMT)",
    );
  });
});

describe("runLivePatternStream", () => {
  it("rejects 200 OK responses with non-SSE content types such as text/html or application/json", async () => {
    const cancelSpy = vi.fn();
    const htmlStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("<!doctype html><html></html>"));
      },
      cancel: cancelSpy,
    });

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(htmlStream, {
        status: 200,
        headers: { "Content-Type": "text/html; charset=utf-8" },
      }),
    );

    await expect(
      runLivePatternStream({
        pattern: "router",
        input: "Hello",
        signal: new AbortController().signal,
        onEvent: vi.fn(),
      }),
    ).rejects.toThrow("Unexpected response content type (text/html)");
    expect(cancelSpy).toHaveBeenCalledTimes(1);

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    await expect(
      runLivePatternStream({
        pattern: "router",
        input: "Hello",
        signal: new AbortController().signal,
        onEvent: vi.fn(),
      }),
    ).rejects.toThrow("Unexpected response content type (application/json)");
  });

  it("accepts responses without a Content-Type header and parses split SSE frames plus trailing buffer", async () => {
    const encoder = new TextEncoder();
    const cancelSpy = vi.fn();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          encoder.encode('data: {"type":"agent_start","agent":"ro'),
        );
        controller.enqueue(
          encoder.encode(
            'uter","role":"classifier"}\n\ndata: {"type":"done","totalUsage":{"inputTokens":12,"outputTokens":4}}',
          ),
        );
        controller.close();
      },
      cancel: cancelSpy,
    });

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(stream, { status: 200 }),
    );

    const received: StreamEvent[] = [];
    const result = await runLivePatternStream({
      pattern: "router",
      input: "Billing question",
      signal: new AbortController().signal,
      onEvent: (event) => {
        received.push(event);
      },
    });

    expect(result.receivedDone).toBe(true);
    expect(received.map((e) => e.type)).toEqual(["agent_start", "done"]);
    expect(cancelSpy).not.toHaveBeenCalled();
  });

  it("stops emitting buffered frames immediately when signal aborts and cancels the reader", async () => {
    const encoder = new TextEncoder();
    const cancelSpy = vi.fn();
    const abortController = new AbortController();

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          encoder.encode(
            'data: {"type":"agent_start","agent":"router","role":"classifier"}\n\n' +
              'data: {"type":"chunk","agent":"router","content":"should not emit"}\n\n' +
              'data: {"type":"done","totalUsage":{"inputTokens":10,"outputTokens":2}}\n\n',
          ),
        );
      },
      cancel: cancelSpy,
    });

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(stream, {
        status: 200,
        headers: { "Content-Type": "text/event-stream" },
      }),
    );

    const received: StreamEvent[] = [];
    const result = await runLivePatternStream({
      pattern: "router",
      input: "Abort mid-chunk",
      signal: abortController.signal,
      onEvent: (event) => {
        received.push(event);
        abortController.abort();
      },
    });

    expect(received).toHaveLength(1);
    expect(received[0]?.type).toBe("agent_start");
    expect(result.receivedDone).toBe(false);
    expect(cancelSpy).toHaveBeenCalledTimes(1);
  });

  it("cancels the reader when onEvent throws mid-stream", async () => {
    const encoder = new TextEncoder();
    const cancelSpy = vi.fn();

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          encoder.encode(
            'data: {"type":"agent_start","agent":"router","role":"classifier"}\n\n',
          ),
        );
      },
      cancel: cancelSpy,
    });

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(stream, {
        status: 200,
        headers: { "Content-Type": "text/event-stream" },
      }),
    );

    await expect(
      runLivePatternStream({
        pattern: "router",
        input: "Throw test",
        signal: new AbortController().signal,
        onEvent: () => {
          throw new Error("Consumer failure");
        },
      }),
    ).rejects.toThrow("Consumer failure");
    expect(cancelSpy).toHaveBeenCalledTimes(1);
  });

  it("surfaces clean formatted HTTP error messages for HTML gateway errors", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response("<!doctype html><html><body>504 Gateway Timeout</body></html>", {
        status: 504,
        statusText: "Gateway Timeout",
        headers: { "Content-Type": "text/html" },
      }),
    );

    await expect(
      runLivePatternStream({
        pattern: "pipeline",
        input: "Hello",
        signal: new AbortController().signal,
        onEvent: vi.fn(),
      }),
    ).rejects.toThrow("HTTP 504: Gateway Timeout");
  });
});

describe("fetchPatterns & getDemoCatalog", () => {
  it("returns the static demo catalog in demoMode without calling fetch", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const patterns = await fetchPatterns({ demoMode: true });
    expect(patterns).toEqual(getDemoCatalog());
    expect(patterns).toHaveLength(7);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("validates live pattern catalog responses", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify([{ name: "router" }]), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    await expect(fetchPatterns({ demoMode: false })).rejects.toThrow(
      "Invalid pattern catalog response",
    );
  });
});
