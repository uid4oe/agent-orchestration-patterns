import { DemoTraceBuilder } from "./builder.ts";
import type { DemoTrace } from "./types.ts";

export const ROUTER_DEMO_TRACES: readonly DemoTrace[] = [
  new DemoTraceBuilder()
    .addAgent({
      agent: "router",
      role: "classifier",
      text: "BILLING",
      durationMs: 280,
      usage: { inputTokens: 118, outputTokens: 2 },
    })
    .addHandoff({
      from: "router",
      to: "billing",
      reason: "billing intent detected",
    })
    .addAgent({
      agent: "billing",
      role: "specialist",
      text: [
        "I can help get your invoice corrected right away.",
        "",
        "### Quick Verification Steps",
        "1. **Check the billing cycle** — confirm whether the charge reflects a prorated mid-cycle seat change or annual renewal.",
        "2. **Review line items** — compare the invoice PDF under **Settings → Billing → Invoices** against your active plan rate.",
        "3. **Spot duplicate authorizations** — pending card holds occasionally appear alongside settled charges and clear within 48 hours.",
        "",
        "### What I Need to Issue an Adjustment",
        "- Your **invoice number** (e.g., `INV-2026-0412`)",
        "- The **expected vs. billed amount**",
        "",
        "Once you share those details, I will audit the ledger entry and either issue an immediate credit memo or refund the difference to your original payment method within 3–5 business days.",
      ].join("\n"),
      durationMs: 1140,
      usage: { inputTokens: 148, outputTokens: 176 },
    })
    .build({
      id: "router-billing-invoice",
      pattern: "router",
      label: "Clean billing route",
      prompt: "My invoice shows the wrong amount",
      keywords: ["invoice", "amount", "billing", "charge", "payment", "wrong"],
    }),

  new DemoTraceBuilder()
    .addAgent({
      agent: "router",
      role: "classifier",
      text: "TECHNICAL",
      durationMs: 310,
      usage: { inputTokens: 121, outputTokens: 2 },
    })
    .addHandoff({
      from: "router",
      to: "technical",
      reason: "technical intent detected",
    })
    .addAgent({
      agent: "technical",
      role: "specialist",
      text: [
        "Let's isolate why the upload flow is crashing and get you unblocked.",
        "",
        "### Most Common Causes",
        "- **Payload size or MIME mismatch:** Files larger than **25 MB** or mislabeled binaries can exhaust client-side memory during preview generation.",
        "- **Stale service worker / cache:** An outdated chunk bundle can throw an uncaught exception when initializing the multipart uploader.",
        "- **Browser extension interference:** Ad or script blockers sometimes abort pre-signed upload `PUT` requests mid-flight.",
        "",
        "### Recommended Triage",
        "1. Try uploading a small plain-text test file (`< 1 MB`) in an **incognito window**.",
        "2. Open **DevTools → Console & Network** and check for a red `413 Payload Too Large`, `CORS`, or `Out of Memory` trace.",
        "3. Share your **OS, browser version, approximate file size, and console error**, and I'll provide an exact fix or escalate with a reproduction report.",
      ].join("\n"),
      durationMs: 1290,
      usage: { inputTokens: 156, outputTokens: 198 },
    })
    .build({
      id: "router-technical-upload",
      pattern: "router",
      label: "Technical issue",
      prompt: "The app crashes when I try to upload a file",
      keywords: ["crash", "upload", "file", "bug", "error", "technical", "app"],
    }),

  new DemoTraceBuilder()
    .addAgent({
      agent: "router",
      role: "classifier",
      text: "BILLING",
      durationMs: 295,
      usage: { inputTokens: 127, outputTokens: 2 },
    })
    .addHandoff({
      from: "router",
      to: "billing",
      reason: "billing intent detected",
    })
    .addAgent({
      agent: "billing",
      role: "specialist",
      text: [
        "I can handle both your **subscription cancellation** and your **prorated refund request**.",
        "",
        "### How Cancellation & Refunds Work",
        "- **Immediate vs. End-of-Term:** Canceling stops all future renewals immediately. You can choose to retain access through the current billing period or close the workspace today.",
        "- **Unused Months on Annual Plans:** Full unused months remaining on an annual commitment qualify for a prorated refund back to the original payment method.",
        "- **Data Export Window:** Read-only export access stays available for **30 days** after cancellation so your team can archive records.",
        "",
        "### Next Steps",
        "1. Confirm the **workspace email** and whether you prefer immediate termination or end-of-cycle cancellation.",
        "2. I will calculate the exact prorated refund amount, process the cancellation, and send a confirmation receipt within 1 business day.",
      ].join("\n"),
      durationMs: 1220,
      usage: { inputTokens: 162, outputTokens: 184 },
    })
    .build({
      id: "router-multi-intent-cancel",
      pattern: "router",
      label: "Complex multi-intent",
      prompt:
        "I want to cancel my subscription and get a refund for the remaining months",
      keywords: [
        "cancel",
        "subscription",
        "refund",
        "remaining",
        "months",
        "plan",
      ],
    }),
];
