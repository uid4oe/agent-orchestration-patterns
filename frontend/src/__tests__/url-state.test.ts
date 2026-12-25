import { afterEach, describe, expect, it, vi } from "vitest";
import { copyTextToClipboard } from "../utils/clipboard.ts";
import {
  buildShareableUrl,
  parseUrlState,
  serializeUrlState,
} from "../utils/url-state.ts";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("url-state deep link serialization", () => {
  it("round-trips explore view state with pattern, trace, and inspector tab", () => {
    const query = serializeUrlState({
      view: "explore",
      pattern: "map-reduce",
      trace: "map-reduce-remote-work",
      tab: "waterfall",
    });
    expect(query).toBe(
      "?pattern=map-reduce&trace=map-reduce-remote-work&tab=waterfall",
    );

    const parsed = parseUrlState(query);
    expect(parsed).toEqual({
      pattern: "map-reduce",
      trace: "map-reduce-remote-work",
      tab: "waterfall",
    });
  });

  it("round-trips compare view state with pair and goal filter", () => {
    const query = serializeUrlState({
      view: "compare",
      compare: ["debate", "reflection"],
      goal: "quality-gate",
    });
    expect(query).toBe(
      "?view=compare&compare=debate%2Creflection&goal=quality-gate",
    );

    const parsed = parseUrlState(query);
    expect(parsed).toEqual({
      view: "compare",
      compare: ["debate", "reflection"],
      goal: "quality-gate",
    });
  });

  it("infers compare view when ?compare=a,b is supplied without explicit view", () => {
    const parsed = parseUrlState("?compare=router,swarm");
    expect(parsed).toEqual({
      view: "compare",
      compare: ["router", "swarm"],
    });
  });

  it("omits default tab=flow and goal=all values for concise shareable URLs", () => {
    expect(
      serializeUrlState({
        view: "explore",
        pattern: "pipeline",
        tab: "flow",
      }),
    ).toBe("?pattern=pipeline");

    expect(
      serializeUrlState({
        view: "compare",
        compare: ["pipeline", "supervisor"],
        goal: "all",
      }),
    ).toBe("?view=compare&compare=pipeline%2Csupervisor");

    expect(
      buildShareableUrl("https://agent-orch.uid4oe.dev", "/", {
        view: "explore",
        pattern: "supervisor",
        trace: "supervisor-quantum",
        tab: "events",
      }),
    ).toBe(
      "https://agent-orch.uid4oe.dev/?pattern=supervisor&trace=supervisor-quantum&tab=events",
    );
  });

  it("ignores invalid patterns, tabs, goals, and unsafe trace characters", () => {
    const parsed = parseUrlState(
      "?view=unknown&pattern=nonexistent&trace=<script>alert(1)</script>&tab=raw&compare=foo,bar&goal=invalid",
    );
    expect(parsed).toEqual({});
  });

  it("rejects prototype-pollution keys across all URL parameters", () => {
    const parsed = parseUrlState(
      "?pattern=__proto__&tab=constructor&compare=toString,valueOf&goal=__proto__&traces=__proto__,constructor",
    );
    expect(parsed).toEqual({});

    expect(
      serializeUrlState({
        view: "explore",
        pattern: "__proto__",
        trace: "__proto__",
      }),
    ).toBe("");

    expect(
      serializeUrlState({
        view: "compare",
        compare: ["constructor", "toString"],
        compareTraces: ["__proto__", "bad!trace"],
      }),
    ).toBe("?view=compare");
  });

  it("round-trips Compare scenario trace IDs and ignores invalid traces params", () => {
    const query = serializeUrlState({
      view: "compare",
      compare: ["pipeline", "supervisor"],
      compareTraces: ["pipeline-edge-vs-cloud", "supervisor-llm-dev"],
      goal: "quality-gate",
    });
    expect(query).toBe(
      "?view=compare&compare=pipeline%2Csupervisor&traces=pipeline-edge-vs-cloud%2Csupervisor-llm-dev&goal=quality-gate",
    );

    expect(parseUrlState(query)).toEqual({
      view: "compare",
      compare: ["pipeline", "supervisor"],
      compareTraces: ["pipeline-edge-vs-cloud", "supervisor-llm-dev"],
      goal: "quality-gate",
    });

    // Malformed traces values (single item, >2 items, unsafe chars) are ignored safely
    expect(parseUrlState("?view=compare&traces=only-one").compareTraces).toBeUndefined();
    expect(parseUrlState("?view=compare&traces=a,b,c").compareTraces).toBeUndefined();
    expect(parseUrlState("?view=compare&traces=valid-id,<bad>").compareTraces).toBeUndefined();

    // Explore view does not emit traces param
    expect(
      serializeUrlState({
        view: "explore",
        pattern: "pipeline",
        compareTraces: ["pipeline-edge-vs-cloud", "supervisor-llm-dev"],
      }),
    ).toBe("?pattern=pipeline");
  });

  it("infers pattern from trace ID when pattern param is omitted and respects explicit pattern", () => {
    expect(parseUrlState("?trace=map-reduce-work-models")).toEqual({
      pattern: "map-reduce",
      trace: "map-reduce-work-models",
    });

    expect(parseUrlState("?trace=router-billing-invoice")).toEqual({
      pattern: "router",
      trace: "router-billing-invoice",
    });

    expect(
      parseUrlState("?pattern=pipeline&trace=router-billing-invoice"),
    ).toEqual({
      pattern: "pipeline",
      trace: "router-billing-invoice",
    });

    expect(parseUrlState("?trace=custom-unmatched-id")).toEqual({
      trace: "custom-unmatched-id",
    });
  });

  it("infers compare view from traces or non-all goal without explicit view and rejects prototype-key trace IDs", () => {
    expect(
      parseUrlState("?traces=pipeline-edge-vs-cloud,supervisor-llm-dev"),
    ).toEqual({
      view: "compare",
      compareTraces: ["pipeline-edge-vs-cloud", "supervisor-llm-dev"],
    });

    expect(parseUrlState("?goal=quality-gate")).toEqual({
      view: "compare",
      goal: "quality-gate",
    });

    expect(parseUrlState("?goal=all")).toEqual({
      goal: "all",
    });

    expect(parseUrlState("?view=explore&goal=quality-gate")).toEqual({
      view: "explore",
      goal: "quality-gate",
    });

    expect(parseUrlState("?traces=constructor,toString")).toEqual({});
  });

  it("handles malformed percent-encoding, oversized 50KB queries, and >80-char trace IDs cleanly", () => {
    expect(parseUrlState("?pattern=%E0%A4%A&trace=%ZZ")).toEqual({});

    const oversizedQuery = `?pattern=router&pad=${"a".repeat(50_000)}`;
    expect(parseUrlState(oversizedQuery)).toEqual({});

    const overlongTraceId = `router-${"x".repeat(80)}`;
    expect(overlongTraceId.length).toBeGreaterThan(80);
    expect(parseUrlState(`?trace=${overlongTraceId}`)).toEqual({});
    expect(
      serializeUrlState({
        view: "explore",
        pattern: "router",
        trace: overlongTraceId,
      }),
    ).toBe("?pattern=router");
  });

  it("requires exact 2-item compare pairs, preserves same-pattern pairs, blocks Object.prototype trace IDs, and normalizes protocol-relative paths", () => {
    // Rejects >2 items even when two items happen to be valid patterns
    expect(parseUrlState("?compare=bad,router,pipeline")).toEqual({});
    expect(parseUrlState("?compare=router,pipeline,debate")).toEqual({});

    // Preserves valid same-pattern pairs
    const samePairQuery = serializeUrlState({
      view: "compare",
      compare: ["pipeline", "pipeline"],
    });
    expect(samePairQuery).toBe("?view=compare&compare=pipeline%2Cpipeline");
    expect(parseUrlState("?compare=pipeline,pipeline")).toEqual({
      view: "compare",
      compare: ["pipeline", "pipeline"],
    });

    // Rejects all Object.prototype property names in trace and traces
    for (const protoKey of [
      "hasOwnProperty",
      "isPrototypeOf",
      "propertyIsEnumerable",
      "toLocaleString",
      "HASOWNPROPERTY",
    ]) {
      expect(parseUrlState(`?trace=${protoKey}`)).toEqual({});
      expect(parseUrlState(`?traces=${protoKey},valid-trace`)).toEqual({});
      expect(
        serializeUrlState({
          view: "explore",
          trace: protoKey,
        }),
      ).toBe("");
    }

    // Normalizes leading slashes so protocol-relative paths cannot be emitted
    expect(
      buildShareableUrl("https://agent-orch.uid4oe.dev", "//evil.com", {
        view: "explore",
        pattern: "router",
      }),
    ).toBe("https://agent-orch.uid4oe.dev/evil.com?pattern=router");
    expect(
      buildShareableUrl("", "///evil.com/path", {
        view: "explore",
        pattern: "router",
      }),
    ).toBe("/evil.com/path?pattern=router");
  });
});

