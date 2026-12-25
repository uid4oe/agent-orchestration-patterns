import { DemoTraceBuilder } from "./builder.ts";
import type { DemoTrace } from "./types.ts";

export const PIPELINE_DEMO_TRACES: readonly DemoTrace[] = [
  new DemoTraceBuilder()
    .addAgent({
      agent: "researcher",
      role: "research expert",
      text: [
        "### Research Brief: WebAssembly (Wasm) in Modern Web Development",
        "- **Core Execution Model:** Portable binary instruction format compiled from Rust, C/C++, Go, and Zig, running inside a memory-safe browser sandbox at near-native speed.",
        "- **Production Proof Points:** Figma (C++ 2D rendering engine), Adobe Photoshop Web, Google Earth, and DuckDB-Wasm running full analytical SQL inside a browser tab.",
        "- **Recent Spec Milestones:** **WasmGC** (enabling Kotlin, Dart, and Java without shipping bulky runtime garbage collectors), **SIMD** for media/ML workloads, and the **Component Model + WASI 0.2** for cross-language composability.",
        "- **Key Constraints:** No direct DOM access (requires JS bridge), linear memory serialization overhead for chatty calls, and binary payload download size.",
      ].join("\n"),
      durationMs: 1320,
      usage: { inputTokens: 144, outputTokens: 168 },
    })
    .addHandoff({
      from: "researcher",
      to: "writer",
      reason: "passing to next stage",
    })
    .addAgent({
      agent: "writer",
      role: "content writer",
      text: [
        "## Why WebAssembly Is Quietly Reshaping the Web Platform",
        "",
        "For decades, JavaScript held a monopoly on browser execution. **WebAssembly (Wasm)** breaks that constraint—not by replacing JavaScript, but by giving web teams a near-native co-processor right inside the browser sandbox.",
        "",
        "### From Toys to Desktop-Class Apps",
        "Applications once thought impossible on the web now ship as URLs. Figma compiles its C++ vector engine to Wasm for silky-smooth canvas rendering, Photoshop runs image filters locally without server round-trips, and DuckDB-Wasm executes multi-million-row SQL queries directly in browser memory.",
        "",
        "### Beyond C++ and Rust",
        "With **WasmGC** and **SIMD** now broadly supported, managed languages like Kotlin and Dart can target the web without shipping massive custom runtimes. Meanwhile, the emerging **Component Model** lets modules written in different languages interoperate cleanly.",
        "",
        "### Where to Use It (and Where Not To)",
        "Wasm shines for compute-heavy kernels: video codecs, CAD engines, cryptography, and local AI inference. Because crossing the JS–Wasm boundary still carries serialization cost, everyday UI layout and DOM updates remain firmly JavaScript's domain.",
      ].join("\n"),
      durationMs: 1780,
      usage: { inputTokens: 412, outputTokens: 238 },
    })
    .addHandoff({
      from: "writer",
      to: "editor",
      reason: "passing to next stage",
    })
    .addAgent({
      agent: "editor",
      role: "editor",
      text: [
        "## WebAssembly in Production: The Web's Near-Native Co-Processor",
        "",
        "JavaScript built the interactive web, yet compute-intensive software—video editors, CAD tools, analytical databases—long remained trapped on the desktop. **WebAssembly (Wasm)** bridges that divide by running portable, sandboxed binaries from Rust, C++, Go, and Kotlin alongside JavaScript at near-native speed.",
        "",
        "### Proven at Desktop Scale",
        "Wasm is no longer experimental. **Figma** renders complex design graphs through a C++ Wasm core, **Photoshop Web** applies pixel filters locally without server latency, and **DuckDB-Wasm** runs columnar SQL analytics directly inside a browser tab.",
        "",
        "### What Changed Recently",
        "- **WasmGC** lets garbage-collected languages compile small bundles without bundling an entire VM.",
        "- **SIMD** unlocks vectorized audio, image, and edge-ML workloads.",
        "- **The Component Model & WASI** extend Wasm beyond browsers into portable edge plugins.",
        "",
        "### Choosing the Right Boundary",
        "Use Wasm for sustained CPU kernels (codecs, parsers, physics, cryptography) and keep UI orchestration in JavaScript. Minimizing chatty JS–Wasm boundary calls is the difference between a 10× speedup and unnecessary complexity.",
      ].join("\n"),
      durationMs: 1490,
      usage: { inputTokens: 734, outputTokens: 236 },
    })
    .build({
      id: "pipeline-wasm-blog",
      pattern: "pipeline",
      label: "Standard blog post",
      prompt:
        "Write a blog post about WebAssembly and its impact on web development",
      keywords: ["webassembly", "wasm", "blog", "web", "development", "browser"],
    }),

  new DemoTraceBuilder()
    .addAgent({
      agent: "researcher",
      role: "research expert",
      text: [
        "### Research Brief: Edge Computing vs. Cloud Computing",
        "- **Latency & Bandwidth:** Edge nodes execute within 5–20 ms of users/devices and filter raw telemetry locally; centralized clouds typically add 40–150 ms round-trip latency.",
        "- **Compute & State:** Cloud regions offer elastic GPUs, massive multi-TB databases, and strong consistency; edge workers favor lightweight, stateless compute and read-heavy caches.",
        "- **Operational Model:** Cloud simplifies deployment into a handful of regions; edge increases fleet observability, cold-start tuning, and geo-distributed data consistency challenges.",
        "- **Hybrid Reality:** Modern architectures combine both—routing auth, A/B flags, and caching to the edge while anchoring transactional writes and ML training in core cloud regions.",
      ].join("\n"),
      durationMs: 1260,
      usage: { inputTokens: 138, outputTokens: 158 },
    })
    .addHandoff({
      from: "researcher",
      to: "writer",
      reason: "passing to next stage",
    })
    .addAgent({
      agent: "writer",
      role: "content writer",
      text: [
        "## Edge Computing vs. Cloud Computing: Architecting for Physics",
        "",
        "Choosing between edge and cloud isn't an either-or decision—it's a placement strategy driven by latency, state, and cost.",
        "",
        "| Dimension | Edge Computing | Centralized Cloud |",
        "| --- | --- | --- |",
        "| **Latency** | 5–20 ms near the user | 40–150 ms regional round-trip |",
        "| **State & Storage** | Read caches, KV replicas | Full ACID databases, data lakes |",
        "| **Compute Ceiling** | Lightweight, short-lived | Elastic GPUs, heavy batch jobs |",
        "",
        "### When Edge Wins",
        "Authentication checks, personalization headers, IoT sensor aggregation, and CDN-level routing benefit dramatically from running milliseconds away from the caller.",
        "",
        "### When Cloud Wins",
        "Multi-table transactional writes, large-model training, and analytics pipelines thrive where compute sits adjacent to authoritative storage.",
        "",
        "### The Hybrid Pattern",
        "High-performing teams push stateless routing and caching to the edge while keeping complex writes and deep compute in regional cloud clusters.",
      ].join("\n"),
      durationMs: 1690,
      usage: { inputTokens: 394, outputTokens: 224 },
    })
    .addHandoff({
      from: "writer",
      to: "editor",
      reason: "passing to next stage",
    })
    .addAgent({
      agent: "editor",
      role: "editor",
      text: [
        "## Edge vs. Cloud Computing: Placing Workloads Where Physics Favors Them",
        "",
        "Modern distributed systems rarely choose exclusively between edge and cloud. Instead, engineers partition each request by **latency sensitivity** and **data gravity**.",
        "",
        "| Dimension | Edge Nodes | Core Cloud Regions |",
        "| --- | --- | --- |",
        "| **Typical Latency** | 5–20 ms | 40–150 ms |",
        "| **Best Data Pattern** | Read-heavy caches & replicated KV | Authoritative ACID writes & warehouses |",
        "| **Compute Profile** | Short-lived, low-memory workers | Elastic clusters & GPU fleets |",
        "",
        "### Rule of Thumb for Teams",
        "- **Run at the edge** when a request needs immediate answers without cross-region joins (JWT validation, feature flags, IoT pre-filtering).",
        "- **Run in the cloud** when consistency, heavy compute, or large datasets dominate (checkout transactions, search indexing, model training).",
        "",
        "The winning architecture treats the edge as an intelligent front door—eliminating unnecessary round-trips—while relying on core cloud regions as the durable system of record.",
      ].join("\n"),
      durationMs: 1410,
      usage: { inputTokens: 696, outputTokens: 218 },
    })
    .build({
      id: "pipeline-edge-cloud",
      pattern: "pipeline",
      label: "Comparison piece",
      prompt:
        "Write a technical article about edge computing vs cloud computing",
      keywords: ["edge", "cloud", "computing", "article", "latency", "compare"],
    }),

  new DemoTraceBuilder()
    .addAgent({
      agent: "researcher",
      role: "research expert",
      text: [
        "### Research Timeline: Programming Languages (1950s–Today)",
        "- **1950s (Machine Abstraction):** Fortran (1957) proved compiled high-level code could rival hand-tuned assembly; Lisp (1958) introduced recursion, garbage collection, and symbolic computation.",
        "- **1970s (Structured & Systems):** C (1972) brought portable systems programming; Smalltalk pioneered object-oriented messaging; SQL formalized declarative querying.",
        "- **1990s (Managed & Web Era):** Java (JVM portability), Python (readability & scripting), and JavaScript (ubiquitous browser execution) prioritized developer productivity.",
        "- **2010s–Today (Safety & Ergonomics):** Rust (ownership without GC), TypeScript (gradual static typing for JS), Go (simple concurrency), and Swift/Kotlin modernized safety and tooling.",
      ].join("\n"),
      durationMs: 1350,
      usage: { inputTokens: 146, outputTokens: 172 },
    })
    .addHandoff({
      from: "researcher",
      to: "writer",
      reason: "passing to next stage",
    })
    .addAgent({
      agent: "writer",
      role: "content writer",
      text: [
        "## Seventy Years of Programming Languages: From Bare Metal to Safe Abstractions",
        "",
        "Every decade of language design answers the bottleneck of its era—first precious CPU cycles, then human comprehension, and today large-scale correctness.",
        "",
        "### 1950s–1970s: Escaping Assembly",
        "**Fortran** convinced skeptics that compilers could generate fast numeric code, while **Lisp** planted the seeds of functional programming and garbage collection. In the 1970s, **C** unlocked portable operating systems and **SQL** shifted data access from imperative loops to declarative intent.",
        "",
        "### 1990s: Portability and Productivity",
        "As hardware grew cheaper than engineering hours, **Java**, **Python**, and **JavaScript** traded raw memory control for rapid iteration, managed memory, and cross-platform reach.",
        "",
        "### Modern Era: Safety Without Sacrifice",
        "Today's languages aim to eliminate entire classes of runtime bugs at compile time. **Rust** guarantees memory safety without a garbage collector, **TypeScript** layers structural types onto the web's runtime, and **Go** streamlines network concurrency.",
      ].join("\n"),
      durationMs: 1740,
      usage: { inputTokens: 428, outputTokens: 218 },
    })
    .addHandoff({
      from: "writer",
      to: "editor",
      reason: "passing to next stage",
    })
    .addAgent({
      agent: "editor",
      role: "editor",
      text: [
        "## How Programming Languages Evolved: From Hardware Constraints to Human Safety",
        "",
        "Across seven decades, programming languages have tracked one steady shift: moving complexity out of the programmer's head and into the compiler.",
        "",
        "1. **1950s — Raising the Floor:** *Fortran* demonstrated high-level compilation at machine speed, while *Lisp* introduced garbage collection and code-as-data.",
        "2. **1970s — Portable Foundations:** *C* made operating systems portable across hardware, *Smalltalk* shaped object-oriented design, and *SQL* popularized declarative queries.",
        "3. **1990s — Velocity at Scale:** *Java*, *Python*, and *JavaScript* prioritized cross-platform reach and developer speed as hardware outpaced human time.",
        "4. **2010s–Today — Zero-Cost Guardrails:** *Rust* enforces memory safety at compile time, *TypeScript* brings static confidence to dynamic web codebases, and *Go* makes concurrent services approachable.",
        "",
        "What began as notation for instructing machines has matured into tooling for coordinating large teams safely over decades.",
      ].join("\n"),
      durationMs: 1460,
      usage: { inputTokens: 730, outputTokens: 214 },
    })
    .build({
      id: "pipeline-language-evolution",
      pattern: "pipeline",
      label: "Historical scope",
      prompt:
        "Write an article about the evolution of programming languages from the 1950s to today",
      keywords: [
        "evolution",
        "programming",
        "languages",
        "1950s",
        "history",
        "fortran",
      ],
    }),
];
