import { DemoTraceBuilder } from "./builder.ts";
import type { DemoTrace } from "./types.ts";

export const SWARM_DEMO_TRACES: readonly DemoTrace[] = [
  new DemoTraceBuilder()
    .addAgent({
      agent: "triage",
      role: "triage",
      text: "I see you have two urgent issues: a **duplicate charge on your last invoice** and a **dashboard loading error**. Let's get the billing correction started first—I'm connecting you with our Billing specialist, who will loop in Technical Support right afterward so you don't have to repeat yourself.",
      durationMs: 640,
      usage: { inputTokens: 142, outputTokens: 64 },
    })
    .addHandoff({
      from: "triage",
      to: "billing",
      reason: "triage handed off to billing",
      meta: { iteration: 1 },
    })
    .addAgent({
      agent: "billing",
      role: "specialist",
      text: [
        "Thanks for your patience—I've reviewed the duplicate charge scenario.",
        "",
        "### Billing Resolution",
        "- **Duplicate Charge Reversal:** If two identical transactions posted within 24 hours, the secondary charge is flagged as a retry duplicate and refunded in full (3–5 business days to clear on your statement).",
        "- **Account Entitlement Check:** A billing retry glitch can occasionally toggle workspace status into a temporary payment-pending lock—I've noted that context for Support.",
        "",
        "Passing you over to Technical Support now to get your dashboard loading cleanly.",
      ].join("\n"),
      durationMs: 1180,
      usage: { inputTokens: 256, outputTokens: 124 },
    })
    .addHandoff({
      from: "billing",
      to: "support",
      reason: "billing handed off to support",
      meta: { iteration: 2 },
    })
    .addAgent({
      agent: "support",
      role: "specialist",
      text: [
        "I have the full handoff from Billing—let's get your dashboard back online right away.",
        "",
        "### Dashboard Recovery Steps",
        "1. **Refresh your auth session:** Sign out and sign back in so your browser fetches a fresh workspace entitlement token (stale tokens cached during a billing retry can cause an infinite spinner).",
        "2. **Clear site cache for the app origin:** Open **DevTools → Application → Storage → Clear site data** and reload.",
        "3. **Verify API status:** If the screen still stays blank, share any `403` or `5xx` entry from the **Network** tab and I'll clear the workspace cache from our side immediately.",
      ].join("\n"),
      durationMs: 1260,
      usage: { inputTokens: 432, outputTokens: 146 },
    })
    .build({
      id: "swarm-billing-to-support",
      pattern: "swarm",
      label: "Multi-hop (billing → technical)",
      prompt:
        "I was charged twice on my last invoice, and now my dashboard won't load either",
      keywords: [
        "charged",
        "twice",
        "invoice",
        "dashboard",
        "load",
        "billing",
        "support",
      ],
    }),

  new DemoTraceBuilder()
    .addAgent({
      agent: "triage",
      role: "triage",
      text: "Welcome aboard! Picking the right plan depends on your team size and feature needs, so I'm bringing in our Sales specialist to walk you through the options cleanly.",
      durationMs: 560,
      usage: { inputTokens: 134, outputTokens: 42 },
    })
    .addHandoff({
      from: "triage",
      to: "sales",
      reason: "triage handed off to sales",
      meta: { iteration: 1 },
    })
    .addAgent({
      agent: "sales",
      role: "specialist",
      text: [
        "Welcome! Here's a quick breakdown to help you match your workload to the right tier:",
        "",
        "| Plan | Best For | Key Highlights |",
        "| --- | --- | --- |",
        "| **Starter** | Solo builders & prototypes | Up to 3 seats, core workflows, email support |",
        "| **Pro** | Growing product teams | Unlimited projects, role permissions, priority support, API webhooks |",
        "| **Enterprise** | Regulated or large orgs | SSO/SAML, audit logs, custom SLAs, dedicated onboarding |",
        "",
        "If you're still exploring, starting on **Starter** or a **14-day Pro trial** keeps things risk-free—you can upgrade mid-cycle with automatic proration. How many teammates are joining, and do you need SSO or webhooks?",
      ].join("\n"),
      durationMs: 1220,
      usage: { inputTokens: 218, outputTokens: 162 },
    })
    .build({
      id: "swarm-triage-to-sales",
      pattern: "swarm",
      label: "Vague → routed to sales",
      prompt: "Hi, I just signed up and I'm not sure what plan I need",
      keywords: ["signed", "plan", "pricing", "tier", "sales", "starter", "pro"],
    }),

  new DemoTraceBuilder()
    .addAgent({
      agent: "triage",
      role: "triage",
      text: "Let's fix your current invoice discrepancy first so your billing balance is spotless before we process an upgrade. I'll hand you to Billing, and they'll bring Sales right in for the plan switch.",
      durationMs: 610,
      usage: { inputTokens: 138, outputTokens: 48 },
    })
    .addHandoff({
      from: "triage",
      to: "billing",
      reason: "triage handed off to billing",
      meta: { iteration: 1 },
    })
    .addAgent({
      agent: "billing",
      role: "specialist",
      text: [
        "Good call checking the invoice before upgrading—any open adjustment carries over cleanly once corrected.",
        "",
        "### Invoice Audit Plan",
        "- I'll reconcile seat count and add-on usage on your current billing statement and apply a **credit adjustment** directly to your workspace balance.",
        "- That credit will automatically offset the prorated cost of your upcoming tier upgrade.",
        "",
        "Handing you to Sales now to quote the upgrade options with your credit applied.",
      ].join("\n"),
      durationMs: 1090,
      usage: { inputTokens: 232, outputTokens: 104 },
    })
    .addHandoff({
      from: "billing",
      to: "sales",
      reason: "billing handed off to sales",
      meta: { iteration: 2 },
    })
    .addAgent({
      agent: "sales",
      role: "specialist",
      text: [
        "I have Billing's note about applying your invoice credit toward the upgrade.",
        "",
        "### Seamless Upgrade Path",
        "1. **Automatic Proration:** Upgrading mid-cycle charges only the difference for the remaining days—and applies Billing's credit first.",
        "2. **Annual Discount:** Switching to annual billing on **Pro** saves **20%** while locking in your seat rate for 12 months.",
        "3. **Zero Downtime:** All existing data, API keys, and team roles transfer instantly the moment you confirm the new tier.",
        "",
        "Let me know how many seats you need and whether you'd like monthly or annual billing, and I'll send an exact quote.",
      ].join("\n"),
      durationMs: 1190,
      usage: { inputTokens: 386, outputTokens: 148 },
    })
    .build({
      id: "swarm-billing-to-sales",
      pattern: "swarm",
      label: "Billing + sales chain",
      prompt: "I'd like to upgrade my plan but my current invoice seems wrong",
      keywords: [
        "upgrade",
        "plan",
        "invoice",
        "wrong",
        "billing",
        "sales",
        "credit",
      ],
    }),
];
