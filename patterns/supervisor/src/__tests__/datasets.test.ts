import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it, expect } from "vitest";
import { loadDataset } from "@agent-patterns/core";

const CURRENT_DIR = dirname(fileURLToPath(import.meta.url));
const PATTERNS_ROOT = resolve(CURRENT_DIR, "..", "..", "..");

const PATTERN_NAMES = [
  "router",
  "pipeline",
  "supervisor",
  "debate",
  "swarm",
  "map-reduce",
  "reflection",
] as const;

describe("Pattern eval datasets", () => {
  it("loads supervisor dataset.json with valid Dataset schema", async () => {
    const datasetPath = resolve(PATTERNS_ROOT, "supervisor", "src", "eval", "dataset.json");
    const dataset = await loadDataset(datasetPath);

    expect(dataset.name).toBe("supervisor");
    expect(dataset.items.length).toBeGreaterThan(0);
    for (const item of dataset.items) {
      expect(item.input.trim().length).toBeGreaterThan(0);
      expect(Array.isArray(item.metadata?.["criteria"])).toBe(true);
    }
  });

  it.each(PATTERN_NAMES)("loads %s dataset.json cleanly via loadDataset", async (patternName) => {
    const datasetPath = resolve(PATTERNS_ROOT, patternName, "src", "eval", "dataset.json");
    const dataset = await loadDataset(datasetPath);

    expect(dataset.name.trim().length).toBeGreaterThan(0);
    expect(dataset.items.length).toBeGreaterThan(0);
  });
});
