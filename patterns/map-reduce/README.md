# Map-Reduce Pattern

A splitter agent breaks a complex request into independent subtasks, mapper agents analyze each subtask concurrently, and a reducer agent synthesizes all analyses into one coherent response.

## When to Use

- **Multi-angle analysis**: Evaluate a topic from independent economic, technical, and social perspectives in parallel
- **Comparisons**: Analyze multiple options concurrently before producing a unified recommendation
- **Decomposable workloads**: Any task where parallel sub-analyses reduce total latency without losing coverage

## Architecture

```mermaid
graph LR
    Input[User Input] --> Splitter[Splitter<br/>splitter]
    Splitter -->|subtask 1| Mapper1[Mapper 1<br/>mapper]
    Splitter -->|subtask 2| Mapper2[Mapper 2<br/>mapper]
    Splitter -->|subtask N| MapperN[Mapper N<br/>mapper]
    Mapper1 --> Reducer[Reducer<br/>reducer]
    Mapper2 --> Reducer
    MapperN --> Reducer
    Reducer --> Output[Final Output]
```

## How It Works

1. **Split**: The splitter breaks the user input into 1–6 independent subtasks using `provider.chat()` and returns structured JSON
2. **Fan-out**: The runner emits one `handoff` event per subtask from `splitter` to `mapper-1` .. `mapper-N`
3. **Map**: All mapper agents run concurrently via `Promise.allSettled()`, sharing a linked `AbortController` so any mapper failure or client abort cancels sibling mappers cleanly
4. **Fan-in**: Once all mappers complete, a single `handoff` event signals transition from `mappers` to `reducer`
5. **Reduce**: The reducer synthesizes all mapper analyses into one coherent response

### Event Flow

```
agent_start  {agent: "splitter", role: "splitter"}
chunk        {agent: "splitter", content: "Split into 3 subtasks: mapper-1, mapper-2, mapper-3"}
agent_end    {agent: "splitter", ...}
handoff      {from: "splitter", to: "mapper-1", reason: "subtask 1 of 3", meta: {parallelGroup: "mappers"}}
handoff      {from: "splitter", to: "mapper-2", reason: "subtask 2 of 3", meta: {parallelGroup: "mappers"}}
handoff      {from: "splitter", to: "mapper-3", reason: "subtask 3 of 3", meta: {parallelGroup: "mappers"}}
agent_start  {agent: "mapper-1", role: "mapper", meta: {parallelGroup: "mappers"}}
agent_start  {agent: "mapper-2", role: "mapper", meta: {parallelGroup: "mappers"}}
agent_start  {agent: "mapper-3", role: "mapper", meta: {parallelGroup: "mappers"}}
chunk        {agent: "mapper-1", content: "...interleaved mapper chunks..."}
agent_end    {agent: "mapper-1", ..., meta: {parallelGroup: "mappers"}}
agent_end    {agent: "mapper-2", ..., meta: {parallelGroup: "mappers"}}
agent_end    {agent: "mapper-3", ..., meta: {parallelGroup: "mappers"}}
handoff      {from: "mappers", to: "reducer", reason: "3 analyses complete", meta: {parallelGroup: "mappers"}}
agent_start  {agent: "reducer", role: "reducer"}
chunk        {agent: "reducer", content: "...synthesized response..."}
agent_end    {agent: "reducer", ...}
done         {totalUsage: {...}}
```

## Agents

| Agent | Role | Purpose |
|-------|------|---------|
| `splitter` | splitter | Breaks user input into 1–6 independent subtasks via structured JSON |
| `mapper-1..N` | mapper | Analyzes one subtask concurrently and streams findings |
| `reducer` | reducer | Synthesizes all mapper outputs into a unified response |

## Tradeoffs

- **Lower wall-clock latency**: Independent mappers execute concurrently rather than sequentially
- **Focused depth**: Each mapper concentrates on one angle without distracting context
- **Safe failure handling**: `Promise.allSettled()` and a linked `AbortController` settle all sibling mappers before finishing and preserve completed token usage
- **Higher token usage**: Splitting, parallel mapping, and final reduction require `N + 2` LLM calls
- **No cross-mapper communication**: Mappers cannot see each other's findings until the reduce phase
- **Split quality sensitivity**: Poor or overlapping subtasks weaken the final synthesis
