import { DemoTraceBuilder } from "./builder.ts";
import type { DemoTrace } from "./types.ts";

export const SUPERVISOR_DEMO_TRACES: readonly DemoTrace[] = [
  new DemoTraceBuilder()
    .addAgent({
      agent: "supervisor",
      role: "planner",
      text: "Plan: search → analysis → summary",
      durationMs: 560,
      usage: { inputTokens: 168, outputTokens: 48 },
    })
    .addHandoff({
      from: "supervisor",
      to: "search",
      reason: "Dispatching search task",
      meta: { attempt: 1 },
    })
    .addAgent({
      agent: "search",
      role: "information gatherer",
      text: [
        "### Key Facts on Current Quantum Computing",
        "- **Hardware Modalities:** Superconducting qubits (IBM, Google), trapped ions (Quantinuum, IonQ), and neutral atoms (QuEra, Atom Computing) lead current benchmarks.",
        "- **Error Correction Progress:** Recent demonstrations crossed below the surface-code error threshold, showing that scaling logical qubit distance lowers logical error rates.",
        "- **Scale Today:** Leading processors operate between 50 and 1,000+ physical qubits, with tens of early error-detected logical qubits.",
        "- **Target Domains:** Quantum chemistry (catalyst & battery simulation), materials science, optimization heuristics, and post-quantum cryptography readiness.",
      ].join("\n"),
      durationMs: 1380,
      usage: { inputTokens: 192, outputTokens: 156 },
      meta: { attempt: 1 },
    })
    .addHandoff({
      from: "search",
      to: "supervisor",
      reason: "Reviewing search output",
      meta: { attempt: 1 },
    })
    .addAgent({
      agent: "supervisor",
      role: "reviewer",
      text: "Review of search: adequate. Covers the leading qubit architectures, recent error-correction milestones, physical vs. logical scale, and primary application areas clearly.",
      durationMs: 490,
      usage: { inputTokens: 412, outputTokens: 42 },
    })
    .addHandoff({
      from: "supervisor",
      to: "analysis",
      reason: "Dispatching analysis task",
      meta: { attempt: 1 },
    })
    .addAgent({
      agent: "analysis",
      role: "analyst",
      text: [
        "### Initial Analysis",
        "Quantum computing is advancing quickly across superconducting and ion-trap hardware. Near-term devices remain noisy, so practical commercial advantage has not yet replaced classical supercomputers for general workloads. Long-term value will center on chemistry and cryptography once systems scale further.",
      ].join("\n"),
      durationMs: 920,
      usage: { inputTokens: 418, outputTokens: 64 },
      meta: { attempt: 1 },
    })
    .addHandoff({
      from: "analysis",
      to: "supervisor",
      reason: "Reviewing analysis output",
      meta: { attempt: 1 },
    })
    .addAgent({
      agent: "supervisor",
      role: "reviewer",
      text: "Review of analysis: needs improvement. Too high-level—quantify the physical-to-logical qubit overhead, contrast NISQ limitations against fault-tolerant milestones, and rank application readiness by horizon.",
      durationMs: 540,
      usage: { inputTokens: 544, outputTokens: 48 },
    })
    .addHandoff({
      from: "supervisor",
      to: "analysis",
      reason: "Retry 2/3 for analysis",
      meta: { attempt: 2 },
    })
    .addAgent({
      agent: "analysis",
      role: "analyst",
      text: [
        "### Revised Analysis: Bridging NISQ to Fault-Tolerant Quantum Utility",
        "- **Error-Correction Overhead:** Surface codes currently require roughly **100–1,000 physical qubits per durable logical qubit**, making gate fidelity and connectivity more decisive than raw physical qubit counts.",
        "- **Modality Tradeoffs:** Superconducting chips offer nanosecond gates; trapped ions deliver high fidelity and all-to-all connectivity; neutral atoms scale dense 2D arrays rapidly.",
        "- **Readiness Horizon:**",
        "  1. *Now (0–2 yrs):* Post-quantum cryptography migration (NIST ML-KEM/ML-DSA) and hybrid research benchmarks.",
        "  2. *Medium-term (3–6 yrs):* Early fault-tolerant chemistry simulation (nitrogen fixation catalysts, solid-state electrolytes).",
        "  3. *Long-term (7+ yrs):* Broad fault-tolerant optimization and cryptanalysis requiring thousands of logical qubits.",
      ].join("\n"),
      durationMs: 1520,
      usage: { inputTokens: 598, outputTokens: 194 },
      meta: { attempt: 2 },
    })
    .addHandoff({
      from: "analysis",
      to: "supervisor",
      reason: "Reviewing analysis output",
      meta: { attempt: 2 },
    })
    .addAgent({
      agent: "supervisor",
      role: "reviewer",
      text: "Review of analysis: adequate. Directly addresses feedback with concrete qubit overhead figures, modality tradeoffs, and a clear three-horizon readiness breakdown.",
      durationMs: 470,
      usage: { inputTokens: 786, outputTokens: 38 },
    })
    .addHandoff({
      from: "supervisor",
      to: "summary",
      reason: "Dispatching summary task",
      meta: { attempt: 1 },
    })
    .addAgent({
      agent: "summary",
      role: "summarizer",
      text: [
        "## Executive Summary: State of Quantum Computing",
        "",
        "Quantum computing has transitioned from pure physics experiments into an **engineering race for fault-tolerant logical qubits**. While physical counts now exceed 1,000 on some processors, usable commercial advantage hinges on reducing error-correction overhead (~100–1,000 physical qubits per logical qubit).",
        "",
        "### Strategic Takeaways",
        "- **Hardware diversity remains open:** Superconducting, trapped-ion, and neutral-atom platforms each lead on different axes (speed, fidelity, density).",
        "- **First commercial impact:** Molecular and materials simulation will outpace general-purpose optimization because quantum physics maps naturally onto quantum hardware.",
        "- **Immediate action item for enterprises:** Prioritize **post-quantum cryptography** migration today to protect long-lived data against harvest-now, decrypt-later risk.",
      ].join("\n"),
      durationMs: 1360,
      usage: { inputTokens: 742, outputTokens: 178 },
      meta: { attempt: 1 },
    })
    .addHandoff({
      from: "summary",
      to: "supervisor",
      reason: "Reviewing summary output",
      meta: { attempt: 1 },
    })
    .addAgent({
      agent: "supervisor",
      role: "reviewer",
      text: "Review of summary: adequate. Concise, well-structured executive report accurately synthesizing search findings and revised analysis.",
      durationMs: 440,
      usage: { inputTokens: 938, outputTokens: 32 },
    })
    .build({
      id: "supervisor-quantum-research",
      pattern: "supervisor",
      label: "Broad research",
      prompt:
        "Research the current state of quantum computing and its potential applications",
      keywords: [
        "quantum",
        "computing",
        "applications",
        "qubits",
        "research",
        "error",
      ],
    }),

  new DemoTraceBuilder()
    .addAgent({
      agent: "supervisor",
      role: "planner",
      text: "Plan: search → analysis → summary",
      durationMs: 530,
      usage: { inputTokens: 166, outputTokens: 46 },
    })
    .addHandoff({
      from: "supervisor",
      to: "search",
      reason: "Dispatching search task",
      meta: { attempt: 1 },
    })
    .addAgent({
      agent: "search",
      role: "information gatherer",
      text: [
        "### Evidence on LLMs in Software Engineering",
        "- **Adoption:** Majority of engineering teams now integrate AI autocomplete, chat-assisted debugging, and repo-aware coding agents across IDEs and CI.",
        "- **Observed Productivity Gains:** Controlled studies show 20–55% faster completion on boilerplate, test scaffolding, and unfamiliar API exploration.",
        "- **Emerging Risks:** Higher code churn, subtle security/dependency hallucinations, larger pull requests straining human reviewers, and uneven skill growth for junior engineers.",
      ].join("\n"),
      durationMs: 1290,
      usage: { inputTokens: 188, outputTokens: 138 },
      meta: { attempt: 1 },
    })
    .addHandoff({
      from: "search",
      to: "supervisor",
      reason: "Reviewing search output",
      meta: { attempt: 1 },
    })
    .addAgent({
      agent: "supervisor",
      role: "reviewer",
      text: "Review of search: adequate. Captures adoption breadth, measured speedups, and documented quality/review bottlenecks.",
      durationMs: 460,
      usage: { inputTokens: 392, outputTokens: 32 },
    })
    .addHandoff({
      from: "supervisor",
      to: "analysis",
      reason: "Dispatching analysis task",
      meta: { attempt: 1 },
    })
    .addAgent({
      agent: "analysis",
      role: "analyst",
      text: "LLMs speed up writing code, especially boilerplate, though teams still need code review and tests to keep quality high.",
      durationMs: 780,
      usage: { inputTokens: 398, outputTokens: 36 },
      meta: { attempt: 1 },
    })
    .addHandoff({
      from: "analysis",
      to: "supervisor",
      reason: "Reviewing analysis output",
      meta: { attempt: 1 },
    })
    .addAgent({
      agent: "supervisor",
      role: "reviewer",
      text: "Review of analysis: needs improvement. Analyze how the bottleneck shifts from typing code to specification, verification, and architecture review, and include concrete team guardrails.",
      durationMs: 520,
      usage: { inputTokens: 486, outputTokens: 44 },
    })
    .addHandoff({
      from: "supervisor",
      to: "analysis",
      reason: "Retry 2/3 for analysis",
      meta: { attempt: 2 },
    })
    .addAgent({
      agent: "analysis",
      role: "analyst",
      text: [
        "### Structural Shift in the Software Lifecycle",
        "- **Bottleneck Migration:** Code authoring is no longer the primary constraint—**problem specification, automated verification, and architectural coherence** now determine shipping velocity.",
        "- **Verification Multiplier:** Teams with strict type systems, deterministic test suites, and automated static analysis capture far larger gains because models can self-correct against real feedback loops.",
        "- **Review & Maintainability Risk:** Without small-PR norms and clear module boundaries, AI-generated volume inflates long-term maintenance drag.",
      ].join("\n"),
      durationMs: 1440,
      usage: { inputTokens: 548, outputTokens: 162 },
      meta: { attempt: 2 },
    })
    .addHandoff({
      from: "analysis",
      to: "supervisor",
      reason: "Reviewing analysis output",
      meta: { attempt: 2 },
    })
    .addAgent({
      agent: "supervisor",
      role: "reviewer",
      text: "Review of analysis: adequate. Sharp systems-level analysis linking verification infrastructure directly to LLM leverage.",
      durationMs: 450,
      usage: { inputTokens: 734, outputTokens: 30 },
    })
    .addHandoff({
      from: "supervisor",
      to: "summary",
      reason: "Dispatching summary task",
      meta: { attempt: 1 },
    })
    .addAgent({
      agent: "summary",
      role: "summarizer",
      text: [
        "## Impact of LLMs on Software Development Practices",
        "",
        "LLMs compress implementation time dramatically, shifting engineering excellence from **writing syntax** to **specifying intent and verifying correctness**.",
        "",
        "### High-Leverage Team Practices",
        "1. **Invest in fast feedback loops:** Strict typing, unit/integration suites, and linters let both humans and coding agents validate changes objectively.",
        "2. **Keep pull requests small:** Review throughput—not typing speed—becomes the bottleneck as AI generation scales.",
        "3. **Protect foundational learning:** Pair AI acceleration with deliberate design reviews so engineers retain deep system intuition.",
      ].join("\n"),
      durationMs: 1280,
      usage: { inputTokens: 698, outputTokens: 158 },
      meta: { attempt: 1 },
    })
    .addHandoff({
      from: "summary",
      to: "supervisor",
      reason: "Reviewing summary output",
      meta: { attempt: 1 },
    })
    .addAgent({
      agent: "supervisor",
      role: "reviewer",
      text: "Review of summary: adequate. Actionable synthesis that ties productivity gains directly to engineering discipline.",
      durationMs: 430,
      usage: { inputTokens: 874, outputTokens: 28 },
    })
    .build({
      id: "supervisor-llm-software",
      pattern: "supervisor",
      label: "Analytical task",
      prompt:
        "Analyze the impact of large language models on software development practices",
      keywords: [
        "llm",
        "large",
        "language",
        "models",
        "software",
        "development",
        "coding",
      ],
    }),

  new DemoTraceBuilder()
    .addAgent({
      agent: "supervisor",
      role: "planner",
      text: "Plan: search → analysis → summary",
      durationMs: 540,
      usage: { inputTokens: 164, outputTokens: 46 },
    })
    .addHandoff({
      from: "supervisor",
      to: "search",
      reason: "Dispatching search task",
      meta: { attempt: 1 },
    })
    .addAgent({
      agent: "search",
      role: "information gatherer",
      text: [
        "### Recent Renewable Energy Storage Developments",
        "- **LFP Lithium-Ion:** Utility-scale LFP pack prices dropped below $100/kWh, dominating 2–4 hour peak-shifting deployments worldwide.",
        "- **Sodium-Ion Batteries:** Entering commercial stationary production with abundant raw materials and strong cold-weather stability.",
        "- **Long-Duration Storage (LDES):** Iron-air (100-hour multi-day discharge), vanadium flow batteries (20+ year cycle life), and industrial thermal bricks storing cheap wind/solar heat.",
      ].join("\n"),
      durationMs: 1310,
      usage: { inputTokens: 186, outputTokens: 142 },
      meta: { attempt: 1 },
    })
    .addHandoff({
      from: "search",
      to: "supervisor",
      reason: "Reviewing search output",
      meta: { attempt: 1 },
    })
    .addAgent({
      agent: "supervisor",
      role: "reviewer",
      text: "Review of search: adequate. Covers both short-duration electrochemical leaders and emerging multi-day LDES chemistries.",
      durationMs: 450,
      usage: { inputTokens: 394, outputTokens: 30 },
    })
    .addHandoff({
      from: "supervisor",
      to: "analysis",
      reason: "Dispatching analysis task",
      meta: { attempt: 1 },
    })
    .addAgent({
      agent: "analysis",
      role: "analyst",
      text: "Lithium batteries handle short storage while iron-air and flow batteries target longer windows. Grids will likely use a mix of both.",
      durationMs: 810,
      usage: { inputTokens: 402, outputTokens: 38 },
      meta: { attempt: 1 },
    })
    .addHandoff({
      from: "analysis",
      to: "supervisor",
      reason: "Reviewing analysis output",
      meta: { attempt: 1 },
    })
    .addAgent({
      agent: "supervisor",
      role: "reviewer",
      text: "Review of analysis: needs improvement. Compare round-trip efficiency, capital cost per kWh, and discharge duration across LFP, flow, iron-air, and thermal storage.",
      durationMs: 510,
      usage: { inputTokens: 492, outputTokens: 42 },
    })
    .addHandoff({
      from: "supervisor",
      to: "analysis",
      reason: "Retry 2/3 for analysis",
      meta: { attempt: 2 },
    })
    .addAgent({
      agent: "analysis",
      role: "analyst",
      text: [
        "### Comparative Storage Architecture Analysis",
        "- **Short Duration (1–4 hrs) — LFP & Sodium-Ion:** High round-trip efficiency (~85–90%) and rapid response make them unbeatable for daily solar duck-curve smoothing.",
        "- **Medium Duration (6–12 hrs) — Flow Batteries:** Decouple energy capacity (tank size) from power output, avoiding degradation over 15,000+ cycles.",
        "- **Multi-Day (24–100 hrs) — Iron-Air & Thermal:** Lower round-trip efficiency (~40–50% for iron-air), offset by ultra-low $/kWh material cost (~1/10th of lithium) for seasonal resilience and industrial process heat.",
      ].join("\n"),
      durationMs: 1470,
      usage: { inputTokens: 556, outputTokens: 174 },
      meta: { attempt: 2 },
    })
    .addHandoff({
      from: "analysis",
      to: "supervisor",
      reason: "Reviewing analysis output",
      meta: { attempt: 2 },
    })
    .addAgent({
      agent: "supervisor",
      role: "reviewer",
      text: "Review of analysis: adequate. Clearly maps efficiency and cost curves onto grid duration niches.",
      durationMs: 440,
      usage: { inputTokens: 748, outputTokens: 28 },
    })
    .addHandoff({
      from: "supervisor",
      to: "summary",
      reason: "Dispatching summary task",
      meta: { attempt: 1 },
    })
    .addAgent({
      agent: "summary",
      role: "summarizer",
      text: [
        "## Renewable Energy Storage: A Stacked Portfolio Approach",
        "",
        "No single storage technology solves every grid timescale. Instead, modern grids are deploying a **duration stack**:",
        "- **Daily cycling (1–4 hrs):** Low-cost LFP and emerging sodium-ion packs absorb midday solar peaks at ~85–90% efficiency.",
        "- **Overnight & heavy cycling (6–12 hrs):** Flow batteries provide non-degrading capacity where cycle life dominates economics.",
        "- **Multi-day backup & industry (24–100 hrs):** Iron-air batteries and thermal bricks trade efficiency for ultra-low capital cost per stored kWh.",
      ].join("\n"),
      durationMs: 1290,
      usage: { inputTokens: 712, outputTokens: 152 },
      meta: { attempt: 1 },
    })
    .addHandoff({
      from: "summary",
      to: "supervisor",
      reason: "Reviewing summary output",
      meta: { attempt: 1 },
    })
    .addAgent({
      agent: "supervisor",
      role: "reviewer",
      text: "Review of summary: adequate. Clear, well-structured takeaway capturing the duration-stack model.",
      durationMs: 420,
      usage: { inputTokens: 882, outputTokens: 26 },
    })
    .build({
      id: "supervisor-energy-storage",
      pattern: "supervisor",
      label: "Focused investigation",
      prompt:
        "Investigate the latest developments in renewable energy storage technologies",
      keywords: [
        "renewable",
        "energy",
        "storage",
        "battery",
        "solar",
        "grid",
        "iron-air",
      ],
    }),
];
