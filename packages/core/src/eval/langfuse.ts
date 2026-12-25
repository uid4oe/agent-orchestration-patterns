import type { TokenUsage } from "../stream/types.js";

export type LangfuseObservationLevel = "DEBUG" | "DEFAULT" | "WARNING" | "ERROR";

interface LangfuseGenerationBody {
  name: string;
  model: string;
  input: ReadonlyArray<unknown>;
  output: string;
  usage: {
    input: number;
    output: number;
  };
  startTime: Date;
  endTime: Date;
  level?: LangfuseObservationLevel;
  statusMessage?: string;
}

interface LangfuseScoreBody {
  name: string;
  value: number;
  comment?: string;
}

export interface LangfuseTrace {
  readonly id: string;
  generation(body: LangfuseGenerationBody): void;
  score(body: LangfuseScoreBody): void;
}

interface LangfuseClient {
  trace(body: { name: string }): LangfuseTrace;
  flushAsync(): Promise<void>;
}

let initPromise: Promise<LangfuseClient | null> | null = null;

async function initializeClient(
  secretKey: string,
  publicKey: string,
): Promise<LangfuseClient> {
  const { Langfuse } = await import("langfuse");
  const baseUrl = process.env["LANGFUSE_BASEURL"]?.trim() || undefined;
  const instance = new Langfuse({
    secretKey,
    publicKey,
    baseUrl,
  });

  return {
    trace(body: { name: string }): LangfuseTrace {
      const t = instance.trace(body);
      return {
        id: t.id,
        generation(genBody: LangfuseGenerationBody): void {
          t.generation(genBody);
        },
        score(scoreBody: LangfuseScoreBody): void {
          t.score(scoreBody);
        },
      };
    },
    flushAsync(): Promise<void> {
      return instance.flushAsync();
    },
  };
}

async function getClient(): Promise<LangfuseClient | null> {
  if (initPromise !== null) {
    return initPromise;
  }

  const secretKey = process.env["LANGFUSE_SECRET_KEY"]?.trim();
  if (!secretKey) {
    return null;
  }

  const publicKey = process.env["LANGFUSE_PUBLIC_KEY"]?.trim();
  if (!publicKey) {
    return null;
  }

  const pending = initializeClient(secretKey, publicKey).catch((err: unknown) => {
    // Allow retries after transient import or constructor failures.
    if (initPromise === pending) {
      initPromise = null;
    }
    throw err;
  });
  initPromise = pending;

  return pending;
}

export async function createTrace(name: string): Promise<LangfuseTrace | null> {
  const lf = await getClient();
  if (!lf) return null;
  return lf.trace({ name });
}

export async function flushLangfuse(): Promise<void> {
  if (initPromise === null) {
    return;
  }
  const lf = await initPromise;
  if (lf) {
    await lf.flushAsync();
  }
}

export interface LogGenerationParams {
  trace: LangfuseTrace | null;
  name: string;
  model: string;
  input: ReadonlyArray<unknown>;
  output: string;
  usage: TokenUsage;
  latencyMs: number;
  level?: LangfuseObservationLevel;
  statusMessage?: string;
}

export function logGeneration(params: LogGenerationParams): void {
  if (!params.trace) return;
  const endTimeMs = Date.now();
  const safeLatencyMs = Number.isFinite(params.latencyMs)
    ? Math.max(0, params.latencyMs)
    : 0;
  const body: LangfuseGenerationBody = {
    name: params.name,
    model: params.model,
    input: params.input,
    output: params.output,
    usage: {
      input: params.usage.inputTokens,
      output: params.usage.outputTokens,
    },
    startTime: new Date(endTimeMs - safeLatencyMs),
    endTime: new Date(endTimeMs),
  };
  if (params.level !== undefined) {
    body.level = params.level;
  }
  if (params.statusMessage !== undefined) {
    body.statusMessage = params.statusMessage;
  }
  params.trace.generation(body);
}

export interface ScoreParams {
  trace: LangfuseTrace | null;
  name: string;
  value: number;
  comment?: string;
}

export function score(params: ScoreParams): void {
  if (!params.trace) return;
  params.trace.score({
    name: params.name,
    value: params.value,
    comment: params.comment,
  });
}
