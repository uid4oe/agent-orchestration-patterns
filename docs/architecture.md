# Architecture

## System Overview

```mermaid
graph TB
    subgraph Frontend ["Frontend (React 19 + Vite 7 :3000)"]
        UI["Explore / Compare Views<br/>LearnView + Chat + TraceInspector"]
        Hook["useStream Hook + Replay Controller"]
        Transport["Stream Transport<br/>(Live SSE or Static Demo Traces)"]
        UI --> Hook
        Hook --> Transport
    end

    subgraph Server ["Express 5 Server :3001"]
        Middleware["Request Logger + CORS + Rate Limiter"]
        Routes["/api/patterns/:name/run"]
        SSE["SSEStreamEmitter<br/>(Heartbeat + AbortSignal)"]
        EvalRoute["/api/evals/:name/run"]
        Middleware --> Routes
        Middleware --> EvalRoute
        Routes --> SSE
    end

    subgraph Patterns ["7 Pattern Runners"]
        R[Router]
        P[Pipeline]
        S[Supervisor]
        D[Debate]
        SW[Swarm]
        MR[Map-Reduce]
        RF[Reflection]
    end

    subgraph Core ["@agent-patterns/core"]
        BA["BaseAgent / SimpleAgent"]
        LLM["LLMProvider (AI SDK v6)"]
        JSON["extractJsonObject + Guards"]
        ST["StreamEmitter + StreamEvent"]
        EV["Eval Runner + LLM Judge + Langfuse"]
        BA --> LLM
        BA --> ST
    end

    Transport -->|"Live Mode: POST + SSE"| Middleware
    SSE --> R & P & S & D & SW & MR & RF
    R & P & S & D & SW & MR & RF --> BA
    S & MR & RF & EV & Routes --> JSON
    LLM -->|"Vercel AI SDK"| Provider["Anthropic / OpenAI / Google"]
    EvalRoute --> EV
    EvalRoute --> JSON
```

## Streaming Flow

Every pattern run follows the same SSE streaming protocol. The server wraps the Express response in an `SSEStreamEmitter`, which emits JSON events, sends 15-second `:heartbeat` comments to keep proxies alive, and propagates an `AbortSignal` when a client disconnects so in-flight LLM calls stop promptly.

```mermaid
sequenceDiagram
    participant Client as React Frontend
    participant Server as Express 5 Server
    participant Pattern as Pattern Runner
    participant Agent as BaseAgent
    participant LLM as LLMProvider

    Client->>Server: POST /api/patterns/:name/run {input}
    Server->>Server: Validate input + set SSE headers
    Server->>Pattern: runner.run(input, emitter)

    Pattern->>Agent: agent.run(input, emitter)
    Agent-->>Client: SSE: agent_start {agent, role, meta?}
    Agent->>LLM: chatStream(messages, {abortSignal})
    loop Each chunk
        LLM-->>Agent: text chunk
        Agent-->>Client: SSE: chunk {agent, content}
    end
    LLM-->>Agent: per-call TokenUsage
    Agent-->>Client: SSE: agent_end {agent, durationMs, usage, meta?}

    Pattern-->>Client: SSE: handoff {from, to, reason, meta?}

    Note over Pattern,Agent: Next agent runs (sequential, loop, or parallel)...

    Pattern-->>Client: SSE: done {totalUsage}
    Server->>Server: Close emitter + res.end()
```

### Event Types

| Event | Fields | Purpose |
|-------|--------|---------|
| `agent_start` | `agent`, `role`, `meta?` | An agent begins executing |
| `chunk` | `agent`, `content` | Incremental streamed text from an agent |
| `handoff` | `from`, `to`, `reason`, `meta?` | Control transfers between agents (`meta` carries `round`, `iteration`, `attempt`, or `parallelGroup`) |
| `agent_end` | `agent`, `durationMs`, `usage`, `meta?` | Agent finished with duration and per-call token usage |
| `error` | `agent`, `message` | Single deduplicated error event on failure |
| `done` | `totalUsage` | Terminal event carrying accumulated token usage |

Events are JSON-encoded on SSE `data:` lines:

```text
data: {"type":"agent_start","agent":"router","role":"classifier"}

data: {"type":"chunk","agent":"router","content":"BILLING"}

data: {"type":"agent_end","agent":"router","durationMs":342,"usage":{"inputTokens":85,"outputTokens":1}}

data: {"type":"handoff","from":"router","to":"billing","reason":"billing intent detected"}

data: {"type":"done","totalUsage":{"inputTokens":230,"outputTokens":145}}
```

