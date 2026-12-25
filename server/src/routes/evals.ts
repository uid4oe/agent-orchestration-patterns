import { lstatSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { Router } from "express";
import {
  createProvider,
  createTrace,
  DatasetValidationError,
  flushLangfuse,
  isRecord,
  loadDataset,
  logGeneration,
  resolveProviderFromEnv,
  runEval,
  score as langfuseScore,
} from "@agent-patterns/core";
import type { EvalResult, LogGenerationParams } from "@agent-patterns/core";
import type { PatternMap } from "./patterns.js";
import { sanitizeClientError, sanitizeLogValue } from "../utils/error-sanitizer.js";

const CURRENT_DIR = dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = resolve(CURRENT_DIR, "..", "..", "..");

const INVALID_DATASET_PATH_MESSAGE =
  "Invalid datasetPath: must be a .json file inside the patterns directory";
const MAX_CRITERIA_COUNT = 10;
const MAX_CRITERION_LENGTH = 200;
const RESERVED_CRITERIA_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const ALLOWED_CRITERION_PATTERN = /^[\p{L}\p{N} _.:/-]+$/u;

function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

class InvalidDatasetPathError extends Error {
  constructor(message = INVALID_DATASET_PATH_MESSAGE) {
    super(message);
    this.name = "InvalidDatasetPathError";
  }
}

function getErrorCode(err: unknown): string | undefined {
  if (isRecord(err) && typeof err["code"] === "string") {
    return err["code"];
  }
  return undefined;
}

function isWithinDirectory(baseDir: string, targetPath: string): boolean {
  const rel = relative(baseDir, targetPath);
  return (
    rel.length > 0 &&
    rel !== ".." &&
    !rel.startsWith(`..${sep}`) &&
    !rel.startsWith("../") &&
    !rel.startsWith("..\\") &&
    !isAbsolute(rel)
  );
}

function isSafePatternSegment(name: string): boolean {
  return (
    name.length > 0 &&
    name !== "." &&
    name !== ".." &&
    !name.includes("/") &&
    !name.includes("\\") &&
    !name.includes("\0")
  );
}

function canonicalizeBaseDir(dir: string): string {
  const tail: string[] = [];
  let cursor = dir;
  while (true) {
    try {
      return resolve(realpathSync.native(cursor), ...tail.reverse());
    } catch {
      const parent = dirname(cursor);
      if (parent === cursor) {
        return dir;
      }
      tail.push(basename(cursor));
      cursor = parent;
    }
  }
}

function resolveCanonicalWithinPatterns(
  patternsRoot: string,
  candidate: string,
): string {
  const realPatternsRoot = canonicalizeBaseDir(patternsRoot);

  let candidateExists = false;
  try {
    lstatSync(candidate);
    candidateExists = true;
  } catch (err: unknown) {
    if (getErrorCode(err) !== "ENOENT") {
      throw new InvalidDatasetPathError();
    }
  }

  if (candidateExists) {
    let realCandidate: string;
    try {
      realCandidate = realpathSync.native(candidate);
    } catch {
      throw new InvalidDatasetPathError();
    }

    let isFile = false;
    try {
      isFile = statSync(realCandidate).isFile();
    } catch {
      throw new InvalidDatasetPathError();
    }

    if (
      !isFile ||
      !isWithinDirectory(realPatternsRoot, realCandidate) ||
      !realCandidate.endsWith(".json")
    ) {
      throw new InvalidDatasetPathError();
    }
    return realCandidate;
  }

  const missingSegments: string[] = [];
  let cursor = candidate;
  while (true) {
    const parent = dirname(cursor);
    if (parent === cursor) {
      throw new InvalidDatasetPathError();
    }
    missingSegments.push(basename(cursor));
    cursor = parent;

    try {
      lstatSync(cursor);
      break;
    } catch (err: unknown) {
      if (getErrorCode(err) !== "ENOENT") {
        throw new InvalidDatasetPathError();
      }
    }
  }

  let realAncestor: string;
  try {
    realAncestor = realpathSync.native(cursor);
  } catch {
    throw new InvalidDatasetPathError();
  }

  const canonicalCandidate = resolve(realAncestor, ...missingSegments.reverse());
  if (
    !isWithinDirectory(realPatternsRoot, canonicalCandidate) ||
    !canonicalCandidate.endsWith(".json")
  ) {
    throw new InvalidDatasetPathError();
  }
  return canonicalCandidate;
}

export function resolveDatasetPathInRoot(
  projectRoot: string,
  patternName: string,
  requestedPath?: string,
): string {
  const patternsRoot = resolve(projectRoot, "patterns");

  let candidate: string;
  if (requestedPath !== undefined) {
    const trimmed = requestedPath.trim();
    if (trimmed.length === 0 || trimmed.includes("\0") || isAbsolute(trimmed)) {
      throw new InvalidDatasetPathError();
    }
    candidate = resolve(projectRoot, trimmed);
  } else {
    if (!isSafePatternSegment(patternName)) {
      throw new InvalidDatasetPathError();
    }
    candidate = resolve(patternsRoot, patternName, "src", "eval", "dataset.json");
  }

  if (!isWithinDirectory(patternsRoot, candidate) || !candidate.endsWith(".json")) {
    throw new InvalidDatasetPathError();
  }

  return resolveCanonicalWithinPatterns(patternsRoot, candidate);
}

export function resolveSafeDatasetPath(
  patternName: string,
  requestedPath?: string,
): string {
  return resolveDatasetPathInRoot(PROJECT_ROOT, patternName, requestedPath);
}

function parseCriteria(raw: unknown): string[] | null {
  if (raw === undefined) {
    return ["relevance"];
  }
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_CRITERIA_COUNT) {
    return null;
  }

  const seen = new Set<string>();
  const parsed: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string" || hasControlChar(item)) {
      return null;
    }
    const trimmed = item.trim();
    if (
      trimmed.length === 0 ||
      trimmed.length > MAX_CRITERION_LENGTH ||
      RESERVED_CRITERIA_KEYS.has(trimmed) ||
      !ALLOWED_CRITERION_PATTERN.test(trimmed)
    ) {
      return null;
    }
    if (!seen.has(trimmed)) {
      seen.add(trimmed);
      parsed.push(trimmed);
    }
  }
  return parsed;
}

