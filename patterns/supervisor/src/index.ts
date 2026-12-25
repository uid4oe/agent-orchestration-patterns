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
} from "@agent-patterns/core";
import { SupervisorAgent } from "./supervisor-agent.js";
import type { WorkerName } from "./supervisor-agent.js";
import { SearchWorker } from "./workers/search.js";
import { AnalysisWorker } from "./workers/analysis.js";
import { SummaryWorker } from "./workers/summary.js";

export const name = "supervisor";
export const description = "Supervised research with quality review and retry";

const MAX_ITERATIONS = 3;

interface WorkerFinding {
  worker: WorkerName;
  output: string;
}

function formatFindings(findings: ReadonlyArray<WorkerFinding>): string {
  return findings
    .map((entry) => `### ${entry.worker}\n${entry.output}`)
    .join("\n\n");
}

export function createRunner(config: ProviderConfig): PatternRunner {
  const provider = createProvider(config.providerName, config.modelName);

  const supervisor = new SupervisorAgent({
    name: "supervisor",
    role: "supervisor",
    provider,
  });

  const workers: Record<WorkerName, BaseAgent> = {
    search: new SearchWorker({
      name: "search",
      role: "information gatherer",
      provider,
    }),
    analysis: new AnalysisWorker({
      name: "analysis",
      role: "analyst",
      provider,
    }),
    summary: new SummaryWorker({
      name: "summary",
      role: "summarizer",
      provider,
    }),
  };

  return {
    async run(input: string, emitter: StreamEmitter) {
      return runPatternLifecycle(emitter, async (totalUsage) => {
        throwIfAborted(emitter.signal);
        const { plan, usage: planUsage } = await supervisor.plan(input, emitter);
        addUsage(totalUsage, planUsage);

        const findings: WorkerFinding[] = [];
        for (const subtask of plan.subtasks) {
          throwIfAborted(emitter.signal);
          const worker = workers[subtask.worker];
          const priorContext = formatFindings(findings);
          let instruction = subtask.instruction;

          if (priorContext.length > 0) {
            instruction = `${instruction}\n\nContext from previous research:\n${priorContext}`;
          }

          let workerOutput = "";
          let iteration = 0;

          while (iteration < MAX_ITERATIONS) {
            throwIfAborted(emitter.signal);
            iteration++;

            const reason =
              iteration === 1
                ? `Dispatching ${subtask.worker} task`
                : `Retry ${iteration}/${MAX_ITERATIONS} for ${subtask.worker}`;

            emitter.emit({
              type: "handoff",
              from: "supervisor",
              to: subtask.worker,
              reason,
              meta: { attempt: iteration },
            });

            const workerResult = await worker.run(instruction, emitter, {
              attempt: iteration,
            });
            addUsage(totalUsage, workerResult.usage);
            workerOutput = workerResult.output;

            throwIfAborted(emitter.signal);
            emitter.emit({
              type: "handoff",
              from: subtask.worker,
              to: "supervisor",
              reason: `Reviewing ${subtask.worker} output`,
              meta: { attempt: iteration },
            });

            const { result: review, usage: reviewUsage } =
              await supervisor.review(
                subtask.worker,
                subtask.instruction,
                workerOutput,
                emitter,
              );
            addUsage(totalUsage, reviewUsage);

            if (review.adequate || iteration >= MAX_ITERATIONS) {
              break;
            }

            instruction = `${subtask.instruction}\n\nPrevious attempt feedback: ${review.feedback}\n\nPlease improve your response based on this feedback.`;
            if (priorContext.length > 0) {
              instruction += `\n\nContext from previous research:\n${priorContext}`;
            }
          }

          findings.push({ worker: subtask.worker, output: workerOutput });
        }

        throwIfAborted(emitter.signal);
        return findings[findings.length - 1]?.output ?? "";
      });
    },
  };
}