## Pattern Interface

Every pattern package exports the same module shape. The server loads all 7 packages at startup and exposes them via `GET /api/patterns` and `POST /api/patterns/:name/run`.

```mermaid
classDiagram
    class PatternRunner {
        +run(input: string, emitter: StreamEmitter) Promise~output: string, totalUsage: TokenUsage~
    }

    class StreamEmitter {
        +signal?: AbortSignal
        +emit(event: StreamEvent) void
    }

    class BaseAgent {
        +run(input: string, emitter: StreamEmitter, meta?: StreamEventMeta) Promise~AgentResult~
        #execute(input: string, emitter: StreamEmitter) Promise~AgentResult~
        #chatStream(messages, emitter) Promise~output: string, usage: TokenUsage~
    }

    class SimpleAgent {
        #getSystemPrompt() string
        #formatInput(input: string) string
    }

    PatternRunner --> StreamEmitter : emits events to
    PatternRunner --> BaseAgent : orchestrates
    SimpleAgent --|> BaseAgent : extends
    BaseAgent --> StreamEmitter : emits events to
```

- Single-prompt agents extend `SimpleAgent`, providing only `getSystemPrompt()` (and optional `formatInput()`).
- Custom orchestrators or structured-JSON agents (such as `SupervisorAgent` and `SplitterAgent`) extend `BaseAgent` and share `extractJsonObject()` from `@agent-patterns/core`.
- Error emission uses WeakSet deduplication (`markErrorEmitted` / `isErrorEmitted`) so each failure emits a single `error` event while preserving partial `totalUsage`.

## Workspace Dependencies

```mermaid
graph TD
    Core["@agent-patterns/core"]
    Server["@agent-patterns/server"]
    Frontend["@agent-patterns/frontend"]
    Router["@agent-patterns/router"]
    Pipeline["@agent-patterns/pipeline"]
    Supervisor["@agent-patterns/supervisor"]
    Debate["@agent-patterns/debate"]
    Swarm["@agent-patterns/swarm"]
    MapReduce["@agent-patterns/map-reduce"]
    Reflection["@agent-patterns/reflection"]

    Server --> Core
    Server --> Router & Pipeline & Supervisor & Debate & Swarm & MapReduce & Reflection
    Router & Pipeline & Supervisor & Debate & Swarm & MapReduce & Reflection --> Core
    Frontend -.->|"type-only imports"| Core
```

Strict boundaries:
- `packages/core` imports nothing from other workspaces.
- `patterns/*` import only `@agent-patterns/core`.
- `server` imports `@agent-patterns/core` and all 7 pattern packages.
- `frontend` uses only `import type` from `@agent-patterns/core` with zero runtime backend coupling.

Workspace packages publish dual ESM exports (`source` for dev/Vitest/Vite and compiled `dist/index.js` + `dist/index.d.ts` for production Node.js and Docker).

## LLM Provider Layer

`LLMProvider` wraps Vercel AI SDK v6 behind a concurrency-safe internal API supporting three providers via `createProvider()` and `resolveProviderFromEnv()`:

| Provider | Package | Default Model |
|----------|---------|---------------|
| `anthropic` | `@ai-sdk/anthropic` | `claude-sonnet-4-20250514` |
| `openai` | `@ai-sdk/openai` | `gpt-4o-mini` |
| `google` | `@ai-sdk/google` | `gemini-2.0-flash` |

- `chat(messages, { abortSignal })`: single-shot call used by structured planning, splitting, reviewing, and eval judging.
- `chatStream(messages, { abortSignal })`: async generator yielding text chunks and returning per-call `TokenUsage` as its completion value so concurrent streams (including parallel Map-Reduce mappers) never share mutable usage state.

## Server Security & Resilience

