import { readFile, stat } from "node:fs/promises";
import type { TokenUsage, StreamEmitter, StreamEvent } from "../stream/types.js";
import { OutputParseError } from "../stream/types.js";
import type { ScorerResult } from "./scorer.js";
import { scoreLLMAsJudge } from "./scorer.js";
import type { LLMProvider } from "../llm/provider.js";
import { isRecord } from "../json/extract-json.js";

export const MAX_DATASET_BYTES = 1_048_576;
export const MAX_DATASET_ITEMS = 100;

export interface DatasetItem {
  input: string;
  expectedOutput?: string;
  metadata?: Record<string, unknown>;
}

export interface Dataset {
  name: string;
  items: ReadonlyArray<DatasetItem>;
}

export interface EvalResultItem {
  input: string;
  output: string;
  scores: Record<string, ScorerResult>;
  usage?: TokenUsage;
  latencyMs?: number;
  error?: string;
}

export interface EvalResult {
  results: ReadonlyArray<EvalResultItem>;
  averages: Record<string, number>;
}

export interface PatternRunner {
  run(input: string, emitter: StreamEmitter): Promise<{ output: string; totalUsage: TokenUsage }>;
}

export interface RunEvalParams {
  pattern: PatternRunner;
  dataset: Dataset;
  provider: LLMProvider;
  criteria: ReadonlyArray<string>;
  signal?: AbortSignal;
}

export class DatasetValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DatasetValidationError";
  }
}

function parseDatasetItem(raw: unknown, index: number): DatasetItem {
  if (!isRecord(raw)) {
    throw new DatasetValidationError(
      `Invalid dataset item at index ${index}: expected an object`,
    );
  }

  const input = raw["input"];
  if (typeof input !== "string" || input.trim().length === 0) {
    throw new DatasetValidationError(
      `Invalid dataset item at index ${index}: "input" must be a non-empty string`,
    );
  }

  const expectedOutput = raw["expectedOutput"];
  if (expectedOutput !== undefined && typeof expectedOutput !== "string") {
    throw new DatasetValidationError(
      `Invalid dataset item at index ${index}: "expectedOutput" must be a string`,
    );
  }

  const metadata = raw["metadata"];
  if (metadata !== undefined && !isRecord(metadata)) {
    throw new DatasetValidationError(
      `Invalid dataset item at index ${index}: "metadata" must be an object`,
    );
  }

  const item: DatasetItem = { input };
  if (expectedOutput !== undefined) {
    item.expectedOutput = expectedOutput;
  }
  if (metadata !== undefined) {
    item.metadata = metadata;
  }
  return item;
}

export async function loadDataset(path: string): Promise<Dataset> {
  const fileStats = await stat(path);
  if (fileStats.size > MAX_DATASET_BYTES) {
    throw new DatasetValidationError(
      `Dataset file exceeds maximum size of ${MAX_DATASET_BYTES} bytes`,
    );
  }
  const raw = await readFile(path, "utf-8");
  if (Buffer.byteLength(raw, "utf-8") > MAX_DATASET_BYTES) {
    throw new DatasetValidationError(
      `Dataset file exceeds maximum size of ${MAX_DATASET_BYTES} bytes`,
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new DatasetValidationError(
      "Invalid dataset JSON: file must contain valid JSON",
    );
  }
  if (
    !isRecord(parsed) ||
    typeof parsed["name"] !== "string" ||
    parsed["name"].trim().length === 0 ||
    !Array.isArray(parsed["items"])
  ) {
    throw new DatasetValidationError(
      "Invalid dataset format: expected { name: non-empty string, items: array }",
    );
  }

  if (parsed["items"].length > MAX_DATASET_ITEMS) {
    throw new DatasetValidationError(
      `Dataset exceeds maximum of ${MAX_DATASET_ITEMS} items`,
    );
  }

  const items: DatasetItem[] = parsed["items"].map((entry, idx) =>
    parseDatasetItem(entry, idx),
  );

  return {
    name: parsed["name"],
    items,
  };
}

function stripControlChars(value: string): string {
  let out = "";
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      continue;
    }
    out += value[i];
  }
  return out;
}

