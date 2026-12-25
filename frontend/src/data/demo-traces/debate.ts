import { DemoTraceBuilder } from "./builder.ts";
import type { DemoTrace } from "./types.ts";

export const DEBATE_DEMO_TRACES: readonly DemoTrace[] = [
  new DemoTraceBuilder()
    .addAgent({
      agent: "bull",
      role: "debater",
      text: [
        "### Round 1 — Case FOR a 5% Allocation",
        "- **Asymmetric Convexity:** Even at 5% weight, maximum downside is strictly capped while historical upside has meaningfully lifted risk-adjusted portfolio returns (Sharpe ratio).",
        "- **Uncorrelated Monetary Scarcity:** Bitcoin's fixed 21M supply schedule provides an independent hedge against long-term fiscal expansion and sovereign bond drawdowns.",
        "- **Institutional Infrastructure:** Regulated spot ETFs eliminate self-custody friction and allow disciplined quarterly rebalancing inside traditional brokerage accounts.",
      ].join("\n"),
      durationMs: 1320,
      usage: { inputTokens: 158, outputTokens: 136 },
      meta: { round: 1 },
    })
    .addHandoff({
      from: "bull",
      to: "bear",
      reason: "round 1",
      meta: { round: 1 },
    })
    .addAgent({
      agent: "bear",
      role: "debater",
      text: [
        "### Round 1 — Case AGAINST a 5% Allocation",
        "- **Volatility Dominates Risk Budget:** With annualized volatility 4–5× higher than investment-grade bonds, a 5% capital weight can contribute **15–20% of total portfolio variance**—violating a conservative mandate.",
        "- **Correlation Spikes in Crises:** During liquidity shocks (2020, 2022), Bitcoin fell sharply alongside equities rather than acting as a defensive safe haven.",
        "- **No Cash Flows:** Unlike Treasuries or dividend equities, Bitcoin produces zero intrinsic income to buffer retirement withdrawals.",
      ].join("\n"),
      durationMs: 1380,
      usage: { inputTokens: 326, outputTokens: 142 },
      meta: { round: 1 },
    })
    .addHandoff({
      from: "bear",
      to: "bull",
      reason: "next round",
      meta: { round: 1 },
    })
    .addAgent({
      agent: "bull",
      role: "debater",
      text: [
        "### Round 2 — Rebuttal",
        "The risk-budget critique assumes buy-and-hold drift. With **systematic rebalancing back to 5%**, volatility turns into a harvesting engine—automatically trimming after surges and buying dips. Meanwhile, bonds themselves suffered 20%+ drawdowns during 2022 inflation shocks, showing that relying solely on fixed income leaves conservative portfolios exposed to purchasing-power erosion.",
      ].join("\n"),
      durationMs: 1290,
      usage: { inputTokens: 512, outputTokens: 112 },
      meta: { round: 2 },
    })
    .addHandoff({
      from: "bull",
      to: "bear",
      reason: "round 2",
      meta: { round: 2 },
    })
    .addAgent({
      agent: "bear",
      role: "debater",
      text: [
        "### Round 2 — Counter-Rebuttal",
        "Rebalancing only works if investors hold conviction through **60–80% drawdowns**—behavioral data shows conservative clients typically capitulate near lows. For inflation protection without tail-risk shock, TIPS, short-duration Treasuries, and modest gold exposure deliver proven capital preservation at a fraction of the drawdown severity.",
      ].join("\n"),
      durationMs: 1260,
      usage: { inputTokens: 668, outputTokens: 108 },
      meta: { round: 2 },
    })
    .addHandoff({
      from: "bear",
      to: "judge",
      reason: "debate complete",
    })
    .addAgent({
      agent: "judge",
      role: "judge",
      text: [
        "## Verdict: **Bear Wins on Mandate Fit (Recommend 0%–2% Cap, Not 5%)**",
        "",
        "| Criterion | Bull | Bear | Notes |",
        "| --- | --- | --- | --- |",
        "| **Risk-Budget Fit** | 6/10 | **9/10** | 5% capital weight introduces outsized volatility for a conservative mandate |",
        "| **Diversification Logic** | **8/10** | 7/10 | Systematic rebalancing + spot ETFs strengthen the structural case |",
        "| **Behavioral Realism** | 6/10 | **8/10** | Deep drawdowns test conservative investors' staying power |",
        "",
        "**Decision:** Bull demonstrated why a small rebalanced sleeve can improve long-horizon efficiency, but Bear's risk-budget math is decisive for a *conservative* investor. A **5% allocation is too aggressive**; if included at all, size it at **1–2%** with strict rebalancing rules and a 5+ year horizon.",
      ].join("\n"),
      durationMs: 1620,
      usage: { inputTokens: 842, outputTokens: 214 },
    })
    .build({
      id: "debate-bitcoin-portfolio",
      pattern: "debate",
      label: "Classic investment thesis",
      prompt:
        "Should a conservative investor allocate 5% of their portfolio to Bitcoin?",
      keywords: [
        "bitcoin",
        "conservative",
        "investor",
        "portfolio",
        "allocate",
        "crypto",
      ],
    }),

  new DemoTraceBuilder()
    .addAgent({
      agent: "bull",
      role: "debater",
      text: [
        "### Round 1 — Case FOR AI Semiconductors",
        "- **Secular Infrastructure Build-Out:** Hyperscalers, enterprises, and sovereign clouds are still early in re-architecting data centers from general CPU compute to accelerated AI clusters.",
        "- **Deep Software & Packaging Moats:** Leading chipmakers pair silicon with mature compiler stacks, high-bandwidth memory supply, and advanced CoWoS packaging that rivals take years to match.",
        "- **Earnings Backing Multiples:** Unlike dot-com valuations, forward P/E ratios have frequently compressed as real cash-flow growth outpaced share prices.",
      ].join("\n"),
      durationMs: 1340,
      usage: { inputTokens: 162, outputTokens: 142 },
      meta: { round: 1 },
    })
    .addHandoff({
      from: "bull",
      to: "bear",
      reason: "round 1",
      meta: { round: 1 },
    })
    .addAgent({
      agent: "bear",
      role: "debater",
      text: [
        "### Round 1 — Case AGAINST at Current Valuations",
        "- **Classic Capex Cyclicality:** Hardware infrastructure spends surge ahead of end-user software ROI; if enterprise AI monetization lags, hyperscalers will digest inventory abruptly.",
        "- **Customer Concentration & Custom ASICs:** The top 4 cloud buyers represent outsized revenue share and are aggressively deploying internal TPUs and Trainium chips to defend margins.",
        "- **Priced for Perfection:** Peak gross margins (>70%) leave almost zero room for geopolitical export shocks or foundry bottlenecks.",
      ].join("\n"),
      durationMs: 1390,
      usage: { inputTokens: 336, outputTokens: 146 },
      meta: { round: 1 },
    })
    .addHandoff({
      from: "bear",
      to: "bull",
      reason: "next round",
      meta: { round: 1 },
    })
    .addAgent({
      agent: "bull",
      role: "debater",
      text: [
        "### Round 2 — Rebuttal",
        "Custom ASICs expand total silicon demand rather than wiping out merchant accelerators—especially as inference shifts toward reasoning-heavy workloads requiring flexible, programmable architectures. Every cloud provider still faces severe customer demand for standard GPU ecosystems.",
      ].join("\n"),
      durationMs: 1250,
      usage: { inputTokens: 524, outputTokens: 102 },
      meta: { round: 2 },
    })
    .addHandoff({
      from: "bull",
      to: "bear",
      reason: "round 2",
      meta: { round: 2 },
    })
    .addAgent({
      agent: "bear",
      role: "debater",
      text: [
        "### Round 2 — Counter-Rebuttal",
        "Even if inference volume explodes, hardware margins historically compress once workloads standardize and second-source silicon matures. Great technology can still deliver mediocre 5-year returns when purchased at cycle-peak multiples.",
      ].join("\n"),
      durationMs: 1240,
      usage: { inputTokens: 672, outputTokens: 96 },
      meta: { round: 2 },
    })
    .addHandoff({
      from: "bear",
      to: "judge",
      reason: "debate complete",
    })
    .addAgent({
      agent: "judge",
      role: "judge",
      text: [
        "## Verdict: **Narrow Bull Win — Selective Long-Term Bet With Valuation Discipline**",
        "",
        "| Criterion | Bull | Bear | Notes |",
        "| --- | --- | --- | --- |",
        "| **Structural Demand** | **9/10** | 7/10 | Multi-year compute transition backed by real cash flows |",
        "| **Margin & Cycle Risk** | 6/10 | **9/10** | Hyperscaler concentration & ASIC pressure are real headwinds |",
        "| **Risk/Reward Entry** | 7/10 | 7/10 | Depends heavily on position sizing & staggered entry |",
        "",
        "**Decision:** Secular AI compute demand supports a long-term allocation, **provided investors diversify across the stack** (silicon, packaging, memory, networking) and scale in incrementally rather than chasing peak multiples in a single name.",
      ].join("\n"),
      durationMs: 1580,
      usage: { inputTokens: 838, outputTokens: 204 },
    })
    .build({
      id: "debate-ai-semiconductors",
      pattern: "debate",
      label: "Tech valuation",
      prompt:
        "Is investing in AI semiconductor companies at current valuations a good long-term bet?",
      keywords: [
        "semiconductor",
        "chips",
        "valuations",
        "gpu",
        "investing",
        "tech",
      ],
    }),

  new DemoTraceBuilder()
    .addAgent({
      agent: "bull",
      role: "debater",
      text: [
        "### Round 1 — Case FOR Increasing Emerging Markets Allocation",
        "- **Compelling Valuation Spread:** Emerging market equities trade at a multi-decade discount to U.S. mega-cap indices while offering higher dividend yields.",
        "- **Demographic & Supply-Chain Tailwinds:** India, Vietnam, Mexico, and ASEAN economies benefit from young workforces, domestic consumption growth, and global manufacturing diversification.",
        "- **Currency & Rate Cycle Optionality:** Any stabilization or softening in U.S. real rates historically catalyzes substantial capital inflows into EM assets.",
      ].join("\n"),
      durationMs: 1310,
      usage: { inputTokens: 164, outputTokens: 144 },
      meta: { round: 1 },
    })
    .addHandoff({
      from: "bull",
      to: "bear",
      reason: "round 1",
      meta: { round: 1 },
    })
    .addAgent({
      agent: "bear",
      role: "debater",
      text: [
        "### Round 1 — Case AGAINST Increasing Allocation Broadly",
        "- **Index Concentration Trap:** Broad EM indices remain heavily skewed toward state-influenced sectors and slow-growth financials where shareholder return discipline is uneven.",
        "- **FX & Tariff Fragility:** Trade fragmentation, dollar strength, and local inflation shocks can erase solid local-currency earnings once translated back to USD.",
        "- **Governance Discount Is Often Earned:** Cheap multiples frequently persist for years when minority-shareholder protections lag developed markets.",
      ].join("\n"),
      durationMs: 1360,
      usage: { inputTokens: 342, outputTokens: 140 },
      meta: { round: 1 },
    })
    .addHandoff({
      from: "bear",
      to: "bull",
      reason: "next round",
      meta: { round: 1 },
    })
    .addAgent({
      agent: "bull",
      role: "debater",
      text: [
        "### Round 2 — Rebuttal",
        "Institutional investors aren't forced to buy cap-weighted legacy indices. Active mandates and **EM ex-SOE / quality-screened** allocations isolate high-ROIC private compounders across India, Taiwan's tech supply chain, and Latin American fintech—capturing growth without the state-owned governance drag.",
      ].join("\n"),
      durationMs: 1270,
      usage: { inputTokens: 526, outputTokens: 108 },
      meta: { round: 2 },
    })
    .addHandoff({
      from: "bull",
      to: "bear",
      reason: "round 2",
      meta: { round: 2 },
    })
    .addAgent({
      agent: "bear",
      role: "debater",
      text: [
        "### Round 2 — Counter-Rebuttal",
        "Notice the irony: the highest-quality EM niches (such as Indian large caps or Taiwan semiconductors) already trade at **developed-market multiples**, neutralizing Bull's cheap-valuation thesis while retaining currency and geopolitical risk.",
      ].join("\n"),
      durationMs: 1220,
      usage: { inputTokens: 678, outputTokens: 96 },
      meta: { round: 2 },
    })
    .addHandoff({
      from: "bear",
      to: "judge",
      reason: "debate complete",
    })
    .addAgent({
      agent: "judge",
      role: "judge",
      text: [
        "## Verdict: **Conditional Bull Win — Targeted Increase Only, Avoid Broad Index Overweights**",
        "",
        "| Criterion | Bull | Bear | Notes |",
        "| --- | --- | --- | --- |",
        "| **Valuation & Diversification** | **8/10** | 7/10 | Wide valuation gap vs. concentrated U.S. benchmarks |",
        "| **Macro & Governance Risk** | 6/10 | **8/10** | Broad EM indices carry real FX, tariff, and SOE drag |",
        "| **Implementation Precision** | **8/10** | 8/10 | Active quality screening narrows the discount but improves durability |",
        "",
        "**Decision:** A modest, **selective** increase in EM exposure is justified for diversification—focusing on cash-generative private firms and supply-chain beneficiaries rather than a blanket passive EM overweight.",
      ].join("\n"),
      durationMs: 1590,
      usage: { inputTokens: 848, outputTokens: 202 },
    })
    .build({
      id: "debate-emerging-markets",
      pattern: "debate",
      label: "Macro analysis",
      prompt:
        "Should institutional investors increase allocation to emerging markets in the current economic climate?",
      keywords: [
        "institutional",
        "emerging",
        "markets",
        "macro",
        "allocation",
        "economic",
      ],
    }),
];
