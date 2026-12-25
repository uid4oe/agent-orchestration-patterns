// JSON
export { isRecord, extractJsonObject } from "./json/extract-json.js";

// LLM
export type {
  ChatMessage,
  LLMCallOptions,
  LLMResponse,
  LLMConfig,
  LanguageModel,
} from "./llm/types.js";
export {
  LLMProvider,
  createProvider,
  resolveProviderFromEnv,
  getDefaultModelForProvider,
} from "./llm/provider.js";
export type { ProviderName, ProviderConfig } from "./llm/provider.js";

// Stream
export {
  addUsage,
  throwIfAborted,
  OutputParseError,
  markErrorEmitted,
  isErrorEmitted,
} from "./stream/types.js";
export type {
  TokenUsage,
  StreamEventMeta,
  StreamEvent,
  StreamEmitter,
} from "./stream/types.js";
export { runPatternLifecycle } from "./stream/lifecycle.js";
export type {
  PatternLifecycleOptions,
  PatternLifecycleResult,
} from "./stream/lifecycle.js";

// Agent
export type { AgentConfig, AgentResult } from "./agent/types.js";
export { BaseAgent } from "./agent/base-agent.js";
export { SimpleAgent } from "./agent/simple-agent.js";

// Eval
export { createTrace, logGeneration, score, flushLangfuse } from "./eval/langfuse.js";
export type {
  LangfuseObservationLevel,
  LangfuseTrace,
  LogGenerationParams,
  ScoreParams,
} from "./eval/langfuse.js";
export { scoreLLMAsJudge } from "./eval/scorer.js";
export type { ScorerParams, ScorerResult } from "./eval/scorer.js";
export {
  DatasetValidationError,
  loadDataset,
  runEval,
} from "./eval/datasets.js";
export type {
  DatasetItem,
  Dataset,
  EvalResultItem,
  EvalResult,
  PatternRunner,
  RunEvalParams,
} from "./eval/datasets.js";
