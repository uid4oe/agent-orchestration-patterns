# Langfuse Setup for Eval Dashboard

Langfuse is an open-source observability platform for LLM applications. This project uses it to track eval runs, log generations, and visualize scores across patterns and models.

## 1. Start Langfuse via Docker Compose

Langfuse runs alongside the server and frontend using the `langfuse` profile:

```bash
docker compose --profile langfuse up
```

This starts:
- **Server** on `http://localhost:3001`
- **Frontend** on `http://localhost:3000`
- **Langfuse** on `http://localhost:3002`

If you only want Langfuse (e.g., server running separately via `npm run dev`):

```bash
docker compose --profile langfuse up langfuse
```

## 2. Create an Account and API Keys

1. Open `http://localhost:3002` in your browser
2. Create a new account (first user becomes admin)
3. Create a new project (e.g., "agent-patterns")
4. Go to **Settings > API Keys**
5. Click **Create API Key**
6. Copy the **Secret Key** (`sk-lf-...`) and **Public Key** (`pk-lf-...`)

## 3. Configure Environment Variables

Add the keys to your `.env` file (copy from `.env.example` if needed):

```bash
LANGFUSE_SECRET_KEY=sk-lf-your-secret-key
LANGFUSE_PUBLIC_KEY=pk-lf-your-public-key
# Use http://langfuse:3000 when server runs inside Docker Compose:
LANGFUSE_BASEURL=http://langfuse:3000
# Or use http://localhost:3002 when server runs on the host (npm run dev):
# LANGFUSE_BASEURL=http://localhost:3002
```

Set `LANGFUSE_BASEURL` based on where `server` runs:

- **Docker Compose (`server` container):** set `LANGFUSE_BASEURL=http://langfuse:3000` so `server` reaches Langfuse on the Compose network.
- **Host (`npm run dev`):** set `LANGFUSE_BASEURL=http://localhost:3002` to reach the published Langfuse port.
- **Langfuse Cloud:** leave `LANGFUSE_BASEURL` unset to default to `https://cloud.langfuse.com`.

When both `LANGFUSE_SECRET_KEY` and `LANGFUSE_PUBLIC_KEY` are set, eval runs push traces and scores to Langfuse. When either key is unset, evals still run and return results only in the API response.

## 4. Reload the Server

The server reads `.env` at startup. Apply your updated `.env` before running evals:

- **Docker Compose:** recreate the `server` container so Compose reloads `env_file`:

  ```bash
  docker compose --profile langfuse up -d --force-recreate server
  ```

- **Host (`npm run dev`):** stop and restart `npm run dev` (or `npm run dev:server`).

## 5. Run an Eval

Send a POST request to run an eval for any pattern:

```bash
curl -X POST http://localhost:3001/api/evals/router/run \
  -H "Content-Type: application/json" \
  -d '{"criteria": ["relevance", "accuracy"]}'
```

The endpoint automatically loads the dataset from `patterns/{name}/src/eval/dataset.json`. You can override with another `.json` dataset inside `patterns/`:

```bash
curl -X POST http://localhost:3001/api/evals/router/run \
  -H "Content-Type: application/json" \
  -d '{"datasetPath": "patterns/router/src/eval/dataset.json", "criteria": ["relevance"]}'
```

The response includes per-item scores and averages:

```json
{
  "results": [
    {
      "input": "My invoice shows the wrong amount",
      "output": "...",
      "scores": {
        "relevance": { "score": 0.9, "reasoning": "..." }
      },
      "usage": { "inputTokens": 230, "outputTokens": 145 },
      "latencyMs": 1420
    }
  ],
  "averages": {
    "relevance": 0.85
  }
}
```

## 6. View Results in the Dashboard

After running evals, open Langfuse at `http://localhost:3002`:

### Traces

Navigate to **Traces** to see each eval run. Each trace is named `eval:{pattern-name}` and contains:

- **Generations** for each dataset item (showing the input prompt and model output)
- **Scores** for each criterion on each item (e.g., relevance: 0.9)
- **Average scores** as top-level trace scores (e.g., `avg:relevance: 0.85`)

### Comparing Runs

Use `LLM_MODEL` to change the pattern execution model. Use `EVAL_MODEL` to change the LLM-as-a-judge scoring model (defaults to `LLM_MODEL`, or the active provider default).

To compare pattern performance across models:

1. Change `LLM_MODEL` in your `.env` (for example, from `gpt-4o-mini` to `gpt-4o`).
2. Reload the server (`docker compose --profile langfuse up -d --force-recreate server` or restart `npm run dev`).
3. Run the eval again.
4. In Langfuse, filter traces by name and compare scores side-by-side.

To change only the judge model without changing pattern execution, update `EVAL_MODEL` in `.env`, restart the server, and run the eval again.

### Score Dashboard

The **Scores** tab provides aggregate views:
- Score distributions per criterion
- Trends over time as you iterate on prompts or models
- Drill-down into individual items that scored low
