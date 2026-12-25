import { DemoTraceBuilder } from "./builder.ts";
import type { DemoTrace } from "./types.ts";

export const MAP_REDUCE_DEMO_TRACES: readonly DemoTrace[] = [
  new DemoTraceBuilder()
    .addAgent({
      agent: "splitter",
      role: "splitter",
      text: [
        "Decomposed into 3 independent parallel subtasks:",
        "1. **Remote Work:** Evaluate productivity, hiring reach, overhead savings, and collaboration/isolation tradeoffs.",
        "2. **Office Work:** Evaluate spontaneous mentorship, cultural cohesion, commute friction, and real-estate costs.",
        "3. **Hybrid Models:** Evaluate flexibility, scheduling coordination, proximity bias, and space utilization.",
      ].join("\n"),
      durationMs: 680,
      usage: { inputTokens: 152, outputTokens: 86 },
    })
    .addHandoff({
      from: "splitter",
      to: "mapper-1",
      reason: "subtask 1 of 3",
      meta: { parallelGroup: "mappers" },
      delayMs: 260,
      elapsedGapMs: 20,
    })
    .addHandoff({
      from: "splitter",
      to: "mapper-2",
      reason: "subtask 2 of 3",
      meta: { parallelGroup: "mappers" },
      delayMs: 200,
      elapsedGapMs: 15,
    })
    .addHandoff({
      from: "splitter",
      to: "mapper-3",
      reason: "subtask 3 of 3",
      meta: { parallelGroup: "mappers" },
      delayMs: 200,
      elapsedGapMs: 15,
    })
    .addParallelAgents([
      {
        agent: "mapper-1",
        role: "mapper",
        text: [
          "### Analysis 1: Remote Work",
          "- **Pros:** Access to global talent pools, zero commute time, deep uninterrupted focus blocks, and major office-lease savings.",
          "- **Cons:** Harder onboarding for junior hires, slower cross-team serendipity, and burnout risk when home/work boundaries blur.",
          "- **Works best when:** Teams invest in crisp written specs, async documentation, and periodic in-person offsites.",
        ].join("\n"),
        durationMs: 1580,
        usage: { inputTokens: 164, outputTokens: 118 },
        meta: { parallelGroup: "mappers" },
      },
      {
        agent: "mapper-2",
        role: "mapper",
        text: [
          "### Analysis 2: In-Office Work",
          "- **Pros:** High-bandwidth whiteboard collaboration, rapid informal mentorship, and strong shared cultural energy.",
          "- **Cons:** Commute fatigue, geographic hiring limits, open-office noise distractions, and high fixed real-estate overhead.",
          "- **Works best when:** Work depends on physical hardware labs, tight early-stage discovery, or intensive apprenticeship.",
        ].join("\n"),
        durationMs: 1840,
        usage: { inputTokens: 162, outputTokens: 114 },
        meta: { parallelGroup: "mappers" },
      },
      {
        agent: "mapper-3",
        role: "mapper",
        text: [
          "### Analysis 3: Hybrid Models",
          "- **Pros:** Combines focused remote days with intentional in-person collaboration days; strongly preferred in employee retention surveys.",
          "- **Cons:** Risk of \"commuting to sit on Zoom calls\" if schedules aren't aligned, plus potential proximity bias toward frequent office attendees.",
          "- **Works best when:** Teams coordinate shared anchor days (e.g., Tue–Thu) and evaluate outcomes rather than badge swipes.",
        ].join("\n"),
        durationMs: 1690,
        usage: { inputTokens: 166, outputTokens: 122 },
        meta: { parallelGroup: "mappers" },
      },
    ])
    .addHandoff({
      from: "mappers",
      to: "reducer",
      reason: "3 analyses complete",
      meta: { parallelGroup: "mappers" },
      delayMs: 560,
      elapsedGapMs: 40,
    })
    .addAgent({
      agent: "reducer",
      role: "reducer",
      text: [
        "## Synthesized Comparison: Remote vs. Office vs. Hybrid",
        "",
        "| Model | Core Strength | Primary Friction | Best Fit |",
        "| --- | --- | --- | --- |",
        "| **Remote** | Global hiring + deep focus + lowest real-estate cost | Onboarding juniors & cross-team cohesion | Async-mature, distributed engineering orgs |",
        "| **Office** | High-bandwidth mentorship & rapid alignment | Commute burden & local talent cap | Hardware labs & early high-ambiguity teams |",
        "| **Hybrid** | Balance of flexibility and shared collaboration | Uncoordinated schedules & proximity bias | Most mid-to-large cross-functional orgs |",
        "",
        "### Bottom Line",
        "Execution discipline matters more than location alone. **Structured hybrid** (aligned team anchor days + remote-first meeting etiquette) captures most benefits of both worlds, while **fully remote** outperforms when hiring velocity and async rigor are top priorities.",
      ].join("\n"),
      durationMs: 1520,
      usage: { inputTokens: 548, outputTokens: 204 },
    })
    .build({
      id: "map-reduce-work-models",
      pattern: "map-reduce",
      label: "3-way comparison",
      prompt:
        "Compare the pros and cons of remote work vs office work vs hybrid models",
      keywords: [
        "remote",
        "office",
        "hybrid",
        "work",
        "models",
        "compare",
        "pros",
      ],
    }),

  new DemoTraceBuilder()
    .addAgent({
      agent: "splitter",
      role: "splitter",
      text: [
        "Decomposed into 3 independent framework evaluations:",
        "1. **React:** Ecosystem depth, hiring pool, meta-framework choices, and architectural freedom.",
        "2. **Vue:** Learning curve, official first-party tooling, reactivity ergonomics, and enterprise adoption.",
        "3. **Angular:** Batteries-included opinionated structure, TypeScript rigor, and long-term upgrade stability.",
      ].join("\n"),
      durationMs: 650,
      usage: { inputTokens: 148, outputTokens: 82 },
    })
    .addHandoff({
      from: "splitter",
      to: "mapper-1",
      reason: "subtask 1 of 3",
      meta: { parallelGroup: "mappers" },
      delayMs: 260,
      elapsedGapMs: 20,
    })
    .addHandoff({
      from: "splitter",
      to: "mapper-2",
      reason: "subtask 2 of 3",
      meta: { parallelGroup: "mappers" },
      delayMs: 200,
      elapsedGapMs: 15,
    })
    .addHandoff({
      from: "splitter",
      to: "mapper-3",
      reason: "subtask 3 of 3",
      meta: { parallelGroup: "mappers" },
      delayMs: 200,
      elapsedGapMs: 15,
    })
    .addParallelAgents([
      {
        agent: "mapper-1",
        role: "mapper",
        text: [
          "### React Analysis",
          "- **Strengths:** Largest hiring pool, unmatched UI library ecosystem, mature TypeScript support, and flexible rendering via Vite or Next.js.",
          "- **Enterprise Risks:** Unopinionated by design—teams must standardize routing, state management, and data fetching themselves to avoid fragmentation.",
        ].join("\n"),
        durationMs: 1620,
        usage: { inputTokens: 156, outputTokens: 104 },
        meta: { parallelGroup: "mappers" },
      },
      {
        agent: "mapper-2",
        role: "mapper",
        text: [
          "### Vue Analysis",
          "- **Strengths:** Gentle onboarding, cohesive official stack (Vue Router, Pinia, Nuxt), fine-grained reactivity, and clean Single-File Components.",
          "- **Enterprise Risks:** Smaller senior talent pool in some North American/European enterprise markets compared to React and Angular.",
        ].join("\n"),
        durationMs: 1490,
        usage: { inputTokens: 154, outputTokens: 98 },
        meta: { parallelGroup: "mappers" },
      },
      {
        agent: "mapper-3",
        role: "mapper",
        text: [
          "### Angular Analysis",
          "- **Strengths:** Complete batteries-included architecture (DI, forms, router, CLI migrations, Signals), consistent conventions across 50+ developer orgs, and predictable LTS release cadence.",
          "- **Enterprise Risks:** Steeper upfront onboarding and more ceremonial boilerplate for small or rapidly pivoting product teams.",
        ].join("\n"),
        durationMs: 1810,
        usage: { inputTokens: 158, outputTokens: 108 },
        meta: { parallelGroup: "mappers" },
      },
    ])
    .addHandoff({
      from: "mappers",
      to: "reducer",
      reason: "3 analyses complete",
      meta: { parallelGroup: "mappers" },
      delayMs: 560,
      elapsedGapMs: 40,
    })
    .addAgent({
      agent: "reducer",
      role: "reducer",
      text: [
        "## Enterprise Frontend Decision Matrix: React vs. Vue vs. Angular",
        "",
        "| Framework | Governance Style | Hiring Pool | Ideal Enterprise Scenario |",
        "| --- | --- | --- | --- |",
        "| **React** | Flexible library | Largest | Multi-product orgs with strong platform engineering |",
        "| **Vue** | Balanced official suite | Moderate | Mid-sized teams valuing fast onboarding & cohesive defaults |",
        "| **Angular** | Strict batteries-included | Strong (enterprise) | Large regulated teams prioritizing uniform conventions & LTS |",
        "",
        "### Recommendation",
        "- Choose **React + strict internal starter kit** when ecosystem breadth and hiring speed dominate.",
        "- Choose **Angular** when 5+ squads must share identical architecture with minimal decision fatigue.",
        "- Choose **Vue** when developer ergonomics and fast ramp-up for mixed-experience teams are paramount.",
      ].join("\n"),
      durationMs: 1480,
      usage: { inputTokens: 512, outputTokens: 196 },
    })
    .build({
      id: "map-reduce-frontend-frameworks",
      pattern: "map-reduce",
      label: "Technology evaluation",
      prompt: "Analyze React, Vue, and Angular for a new enterprise project",
      keywords: [
        "react",
        "vue",
        "angular",
        "enterprise",
        "framework",
        "frontend",
      ],
    }),

  new DemoTraceBuilder()
    .addAgent({
      agent: "splitter",
      role: "splitter",
      text: [
        "Decomposed into 3 independent impact dimensions:",
        "1. **Economic Impact:** Total cost of ownership, auto supply-chain restructuring, and grid investment.",
        "2. **Environmental Impact:** Lifecycle emissions, battery mining, grid mix sensitivity, and recycling loops.",
        "3. **Social Impact:** Public health air quality, charging access equity, and workforce transition.",
      ].join("\n"),
      durationMs: 670,
      usage: { inputTokens: 150, outputTokens: 84 },
    })
    .addHandoff({
      from: "splitter",
      to: "mapper-1",
      reason: "subtask 1 of 3",
      meta: { parallelGroup: "mappers" },
      delayMs: 260,
      elapsedGapMs: 20,
    })
    .addHandoff({
      from: "splitter",
      to: "mapper-2",
      reason: "subtask 2 of 3",
      meta: { parallelGroup: "mappers" },
      delayMs: 200,
      elapsedGapMs: 15,
    })
    .addHandoff({
      from: "splitter",
      to: "mapper-3",
      reason: "subtask 3 of 3",
      meta: { parallelGroup: "mappers" },
      delayMs: 200,
      elapsedGapMs: 15,
    })
    .addParallelAgents([
      {
        agent: "mapper-1",
        role: "mapper",
        text: [
          "### Economic Dimension",
          "- **Lower Operating Costs:** Fewer moving drivetrain parts and cheaper per-mile electricity cut maintenance and fuel spend over vehicle life.",
          "- **Industrial Realignment:** Value shifts from internal-combustion powertrain suppliers toward battery manufacturing, power electronics, and grid-upgrade contractors.",
        ].join("\n"),
        durationMs: 1540,
        usage: { inputTokens: 158, outputTokens: 106 },
        meta: { parallelGroup: "mappers" },
      },
      {
        agent: "mapper-2",
        role: "mapper",
        text: [
          "### Environmental Dimension",
          "- **Lifecycle Carbon Advantage:** Higher upfront battery-manufacturing emissions are typically repaid within 1–2 years of driving, cutting lifetime CO₂ by 50–70% on modern grids.",
          "- **Resource & Circularity Challenge:** Responsible lithium/nickel sourcing and industrial battery recycling are essential to minimize mining footprints.",
        ].join("\n"),
        durationMs: 1790,
        usage: { inputTokens: 160, outputTokens: 112 },
        meta: { parallelGroup: "mappers" },
      },
      {
        agent: "mapper-3",
        role: "mapper",
        text: [
          "### Social Dimension",
          "- **Urban Health Gains:** Zero tailpipe NOₓ and particulate emissions noticeably reduce asthma and cardiovascular risk along dense transport corridors.",
          "- **Equity & Transition Gaps:** Renters without home garages face higher public-charging costs, and traditional auto-assembly communities require active reskilling investment.",
        ].join("\n"),
        durationMs: 1640,
        usage: { inputTokens: 156, outputTokens: 108 },
        meta: { parallelGroup: "mappers" },
      },
    ])
    .addHandoff({
      from: "mappers",
      to: "reducer",
      reason: "3 analyses complete",
      meta: { parallelGroup: "mappers" },
      delayMs: 560,
      elapsedGapMs: 40,
    })
    .addAgent({
      agent: "reducer",
      role: "reducer",
      text: [
        "## Integrated Impact Assessment: Electric Vehicles",
        "",
        "Across economic, environmental, and social lenses, EVs deliver strong net gains—but realizing them equitably depends on paired infrastructure policy:",
        "- **Economic:** Lower driver TCO and new battery/grid jobs offset disruption in legacy powertrain manufacturing.",
        "- **Environmental:** Substantial lifecycle carbon reductions (50–70%) compound as electrical grids decarbonize and closed-loop battery recycling scales.",
        "- **Social:** Cleaner urban air improves public health immediately, provided curbside/multi-unit charging and worker transition programs close the equity gap.",
      ].join("\n"),
      durationMs: 1490,
      usage: { inputTokens: 528, outputTokens: 178 },
    })
    .build({
      id: "map-reduce-electric-vehicles",
      pattern: "map-reduce",
      label: "Multi-dimensional analysis",
      prompt:
        "Evaluate the economic, environmental, and social impacts of electric vehicles",
      keywords: [
        "electric",
        "vehicles",
        "ev",
        "economic",
        "environmental",
        "social",
        "impacts",
      ],
    }),
];