export interface EvalRoutesOptions {
  patternModel?: string;
  shutdownSignal?: AbortSignal;
}

export function createEvalRoutes(
  patterns: PatternMap,
  options?: EvalRoutesOptions,
): Router {
  const router = Router();

  router.post("/:name/run", async (req, res) => {
    if (options?.shutdownSignal?.aborted) {
      res.status(503).json({ error: "Server is shutting down" });
      return;
    }

    const patternName = req.params.name;
    const pattern = patterns.get(patternName);
    if (!pattern) {
      res.status(404).json({ error: "Pattern not found" });
      return;
    }

    const body = isRecord(req.body) ? req.body : {};

    let datasetPath: string;
    const rawDatasetPath = body["datasetPath"];
    if (rawDatasetPath !== undefined && typeof rawDatasetPath !== "string") {
      res.status(400).json({ error: INVALID_DATASET_PATH_MESSAGE });
      return;
    }
    try {
      datasetPath = resolveSafeDatasetPath(patternName, rawDatasetPath);
    } catch (err: unknown) {
      if (err instanceof InvalidDatasetPathError) {
        res.status(400).json({ error: err.message });
        return;
      }
      throw err;
    }

    const criteria = parseCriteria(body["criteria"]);
    if (criteria === null) {
      res.status(400).json({
        error: `Invalid criteria: must be an array of 1 to ${MAX_CRITERIA_COUNT} non-empty strings (each at most ${MAX_CRITERION_LENGTH} characters)`,
      });
      return;
    }

    const abortController = new AbortController();
    const onDisconnect = (): void => {
      if (!res.writableEnded && !abortController.signal.aborted) {
        abortController.abort(new Error("Client disconnected"));
      }
    };
    const onShutdown = (): void => {
      if (!abortController.signal.aborted) {
        abortController.abort(
          options?.shutdownSignal?.reason ?? new Error("Server shutting down"),
        );
      }
      if (!res.writableEnded && !res.destroyed) {
        try {
          if (!res.headersSent) {
            res.status(503).json({ error: "Server is shutting down" });
          } else {
            res.end();
          }
        } catch {
          // Response already closed
        }
      }
    };
    if (res.destroyed && !res.writableEnded) {
      abortController.abort(new Error("Client disconnected"));
    } else {
      res.on("close", onDisconnect);
      res.on("error", onDisconnect);
    }
    options?.shutdownSignal?.addEventListener("abort", onShutdown, { once: true });

    const isClosed = (): boolean =>
      abortController.signal.aborted || res.writableEnded || res.destroyed;

    try {
      if (isClosed()) {
        return;
      }

      const { providerName, modelName: envPatternModel } = resolveProviderFromEnv();
      const rawEvalModel = process.env["EVAL_MODEL"]?.trim();
      const evalModel =
        rawEvalModel && rawEvalModel.length > 0 ? rawEvalModel : envPatternModel;
      const rawPatternModel = options?.patternModel?.trim();
      const generationModel =
        rawPatternModel && rawPatternModel.length > 0
          ? rawPatternModel
          : envPatternModel;

      let dataset;
      try {
        dataset = await loadDataset(datasetPath);
      } catch (loadErr: unknown) {
        if (isClosed()) {
          return;
        }
        if (getErrorCode(loadErr) === "ENOENT") {
          res.status(404).json({ error: "Dataset file not found" });
          return;
        }
        if (
          loadErr instanceof DatasetValidationError ||
          loadErr instanceof SyntaxError
        ) {
          res.status(400).json({
            error:
              loadErr instanceof DatasetValidationError
                ? sanitizeClientError(loadErr, "Invalid dataset")
                : "Invalid dataset JSON: file must contain valid JSON",
          });
          return;
        }
        throw loadErr;
      }

      if (isClosed()) {
        return;
      }

      const provider = createProvider(providerName, evalModel);

      const result = await runEval({
        pattern: pattern.runner,
        dataset,
        provider,
        criteria,
        signal: abortController.signal,
      });

      if (isClosed()) {
        return;
      }

      try {
        await pushToLangfuse(patternName, generationModel, result, criteria);
        await flushLangfuse();
      } catch (langfuseErr: unknown) {
        const msg = sanitizeLogValue(
          langfuseErr instanceof Error ? langfuseErr.message : String(langfuseErr),
        );
        console.warn(
          `Langfuse logging failed for eval:${sanitizeLogValue(patternName)}: ${msg}`,
        );
      }

      if (isClosed()) {
        return;
      }

      const sanitizedResult: EvalResult = {
        averages: result.averages,
        results: result.results.map((item) =>
          item.error !== undefined
            ? {
                ...item,
                error: sanitizeClientError(item.error, "Item evaluation failed"),
              }
            : item,
        ),
      };
      res.json(sanitizedResult);
    } catch (err: unknown) {
      if (isClosed()) {
        return;
      }
      const detail = sanitizeLogValue(
        err instanceof Error ? err.message : String(err),
      );
      console.warn(
        `Evaluation failed for ${sanitizeLogValue(patternName)}: ${detail}`,
      );
      res.status(500).json({ error: "Evaluation failed" });
    } finally {
      res.off("close", onDisconnect);
      res.off("error", onDisconnect);
      options?.shutdownSignal?.removeEventListener("abort", onShutdown);
    }
  });

  return router;
}

