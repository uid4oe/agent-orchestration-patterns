import { addUsage, throwIfAborted } from "@agent-patterns/core";
import type { BaseAgent, TokenUsage, StreamEmitter } from "@agent-patterns/core";

export interface PipelineStage {
  name: string;
  agent: BaseAgent;
}

export interface PipelineResult {
  output: string;
  totalUsage: TokenUsage;
}

export class Pipeline {
  private readonly stages: ReadonlyArray<PipelineStage>;

  constructor(stages: ReadonlyArray<PipelineStage>) {
    if (stages.length === 0) {
      throw new Error("Pipeline requires at least one stage");
    }
    this.stages = [...stages];
  }

  async run(
    input: string,
    emitter: StreamEmitter,
    usageAccumulator?: TokenUsage,
  ): Promise<PipelineResult> {
    let currentInput = input;
    const totalUsage: TokenUsage = {
      inputTokens: 0,
      outputTokens: 0,
    };

    for (let i = 0; i < this.stages.length; i++) {
      throwIfAborted(emitter.signal);

      const stage = this.stages[i];
      if (!stage) {
        continue;
      }

      const result = await stage.agent.run(currentInput, emitter);
      currentInput = result.output;
      addUsage(totalUsage, result.usage);
      if (usageAccumulator) {
        addUsage(usageAccumulator, result.usage);
      }

      const nextStage = this.stages[i + 1];
      if (nextStage) {
        throwIfAborted(emitter.signal);
        emitter.emit({
          type: "handoff",
          from: stage.name,
          to: nextStage.name,
          reason: "passing to next stage",
        });
      }
    }

    return { output: currentInput, totalUsage };
  }
}
