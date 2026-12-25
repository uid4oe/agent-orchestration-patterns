import { Router } from "express";
import type { PatternRunner } from "@agent-patterns/core";
import { isErrorEmitted, isRecord, markErrorEmitted } from "@agent-patterns/core";
import { SSEStreamEmitter } from "../stream.js";
import { sanitizeClientError } from "../utils/error-sanitizer.js";

export const MAX_INPUT_LENGTH = 16_000;

function stripNonWhitespaceControlChars(value: string): string {
  let out = "";
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (
      code <= 0x08 ||
      code === 0x0b ||
      code === 0x0c ||
      (code >= 0x0e && code <= 0x1f) ||
      code === 0x7f
    ) {
      continue;
    }
    out += value[i];
  }
  return out;
}

export interface PatternEntry {
  name: string;
  description: string;
  runner: PatternRunner;
}

export type PatternMap = ReadonlyMap<string, PatternEntry>;

export interface PatternRoutesOptions {
  shutdownSignal?: AbortSignal;
}

export function createPatternRoutes(
  patterns: PatternMap,
  options?: PatternRoutesOptions,
): Router {
  const router = Router();

  router.get("/", (_req, res) => {
    const list = Array.from(patterns.values()).map((p) => ({
      name: p.name,
      description: p.description,
    }));
    res.json(list);
  });

  router.post("/:name/run", async (req, res) => {
    if (options?.shutdownSignal?.aborted) {
      res.status(503).json({ error: "Server is shutting down" });
      return;
    }

    const pattern = patterns.get(req.params.name);
    if (!pattern) {
      res.status(404).json({ error: "Pattern not found" });
      return;
    }

    const body = isRecord(req.body) ? req.body : {};
    const input = body["input"];
    if (typeof input !== "string") {
      res.status(400).json({ error: "Input must be a non-empty string" });
      return;
    }
    if (input.includes("\0")) {
      res.status(400).json({ error: "Input must not contain NUL bytes" });
      return;
    }
    if (input.length > MAX_INPUT_LENGTH) {
      res.status(400).json({
        error: `Input exceeds maximum length of ${MAX_INPUT_LENGTH} characters`,
      });
      return;
    }
    const cleanedInput = stripNonWhitespaceControlChars(input);
    if (cleanedInput.trim().length === 0) {
      res.status(400).json({ error: "Input must be a non-empty string" });
      return;
    }

    const emitter = new SSEStreamEmitter(res, options?.shutdownSignal);
    try {
      await pattern.runner.run(cleanedInput, emitter);
    } catch (err: unknown) {
      if (!emitter.signal.aborted) {
        if (!isErrorEmitted(err)) {
          const message = sanitizeClientError(err, "Pattern execution failed");
          emitter.emit({ type: "error", agent: "system", message });
          markErrorEmitted(err);
        }
        emitter.emit({
          type: "done",
          totalUsage: { inputTokens: 0, outputTokens: 0 },
        });
      }
    } finally {
      emitter.end();
    }
  });

  return router;
}
