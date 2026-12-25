import { describe, it, expect } from "vitest";
import { parseIntent } from "../router-agent.js";

describe("parseIntent", () => {
  it("parses BILLING from exact match", () => {
    expect(parseIntent("BILLING")).toBe("BILLING");
  });

  it("parses TECHNICAL from exact match", () => {
    expect(parseIntent("TECHNICAL")).toBe("TECHNICAL");
  });

  it("parses GENERAL from exact match", () => {
    expect(parseIntent("GENERAL")).toBe("GENERAL");
  });

  it("handles lowercase input", () => {
    expect(parseIntent("billing")).toBe("BILLING");
    expect(parseIntent("technical")).toBe("TECHNICAL");
    expect(parseIntent("general")).toBe("GENERAL");
  });

  it("handles mixed case input", () => {
    expect(parseIntent("Billing")).toBe("BILLING");
    expect(parseIntent("Technical")).toBe("TECHNICAL");
  });

  it("trims whitespace", () => {
    expect(parseIntent("  BILLING  ")).toBe("BILLING");
    expect(parseIntent("\nTECHNICAL\n")).toBe("TECHNICAL");
  });

  it("extracts category from longer text", () => {
    expect(parseIntent("I think this is a BILLING question")).toBe("BILLING");
    expect(parseIntent("Category: TECHNICAL")).toBe("TECHNICAL");
  });

  it("defaults to GENERAL for unrecognized input", () => {
    expect(parseIntent("UNKNOWN")).toBe("GENERAL");
    expect(parseIntent("")).toBe("GENERAL");
    expect(parseIntent("something random")).toBe("GENERAL");
  });

  it("handles markdown and punctuation wrappers around exact categories", () => {
    expect(parseIntent("**BILLING**")).toBe("BILLING");
    expect(parseIntent("`TECHNICAL`.")).toBe("TECHNICAL");
    expect(parseIntent('"GENERAL"')).toBe("GENERAL");
    expect(parseIntent("_BILLING_")).toBe("BILLING");
    expect(parseIntent("__TECHNICAL__")).toBe("TECHNICAL");
    expect(parseIntent("Intent: __BILLING__.")).toBe("BILLING");
  });

  it("uses exact first-line match even when later lines mention other categories", () => {
    expect(parseIntent("TECHNICAL\nThis is not a BILLING issue.")).toBe("TECHNICAL");
    expect(parseIntent("BILLING\nUnlike TECHNICAL questions, this covers invoices.")).toBe("BILLING");
  });

  it("avoids negated categories", () => {
    expect(parseIntent("NOT BILLING, TECHNICAL")).toBe("TECHNICAL");
    expect(parseIntent("This is not a billing question; it is technical.")).toBe("TECHNICAL");
    expect(parseIntent("NON-BILLING TECHNICAL")).toBe("TECHNICAL");
    expect(parseIntent("Not billing but technical")).toBe("TECHNICAL");
    expect(parseIntent("TECHNICAL rather than BILLING")).toBe("TECHNICAL");
    expect(parseIntent("Not technical and not billing")).toBe("GENERAL");
    expect(parseIntent("Neither BILLING nor TECHNICAL")).toBe("GENERAL");
    expect(parseIntent("This isn’t BILLING; it’s TECHNICAL")).toBe("TECHNICAL");
    expect(parseIntent("NOT BILLING -- TECHNICAL")).toBe("TECHNICAL");
    expect(parseIntent("This is BILLING, unlike TECHNICAL")).toBe("BILLING");
    expect(parseIntent("TECHNICAL as opposed to BILLING")).toBe("TECHNICAL");
    expect(
      parseIntent("This is not a technical problem and is instead billing"),
    ).toBe("BILLING");
    expect(parseIntent("Not technical and is billing")).toBe("BILLING");
    expect(parseIntent("Not a technical issue instead billing")).toBe("BILLING");
    expect(parseIntent("TECHNICAL instead of BILLING")).toBe("TECHNICAL");
    expect(parseIntent("Instead of BILLING, this is TECHNICAL")).toBe("TECHNICAL");
  });

  it("matches standalone word tokens and ignores partial substrings", () => {
    expect(parseIntent("This is a technicality")).toBe("GENERAL");
    expect(parseIntent("Rebilling concerns only")).toBe("GENERAL");
    expect(parseIntent("Generally speaking, this is unknown")).toBe("GENERAL");
    expect(parseIntent("Check BILLING_ID in logs")).toBe("GENERAL");
  });

  it("picks the final non-negated category word in multi-category prose", () => {
    expect(parseIntent("Although it mentions BILLING, the intent is TECHNICAL")).toBe("TECHNICAL");
    expect(parseIntent("BILLING or TECHNICAL")).toBe("TECHNICAL");
  });
});