async function pushToLangfuse(
  patternName: string,
  model: string,
  result: EvalResult,
  criteria: ReadonlyArray<string>,
): Promise<void> {
  const trace = await createTrace(`eval:${patternName}`);
  if (!trace) return;

  for (const item of result.results) {
    const generationParams: LogGenerationParams = {
      trace,
      name: "eval-item",
      model,
      input: [{ role: "user", content: item.input }],
      output: item.output,
      usage: item.usage ?? { inputTokens: 0, outputTokens: 0 },
      latencyMs: item.latencyMs ?? 0,
    };
    if (item.error !== undefined) {
      generationParams.level = "ERROR";
      generationParams.statusMessage = item.error;
    }
    logGeneration(generationParams);

    for (const criterion of criteria) {
      const scorerResult = Object.hasOwn(item.scores, criterion)
        ? item.scores[criterion]
        : undefined;
      if (scorerResult) {
        langfuseScore({
          trace,
          name: criterion,
          value: scorerResult.score,
          comment: scorerResult.reasoning,
        });
      }
    }
  }

  for (const [criterion, avg] of Object.entries(result.averages)) {
    langfuseScore({
      trace,
      name: `avg:${criterion}`,
      value: avg,
      comment: `Average ${criterion} across ${result.results.length} items`,
    });
  }
}
