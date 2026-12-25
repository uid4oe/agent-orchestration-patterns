import { addUsage, throwIfAborted } from "@agent-patterns/core";
import type { BaseAgent, StreamEmitter, TokenUsage } from "@agent-patterns/core";

export interface DebateResult {
  output: string;
  totalUsage: TokenUsage;
}

export class DebateArena {
  constructor(
    private readonly bull: BaseAgent,
    private readonly bear: BaseAgent,
    private readonly judge: BaseAgent,
    private readonly rounds: number = 2,
  ) {
    if (!Number.isInteger(rounds) || rounds < 1) {
      throw new Error("DebateArena rounds must be a positive integer");
    }
  }

  async run(
    thesis: string,
    emitter: StreamEmitter,
    usageAccumulator?: TokenUsage,
  ): Promise<DebateResult> {
    let transcript = "";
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

    for (let round = 1; round <= this.rounds; round++) {
      throwIfAborted(emitter.signal);

      const bullInput = `Thesis: ${thesis}\n\nTranscript so far:\n${transcript}\n\nPresent your argument FOR.`;
      const bullResult = await this.bull.run(bullInput, emitter, { round });
      transcript += `\n\n## Bull (Round ${round}):\n${bullResult.output}`;
      recordUsage(bullResult.usage);

      throwIfAborted(emitter.signal);
      emitter.emit({
        type: "handoff",
        from: "bull",
        to: "bear",
        reason: `round ${round}`,
        meta: { round },
      });

      const bearInput = `Thesis: ${thesis}\n\nTranscript so far:\n${transcript}\n\nPresent your argument AGAINST.`;
      const bearResult = await this.bear.run(bearInput, emitter, { round });
      transcript += `\n\n## Bear (Round ${round}):\n${bearResult.output}`;
      recordUsage(bearResult.usage);

      if (round < this.rounds) {
        throwIfAborted(emitter.signal);
        emitter.emit({
          type: "handoff",
          from: "bear",
          to: "bull",
          reason: "next round",
          meta: { round },
        });
      }
    }

    throwIfAborted(emitter.signal);
    emitter.emit({
      type: "handoff",
      from: "bear",
      to: "judge",
      reason: "debate complete",
    });

    const judgeInput = `Thesis: ${thesis}\n\nFull debate transcript:\n${transcript}\n\nEvaluate and declare a winner.`;
    const judgeResult = await this.judge.run(judgeInput, emitter);
    recordUsage(judgeResult.usage);

    return { output: judgeResult.output, totalUsage };
  }
}
