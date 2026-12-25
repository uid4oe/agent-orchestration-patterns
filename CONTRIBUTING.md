# Contributing

Thank you for your interest in contributing to Agent Orchestration Patterns.
This guide explains the repository layout, code standards, streaming contract, and development workflow.

## Workspace Structure & Boundaries

This repository uses npm workspaces with strict dependency boundaries.

| Workspace | Responsibility | Allowed Workspace Imports |
|---|---|---|
| `packages/core/` | Shared LLM provider, `BaseAgent`, `SimpleAgent`, stream types, and eval helpers | None |
| `patterns/*/` | Self-contained multi-agent orchestration patterns | `@agent-patterns/core` only |
| `server/` | Express API, SSE streaming bridge, and eval routes | `@agent-patterns/core` and `@agent-patterns/*` |
| `frontend/` | React UI, trace visualizations, and educational views | Type-only imports (`import type { ... }`) from `@agent-patterns/core` |

Never add runtime imports from other workspaces into `frontend/`.
Never import one pattern directly from another pattern package.

## Code Standards

- **TypeScript:** Enable `strict` mode everywhere. Never use `any` or `enum`; use union types instead. Avoid `as` casts, except narrow boundary cases such as `as const`, null-prototype records (`Object.create(null) as Record<string, T>`), DOM CSS custom properties (`CSSProperties`), or test mocks.
- **Exports:** Use named exports only. Avoid default exports across all workspaces.
- **ESM:** Every workspace sets `"type": "module"`. Use `.js` import extensions in Node workspaces (`packages/core`, `patterns/*`, `server`). Use bundler-resolved `.ts`/`.tsx` imports in `frontend/`.
- **Naming:** Use PascalCase for React component filenames, camelCase for hook filenames, and kebab-case for other module filenames. Use PascalCase for classes and interfaces, and camelCase for functions and variables.
- **Agents:** Prefer `SimpleAgent` from `@agent-patterns/core` for single-prompt agents. Extend `BaseAgent` only when custom orchestration logic is required.
- **Error Handling:** Agents emit an `error` stream event and mark it with `markErrorEmitted(err)` before rethrowing. Pattern runners catch errors so runs never reject unhandled. Format unknown errors with `err instanceof Error ? err.message : String(err)`.
- **Security:** Read API keys from environment variables only. Validate all user inputs and never use `eval()`.

## Streaming Protocol

All pattern runs stream progress through a `StreamEmitter` emitting `StreamEvent` objects over Server-Sent Events (SSE).

```typescript
export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
}

export interface StreamEventMeta {
  round?: number;
  iteration?: number;
  attempt?: number;
  parallelGroup?: string;
}

export type StreamEvent =
  | { type: "agent_start"; agent: string; role: string; meta?: StreamEventMeta }
  | { type: "chunk"; agent: string; content: string }
  | { type: "handoff"; from: string; to: string; reason: string; meta?: StreamEventMeta }
  | { type: "agent_end"; agent: string; durationMs: number; usage: TokenUsage; meta?: StreamEventMeta }
  | { type: "error"; agent: string; message: string }
  | { type: "done"; totalUsage: TokenUsage };

export interface StreamEmitter {
  readonly signal?: AbortSignal;
  emit(event: StreamEvent): void;
}
```

Follow these ordering rules in every pattern implementation:

- Wrap every completed agent execution in matching `agent_start` and `agent_end` events.
- Emit `chunk` events as tokens stream from the LLM provider.
- Emit `handoff` events between agent executions, never while an agent is mid-stream.
- Include `durationMs` and `usage` on every `agent_end` event.
- On non-abort agent failure, emit one `error` event instead of `agent_end`, and still finish with one `done` event carrying accumulated `totalUsage`.
- When `emitter.signal` aborts, stop execution without emitting `agent_end`, `error`, or `done`.
- Emit `done` exactly once at the end of every non-aborted run with aggregated `totalUsage`.

## Adding a New Pattern

Each pattern package lives under `patterns/<name>/`. Its entry point exports `name`, `description`, and `createRunner` returning a `PatternRunner` from `@agent-patterns/core`.

