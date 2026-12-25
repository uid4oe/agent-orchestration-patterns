import { describe, it, expect } from "vitest";
import {
  extractJsonObject,
  isRecord,
  MAX_CANDIDATE_SPANS,
} from "../json/extract-json.js";

describe("isRecord", () => {
  it("returns true for plain objects", () => {
    expect(isRecord({})).toBe(true);
    expect(isRecord({ a: 1, b: "two" })).toBe(true);
  });

  it("returns false for primitives, null, and arrays", () => {
    expect(isRecord(null)).toBe(false);
    expect(isRecord(undefined)).toBe(false);
    expect(isRecord([])).toBe(false);
    expect(isRecord([1, 2])).toBe(false);
    expect(isRecord("string")).toBe(false);
    expect(isRecord(42)).toBe(false);
    expect(isRecord(true)).toBe(false);
  });
});

describe("extractJsonObject", () => {
  it("parses direct JSON objects with surrounding whitespace", () => {
    expect(extractJsonObject('  \n {"score": 0.9, "ok": true} \n ')).toEqual({
      score: 0.9,
      ok: true,
    });
  });

  it("returns null for empty input, non-object JSON, or plain prose", () => {
    expect(extractJsonObject("")).toBeNull();
    expect(extractJsonObject("   ")).toBeNull();
    expect(extractJsonObject("[1, 2, 3]")).toBeNull();
    expect(extractJsonObject('"just a string"')).toBeNull();
    expect(extractJsonObject("42")).toBeNull();
    expect(extractJsonObject("null")).toBeNull();
    expect(extractJsonObject("No JSON here at all.")).toBeNull();
  });

  it("extracts JSON from markdown fenced blocks (json, JSON, and bare)", () => {
    expect(
      extractJsonObject('Result:\n```json\n{"score": 0.85}\n```'),
    ).toEqual({ score: 0.85 });

    expect(
      extractJsonObject('Result:\n```JSON\n{"score": 0.75}\n```'),
    ).toEqual({ score: 0.75 });

    expect(
      extractJsonObject('Result:\n```\n{"score": 0.65}\n```'),
    ).toEqual({ score: 0.65 });
  });

  it("checks multiple fenced blocks from last to first so earlier code snippets do not break extraction", () => {
    const text = [
      "Here is the code I reviewed:",
      "```ts",
      "function demo() { return { a: 1 }; }",
      "```",
      "And here is my verdict:",
      "```json",
      '{"verdict": "pass", "feedback": "Looks solid"}',
      "```",
    ].join("\n");

    expect(extractJsonObject(text)).toEqual({
      verdict: "pass",
      feedback: "Looks solid",
    });
  });

  it("applies predicate across fenced blocks and prose candidates", () => {
    const multiFence = [
      "```json",
      '{"verdict": "pass", "feedback": "good"}',
      "```",
      "```json",
      '{"unrelated": true}',
      "```",
    ].join("\n");

    const hasVerdict = (obj: Record<string, unknown>): boolean =>
      typeof obj["verdict"] === "string";

    expect(extractJsonObject(multiFence, hasVerdict)).toEqual({
      verdict: "pass",
      feedback: "good",
    });

    const multiProse =
      'Note: {"meta": 1}. Final answer: {"verdict": "fail", "feedback": "needs work"}.';
    expect(extractJsonObject(multiProse, hasVerdict)).toEqual({
      verdict: "fail",
      feedback: "needs work",
    });

    expect(extractJsonObject('{"only": "other"}', hasVerdict)).toBeNull();
  });

  it("extracts JSON from prose when string values contain braces and escaped quotes/backslashes", () => {
    const text =
      'Here is my review: {"score": 0.8, "feedback": "Fix `function foo() { return { x: 1 }; }` and \\"quoted {braces}\\" ending with \\\\"} Hope that helps!';

    expect(extractJsonObject(text)).toEqual({
      score: 0.8,
      feedback: 'Fix `function foo() { return { x: 1 }; }` and "quoted {braces}" ending with \\',
    });
  });

  it("skips invalid brace blocks in prose before valid JSON", () => {
    const text =
      'Ignore {not valid json} and read {"score": 0.9, "reasoning": "clear"} carefully.';

    expect(extractJsonObject(text)).toEqual({
      score: 0.9,
      reasoning: "clear",
    });
  });

  it("recovers when an unmatched opening brace appears earlier in prose", () => {
    const text =
      'Note: stray { in prose. Actual result: {"score": 0.7, "reasoning": "ok"}';

    expect(extractJsonObject(text)).toEqual({
      score: 0.7,
      reasoning: "ok",
    });
  });

  it("prefers top-level outer object over nested child objects", () => {
    const text =
      'Summary: {"outer": {"inner": 1}, "score": 0.95} done.';

    expect(extractJsonObject(text)).toEqual({
      outer: { inner: 1 },
      score: 0.95,
    });
  });

  it("ignores stray double quotes in prose outside JSON objects", () => {
    const text = 'He said "great job\n{"score": 1, "reasoning": "done"}';

    expect(extractJsonObject(text)).toEqual({
      score: 1,
      reasoning: "done",
    });
  });

  it("recovers when a backslash precedes a newline inside a stray prose quote", () => {
    const text = '{ "stray\\\n{"score": 0.9, "reasoning": "recovered"}';

    expect(extractJsonObject(text)).toEqual({
      score: 0.9,
      reasoning: "recovered",
    });
  });

  it("returns null for JSON arrays of objects whether direct, fenced, or embedded in prose", () => {
    expect(extractJsonObject('[{"a": 1}, {"b": 2}]')).toBeNull();
    expect(
      extractJsonObject('```json\n[{"a": 1}, {"b": 2}]\n```'),
    ).toBeNull();
    expect(
      extractJsonObject('Here is the list: [{"a": 1}, {"b": 2}]'),
    ).toBeNull();
    expect(
      extractJsonObject('Nested list: [[{"a": 1}]]'),
    ).toBeNull();
  });

  it("extracts a standalone object outside a fenced JSON array", () => {
    const text = [
      "```json",
      '[{"example": 1}]',
      "```",
      'Final verdict: {"score": 0.88, "reasoning": "ok"}',
    ].join("\n");

    expect(extractJsonObject(text)).toEqual({
      score: 0.88,
      reasoning: "ok",
    });
  });

  it("does not extract nested child objects from a valid JSON object that fails predicate", () => {
    const hasVerdict = (obj: Record<string, unknown>): boolean =>
      typeof obj["verdict"] === "string";

    expect(
      extractJsonObject('{"outer": {"verdict": "pass"}}', hasVerdict),
    ).toBeNull();
    expect(
      extractJsonObject('```json\n{"outer": {"verdict": "pass"}}\n```', hasVerdict),
    ).toBeNull();
    expect(
      extractJsonObject('Debug: {"outer": {"verdict": "pass"}} done.', hasVerdict),
    ).toBeNull();
  });

  it("handles fenced JSON whose string values contain triple backticks and trailing text", () => {
    const text =
      '```json\n{"verdict": "pass", "feedback": "Replace ```ts\\nconst x = 1;\\n``` here"}\n```\nTrailing prose with { brace.';

    expect(extractJsonObject(text)).toEqual({
      verdict: "pass",
      feedback: "Replace ```ts\nconst x = 1;\n``` here",
    });
  });

  it("falls back to prose JSON when a markdown fence is unclosed", () => {
    const text = '```json\n{"score": 0.91, "reasoning": "unclosed fence"}\nDone.';

    expect(extractJsonObject(text)).toEqual({
      score: 0.91,
      reasoning: "unclosed fence",
    });
  });

  it("falls back to a valid nested JSON object inside malformed outer braces", () => {
    const text = 'Result: { wrapper: {"score": 0.84, "ok": true} }';

    expect(extractJsonObject(text)).toEqual({
      score: 0.84,
      ok: true,
    });
  });

  it("excludes JSON arrays with escaped quotes and nested braces before extracting a later standalone object", () => {
    const text =
      'Items: [{"text": "escaped \\"quote\\" and {brace}"}] Final: {"score": 0.93}';

    expect(extractJsonObject(text)).toEqual({ score: 0.93 });
  });

  it("skips a predicate-failing top-level object and matches a nested object inside a sibling malformed brace", () => {
    const hasScore = (obj: Record<string, unknown>): boolean =>
      typeof obj["score"] === "number";
    const text =
      'Header {"meta": 1} then { invalid: {"score": 0.72, "reasoning": "ok"} }';

    expect(extractJsonObject(text, hasScore)).toEqual({
      score: 0.72,
      reasoning: "ok",
    });
  });

  it("caps candidate span parse attempts on deeply nested malformed braces", () => {
    const depth = MAX_CANDIDATE_SPANS + 200;
    const deeplyNestedMalformed =
      "{".repeat(depth) + '{"score": 0.99}' + "}".repeat(depth);

    const start = Date.now();
    expect(extractJsonObject(deeplyNestedMalformed)).toBeNull();
    expect(Date.now() - start).toBeLessThan(1_000);

    const nestedBracketsBeforeObject =
      "[".repeat(depth) + "invalid" + "]".repeat(depth) + ' {"score": 0.81}';
    expect(extractJsonObject(nestedBracketsBeforeObject)).toEqual({
      score: 0.81,
    });
  });
});
