import {
  BaseAgent,
  OutputParseError,
  extractJsonObject,
  isRecord,
  throwIfAborted,
} from "@agent-patterns/core";
import type {
  AgentResult,
  StreamEmitter,
  ChatMessage,
  TokenUsage,
} from "@agent-patterns/core";

const PLANNING_SYSTEM_PROMPT = `You are a research supervisor. Given a user's research request, create a plan of subtasks to execute.

You MUST respond with valid JSON only, no other text. The JSON must have this exact shape:
{
  "subtasks": [
    { "worker": "search", "instruction": "..." },
    { "worker": "analysis", "instruction": "..." },
    { "worker": "summary", "instruction": "..." }
  ]
}

Available workers:
- "search": Information gatherer — finds facts, data, and sources
- "analysis": Analyst — identifies patterns, compares perspectives, draws insights
- "summary": Summarizer — produces clear, comprehensive reports

Plan the subtasks in logical order. Usually: search first, then analysis, then summary.
Each instruction should be specific and detailed, tailored to the research request.`;

const REVIEW_SYSTEM_PROMPT = `You are a quality reviewer for research output. Given a worker's output and its original instruction, evaluate the quality.

You MUST respond with valid JSON only, no other text. The JSON must have this exact shape:
{
  "adequate": true or false,
  "feedback": "explanation of what is good or what needs improvement"
}

Evaluate based on:
- Completeness: Does the output cover the requested topic adequately?
- Accuracy: Are claims specific and well-supported?
- Structure: Is the output well-organized and clear?
- Relevance: Does the output address the original instruction?

Be constructive but fair. Only mark as inadequate if there are significant gaps or issues.`;

export type WorkerName = "search" | "analysis" | "summary";

export interface Subtask {
  worker: WorkerName;
  instruction: string;
}

export interface Plan {
  subtasks: ReadonlyArray<Subtask>;
}

export interface ReviewResult {
  adequate: boolean;
  feedback: string;
}

const VALID_WORKERS = new Set<string>(["search", "analysis", "summary"]);
const MIN_SUBTASKS = 1;
const MAX_SUBTASKS = 6;

export class SupervisorAgent extends BaseAgent {
  private async executePlan(
    input: string,
    emitter: StreamEmitter,
  ): Promise<{ plan: Plan; summary: string; usage: TokenUsage }> {
    const messages: ReadonlyArray<ChatMessage> = [
      { role: "system", content: PLANNING_SYSTEM_PROMPT },
      { role: "user", content: input },
    ];

    const response = await this.config.provider.chat(messages, {
      abortSignal: emitter.signal,
    });
    throwIfAborted(emitter.signal);

    const plan = parsePlan(response.content, response.usage);
    const summary = `Plan: ${plan.subtasks.map((s) => s.worker).join(" → ")}`;

    emitter.emit({
      type: "chunk",
      agent: this.config.name,
      content: summary,
    });

    return { plan, summary, usage: response.usage };
  }

  protected async execute(
    input: string,
    emitter: StreamEmitter,
  ): Promise<AgentResult> {
    const { summary, usage } = await this.executePlan(input, emitter);
    return { output: summary, usage };
  }

  async plan(
    input: string,
    emitter: StreamEmitter,
  ): Promise<{ plan: Plan; usage: TokenUsage }> {
    const { value: plan, usage } = await this.runStep(
      "planner",
      emitter,
      async () => {
        const { plan, usage } = await this.executePlan(input, emitter);
        return { value: plan, usage };
      },
    );
    return { plan, usage };
  }

  async review(
    workerName: string,
    instruction: string,
    workerOutput: string,
    emitter: StreamEmitter,
  ): Promise<{ result: ReviewResult; usage: TokenUsage }> {
    const { value: result, usage } = await this.runStep(
      "reviewer",
      emitter,
      async () => {
        const messages: ReadonlyArray<ChatMessage> = [
          { role: "system", content: REVIEW_SYSTEM_PROMPT },
          {
            role: "user",
            content: `Worker: ${workerName}\nInstruction: ${instruction}\n\nWorker Output:\n${workerOutput}`,
          },
        ];

        const response = await this.config.provider.chat(messages, {
          abortSignal: emitter.signal,
        });
        throwIfAborted(emitter.signal);

        const parsed = parseReview(response.content, response.usage);

        const verdict = parsed.adequate ? "adequate" : "needs improvement";
        emitter.emit({
          type: "chunk",
          agent: this.config.name,
          content: `Review of ${workerName}: ${verdict}. ${parsed.feedback}`,
        });

        return { value: parsed, usage: response.usage };
      },
    );
    return { result, usage };
  }
}

function isWorkerName(value: unknown): value is WorkerName {
  return typeof value === "string" && VALID_WORKERS.has(value);
}

function isValidSubtask(value: unknown): value is Subtask {
  if (!isRecord(value)) return false;
  const worker = value["worker"];
  const instruction = value["instruction"];
  return (
    isWorkerName(worker) &&
    typeof instruction === "string" &&
    instruction.trim().length > 0
  );
}

function isValidPlan(value: unknown): value is Plan {
  if (!isRecord(value)) return false;
  const subtasks = value["subtasks"];
  if (
    !Array.isArray(subtasks) ||
    subtasks.length < MIN_SUBTASKS ||
    subtasks.length > MAX_SUBTASKS
  ) {
    return false;
  }
  return subtasks.every(isValidSubtask);
}

function isValidReview(value: unknown): value is ReviewResult {
  if (!isRecord(value)) return false;
  return (
    typeof value["adequate"] === "boolean" &&
    typeof value["feedback"] === "string"
  );
}

function parsePlan(content: string, usage: TokenUsage): Plan {
  const extracted = extractJsonObject(content, isValidPlan);
  if (!extracted || !isValidPlan(extracted)) {
    throw new OutputParseError("Invalid plan format from supervisor", usage);
  }
  return {
    subtasks: extracted.subtasks.map((subtask) => ({
      worker: subtask.worker,
      instruction: subtask.instruction.trim(),
    })),
  };
}

function parseReview(content: string, usage: TokenUsage): ReviewResult {
  const extracted = extractJsonObject(content, isValidReview);
  if (!extracted || !isValidReview(extracted)) {
    throw new OutputParseError("Invalid review format from supervisor", usage);
  }
  return {
    adequate: extracted.adequate,
    feedback: extracted.feedback,
  };
}