### Pattern Entry Point Contract

Export `name`, `description`, and `createRunner` from `patterns/<name>/src/index.ts` so `server/src/index.ts` can load the package. Use `runPatternLifecycle` from `@agent-patterns/core` to enforce abort checks, deduplicated `error` emission, `OutputParseError` usage preservation, and the terminal `done` event:

```typescript
import {
  addUsage,
  createProvider,
  runPatternLifecycle,
  throwIfAborted,
} from "@agent-patterns/core";
import type {
  PatternRunner,
  ProviderConfig,
  StreamEmitter,
  TokenUsage,
} from "@agent-patterns/core";

export const name = "my-pattern";
export const description = "Short description of the orchestration strategy";

export function createRunner(config: ProviderConfig): PatternRunner {
  const provider = createProvider(config.providerName, config.modelName);

  return {
    async run(
      input: string,
      emitter: StreamEmitter,
    ): Promise<{ output: string; totalUsage: TokenUsage }> {
      return runPatternLifecycle(emitter, async (totalUsage) => {
        throwIfAborted(emitter.signal);
        // Run agents with `provider`, emit stream events, and accumulate usage with addUsage().
        return "";
      });
    },
  };
}
```

### Checklist for New Patterns

1. Create `patterns/<name>/package.json` with `exports` pointing to `source`, `types`, and `import` targets.
2. Create `patterns/<name>/tsconfig.json` extending `../../tsconfig.base.json` and referencing `../../packages/core`.
3. Add project references for `patterns/<name>` in root `tsconfig.json` and `server/tsconfig.json`, and add its path mapping to `tsconfig.test.json`.
4. Add `@agent-patterns/<name>` to `server/package.json`, `PATTERN_PACKAGES` in `server/src/index.ts`, `server/Dockerfile`, and `frontend/Dockerfile`.
5. Add unit tests using a mocked LLM provider under `patterns/<name>/src/__tests__/`.
6. Add an eval dataset at `patterns/<name>/src/eval/dataset.json`, register `<name>` in `patterns/supervisor/src/__tests__/datasets.test.ts`, and add a pattern `README.md`.
7. Add educational content in `frontend/src/data/pattern-content.ts`, architecture diagram metadata in `frontend/src/data/pattern-diagrams.ts`, an icon entry in `frontend/src/components/PatternIcon.tsx`, and recorded demo traces under `frontend/src/data/demo-traces/` registered in `frontend/src/data/demo-traces/index.ts`.
8. Never read environment variables inside a pattern package; use the injected `ProviderConfig`.

## Development Commands

Install dependencies from the repository root with Node 22+:

```bash
npm install
```

Common workspace scripts:

| Command | Purpose |
|---|---|
| `npm run dev` | Run server (`:3001`) and frontend (`:3000`) concurrently |
| `npm run dev:server` | Run the Express server with live TypeScript reload |
| `npm run dev:frontend` | Run the Vite frontend dev server |
| `npm run typecheck` | Typecheck source workspaces, test suites, and frontend |
| `npm run lint` | Run ESLint across all workspaces |
| `npm run test` | Run the full Vitest test suite once |
| `npm run test:watch` | Run Vitest in interactive watch mode |
| `npm run build` | Build compiled server/packages and production frontend bundle |
| `npm run build:server` | Compile TypeScript project references (`packages/core`, `patterns/*`, `server`) |
| `npm run build:frontend` | Build the production frontend bundle |
| `npm run build:demo` | Build the frontend in static demo mode (`--mode demo`) |

Run `npm run typecheck`, `npm run lint`, `npm run test`, `npm run build`, and `npm run build:demo` before opening a pull request.

## Commit Style

Use [Conventional Commits](https://www.conventionalcommits.org/) with a clear prefix and concise summary:

- `feat:` — new feature or pattern
- `fix:` — bug fix
- `refactor:` — code change without behavior change
- `test:` — new or updated tests
- `docs:` — documentation changes
- `ci:` — CI workflow or container build changes
- `chore:` — tooling, dependencies, or repository maintenance

Keep commits focused on one logical change so reviews and history stay easy to read.
