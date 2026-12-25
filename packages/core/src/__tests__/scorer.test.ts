import { describe, it, expect, vi } from "vitest";
import { scoreLLMAsJudge } from "../eval/scorer.js";
import type { LLMProvider } from "../llm/provider.js";
import type { LLMResponse } from "../llm/types.js";
import type { TokenUsage } from "../stream/types.js";

function createMockProvider(content: string): LLMProvider {
  const usage: TokenUsage = { inputTokens: 50, outputTokens: 20 };
  return {
    lastUsage: usage,
    chatStream: vi.fn(),
    chat: vi.fn().mockResolvedValue({ content, usage, model: "test", latencyMs: 0 } satisfies LLMResponse),
  } as unknown as LLMProvider;
}

describe("scoreLLMAsJudge", () => {
  it("parses valid JSON response with score and reasoning", async () => {
    const provider = createMockProvider(
      '{"score": 0.85, "reasoning": "Well-structured response"}',
    );

    const result = await scoreLLMAsJudge({
      provider,
      criteria: "relevance",
      input: "test input",
      output: "test output",
    });

    expect(result.score).toBe(0.85);
    expect(result.reasoning).toBe("Well-structured response");
  });

  it("clamps score above 1.0 down to 1.0", async () => {
    const provider = createMockProvider('{"score": 1.5, "reasoning": "Excellent"}');

    const result = await scoreLLMAsJudge({
      provider,
      criteria: "relevance",
      input: "test",
      output: "test",
    });

    expect(result.score).toBe(1.0);
  });

  it("clamps score below 0.0 up to 0.0", async () => {
    const provider = createMockProvider('{"score": -0.3, "reasoning": "Poor"}');

    const result = await scoreLLMAsJudge({
      provider,
      criteria: "relevance",
      input: "test",
      output: "test",
    });

    expect(result.score).toBe(0.0);
  });

  it("throws on malformed JSON", async () => {
    const provider = createMockProvider("not valid json at all");

    await expect(
      scoreLLMAsJudge({
        provider,
        criteria: "relevance",
        input: "test",
        output: "test",
      }),
    ).rejects.toThrow("LLM returned invalid JSON for scoring");
  });

  it("throws when score field is missing", async () => {
    const provider = createMockProvider('{"reasoning": "No score given"}');

    await expect(
      scoreLLMAsJudge({
        provider,
        criteria: "relevance",
        input: "test",
        output: "test",
      }),
    ).rejects.toThrow("LLM returned invalid JSON for scoring");
  });

  it("defaults reasoning to empty string when field is missing", async () => {
    const provider = createMockProvider('{"score": 0.7}');

    const result = await scoreLLMAsJudge({
      provider,
      criteria: "relevance",
      input: "test",
      output: "test",
    });

    expect(result.score).toBe(0.7);
    expect(result.reasoning).toBe("");
  });

  it("throws for empty JSON object without numeric score", async () => {
    const provider = createMockProvider("{}");

    await expect(
      scoreLLMAsJudge({
        provider,
        criteria: "relevance",
        input: "test",
        output: "test",
      }),
    ).rejects.toThrow("LLM returned invalid JSON for scoring");
  });

  it("passes correct messages to provider.chat", async () => {
    const provider = createMockProvider('{"score": 0.5, "reasoning": "OK"}');

    await scoreLLMAsJudge({
      provider,
      criteria: "accuracy",
      input: "user question",
      output: "ai answer",
    });

    expect(provider.chat).toHaveBeenCalledOnce();
    const messages = vi.mocked(provider.chat).mock.calls[0]![0];
    expect(messages).toHaveLength(2);
    expect(messages[0]!.role).toBe("system");
    expect(messages[1]!.content).toContain("accuracy");
    expect(messages[1]!.content).toContain("user question");
    expect(messages[1]!.content).toContain("ai answer");
    expect(messages[1]!.content).not.toContain("Expected output:");
  });

  it("includes expectedOutput in judge prompt when provided", async () => {
    const provider = createMockProvider('{"score": 0.9, "reasoning": "Matches expected"}');

    await scoreLLMAsJudge({
      provider,
      criteria: "accuracy",
      input: "What is 2+2?",
      output: "4",
      expectedOutput: "4",
    });

    const messages = vi.mocked(provider.chat).mock.calls[0]![0];
    expect(messages[1]!.content).toContain("Expected output: 4");
  });

  it("parses JSON wrapped in markdown code fences", async () => {
    const provider = createMockProvider(
      'Here is my evaluation:\n```json\n{"score": 0.92, "reasoning": "Clear and accurate"}\n```',
    );

    const result = await scoreLLMAsJudge({
      provider,
      criteria: "clarity",
      input: "test",
      output: "test",
    });

    expect(result).toEqual({
      score: 0.92,
      reasoning: "Clear and accurate",
    });
  });

  it("parses JSON embedded in prose containing braces in reasoning", async () => {
    const provider = createMockProvider(
      'Evaluation: {"score": 0.75, "reasoning": "Handles {braces} inside feedback"} Thanks.',
    );

    const result = await scoreLLMAsJudge({
      provider,
      criteria: "correctness",
      input: "test",
      output: "test",
    });

    expect(result).toEqual({
      score: 0.75,
      reasoning: "Handles {braces} inside feedback",
    });
  });

  it("throws on non-finite scores such as Infinity and -Infinity", async () => {
    const posInf = createMockProvider('{"score": 1e999, "reasoning": "overflow"}');
    const negInf = createMockProvider('{"score": -1e999, "reasoning": "underflow"}');

    await expect(
      scoreLLMAsJudge({
        provider: posInf,
        criteria: "relevance",
        input: "test",
        output: "test",
      }),
    ).rejects.toThrow("LLM returned invalid JSON for scoring");

    await expect(
      scoreLLMAsJudge({
        provider: negInf,
        criteria: "relevance",
        input: "test",
        output: "test",
      }),
    ).rejects.toThrow("LLM returned invalid JSON for scoring");
  });

  it("throws on non-numeric, null, or boolean score values", async () => {
    const cases = [
      '{"score": "NaN", "reasoning": "invalid type"}',
      '{"score": null, "reasoning": "null score"}',
      '{"score": true, "reasoning": "boolean score"}',
    ];

    for (const payload of cases) {
      const provider = createMockProvider(payload);
      await expect(
        scoreLLMAsJudge({
          provider,
          criteria: "relevance",
          input: "test",
          output: "test",
        }),
      ).rejects.toThrow("LLM returned invalid JSON for scoring");
    }
  });

  it("ignores earlier non-verdict JSON objects in judge prose and extracts the score object", async () => {
    const provider = createMockProvider(
      'Checked input payload {"id": 42, "status": "ok"} before evaluating. Final verdict: {"score": 0.88, "reasoning": "Accurate and concise"}',
    );

    const result = await scoreLLMAsJudge({
      provider,
      criteria: "accuracy",
      input: "test",
      output: "test",
    });

    expect(result).toEqual({
      score: 0.88,
      reasoning: "Accurate and concise",
    });
  });

  it("selects the fenced block with a valid numeric score over trailing non-score fenced JSON", async () => {
    const provider = createMockProvider(
      [
        "```json",
        '{"score": 0.77, "reasoning": "Solid answer"}',
        "```",
        "```json",
        '{"meta": "trailing note"}',
        "```",
      ].join("\n"),
    );

    const result = await scoreLLMAsJudge({
      provider,
      criteria: "clarity",
      input: "test",
      output: "test",
    });

    expect(result).toEqual({
      score: 0.77,
      reasoning: "Solid answer",
    });
  });

  it("forwards AbortSignal to provider.chat when provided", async () => {
    const controller = new AbortController();
    const provider = createMockProvider('{"score": 0.6, "reasoning": "OK"}');

    await scoreLLMAsJudge({
      provider,
      criteria: "relevance",
      input: "test",
      output: "test",
      signal: controller.signal,
    });

    expect(provider.chat).toHaveBeenCalledWith(expect.any(Array), {
      abortSignal: controller.signal,
    });
  });
});
