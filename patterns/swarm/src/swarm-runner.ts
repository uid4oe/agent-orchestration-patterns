import {
  addUsage,
  runPatternLifecycle,
  throwIfAborted,
} from "@agent-patterns/core";
import type {
  BaseAgent,
  StreamEmitter,
  StreamEvent,
  TokenUsage,
} from "@agent-patterns/core";

export type SwarmAgentName = "triage" | "sales" | "support" | "billing";

const MAX_HANDOFFS = 5;

const SWARM_AGENT_NAMES = new Set<string>(["triage", "sales", "support", "billing"]);
const HANDOFF_DIRECTIVE_START = /^\[HANDOFF:\w+\]/i;
const HANDOFF_PREFIX_HEADER = "[HANDOFF:";
const HANDOFF_PREFIX_WITH_NAME = /^\[HANDOFF:\w{1,16}$/i;

function isSwarmAgentName(value: string): value is SwarmAgentName {
  return SWARM_AGENT_NAMES.has(value);
}

function isPotentialHandoffPrefix(str: string): boolean {
  if (str.length === 0) {
    return false;
  }
  if (str.length <= HANDOFF_PREFIX_HEADER.length) {
    return HANDOFF_PREFIX_HEADER.startsWith(str.toUpperCase());
  }
  return HANDOFF_PREFIX_WITH_NAME.test(str);
}

function createHandoffFilterEmitter(
  emitter: StreamEmitter,
  agentName: SwarmAgentName,
): StreamEmitter {
  let pending = "";

  const filterContent = (incoming: string): string => {
    let buffer = pending + incoming;
    pending = "";
    let emitted = "";

    while (buffer.length > 0) {
      const openIdx = buffer.indexOf("[");
      if (openIdx === -1) {
        emitted += buffer;
        break;
      }

      if (openIdx > 0) {
        emitted += buffer.slice(0, openIdx);
        buffer = buffer.slice(openIdx);
      }

      const directiveMatch = HANDOFF_DIRECTIVE_START.exec(buffer);
      if (directiveMatch) {
        buffer = buffer.slice(directiveMatch[0].length);
        continue;
      }

      if (isPotentialHandoffPrefix(buffer)) {
        pending = buffer;
        break;
      }

      const nextOpen = buffer.indexOf("[", 1);
      if (nextOpen === -1) {
        emitted += buffer;
        break;
      }
      emitted += buffer.slice(0, nextOpen);
      buffer = buffer.slice(nextOpen);
    }

    return emitted;
  };

  const flushPending = (agent: string): void => {
    if (pending.length > 0 && !emitter.signal?.aborted) {
      const remaining = pending;
      pending = "";
      emitter.emit({ type: "chunk", agent, content: remaining });
    } else if (emitter.signal?.aborted) {
      pending = "";
    }
  };

  return {
    get signal(): AbortSignal | undefined {
      return emitter.signal;
    },
    emit(event: StreamEvent): void {
      if (event.type === "chunk" && event.agent === agentName) {
        const filtered = filterContent(event.content);
        if (filtered.length > 0) {
          emitter.emit({ type: "chunk", agent: event.agent, content: filtered });
        }
        return;
      }

      if (
        (event.type === "agent_end" || event.type === "error") &&
        event.agent === agentName
      ) {
        flushPending(event.agent);
        if (emitter.signal?.aborted) {
          return;
        }
      }

      emitter.emit(event);
    },
  };
}

export function parseHandoff(output: string): SwarmAgentName | null {
  const match = /\[HANDOFF:(triage|sales|support|billing)\]/i.exec(output);
  if (!match?.[1]) {
    return null;
  }
  const name = match[1].toLowerCase();
  return isSwarmAgentName(name) ? name : null;
}

export function stripHandoff(output: string): string {
  return output.replace(/\[HANDOFF:\w+\]/gi, "").trim();
}

export interface SwarmRunnerConfig {
  agents: Record<SwarmAgentName, BaseAgent>;
}

interface HandoffHistoryEntry {
  agent: SwarmAgentName;
  response: string;
}

function formatHandoffHistory(
  originalQuery: string,
  history: ReadonlyArray<HandoffHistoryEntry>,
): string {
  const priorResponses = history
    .map((entry) => `- ${entry.agent}: ${entry.response}`)
    .join("\n");
  return `Original customer query: ${originalQuery}\n\nPrevious agent responses:\n${priorResponses}\n\nPlease help this customer.`;
}

export class SwarmRunner {
  private readonly agents: Record<SwarmAgentName, BaseAgent>;

  constructor(config: SwarmRunnerConfig) {
    this.agents = config.agents;
  }

  async run(
    input: string,
    emitter: StreamEmitter,
  ): Promise<{ output: string; totalUsage: TokenUsage }> {
    let currentAgentName: SwarmAgentName = "triage";

    return runPatternLifecycle(
      emitter,
      async (totalUsage) => {
        let currentInput = input;
        const visitedTransitions = new Set<string>();
        const history: HandoffHistoryEntry[] = [];

        for (let iteration = 0; iteration < MAX_HANDOFFS; iteration++) {
          throwIfAborted(emitter.signal);

          const agent = this.agents[currentAgentName];
          const filteredEmitter = createHandoffFilterEmitter(emitter, currentAgentName);
          const result = await agent.run(currentInput, filteredEmitter);
          addUsage(totalUsage, result.usage);

          throwIfAborted(emitter.signal);

          const handoffTarget = parseHandoff(result.output);
          const strippedOutput = stripHandoff(result.output);

          if (
            handoffTarget === null ||
            handoffTarget === currentAgentName ||
            iteration === MAX_HANDOFFS - 1
          ) {
            return strippedOutput;
          }

          const transition = `${currentAgentName}->${handoffTarget}`;
          if (visitedTransitions.has(transition)) {
            return strippedOutput;
          }

          visitedTransitions.add(transition);
          emitter.emit({
            type: "handoff",
            from: currentAgentName,
            to: handoffTarget,
            reason: `${currentAgentName} handed off to ${handoffTarget}`,
            meta: { iteration: iteration + 1 },
          });

          history.push({ agent: currentAgentName, response: strippedOutput });
          currentInput = formatHandoffHistory(input, history);
          currentAgentName = handoffTarget;
        }

        return "";
      },
      { getErrorAgent: () => currentAgentName },
    );
  }
}
