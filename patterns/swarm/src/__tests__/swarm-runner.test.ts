import { describe, it, expect, vi, beforeEach } from "vitest";
import type { StreamEmitter, StreamEvent, TokenUsage } from "@agent-patterns/core";

// Mock the AI SDK providers before importing anything that uses them
vi.mock("@ai-sdk/openai", () => ({
  openai: vi.fn().mockReturnValue("mock-model"),
}));

vi.mock("ai", () => ({
  streamText: vi.fn(),
  generateText: vi.fn(),
}));

import { streamText } from "ai";
import { createRunner, name, description } from "../index.js";

const mockStreamText = vi.mocked(streamText);

function createEmitter(signal?: AbortSignal): { emitter: StreamEmitter; events: StreamEvent[] } {
  const events: StreamEvent[] = [];
  const emitter: StreamEmitter = {
    signal,
    emit: (event: StreamEvent) => events.push(event),
  };
  return { emitter, events };
}

function mockStreamChunks(chunks: ReadonlyArray<string>, usage: TokenUsage): void {
  mockStreamText.mockReturnValueOnce({
    textStream: (async function* () {
      for (const ch of chunks) {
        yield ch;
      }
    })(),
    usage: Promise.resolve({
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      totalTokens: usage.inputTokens + usage.outputTokens,
    }),
  } as unknown as ReturnType<typeof streamText>);
}

function mockStreamResponse(text: string, usage: TokenUsage): void {
  mockStreamChunks(text.split(""), usage);
}

describe("Swarm pattern module exports", () => {
  it("exports the correct name", () => {
    expect(name).toBe("swarm");
  });

  it("exports a description", () => {
    expect(description).toBe("Dynamic agent-to-agent handoffs without central routing");
  });

  it("createRunner returns a runner with a run method", () => {
    const runner = createRunner({ providerName: "openai", modelName: "gpt-4o-mini" });
    expect(typeof runner.run).toBe("function");
  });
});

