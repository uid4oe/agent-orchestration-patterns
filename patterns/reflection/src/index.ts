import { createProvider, runPatternLifecycle } from "@agent-patterns/core";
import type {
  PatternRunner,
  ProviderConfig,
  StreamEmitter,
  TokenUsage,
} from "@agent-patterns/core";
import { Generator } from "./agents/generator.js";
import { Critic } from "./agents/critic.js";
import { ReflectionLoop } from "./reflection-loop.js";

export const name = "reflection";
export const description = "Iterative generate-critique-revise loop";

export function createRunner(config: ProviderConfig): PatternRunner {
  const provider = createProvider(config.providerName, config.modelName);

  const generator = new Generator({
    name: "generator",
    role: "content generator",
    provider,
  });

  const critic = new Critic({
    name: "critic",
    role: "content critic",
    provider,
  });

  const loop = new ReflectionLoop(generator, critic);

  return {
    async run(
      input: string,
      emitter: StreamEmitter,
    ): Promise<{ output: string; totalUsage: TokenUsage }> {
      return runPatternLifecycle(emitter, async (totalUsage) => {
        const result = await loop.run(input, emitter, totalUsage);
        return result.output;
      });
    },
  };
}
