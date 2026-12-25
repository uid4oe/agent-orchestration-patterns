import {
  BaseAgent,
  OutputParseError,
  extractJsonObject,
  isRecord,
  throwIfAborted,
} from "@agent-patterns/core";
import type {
  AgentResult,
  ChatMessage,
  StreamEmitter,
  TokenUsage,
} from "@agent-patterns/core";

const SPLITTER_SYSTEM_PROMPT = `You are a task splitter. Break the user's input into 2-4 independent sub-tasks that can be analyzed in parallel.

Respond with JSON only:
{ "subtasks": ["subtask 1", "subtask 2", ...] }

Each subtask should be a self-contained analysis instruction. Do not include any text outside the JSON.`;

const MIN_SUBTASKS = 1;
const MAX_SUBTASKS = 6;

export interface SplitResult {
  subtasks: ReadonlyArray<string>;
  usage: TokenUsage;
}

export class SplitterAgent extends BaseAgent {
  private async executeSplit(
    input: string,
    emitter: StreamEmitter,
  ): Promise<{ subtasks: ReadonlyArray<string>; summary: string; usage: TokenUsage }> {
    const messages: ReadonlyArray<ChatMessage> = [
      { role: "system", content: SPLITTER_SYSTEM_PROMPT },
      { role: "user", content: input },
    ];

    const response = await this.config.provider.chat(messages, {
      abortSignal: emitter.signal,
    });
    throwIfAborted(emitter.signal);

    const subtasks = parseSubtasks(response.content, response.usage);
    const summary = `Split into ${subtasks.length} subtasks: ${subtasks.map((_, i) => `mapper-${i + 1}`).join(", ")}`;

    emitter.emit({
      type: "chunk",
      agent: this.config.name,
      content: summary,
    });

    return { subtasks, summary, usage: response.usage };
  }

  protected async execute(
    input: string,
    emitter: StreamEmitter,
  ): Promise<AgentResult> {
    const { summary, usage } = await this.executeSplit(input, emitter);
    return { output: summary, usage };
  }

  async split(
    input: string,
    emitter: StreamEmitter,
  ): Promise<SplitResult> {
    const { value: subtasks, usage } = await this.runStep(
      "splitter",
      emitter,
      async () => {
        const { subtasks, usage } = await this.executeSplit(input, emitter);
        return { value: subtasks, usage };
      },
    );
    return { subtasks, usage };
  }
}

function parseSubtasks(
  content: string,
  usage: TokenUsage,
): ReadonlyArray<string> {
  const extracted = extractJsonObject(content, isValidSubtasks);
  if (!extracted || !isValidSubtasks(extracted)) {
    throw new OutputParseError("Invalid subtasks format from splitter", usage);
  }
  return extracted.subtasks.map((subtask) => subtask.trim());
}

function isValidSubtasks(
  value: unknown,
): value is { subtasks: ReadonlyArray<string> } {
  if (!isRecord(value)) return false;
  const subtasks = value["subtasks"];
  if (
    !Array.isArray(subtasks) ||
    subtasks.length < MIN_SUBTASKS ||
    subtasks.length > MAX_SUBTASKS
  ) {
    return false;
  }
  return subtasks.every(
    (item: unknown) => typeof item === "string" && item.trim().length > 0,
  );
}
