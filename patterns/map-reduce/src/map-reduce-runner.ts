import {
  addUsage,
  createProvider,
  OutputParseError,
  runPatternLifecycle,
  throwIfAborted,
} from "@agent-patterns/core";
import type {
  AgentResult,
  ProviderConfig,
  StreamEmitter,
  StreamEvent,
  TokenUsage,
} from "@agent-patterns/core";
import { SplitterAgent } from "./agents/splitter.js";
import { MapperAgent } from "./agents/mapper.js";
import { ReducerAgent } from "./agents/reducer.js";

export interface MapReduceResult {
  output: string;
  totalUsage: TokenUsage;
}

const MAPPER_PARALLEL_GROUP = "mappers";

export function createMapReduceRunner(
  config: ProviderConfig,
): { run: (input: string, emitter: StreamEmitter) => Promise<MapReduceResult> } {
  const provider = createProvider(config.providerName, config.modelName);

  const splitter = new SplitterAgent({
    name: "splitter",
    role: "splitter",
    provider,
  });

  const reducer = new ReducerAgent({
    name: "reducer",
    role: "reducer",
    provider,
  });

  return {
    async run(input: string, emitter: StreamEmitter): Promise<MapReduceResult> {
      return runPatternLifecycle(emitter, async (totalUsage) => {
        let mapPhaseErrorEmitted = false;

        throwIfAborted(emitter.signal);

        // Phase 1: Split — break input into subtasks
        const splitResult = await splitter.split(input, emitter);
        addUsage(totalUsage, splitResult.usage);

        throwIfAborted(emitter.signal);

        // Phase 2: Fan-out — emit handoff events from splitter to each mapper
        const subtasks = splitResult.subtasks;
        for (let i = 0; i < subtasks.length; i++) {
          throwIfAborted(emitter.signal);
          emitter.emit({
            type: "handoff",
            from: "splitter",
            to: `mapper-${i + 1}`,
            reason: `subtask ${i + 1} of ${subtasks.length}`,
            meta: { parallelGroup: MAPPER_PARALLEL_GROUP },
          });
        }

        throwIfAborted(emitter.signal);

        // Phase 3: Map — run all mappers concurrently with linked abort safety
        const mapperAbort = new AbortController();
        const parentSignal = emitter.signal;
        const onParentAbort = (): void => {
          mapperAbort.abort(parentSignal?.reason);
        };

        let firstFailure: unknown = undefined;
        let hasFailure = false;
        const emittedMapperEnds = new Set<string>();

        const mapperEmitter: StreamEmitter = {
          signal: mapperAbort.signal,
          emit: (event: StreamEvent): void => {
            if (mapperAbort.signal.aborted || mapPhaseErrorEmitted) {
              return;
            }
            if (event.type === "error") {
              mapPhaseErrorEmitted = true;
            }
            if (event.type === "agent_start" || event.type === "agent_end") {
              emitter.emit({
                ...event,
                meta: { ...event.meta, parallelGroup: MAPPER_PARALLEL_GROUP },
              });
              if (event.type === "agent_end") {
                emittedMapperEnds.add(event.agent);
              }
              return;
            }
            emitter.emit(event);
          },
        };

        let mapperResults: AgentResult[];
        try {
          if (parentSignal) {
            if (parentSignal.aborted) {
              mapperAbort.abort(parentSignal.reason);
            } else {
              parentSignal.addEventListener("abort", onParentAbort, { once: true });
            }
          }

          const mapperPromises = subtasks.map((subtask, i) => {
            const mapper = new MapperAgent({
              name: `mapper-${i + 1}`,
              role: "mapper",
              provider,
            });
            return mapper.run(subtask, mapperEmitter).catch((err: unknown) => {
              if (!hasFailure) {
                hasFailure = true;
                firstFailure = err;
              }
              if (!mapperAbort.signal.aborted) {
                mapperAbort.abort(err);
              }
              throw err;
            });
          });

          const settled = await Promise.allSettled(mapperPromises);
          mapperResults = [];
          for (let i = 0; i < settled.length; i++) {
            const outcome = settled[i];
            if (!outcome) {
              continue;
            }
            if (outcome.status === "fulfilled") {
              if (emittedMapperEnds.has(`mapper-${i + 1}`)) {
                addUsage(totalUsage, outcome.value.usage);
              }
              mapperResults.push(outcome.value);
            } else if (!hasFailure) {
              hasFailure = true;
              firstFailure = outcome.reason;
            }
          }
        } finally {
          parentSignal?.removeEventListener("abort", onParentAbort);
        }

        if (hasFailure) {
          if (mapPhaseErrorEmitted) {
            if (firstFailure instanceof OutputParseError) {
              addUsage(totalUsage, firstFailure.usage);
            }
            return "";
          }
          throw firstFailure;
        }

        throwIfAborted(emitter.signal);

        // Phase 4: Fan-in — handoff from mappers to reducer
        emitter.emit({
          type: "handoff",
          from: "mappers",
          to: "reducer",
          reason: `${mapperResults.length} ${mapperResults.length === 1 ? "analysis" : "analyses"} complete`,
          meta: { parallelGroup: MAPPER_PARALLEL_GROUP },
        });

        // Phase 5: Reduce — synthesize all mapper outputs
        const reducerInput = mapperResults
          .map((result, i) => `## Analysis ${i + 1}\n${result.output}`)
          .join("\n\n");

        const reducerResult = await reducer.run(
          `Synthesize these independent analyses into a single coherent response:\n\n${reducerInput}`,
          emitter,
        );
        addUsage(totalUsage, reducerResult.usage);
        return reducerResult.output;
      });
    },
  };
}
