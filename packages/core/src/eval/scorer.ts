import type { LLMProvider } from "../llm/provider.js";
import type { ChatMessage } from "../llm/types.js";
import { extractJsonObject } from "../json/extract-json.js";

export interface ScorerParams {
  provider: LLMProvider;
  criteria: string;
  input: string;
  output: string;
  expectedOutput?: string;
  signal?: AbortSignal;
}

export interface ScorerResult {
  score: number;
  reasoning: string;
}

const JUDGE_SYSTEM_PROMPT = `You are an impartial judge evaluating AI-generated output.
Score the output on a scale from 0.0 to 1.0 based on the given criteria.
Respond in JSON format: {"score": <number>, "reasoning": "<explanation>"}
Only output valid JSON, nothing else.`;

function buildJudgePrompt(
  criteria: string,
  input: string,
  output: string,
  expectedOutput?: string,
): string {
  const sections = [
    `Criteria: ${criteria}`,
    `User input: ${input}`,
    `AI output: ${output}`,
  ];
  if (expectedOutput !== undefined) {
    sections.push(`Expected output: ${expectedOutput}`);
  }
  sections.push("Rate this output 0.0–1.0 on the given criteria.");
  return sections.join("\n\n");
}

function hasValidNumericScore(obj: Record<string, unknown>): boolean {
  return typeof obj["score"] === "number" && Number.isFinite(obj["score"]);
}

export async function scoreLLMAsJudge(params: ScorerParams): Promise<ScorerResult> {
  const { provider, criteria, input, output, expectedOutput, signal } = params;

  const messages: ReadonlyArray<ChatMessage> = [
    { role: "system", content: JUDGE_SYSTEM_PROMPT },
    { role: "user", content: buildJudgePrompt(criteria, input, output, expectedOutput) },
  ];
  const response = signal
    ? await provider.chat(messages, { abortSignal: signal })
    : await provider.chat(messages);

  const parsed = extractJsonObject(response.content, hasValidNumericScore);
  const rawScore = parsed?.["score"];
  if (typeof rawScore !== "number" || !Number.isFinite(rawScore)) {
    throw new Error(
      `LLM returned invalid JSON for scoring (expected finite numeric "score"): ${response.content.slice(0, 200)}`,
    );
  }

  const score = Math.max(0, Math.min(1, rawScore));

  const rawReasoning = parsed?.["reasoning"];
  const reasoning = typeof rawReasoning === "string" ? rawReasoning : "";

  return { score, reasoning };
}