describe("Swarm pattern runner", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("handles direct response from triage without handoff", async () => {
    const triageUsage: TokenUsage = { inputTokens: 100, outputTokens: 50 };
    mockStreamResponse("Hello! How can I help you today?", triageUsage);

    const runner = createRunner({ providerName: "openai", modelName: "gpt-4o-mini" });
    const { emitter, events } = createEmitter();

    const result = await runner.run("Hi, I need some help", emitter);

    // Should have: agent_start, chunks, agent_end, done
    const eventTypes = events.map((e) => e.type);
    expect(eventTypes[0]).toBe("agent_start");
    expect(eventTypes).toContain("chunk");
    expect(eventTypes).toContain("agent_end");
    expect(eventTypes[eventTypes.length - 1]).toBe("done");

    // No handoff events
    const handoffs = events.filter((e) => e.type === "handoff");
    expect(handoffs).toHaveLength(0);

    // Verify the triage agent started
    const agentStart = events.find((e) => e.type === "agent_start");
    expect(agentStart).toMatchObject({ agent: "triage", role: "triage" });

    expect(result.output).toBe("Hello! How can I help you today?");
    expect(result.totalUsage).toEqual(triageUsage);
  });

  it("handles single handoff from triage to billing", async () => {
    const triageUsage: TokenUsage = { inputTokens: 100, outputTokens: 30 };
    const billingUsage: TokenUsage = { inputTokens: 200, outputTokens: 150 };

    // Triage classifies and hands off
    mockStreamResponse(
      "I'll connect you with our billing team. [HANDOFF:billing]",
      triageUsage,
    );
    // Billing responds
    mockStreamResponse(
      "I can help with your invoice. Let me look into it.",
      billingUsage,
    );

    const runner = createRunner({ providerName: "openai", modelName: "gpt-4o-mini" });
    const { emitter, events } = createEmitter();

    const result = await runner.run("I was charged twice", emitter);

    // Verify handoff event
    const handoffs = events.filter((e) => e.type === "handoff");
    expect(handoffs).toHaveLength(1);
    expect(handoffs[0]).toMatchObject({
      type: "handoff",
      from: "triage",
      to: "billing",
    });

    // Verify agent starts: triage then billing
    const agentStarts = events.filter((e) => e.type === "agent_start");
    expect(agentStarts).toHaveLength(2);
    expect(agentStarts[0]).toMatchObject({ agent: "triage" });
    expect(agentStarts[1]).toMatchObject({ agent: "billing" });

    // Verify done is last
    expect(events[events.length - 1]).toMatchObject({ type: "done" });

    expect(result.output).toBe("I can help with your invoice. Let me look into it.");
    expect(result.totalUsage).toEqual({
      inputTokens: 300,
      outputTokens: 180,
    });
  });

  it("handles chain handoff: triage -> sales -> billing", async () => {
    const triageUsage: TokenUsage = { inputTokens: 80, outputTokens: 20 };
    const salesUsage: TokenUsage = { inputTokens: 120, outputTokens: 40 };
    const billingUsage: TokenUsage = { inputTokens: 200, outputTokens: 100 };

    // Triage -> sales
    mockStreamResponse(
      "Let me connect you with sales. [HANDOFF:sales]",
      triageUsage,
    );
    // Sales -> billing
    mockStreamResponse(
      "This is a billing matter. [HANDOFF:billing]",
      salesUsage,
    );
    // Billing responds
    mockStreamResponse(
      "I'll process your refund right away.",
      billingUsage,
    );

    const runner = createRunner({ providerName: "openai", modelName: "gpt-4o-mini" });
    const { emitter, events } = createEmitter();

    const result = await runner.run("I want a refund for the upgrade", emitter);

    // Verify two handoff events
    const handoffs = events.filter((e) => e.type === "handoff");
    expect(handoffs).toHaveLength(2);
    expect(handoffs[0]).toMatchObject({ from: "triage", to: "sales" });
    expect(handoffs[1]).toMatchObject({ from: "sales", to: "billing" });

    // Verify three agent runs
    const agentStarts = events.filter((e) => e.type === "agent_start");
    expect(agentStarts).toHaveLength(3);
    expect(agentStarts[0]).toMatchObject({ agent: "triage" });
    expect(agentStarts[1]).toMatchObject({ agent: "sales" });
    expect(agentStarts[2]).toMatchObject({ agent: "billing" });

    expect(result.output).toBe("I'll process your refund right away.");
    expect(result.totalUsage).toEqual({
      inputTokens: 400,
      outputTokens: 160,
    });
  });

  it("stops at max handoff limit without emitting a dangling final handoff", async () => {
    const usage: TokenUsage = { inputTokens: 50, outputTokens: 20 };

    // 5 agent runs using distinct edges so max handoffs (not cycle guard) terminates iteration 4
    mockStreamResponse("Going to sales. [HANDOFF:sales]", usage);
    mockStreamResponse("Going to support. [HANDOFF:support]", usage);
    mockStreamResponse("Going to billing. [HANDOFF:billing]", usage);
    mockStreamResponse("Going to triage. [HANDOFF:triage]", usage);
    mockStreamResponse("Going to billing. [HANDOFF:billing]", usage);

    const runner = createRunner({ providerName: "openai", modelName: "gpt-4o-mini" });
    const { emitter, events } = createEmitter();

    const result = await runner.run("confusing request", emitter);

    // 5 agents ran, 4 handoffs occurred — zero dangling handoff after the 5th agent
    const agentStarts = events.filter((e) => e.type === "agent_start");
    expect(agentStarts).toHaveLength(5);

    const handoffs = events.filter(
      (e): e is Extract<StreamEvent, { type: "handoff" }> => e.type === "handoff",
    );
    expect(handoffs).toHaveLength(4);
    expect(handoffs.map((h) => `${h.from}->${h.to}`)).toEqual([
      "triage->sales",
      "sales->support",
      "support->billing",
      "billing->triage",
    ]);
    expect(handoffs.map((h) => h.meta?.iteration)).toEqual([1, 2, 3, 4]);

    // Last agent_end is followed directly by done (no dangling handoff)
    const lastTwoTypes = events.slice(-2).map((e) => e.type);
    expect(lastTwoTypes).toEqual(["agent_end", "done"]);

    expect(result.output).toBe("Going to billing.");
    expect(result.totalUsage).toEqual({
      inputTokens: 250,
      outputTokens: 100,
    });
  });

  it("stops cleanly on self-handoff without looping", async () => {
    const usage: TokenUsage = { inputTokens: 40, outputTokens: 15 };
    mockStreamResponse("I can handle this myself. [HANDOFF:triage]", usage);

    const runner = createRunner({ providerName: "openai", modelName: "gpt-4o-mini" });
    const { emitter, events } = createEmitter();

    const result = await runner.run("Hello", emitter);

    expect(events.filter((e) => e.type === "handoff")).toHaveLength(0);
    expect(events.filter((e) => e.type === "agent_start")).toHaveLength(1);
    expect(result.output).toBe("I can handle this myself.");
    expect(result.totalUsage).toEqual(usage);
  });

  it("stops cleanly when a ping-pong transition cycle repeats", async () => {
    const usage: TokenUsage = { inputTokens: 30, outputTokens: 10 };

    // triage -> sales -> billing -> sales -> (billing repeats sales->billing edge!)
    mockStreamResponse("Passing to sales. [HANDOFF:sales]", usage);
    mockStreamResponse("Passing to billing. [HANDOFF:billing]", usage);
    mockStreamResponse("Actually send back to sales. [HANDOFF:sales]", usage);
    mockStreamResponse("Still think this is billing. [HANDOFF:billing]", usage);

    const runner = createRunner({ providerName: "openai", modelName: "gpt-4o-mini" });
    const { emitter, events } = createEmitter();

    const result = await runner.run("Billing or sales?", emitter);

    const agentStarts = events.filter((e) => e.type === "agent_start");
    expect(agentStarts).toHaveLength(4);

    const handoffs = events.filter(
      (e): e is Extract<StreamEvent, { type: "handoff" }> => e.type === "handoff",
    );
    expect(handoffs).toHaveLength(3);
    expect(handoffs.map((h) => `${h.from}->${h.to}`)).toEqual([
      "triage->sales",
      "sales->billing",
      "billing->sales",
    ]);

    expect(result.output).toBe("Still think this is billing.");
    expect(result.totalUsage).toEqual({ inputTokens: 120, outputTokens: 40 });
  });

  it("accumulates multi-hop handoff history so hop 3 sees hop 1 and hop 2", async () => {
    const usage: TokenUsage = { inputTokens: 20, outputTokens: 10 };

    mockStreamResponse("Triage noted upgrade issue. [HANDOFF:sales]", usage);
    mockStreamResponse("Sales confirmed refund eligibility. [HANDOFF:billing]", usage);
    mockStreamResponse("Billing issued the refund.", usage);

    const runner = createRunner({ providerName: "openai", modelName: "gpt-4o-mini" });
    const { emitter } = createEmitter();

    const result = await runner.run("Refund my upgrade", emitter);
    expect(result.output).toBe("Billing issued the refund.");

    expect(mockStreamText).toHaveBeenCalledTimes(3);
    const thirdCallArg = mockStreamText.mock.calls[2]?.[0];
    const messages = thirdCallArg?.messages;
    const userMessage = Array.isArray(messages)
      ? messages.find((m) => m.role === "user")
      : undefined;
    const userContent = typeof userMessage?.content === "string" ? userMessage.content : "";

    expect(userContent).toContain("Refund my upgrade");
    expect(userContent).toContain("triage: Triage noted upgrade issue.");
    expect(userContent).toContain("sales: Sales confirmed refund eligibility.");
    expect(userContent).not.toContain("[HANDOFF:");
  });

  it("strips [HANDOFF:...] directives from streamed chunks even when split across chunks", async () => {
    const usage: TokenUsage = { inputTokens: 25, outputTokens: 15 };

    // Split [HANDOFF:billing] across multiple arbitrary chunk boundaries, while keeping [docs] intact
    mockStreamChunks(
      ["Check [docs] first. ", "Connecting you [HAN", "DOFF:bil", "ling]"],
      usage,
    );
    mockStreamChunks(["All set with [invoice #42]. Trailing [HAN"], usage);

    const runner = createRunner({ providerName: "openai", modelName: "gpt-4o-mini" });
    const { emitter, events } = createEmitter();

    await runner.run("Invoice question", emitter);

    const triageStream = events
      .filter(
        (e): e is Extract<StreamEvent, { type: "chunk" }> =>
          e.type === "chunk" && e.agent === "triage",
      )
      .map((e) => e.content)
      .join("");
    const billingStream = events
      .filter(
        (e): e is Extract<StreamEvent, { type: "chunk" }> =>
          e.type === "chunk" && e.agent === "billing",
      )
      .map((e) => e.content)
      .join("");

    expect(triageStream).toBe("Check [docs] first. Connecting you ");
    expect(triageStream).not.toContain("[HANDOFF");
    expect(billingStream).toBe("All set with [invoice #42]. Trailing [HAN");
  });

  it("strips lowercase/mixed-case [handoff:...] directives split across chunks and routes to target", async () => {
    const usage: TokenUsage = { inputTokens: 20, outputTokens: 10 };

    mockStreamChunks(["Transferring to sales ", "[han", "doff:SALES]"], usage);
    mockStreamChunks(["Welcome to sales!"], usage);

    const runner = createRunner({ providerName: "openai", modelName: "gpt-4o-mini" });
    const { emitter, events } = createEmitter();

    const result = await runner.run("Pricing question", emitter);

    const triageStream = events
      .filter(
        (e): e is Extract<StreamEvent, { type: "chunk" }> =>
          e.type === "chunk" && e.agent === "triage",
      )
      .map((e) => e.content)
      .join("");
    expect(triageStream).toBe("Transferring to sales ");
    expect(triageStream.toLowerCase()).not.toContain("[handoff");

    const handoffs = events.filter(
      (e): e is Extract<StreamEvent, { type: "handoff" }> => e.type === "handoff",
    );
    expect(handoffs).toHaveLength(1);
    expect(handoffs[0]).toMatchObject({ from: "triage", to: "sales" });
    expect(result.output).toBe("Welcome to sales!");
  });

  it("strips multiple handoff directives from stream and routes to the first valid directive", async () => {
    const usage: TokenUsage = { inputTokens: 20, outputTokens: 10 };

    mockStreamChunks(
      ["Routing now [HANDOFF:sales] or ", "[handoff:billing] please hold."],
      usage,
    );
    mockStreamChunks(["Sales team here."], usage);

    const runner = createRunner({ providerName: "openai", modelName: "gpt-4o-mini" });
    const { emitter, events } = createEmitter();

    const result = await runner.run("Upgrade and invoice", emitter);

    const triageStream = events
      .filter(
        (e): e is Extract<StreamEvent, { type: "chunk" }> =>
          e.type === "chunk" && e.agent === "triage",
      )
      .map((e) => e.content)
      .join("");
    expect(triageStream).toBe("Routing now  or  please hold.");

    const handoffs = events.filter(
      (e): e is Extract<StreamEvent, { type: "handoff" }> => e.type === "handoff",
    );
    expect(handoffs).toHaveLength(1);
    expect(handoffs[0]).toMatchObject({ from: "triage", to: "sales" });
    expect(result.output).toBe("Sales team here.");
  });

  it("preserves normal square brackets split across chunk boundaries", async () => {
    const usage: TokenUsage = { inputTokens: 20, outputTokens: 15 };

    mockStreamChunks(
      [
        "See [",
        "link](https://example.com) and [",
        "1",
        "] plus [H",
        "elp](https://help.example.com) and [H",
        "[HANDOFF:billing]",
      ],
      usage,
    );
    mockStreamChunks(["Done with arr[0] and [Handle]"], usage);

    const runner = createRunner({ providerName: "openai", modelName: "gpt-4o-mini" });
    const { emitter, events } = createEmitter();

    await runner.run("Markdown brackets", emitter);

    const triageStream = events
      .filter(
        (e): e is Extract<StreamEvent, { type: "chunk" }> =>
          e.type === "chunk" && e.agent === "triage",
      )
      .map((e) => e.content)
      .join("");
    const billingStream = events
      .filter(
        (e): e is Extract<StreamEvent, { type: "chunk" }> =>
          e.type === "chunk" && e.agent === "billing",
      )
      .map((e) => e.content)
      .join("");

    expect(triageStream).toBe(
      "See [link](https://example.com) and [1] plus [Help](https://help.example.com) and [H",
    );
    expect(billingStream).toBe("Done with arr[0] and [Handle]");
  });

  it("flushes buffered bracket prefix before error when stream fails mid-bracket", async () => {
    mockStreamText.mockReturnValueOnce({
      textStream: (async function* () {
        yield "Partial text [HAN";
        await Promise.reject(new Error("Stream interrupted"));
      })(),
      usage: Promise.resolve({ inputTokens: 0, outputTokens: 0, totalTokens: 0 }),
    } as unknown as ReturnType<typeof streamText>);

    const runner = createRunner({ providerName: "openai", modelName: "gpt-4o-mini" });
    const { emitter, events } = createEmitter();

    await runner.run("test input", emitter);

    const chunkIndices = events
      .map((e, idx) => (e.type === "chunk" ? idx : -1))
      .filter((idx) => idx !== -1);
    const errorIndex = events.findIndex((e) => e.type === "error");
    const streamed = events
      .filter((e): e is Extract<StreamEvent, { type: "chunk" }> => e.type === "chunk")
      .map((e) => e.content)
      .join("");

    expect(streamed).toBe("Partial text [HAN");
    expect(errorIndex).toBeGreaterThan(chunkIndices[chunkIndices.length - 1] ?? -1);
  });

  it("flushes malformed unclosed [HANDOFF:aaa... prefixes immediately instead of buffering unboundedly", async () => {
    const usage: TokenUsage = { inputTokens: 20, outputTokens: 15 };
    const malformedPrefix = `[HANDOFF:${"a".repeat(50)}`;

    mockStreamChunks([malformedPrefix, " continued"], usage);

    const runner = createRunner({ providerName: "openai", modelName: "gpt-4o-mini" });
    const { emitter, events } = createEmitter();

    await runner.run("unclosed handoff", emitter);

    const chunkContents = events
      .filter(
        (e): e is Extract<StreamEvent, { type: "chunk" }> =>
          e.type === "chunk" && e.agent === "triage",
      )
      .map((e) => e.content);

    // Flushed on the very first chunk rather than held in pending until agent_end
    expect(chunkContents).toEqual([malformedPrefix, " continued"]);
  });

  it("emits exactly one error and done when LLM fails", async () => {
    mockStreamText.mockReturnValueOnce({
      textStream: (async function* () {
        await Promise.reject(new Error("LLM unavailable"));
        yield "";
      })(),
      usage: Promise.resolve({ inputTokens: 0, outputTokens: 0, totalTokens: 0 }),
    } as unknown as ReturnType<typeof streamText>);

    const runner = createRunner({ providerName: "openai", modelName: "gpt-4o-mini" });
    const { emitter, events } = createEmitter();

    const result = await runner.run("test input", emitter);

    const errorEvents = events.filter((e) => e.type === "error");
    expect(errorEvents).toHaveLength(1);
    expect(errorEvents[0]).toEqual({
      type: "error",
      agent: "triage",
      message: "LLM unavailable",
    });

    const doneEvent = events[events.length - 1];
    expect(doneEvent).toMatchObject({ type: "done" });

    expect(result.output).toBe("");
  });

  it("preserves prior hop usage and emits single error when second agent fails", async () => {
    const triageUsage: TokenUsage = { inputTokens: 60, outputTokens: 20 };
    mockStreamResponse("Sending to support. [HANDOFF:support]", triageUsage);
    mockStreamText.mockReturnValueOnce({
      textStream: (async function* () {
        await Promise.reject(new Error("Support offline"));
        yield "";
      })(),
      usage: Promise.resolve({ inputTokens: 0, outputTokens: 0, totalTokens: 0 }),
    } as unknown as ReturnType<typeof streamText>);

    const runner = createRunner({ providerName: "openai", modelName: "gpt-4o-mini" });
    const { emitter, events } = createEmitter();

    const result = await runner.run("App crashed", emitter);

    const errorEvents = events.filter((e) => e.type === "error");
    expect(errorEvents).toHaveLength(1);
    expect(errorEvents[0]).toEqual({
      type: "error",
      agent: "support",
      message: "Support offline",
    });

    expect(events[events.length - 1]).toEqual({
      type: "done",
      totalUsage: triageUsage,
    });
    expect(result.totalUsage).toEqual(triageUsage);
  });

  it("suppresses error and done events when aborted", async () => {
    const controller = new AbortController();
    const triageUsage: TokenUsage = { inputTokens: 30, outputTokens: 10 };
    mockStreamResponse("Sending to billing. [HANDOFF:billing]", triageUsage);

    const events: StreamEvent[] = [];
    const emitter: StreamEmitter = {
      signal: controller.signal,
      emit: (event: StreamEvent) => {
        events.push(event);
        if (event.type === "agent_end" && event.agent === "triage") {
          controller.abort();
        }
      },
    };

    const runner = createRunner({ providerName: "openai", modelName: "gpt-4o-mini" });
    const result = await runner.run("Refund", emitter);

    expect(events.some((e) => e.type === "handoff")).toBe(false);
    expect(events.some((e) => e.type === "error")).toBe(false);
    expect(events.some((e) => e.type === "done")).toBe(false);
    expect(mockStreamText).toHaveBeenCalledTimes(1);
    expect(result.totalUsage).toEqual(triageUsage);
  });

  it("aggregates usage across all agents in handoff chain", async () => {
    const triageUsage: TokenUsage = { inputTokens: 10, outputTokens: 5 };
    const supportUsage: TokenUsage = { inputTokens: 20, outputTokens: 15 };

    mockStreamResponse("Tech issue. [HANDOFF:support]", triageUsage);
    mockStreamResponse("Try restarting the app.", supportUsage);

    const runner = createRunner({ providerName: "openai", modelName: "gpt-4o-mini" });
    const { emitter, events } = createEmitter();

    const result = await runner.run("App crashes on export", emitter);

    // Verify done event has aggregated usage
    const done = events.find((e) => e.type === "done");
    expect(done).toEqual({
      type: "done",
      totalUsage: {
        inputTokens: 30,
        outputTokens: 20,
      },
    });

    expect(result.totalUsage).toEqual({ inputTokens: 30, outputTokens: 20 });
  });

  it("always emits done as the last event", async () => {
    const usage: TokenUsage = { inputTokens: 50, outputTokens: 25 };
    mockStreamResponse("Here to help!", usage);

    const runner = createRunner({ providerName: "openai", modelName: "gpt-4o-mini" });
    const { emitter, events } = createEmitter();

    await runner.run("Hello", emitter);

    const lastEvent = events[events.length - 1];
    expect(lastEvent?.type).toBe("done");

    const doneEvents = events.filter((e) => e.type === "done");
    expect(doneEvents).toHaveLength(1);
  });
});
