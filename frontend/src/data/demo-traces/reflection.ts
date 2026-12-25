import { DemoTraceBuilder } from "./builder.ts";
import type { DemoTrace } from "./types.ts";

export const REFLECTION_DEMO_TRACES: readonly DemoTrace[] = [
  new DemoTraceBuilder()
    .addAgent({
      agent: "generator",
      role: "content generator",
      text: [
        "## Draft 1: PlateSense AI — Ending Restaurant Food Waste",
        "",
        "Restaurants throw away tons of food every week, hurting both profits and the planet. **PlateSense AI** uses computer vision and smart analytics to track what gets wasted in kitchens and help chefs order better.",
        "",
        "Our platform installs easily in any kitchen, analyzes ingredients in real time, and sends helpful alerts to managers. With PlateSense, restaurants save money, operate sustainably, and delight eco-conscious diners. Join us in building a greener food industry!",
      ].join("\n"),
      durationMs: 1240,
      usage: { inputTokens: 156, outputTokens: 112 },
      meta: { iteration: 1 },
    })
    .addHandoff({
      from: "generator",
      to: "critic",
      reason: "iteration 1 — reviewing generated content",
      meta: { iteration: 1 },
    })
    .addAgent({
      agent: "critic",
      role: "content critic",
      text: [
        "### Critique (Iteration 1)",
        "- **Weaknesses:** Reads like a generic landing page—lacks concrete restaurant unit economics, margin impact, workflow friction details, and investor proof points.",
        "- **Actionable Fixes:** Quantify typical restaurant food-cost waste (4–10% of purchases on 3–5% net margins), explain zero-friction kitchen capture (bin-scale camera + POS sync), and give a crisp payback period and ask.",
        "",
        "```json",
        '{"verdict": "revise", "feedback": "Replace vague claims with concrete restaurant unit economics (4-10% food waste vs 3-5% margins), explain zero-friction kitchen workflow capture, and add payback period + market wedge."}',
        "```",
      ].join("\n"),
      durationMs: 920,
      usage: { inputTokens: 328, outputTokens: 138 },
      meta: { iteration: 1 },
    })
    .addHandoff({
      from: "critic",
      to: "generator",
      reason:
        "iteration 1 — revision needed: Replace vague claims with concrete restaurant unit economics (4-10% food waste vs 3-5% margins), explain zero-friction…",
      meta: { iteration: 1 },
    })
    .addAgent({
      agent: "generator",
      role: "content generator",
      text: [
        "## Revised Pitch: PlateSense AI — Turning Kitchen Waste Into Net Margin",
        "",
        "### The Pain Point",
        "The average full-service restaurant operates on **3–5% net margins** yet discards **4–10% of purchased ingredients** before they ever reach a guest—burning **$40K–$90K per location annually**.",
        "",
        "### The Product (Zero Workflow Friction)",
        "**PlateSense AI** clips an overhead vision sensor onto existing prep-line bins and syncs automatically with POS sales and supplier invoices. Staff never tap a screen: every discarded item is weighed, classified, and matched against prep batches in real time to generate next-morning **par-level ordering adjustments**.",
        "",
        "### Economics & Wedge",
        "- **Immediate ROI:** Pilot kitchens cut avoidable prep waste by **32% within 60 days**, delivering a **< 6-week payback** on a $399/month/location subscription.",
        "- **Go-to-Market:** Starting with 10–100 location regional hospitality groups where one GM decision unlocks dozens of sites with unified purchasing visibility.",
        "",
        "We're raising a **$2.5M Seed round** to scale from 18 pilot kitchens to 250 contracted locations across North America.",
      ].join("\n"),
      durationMs: 1640,
      usage: { inputTokens: 492, outputTokens: 228 },
      meta: { iteration: 2 },
    })
    .addHandoff({
      from: "generator",
      to: "critic",
      reason: "iteration 2 — reviewing generated content",
      meta: { iteration: 2 },
    })
    .addAgent({
      agent: "critic",
      role: "content critic",
      text: [
        "### Critique (Iteration 2)",
        "- **Strengths:** Compelling margin-to-waste framing, credible zero-friction hardware/POS design, concrete subscription & payback economics, and a focused multi-unit GTM wedge.",
        "- **Decision:** Meets investor-grade clarity, evidence, and persuasiveness criteria—exiting early after iteration 2.",
        "",
        "```json",
        '{"verdict": "pass", "feedback": "Strong revision with sharp restaurant unit economics, frictionless kitchen workflow, measurable ROI payback, and clear seed-stage wedge."}',
        "```",
      ].join("\n"),
      durationMs: 780,
      usage: { inputTokens: 742, outputTokens: 112 },
      meta: { iteration: 2 },
    })
    .build({
      id: "reflection-food-waste-pitch",
      pattern: "reflection",
      label: "Creative + structured",
      prompt:
        "Write a persuasive pitch for a startup that uses AI to reduce food waste in restaurants",
      keywords: [
        "pitch",
        "startup",
        "food",
        "waste",
        "restaurants",
        "persuasive",
      ],
    }),

  new DemoTraceBuilder()
    .addAgent({
      agent: "generator",
      role: "content generator",
      text: [
        "## Draft 1: Starting a Home Composting System",
        "",
        "Composting turns kitchen scraps into healthy soil. Pick a spot in your yard, get a bin, and mix green materials like fruit peels with brown materials like dry leaves. Turn the pile occasionally and keep it damp. After a few months, you'll have compost ready for your garden!",
      ].join("\n"),
      durationMs: 1120,
      usage: { inputTokens: 148, outputTokens: 86 },
      meta: { iteration: 1 },
    })
    .addHandoff({
      from: "generator",
      to: "critic",
      reason: "iteration 1 — reviewing generated content",
      meta: { iteration: 1 },
    })
    .addAgent({
      agent: "critic",
      role: "content critic",
      text: [
        "### Critique (Iteration 1)",
        "- **Gaps:** Too brief to be a comprehensive guide—omits exact brown-to-green ratios, apartment/indoor options, clear do-not-compost warnings, and troubleshooting for odor or pests.",
        "",
        "```json",
        '{"verdict": "revise", "feedback": "Add exact 3:1 brown-to-green ratio, bin choices (yard vs apartment), explicit avoid list, maintenance cadence, and an odor/moisture troubleshooting guide."}',
        "```",
      ].join("\n"),
      durationMs: 860,
      usage: { inputTokens: 294, outputTokens: 108 },
      meta: { iteration: 1 },
    })
    .addHandoff({
      from: "critic",
      to: "generator",
      reason:
        "iteration 1 — revision needed: Add exact 3:1 brown-to-green ratio, bin choices (yard vs apartment), explicit avoid list, maintenance cadence, and an…",
      meta: { iteration: 1 },
    })
    .addAgent({
      agent: "generator",
      role: "content generator",
      text: [
        "## Complete Guide to Starting a Home Composting System",
        "",
        "### 1. Choose the Right Setup",
        "- **Backyard (3×3 ft bin or tumbler):** Best for yards with leaves and garden clippings; reaches hot composting temperatures quickly.",
        "- **Balcony or Apartment (Worm bin / Bokashi):** Compact, odor-controlled systems suited for kitchen scraps without soil contact.",
        "",
        "### 2. Follow the 3:1 Brown-to-Green Ratio",
        "- **Browns (Carbon — 3 parts by volume):** Shredded cardboard, dry leaves, paper towels, sawdust.",
        "- **Greens (Nitrogen — 1 part by volume):** Fruit/veg peels, coffee grounds, crushed eggshells, fresh grass clippings.",
        "- **Avoid:** Meat, dairy, cooking oils, pet waste, and diseased plants (attract pests or harbor pathogens).",
        "",
        "### 3. Maintenance & Troubleshooting",
        "- **Moisture:** Should feel like a **wrung-out sponge**; water lightly if dusty.",
        "- **Aeration:** Turn every **1–2 weeks** to supply oxygen and speed breakdown (finished dark, earthy humus in 8–16 weeks).",
        "- **Smells sour or ammonia-like?** Too wet or too many greens—mix in dry shredded cardboard and turn thoroughly.",
      ].join("\n"),
      durationMs: 1680,
      usage: { inputTokens: 438, outputTokens: 242 },
      meta: { iteration: 2 },
    })
    .addHandoff({
      from: "generator",
      to: "critic",
      reason: "iteration 2 — reviewing generated content",
      meta: { iteration: 2 },
    })
    .addAgent({
      agent: "critic",
      role: "content critic",
      text: [
        "### Critique (Iteration 2)",
        "- **Strengths:** Complete, practical, covers both backyard and apartment setups, gives actionable ratios, safety exclusions, and odor troubleshooting.",
        "",
        "```json",
        '{"verdict": "pass", "feedback": "Comprehensive, practical, and well-structured guide covering setup options, 3:1 carbon-nitrogen balance, exclusions, and troubleshooting."}',
        "```",
      ].join("\n"),
      durationMs: 740,
      usage: { inputTokens: 702, outputTokens: 96 },
      meta: { iteration: 2 },
    })
    .build({
      id: "reflection-home-composting",
      pattern: "reflection",
      label: "How-to content",
      prompt: "Write a comprehensive guide to starting a home composting system",
      keywords: [
        "composting",
        "home",
        "guide",
        "garden",
        "soil",
        "greens",
        "browns",
      ],
    }),

  new DemoTraceBuilder()
    .addAgent({
      agent: "generator",
      role: "content generator",
      text: [
        "## Draft 1: Hybrid Remote Work Policy",
        "",
        "Starting next quarter, employees may work from home two days a week and come to the office three days a week. Managers will coordinate schedules with their teams, and everyone should stay available on Slack during core business hours. We will review the policy after six months.",
      ].join("\n"),
      durationMs: 1180,
      usage: { inputTokens: 152, outputTokens: 84 },
      meta: { iteration: 1 },
    })
    .addHandoff({
      from: "generator",
      to: "critic",
      reason: "iteration 1 — reviewing generated content",
      meta: { iteration: 1 },
    })
    .addAgent({
      agent: "critic",
      role: "content critic",
      text: [
        "### Critique (Iteration 1)",
        "- **Gaps:** Too vague for executive adoption—lacks clear team anchor-day alignment, remote-first meeting etiquette, equipment/stipend policy, exception process, and measurable success metrics for the 6-month review.",
        "",
        "```json",
        '{"verdict": "revise", "feedback": "Define shared anchor days vs flexible days, remote-first meeting norms, home-office stipend & security standards, exception governance, and measurable 6-month KPIs."}',
        "```",
      ].join("\n"),
      durationMs: 890,
      usage: { inputTokens: 304, outputTokens: 114 },
      meta: { iteration: 1 },
    })
    .addHandoff({
      from: "critic",
      to: "generator",
      reason:
        "iteration 1 — revision needed: Define shared anchor days vs flexible days, remote-first meeting norms, home-office stipend & security standards…",
      meta: { iteration: 1 },
    })
    .addAgent({
      agent: "generator",
      role: "content generator",
      text: [
        "## Policy Recommendation: Structured Hybrid Work Model",
        "",
        "### 1. Schedule & Anchor Days",
        "- **Team Anchor Days (Tue–Thu):** Dedicated to collaborative design reviews, mentoring, and cross-functional planning.",
        "- **Focus Remote Days (Mon & Fri):** Protected for deep individual work and async execution.",
        "- **Core Collaboration Window:** 10:00 AM–3:00 PM local team time for synchronous meetings; all other hours remain flexible.",
        "",
        "### 2. Fairness & Operating Norms",
        "- **Remote-First Meetings:** If even one attendee joins remotely, every participant uses individual video and written decision notes to prevent proximity bias.",
        "- **Equipment & Security:** One-time **$750 home-office stipend** plus company-managed endpoint encryption and VPN compliance.",
        "- **Exceptions:** Full-remote accommodations handled through People Ops + VP approval using documented role criteria.",
        "",
        "### 3. 6-Month Evaluation Metrics",
        "Measure quarterly **eNPS / retention**, **sprint delivery predictability**, **office peak utilization**, and **promotion parity** between hybrid and approved remote employees.",
      ].join("\n"),
      durationMs: 1690,
      usage: { inputTokens: 454, outputTokens: 248 },
      meta: { iteration: 2 },
    })
    .addHandoff({
      from: "generator",
      to: "critic",
      reason: "iteration 2 — reviewing generated content",
      meta: { iteration: 2 },
    })
    .addAgent({
      agent: "critic",
      role: "content critic",
      text: [
        "### Critique (Iteration 2)",
        "- **Strengths:** Executive-ready structure with clear operational norms, anti-proximity-bias safeguards, explicit stipends/security, and objective 6-month KPIs.",
        "",
        "```json",
        '{"verdict": "pass", "feedback": "Decision-ready policy recommendation addressing anchor coordination, remote-first equity, security/equipment, governance, and measurable KPIs."}',
        "```",
      ].join("\n"),
      durationMs: 760,
      usage: { inputTokens: 724, outputTokens: 98 },
      meta: { iteration: 2 },
    })
    .build({
      id: "reflection-hybrid-policy",
      pattern: "reflection",
      label: "Professional writing",
      prompt:
        "Draft a company policy recommendation for transitioning to a hybrid remote work model",
      keywords: [
        "policy",
        "company",
        "recommendation",
        "hybrid",
        "remote",
        "transitioning",
      ],
    }),
];
