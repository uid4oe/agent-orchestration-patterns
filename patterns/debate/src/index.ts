import { createProvider, runPatternLifecycle } from "@agent-patterns/core";
import type {
  PatternRunner,
  ProviderConfig,
  StreamEmitter,
  TokenUsage,
} from "@agent-patterns/core";
import { BullDebater } from "./debaters/bull.js";
import { BearDebater } from "./debaters/bear.js";
import { Judge } from "./judge.js";
import { DebateArena } from "./debate-arena.js";

export const name = "debate";
export const description = "Adversarial debate with bull, bear, and judge";

export function createRunner(config: ProviderConfig): PatternRunner {
  const provider = createProvider(config.providerName, config.modelName);

  const bull = new BullDebater({
    name: "bull",
    role: "debater",
    provider,
  });

  const bear = new BearDebater({
    name: "bear",
    role: "debater",
    provider,
  });

  const judge = new Judge({
    name: "judge",
    role: "judge",
    provider,
  });

  const arena = new DebateArena(bull, bear, judge);

  return {
    async run(
      input: string,
      emitter: StreamEmitter,
    ): Promise<{ output: string; totalUsage: TokenUsage }> {
      return runPatternLifecycle(emitter, async (totalUsage) => {
        const result = await arena.run(input, emitter, totalUsage);
        return result.output;
      });
    },
  };
}
