# Agent Orchestration Patterns

Interactive educational platform demonstrating 7 multi-agent orchestration patterns with real-time SSE streaming, live trace visualization, latency waterfalls, replay controls, a pattern comparison matrix, and LLM-as-judge evals.

Run it locally with your own LLM API key for live execution, or explore the self-contained **interactive demo:** https://agent-orch.uid4oe.dev/

## Highlights

- **7 Orchestration Patterns:** Router, Pipeline, Supervisor, Debate, Swarm, Map-Reduce, and Reflection — each implemented as an isolated workspace package with unit tests and eval datasets.
- **Interactive Learn Panels:** Zero-dependency declarative SVG architecture diagrams (with live active-agent highlighting and responsive mobile zoom), step-by-step explanations, wire-level SSE event flows, tradeoffs, quick Compare links, and curated Try-It prompts.
- **Side-by-Side Trace Comparison & Decision Helper:** Compare any two patterns (including presets like `Pipeline vs Supervisor`, `Debate vs Reflection`, `Router vs Swarm`, and `Map-Reduce vs Pipeline`) on real recorded telemetry — LLM calls, input/output token distribution, synchronized dual latency waterfalls, parallelism speedup, and quality loops — plus goal-based filtering across all 7 architectures.
- **Trace Inspector, Replay Controls & Export:** Switch between **Flow** (parallel-aware topology graph), **Waterfall** (click any span bar for exact event payloads, handoff triggers, and latency share), and **Events** (live SSE protocol log), with Play/Pause, `0.5x`–`4x` speed, Skip, Replay, Step Scrubber, keyboard shortcuts (`Space`, `←`/`→`, `1`–`3`), shareable deep-link URLs, and one-click JSON/Markdown trace export.
- **Standalone Static Demo Mode:** Build a fast, code-split, zero-backend static site (`npm run build:demo`) bundling lazy-loaded recorded traces for all 7 patterns, ready for Firebase Hosting (`firebase.json`) or any static host.

## Patterns

| Pattern | Description | When to Use |
|---------|-------------|-------------|
| **[Router](patterns/router/)** | Classifies intent, routes to a specialist agent | Customer support, help desks, any input-dependent dispatch |
| **[Pipeline](patterns/pipeline/)** | Sequential chain: researcher → writer → editor | Content creation, data processing, multi-step transforms |
| **[Supervisor](patterns/supervisor/)** | Plans subtasks, dispatches workers, reviews quality with feedback retry | Research tasks, complex queries needing quality assurance |
| **[Debate](patterns/debate/)** | Adversarial bull/bear arguments judged by a neutral agent | Investment analysis, decision-making, exploring both sides |
| **[Swarm](patterns/swarm/)** | Dynamic peer-to-peer agent handoffs without central routing | Multi-department support, emergent workflows |
| **[Map-Reduce](patterns/map-reduce/)** | Parallel fan-out to concurrent mappers, then merged reduction | Multi-faceted analysis, comparative research, parallel processing |
| **[Reflection](patterns/reflection/)** | Generate-critique-revise loop with conditional early exit | Writing refinement, code review, iterative quality improvement |

## Quick Start

Requires **Node.js 22+** (`>=22.12.0`).

```bash
git clone https://github.com/uid4oe/agent-orchestration-patterns.git
cd agent-orchestration-patterns

cp .env.example .env
# Edit .env — set your LLM_PROVIDER, optional LLM_MODEL, and API key
# Free option: get a Gemini API key at https://aistudio.google.com/apikey
# then set LLM_PROVIDER=google (defaults to gemini-2.0-flash)

npm install
npm run dev
```

Open http://localhost:3000, select a pattern (or open **Compare Patterns**), and send a message.

### Static Demo Mode (No API Key Required)

Build and preview the self-contained interactive demo locally without running the backend server:

```bash
npm run build:demo
npm run preview --workspace=frontend
```

Open http://localhost:4173 to replay recorded traces with the scenario buttons and bottom Pattern Dock.

### Environment Variables