function normalizeCriteria(criteria: ReadonlyArray<string>): string[] {
  const seen = new Set<string>();
  const normalized: string[] = [];
  for (const raw of criteria) {
    const trimmed = stripControlChars(raw).trim();
    if (trimmed.length === 0 || seen.has(trimmed)) {
      continue;
    }
    seen.add(trimmed);
    normalized.push(trimmed);
  }
  return normalized;
}

class CollectingEmitter implements StreamEmitter {
  private chunks: string[] = [];
  private errorMessage: string | undefined = undefined;
  readonly signal?: AbortSignal;

  constructor(signal?: AbortSignal) {
    this.signal = signal;
  }

  emit(event: StreamEvent): void {
    if (event.type === "chunk") {
      this.chunks.push(event.content);
    } else if (event.type === "error" && this.errorMessage === undefined) {
      this.errorMessage =
        event.message.length > 0 ? event.message : "Pattern execution failed";
    }
  }

  getOutput(): string {
    return this.chunks.join("");
  }

  getError(): string | undefined {
    return this.errorMessage;
  }
}

export async function runEval(params: RunEvalParams): Promise<EvalResult> {
  const { pattern, dataset, provider, signal } = params;
  const criteria = normalizeCriteria(params.criteria);
  const results: EvalResultItem[] = [];

  for (const item of dataset.items) {
    if (signal?.aborted) {
      break;
    }

    const emitter = new CollectingEmitter(signal);
    const start = Date.now();
    let output = "";
    let usage: TokenUsage | undefined = undefined;
    const scores: Record<string, ScorerResult> = {};

    try {
      const runResult = await pattern.run(item.input, emitter);
      if (signal?.aborted) {
        break;
      }

      usage = runResult.totalUsage;
      const emittedError = emitter.getError();
      if (emittedError !== undefined) {
        results.push({
          input: item.input,
          output: "",
          scores,
          usage,
          latencyMs: Date.now() - start,
          error: emittedError,
        });
        continue;
      }

      // Prefer the pattern's returned final output over raw concatenated stream chunks.
      output =
        runResult.output.length > 0 ? runResult.output : emitter.getOutput();

      let abortedDuringScoring = false;
      for (const criterion of criteria) {
        if (signal?.aborted) {
          abortedDuringScoring = true;
          break;
        }
        const scoreResult = await scoreLLMAsJudge({
          provider,
          criteria: criterion,
          input: item.input,
          output,
          expectedOutput: item.expectedOutput,
          signal,
        });
        if (signal?.aborted) {
          abortedDuringScoring = true;
          break;
        }
        Object.defineProperty(scores, criterion, {
          value: scoreResult,
          enumerable: true,
          writable: true,
          configurable: true,
        });
      }

      if (abortedDuringScoring) {
        break;
      }

      results.push({
        input: item.input,
        output,
        scores,
        usage,
        latencyMs: Date.now() - start,
      });
    } catch (err) {
      if (signal?.aborted) {
        break;
      }
      const errorUsage =
        usage ?? (err instanceof OutputParseError ? err.usage : undefined);
      const failedItem: EvalResultItem = {
        input: item.input,
        output,
        scores,
        error: err instanceof Error ? err.message : String(err),
        latencyMs: Date.now() - start,
      };
      if (errorUsage !== undefined) {
        failedItem.usage = errorUsage;
      }
      results.push(failedItem);
    }
  }

  const averages: Record<string, number> = {};
  for (const criterion of criteria) {
    let sum = 0;
    let count = 0;
    for (const r of results) {
      const scorerResult = Object.hasOwn(r.scores, criterion)
        ? r.scores[criterion]
        : undefined;
      if (scorerResult && Number.isFinite(scorerResult.score)) {
        sum += scorerResult.score;
        count += 1;
      }
    }
    Object.defineProperty(averages, criterion, {
      value: count > 0 ? sum / count : 0,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }

  return { results, averages };
}
