import {
  addUsage,
  extractJsonObject,
  isRecord,
  throwIfAborted,
} from "@agent-patterns/core";
import type { BaseAgent, StreamEmitter, TokenUsage } from "@agent-patterns/core";

export interface CriticVerdict {
  verdict: "pass" | "revise";
  feedback: string;
}

export interface ReflectionResult {
  output: string;
  totalUsage: TokenUsage;
}

function isValidVerdict(value: unknown): value is CriticVerdict {
  if (!isRecord(value)) return false;
  const verdict = value["verdict"];
  const feedback = value["feedback"];
  return (
    (verdict === "pass" || verdict === "revise") &&
    typeof feedback === "string"
  );
}

/**
 * Extract a JSON verdict from the critic's output.
 *
 * Handles:
 * - Raw JSON at end of output (including braces inside string feedback)
 * - Multiple fenced code blocks (matching last-to-first)
 * - Extra text before/after the JSON
 * - Malformed JSON (fallback to "revise" with full output as feedback)
 */
export function parseCriticVerdict(output: string): CriticVerdict {
  const extracted = extractJsonObject(output, isValidVerdict);
  if (extracted && isValidVerdict(extracted)) {
    return {
      verdict: extracted.verdict,
      feedback: extracted.feedback,
    };
  }
  return { verdict: "revise", feedback: output };
}

export class ReflectionLoop {
  constructor(
    private readonly generator: BaseAgent,
    private readonly critic: BaseAgent,
    private readonly maxIterations: number = 3,
  ) {
    if (!Number.isInteger(maxIterations) || maxIterations < 1) {
      throw new Error("ReflectionLoop maxIterations must be a positive integer");
    }
  }

  async run(
    input: string,
    emitter: StreamEmitter,
    usageAccumulator?: TokenUsage,
  ): Promise<ReflectionResult> {
    const totalUsage: TokenUsage = {
      inputTokens: 0,
      outputTokens: 0,
    };
    const recordUsage = (delta: TokenUsage): void => {
      addUsage(totalUsage, delta);
      if (usageAccumulator) {
        addUsage(usageAccumulator, delta);
      }
    };
    let generatorOutput = "";
    let lastFeedback = "";

    for (let iteration = 1; iteration <= this.maxIterations; iteration++) {
      throwIfAborted(emitter.signal);

      const generatorInput =
        iteration === 1
          ? input
          : `Original request: ${input}\n\nYour previous draft:\n${generatorOutput}\n\nReviewer feedback:\n${lastFeedback}\n\nPlease revise your response to address all feedback points.`;

      const genResult = await this.generator.run(generatorInput, emitter, {
        iteration,
      });
      generatorOutput = genResult.output;
      recordUsage(genResult.usage);

      // Skip critique on the final iteration because no subsequent revision can run.
      if (iteration === this.maxIterations) {
        break;
      }

      throwIfAborted(emitter.signal);

      emitter.emit({
        type: "handoff",
        from: "generator",
        to: "critic",
        reason: `iteration ${iteration} — reviewing generated content`,
        meta: { iteration },
      });

      const criticInput = `Original request: ${input}\n\nContent to review:\n${generatorOutput}\n\nEvaluate this content and respond with JSON: {"verdict": "pass" or "revise", "feedback": "your feedback"}`;

      const criticResult = await this.critic.run(criticInput, emitter, {
        iteration,
      });
      recordUsage(criticResult.usage);

      const verdict = parseCriticVerdict(criticResult.output);

      if (verdict.verdict === "pass") {
        break;
      }

      throwIfAborted(emitter.signal);

      lastFeedback = verdict.feedback;
      emitter.emit({
        type: "handoff",
        from: "critic",
        to: "generator",
        reason: `iteration ${iteration} — revision needed: ${verdict.feedback.length > 120 ? verdict.feedback.slice(0, 120) + "…" : verdict.feedback}`,
        meta: { iteration },
      });
    }

    return { output: generatorOutput, totalUsage };
  }
}
