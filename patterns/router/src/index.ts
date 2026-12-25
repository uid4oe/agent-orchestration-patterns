import {
  addUsage,
  createProvider,
  runPatternLifecycle,
  throwIfAborted,
} from "@agent-patterns/core";
import type {
  BaseAgent,
  PatternRunner,
  ProviderConfig,
  StreamEmitter,
  TokenUsage,
} from "@agent-patterns/core";
import { RouterAgent, parseIntent } from "./router-agent.js";
import type { IntentCategory } from "./router-agent.js";
import { BillingSpecialist } from "./specialists/billing.js";
import { TechnicalSpecialist } from "./specialists/technical.js";
import { GeneralSpecialist } from "./specialists/general.js";

export const name = "router";
export const description = "Intent-based routing to specialist agents";

export function createRunner(config: ProviderConfig): PatternRunner {
  const provider = createProvider(config.providerName, config.modelName);

  const router = new RouterAgent({
    name: "router",
    role: "classifier",
    provider,
  });

  const specialists: Record<IntentCategory, { agent: BaseAgent; label: string }> = {
    BILLING: {
      agent: new BillingSpecialist({
        name: "billing",
        role: "specialist",
        provider,
      }),
      label: "billing",
    },
    TECHNICAL: {
      agent: new TechnicalSpecialist({
        name: "technical",
        role: "specialist",
        provider,
      }),
      label: "technical",
    },
    GENERAL: {
      agent: new GeneralSpecialist({
        name: "general",
        role: "specialist",
        provider,
      }),
      label: "general",
    },
  };

  return {
    async run(
      input: string,
      emitter: StreamEmitter,
    ): Promise<{ output: string; totalUsage: TokenUsage }> {
      return runPatternLifecycle(emitter, async (totalUsage) => {
        const routerResult = await router.run(input, emitter);
        addUsage(totalUsage, routerResult.usage);

        throwIfAborted(emitter.signal);

        const intent = parseIntent(routerResult.output);
        const specialist = specialists[intent];

        emitter.emit({
          type: "handoff",
          from: "router",
          to: specialist.label,
          reason: `${intent.toLowerCase()} intent detected`,
        });

        const specialistResult = await specialist.agent.run(input, emitter);
        addUsage(totalUsage, specialistResult.usage);
        return specialistResult.output;
      });
    },
  };
}