- **SSE lifecycle:** `SSEStreamEmitter` sends `X-Accel-Buffering: no` and `.unref()`s its 15-second heartbeat timer. It enforces a 5-minute maximum stream duration and a 1 MiB write-backpressure limit, sets `closed = true` on `done` to block post-end writes, aborts `signal` on premature client disconnect, and guarantees cleanup via `emitter.end()`.
- **Input & JSON validation:** Prompt payloads are bounded (`16,000` chars, `64kb` JSON body limit) and malformed JSON returns structured JSON `400`/`413` responses.
- **Proxy-aware rate limiting:** `TRUST_PROXY` configures Express `trust proxy` and defaults to `false` to prevent `X-Forwarded-For` spoofing; set `TRUST_PROXY=uniquelocal` (configured in `docker-compose.yml`) or `1` behind Nginx or another reverse proxy. Rate limiters emit `X-RateLimit-*` and `Retry-After` headers with bounded memory.
- **Eval dataset confinement & abort safety:** `POST /api/evals/:name/run` deduplicates and validates `criteria` (1–10 non-empty strings, rejecting prototype keys), resolves optional `datasetPath` canonically via `realpathSync.native` strictly inside `patterns/**/*.json` (returning HTTP `400` on invalid dataset schemas), and propagates client-disconnect `AbortSignal` to stop abandoned eval runs.
- **Observability & shutdown:** `requestLogger` logs completed and aborted HTTP/SSE requests across all routes; `SIGTERM`/`SIGINT` triggers graceful server shutdown and flushes Langfuse traces.

## Eval System

Each pattern includes an `eval/dataset.json` (`{ "name": string, "items": [...] }`) evaluated by `runEval()` and `scoreLLMAsJudge()`:

```mermaid
graph LR
    Dataset["dataset.json<br/>(inputs + expectedOutput)"] --> Runner["runEval()"]
    Runner --> Pattern["Pattern.run()"]
    Pattern --> Output["Final pattern output<br/>+ usage + latency"]
    Output --> Scorer["scoreLLMAsJudge()"]
    Scorer --> LLM["Eval LLM"]
    LLM --> Scores["Score 0.0–1.0 + reasoning"]
    Scores -.-> Langfuse["Langfuse (optional, isolated)"]
```

- `runEval()` scores each pattern's returned final `output` (not concatenated intermediate scratchpad chunks), passes `expectedOutput` when present, captures per-item `usage` and `latencyMs`, and isolates per-item errors so one failure does not abort the batch.
- `scoreLLMAsJudge()` parses fenced or prose-wrapped JSON via `extractJsonObject()` and clamps finite numeric scores strictly to `0.0–1.0`.
- Langfuse logging (`LANGFUSE_SECRET_KEY`, `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_BASEURL`) is optional and isolated so telemetry failures never discard completed eval results.

## Frontend Architecture

The React 19 frontend uses a transport seam (`stream-transport.ts`) supporting both live Express SSE streaming and static Demo mode (`--mode demo` or `VITE_DEMO_MODE=true`). Demo mode uses direct scenario buttons and a compact bottom Pattern Dock without a free-text prompt composer. Live mode renders the full prompt composer.

| Module | Role |
|--------|------|
| `App.tsx` | Responsive `h-dvh` shell with Explore/Compare views, mobile Learn/Playground/Compare switcher, URL deep-link sync, global keyboard shortcuts, and lazy-loaded Compare & Inspector panels |
| `PatternSelector` | Responsive pattern tabs (live `/api/patterns` fetch with Retry, or zero-fetch catalog in Demo mode) |
| `LearnView` + `ArchitectureDiagram` | Pattern guide, zero-dependency declarative SVG architecture diagrams with active-agent highlighting and responsive mobile zoom, Compare-with deep links, and Suggested Prompts |
| `ComparePatternsView` + `TraceComparisonLab` | Side-by-side Pattern Trace Comparison (synchronized dual waterfalls, LLM calls, token distribution, parallelism speedup, insights), goal-based Decision Helper, and 7-pattern Comparison Matrix |
| `Chat` + `MessageBubble` + `MarkdownRenderer` | Sticky auto-scroll message stream, lazy-loaded GFM Markdown renderer, wrapping handoff pills, always-visible duration and input/output token badges, copy action |
| `TraceInspector` + `AgentFlowSummary` | Lazy-loaded collapsible trace panel with Replay controls (Play/Pause, `0.5x`–`4x` speed, Skip, Replay, Step Back/Forward, Step Scrubber), JSON/Markdown export, shareable deep links, and 3 tabs: **Flow** (parallel-aware), **Waterfall** (clickable span detail drawer with payload/handoff inspection), and **Events** (SSE protocol log) |
| `utils/trace-analytics.ts`, `trace-export.ts`, `url-state.ts` | Deterministic trace telemetry engine, side-by-side comparison metrics, JSON/Markdown trace exporters, and allowlist-validated URL query serializer |
| `useStream` | Pure SSE reducer, step-indexed trace builder, per-pattern session cache, and unified playback/replay controller |
| `data/demo-traces/` | Lazy-loaded, code-split realistic recorded traces for all 7 patterns (3 scenarios each) |