| Variable | Required | Default / Example |
|----------|----------|-------------------|
| `LLM_PROVIDER` | No | `openai` (`anthropic`, `openai`, or `google`) |
| `LLM_MODEL` | No | Provider default (`gpt-4o-mini`, `claude-sonnet-4-20250514`, or `gemini-2.0-flash`) |
| `ANTHROPIC_API_KEY` | If using Anthropic | `sk-ant-...` |
| `OPENAI_API_KEY` | If using OpenAI | `sk-...` |
| `GOOGLE_GENERATIVE_AI_API_KEY` | If using Google | `...` |
| `SERVER_PORT` | No | `3001` (also respects `PORT`) |
| `FRONTEND_URL` | No | `http://localhost:3000` (supports comma-separated CORS origins) |
| `TRUST_PROXY` | No | `false` (set `uniquelocal` or `1` behind Nginx/reverse proxy; Docker Compose defaults to `uniquelocal`) |
| `EVAL_MODEL` | No | Defaults to `LLM_MODEL` (or provider default) |
| `LANGFUSE_SECRET_KEY` | No | `sk-lf-...` |
| `LANGFUSE_PUBLIC_KEY` | No | `pk-lf-...` |
| `LANGFUSE_BASEURL` | No | Langfuse Cloud default (`http://localhost:3002` for host `npm run dev`; `http://langfuse:3000` for Docker `server`) |

## Docker

Pre-built multi-arch images are available on GitHub Packages for [server](https://github.com/uid4oe/agent-orchestration-patterns/pkgs/container/agent-orchestration-patterns-server) and [frontend](https://github.com/uid4oe/agent-orchestration-patterns/pkgs/container/agent-orchestration-patterns-frontend):

```bash
# Pull and run pre-built images (no build needed)
LLM_PROVIDER=google LLM_MODEL=gemini-2.0-flash GOOGLE_GENERATIVE_AI_API_KEY=your-key docker compose up

# Or build locally
docker compose up --build

# With Langfuse for evals (adds Langfuse + Postgres)
docker compose --profile langfuse up
```

| Service | URL |
|---------|-----|
| Frontend (unprivileged Nginx on `:8080`) | http://localhost:3000 |
| Server API (compiled Node.js) | http://localhost:3001 |
| Langfuse | http://localhost:3002 (`langfuse` profile only) |

## Tech Stack

- **TypeScript 5** with npm workspaces and composite project references
- **Vercel AI SDK v6** (`@ai-sdk/anthropic`, `@ai-sdk/openai`, `@ai-sdk/google`) for provider-agnostic streaming LLMs
- **Express 5** with Server-Sent Events (SSE), client-disconnect `AbortSignal` propagation, heartbeats, and proxy-aware rate limiting
- **React 19** + Vite 7 + Tailwind CSS v4 + zero-dependency declarative SVG architecture diagrams
- **Vitest 4** + React Testing Library + ESLint 9 flat config
- **Langfuse** (optional) for eval datasets, `0.0–1.0` LLM-as-judge scoring, and trace logging
- **Docker Compose** and **Firebase Hosting** (`firebase.json`) for deployment

## Project Structure

```
agent-orchestration-patterns/
├── packages/core/       # LLMProvider, BaseAgent, SimpleAgent, JSON extractor, stream types, evals
├── server/              # Express 5 API, SSE emitter, pattern & eval routes, middleware
├── frontend/            # React 19 UI — Learn panels, Compare matrix, Chat, Trace Inspector, Demo mode
├── patterns/
│   ├── router/          # Intent classification → specialist dispatch
│   ├── pipeline/        # Sequential stage chain (research → write → edit)
│   ├── supervisor/      # Plan → dispatch → review → feedback retry loop
│   ├── debate/          # Multi-round bull/bear debate + judge verdict
│   ├── swarm/           # Dynamic peer-to-peer handoffs with loop guards
│   ├── map-reduce/      # Parallel fan-out mappers + merged reduction
│   └── reflection/      # Generate-critique-revise loop with early exit
├── docs/                # Architecture reference and Langfuse eval guide
├── CONTRIBUTING.md      # Contributor guidelines and pattern authoring checklist
├── firebase.json        # Static demo hosting configuration
└── docker-compose.yml
```

## Commands

```bash
npm run dev              # Start server (:3001) + frontend (:3000) concurrently
npm run dev:server       # Server only with watch reload
npm run dev:frontend     # Frontend only
npm run typecheck        # TypeScript check across all workspaces and tests
npm run lint             # Run ESLint across all workspaces
npm run test             # Run all Node and frontend tests (Vitest)
npm run build            # Compile server/packages and build live frontend
npm run build:demo       # Build self-contained static demo bundle (--mode demo)
```

## Documentation

- [Architecture Reference](docs/architecture.md)
- [Langfuse Eval Setup](docs/langfuse-setup.md)
- [Contributing Guide](CONTRIBUTING.md)

## License

MIT — see [LICENSE](LICENSE).
