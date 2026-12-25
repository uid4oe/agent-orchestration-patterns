# Swarm Pattern

Dynamic agent-to-agent handoffs without central routing. Each agent decides independently whether to handle a request or pass it to another agent, creating an emergent routing topology.

## When to Use

- **Customer support**: Triage, sales, support, and billing agents self-organize around customer needs
- **Multi-domain workflows**: When the right specialist depends on context discovered during conversation
- **Decentralized routing**: When no single agent has enough context to route upfront

## Architecture

```mermaid
graph LR
    Input[Query] --> Triage[Triage]
    Triage --> Output[Response]
    Triage -->|handoff| Sales[Sales]
    Triage -->|handoff| Support[Support]
    Triage -->|handoff| Billing[Billing]
    Sales <-->|handoff| Support
    Sales <-->|handoff| Billing
    Support <-->|handoff| Billing
    Sales --> Output
    Support --> Output
    Billing --> Output
```

## How It Works

1. Every query starts at the **triage agent**, which analyzes intent
2. If triage can handle it directly (greetings, vague questions), it responds
3. Otherwise, triage includes a `[HANDOFF:target]` directive in its response (stripped from streamed chunks and final output)
4. The runner detects the directive, emits a handoff event, and runs the target agent with accumulated prior agent history
5. The target agent can also hand off to another agent if needed
6. The chain stops cleanly when an agent responds without a handoff, targets itself, repeats a prior transition, or reaches the iteration cap (5 agents)

### How It Differs from Router

| | Router | Swarm |
|---|--------|-------|
| **Routing** | Centralized — one router classifies upfront | Decentralized — each agent decides |
| **Handoff direction** | One-way (router to specialist) | Any-to-any (agents hand off freely) |
| **Chain depth** | Always 2 (router + specialist) | Variable (1 to 5 agents) |
| **Context** | Specialist only sees original query | Each agent sees accumulated prior agents' responses |

### Event Flow

```
agent_start  {agent: "triage", role: "triage"}
chunk        {agent: "triage", content: "...I'll connect you..."}
agent_end    {agent: "triage", ...}
handoff      {from: "triage", to: "billing", reason: "triage handed off to billing", meta: {iteration: 1}}
agent_start  {agent: "billing", role: "specialist"}
chunk        {agent: "billing", content: "...I can help with your invoice..."}
agent_end    {agent: "billing", ...}
done         {totalUsage: {...}}
```

## Agents

| Agent | Role | Purpose |
|-------|------|---------|
| `triage` | triage | Initial contact, analyzes intent, hands off or responds directly |
| `sales` | specialist | Pricing, plans, upgrades, purchasing |
| `support` | specialist | Technical issues, troubleshooting, bugs |
| `billing` | specialist | Invoices, payments, refunds, subscriptions |

## Tradeoffs

- **Flexible routing**: Agents discover the right handler through conversation, not classification
- **Context preservation**: Each agent sees accumulated prior responses, enabling warm multi-hop handoffs
- **Emergent behavior**: New routing paths appear without changing a central router
- **Unpredictable paths**: Harder to guarantee which agent handles a query
- **Handoff loops**: Agents could bounce between each other (guarded by self-handoff checks, transition cycle detection, and a 5-agent cap)
- **Higher latency**: Multi-hop chains add round-trips compared to direct routing