describe("copyTextToClipboard", () => {
  it("uses navigator.clipboard.writeText when available", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const originalClipboard = navigator.clipboard;
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    try {
      const ok = await copyTextToClipboard("https://example.com/?pattern=router");
      expect(ok).toBe(true);
      expect(writeText).toHaveBeenCalledWith(
        "https://example.com/?pattern=router",
      );
    } finally {
      Object.defineProperty(navigator, "clipboard", {
        value: originalClipboard,
        configurable: true,
      });
    }
  });

  it("falls back to an off-screen readonly textarea and restores focus when clipboard API is unavailable or rejects", async () => {
    const originalClipboard = navigator.clipboard;
    const originalExecCommand = document.execCommand;
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: vi.fn().mockRejectedValue(new Error("Not allowed")),
      },
      configurable: true,
    });

    const button = document.createElement("button");
    document.body.appendChild(button);
    button.focus();

    let seenTextarea: HTMLTextAreaElement | null = null;
    document.execCommand = vi.fn((cmd: string) => {
      if (cmd === "copy") {
        seenTextarea = document.querySelector("textarea[readonly]");
        return Boolean(seenTextarea && seenTextarea.value === "Fallback payload");
      }
      return false;
    });

    try {
      const ok = await copyTextToClipboard("Fallback payload");
      expect(ok).toBe(true);
      expect(seenTextarea).not.toBeNull();
      expect(document.querySelector("textarea[readonly]")).toBeNull();
      expect(document.activeElement).toBe(button);
    } finally {
      button.remove();
      Object.defineProperty(navigator, "clipboard", {
        value: originalClipboard,
        configurable: true,
      });
      document.execCommand = originalExecCommand;
    }
  });

  it("returns false cleanly without throwing when both clipboard API and execCommand fail", async () => {
    const originalClipboard = navigator.clipboard;
    const originalExecCommand = document.execCommand;
    Object.defineProperty(navigator, "clipboard", {
      value: undefined,
      configurable: true,
    });
    document.execCommand = vi.fn(() => {
      throw new Error("execCommand blocked");
    });

    try {
      const ok = await copyTextToClipboard("Cannot copy");
      expect(ok).toBe(false);
      expect(document.querySelector("textarea[readonly]")).toBeNull();
    } finally {
      Object.defineProperty(navigator, "clipboard", {
        value: originalClipboard,
        configurable: true,
      });
      document.execCommand = originalExecCommand;
    }
  });

  it("still restores previous focus when selection restoration throws during fallback copy", async () => {
    const originalClipboard = navigator.clipboard;
    const originalExecCommand = document.execCommand;
    Object.defineProperty(navigator, "clipboard", {
      value: undefined,
      configurable: true,
    });
    document.execCommand = vi.fn(() => true);

    const button = document.createElement("button");
    document.body.appendChild(button);
    button.focus();

    vi.spyOn(document, "getSelection").mockReturnValue({
      rangeCount: 0,
      getRangeAt: vi.fn(),
      removeAllRanges: vi.fn(() => {
        throw new Error("Selection locked");
      }),
      addRange: vi.fn(),
    } as unknown as Selection);

    try {
      const ok = await copyTextToClipboard("Resilient copy");
      expect(ok).toBe(true);
      expect(document.activeElement).toBe(button);
    } finally {
      button.remove();
      Object.defineProperty(navigator, "clipboard", {
        value: originalClipboard,
        configurable: true,
      });
      document.execCommand = originalExecCommand;
    }
  });
});
