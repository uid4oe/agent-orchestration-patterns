import { readdirSync, readFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { defaultClientConditions, defaultServerConditions } from "vite";
import { defineConfig } from "vitest/config";

const rootDir = dirname(fileURLToPath(import.meta.url));

function workspaceSourceAliases(): Record<string, string> {
  const aliases: Record<string, string> = {};
  for (const group of ["packages", "patterns"]) {
    const groupDir = resolve(rootDir, group);
    if (!existsSync(groupDir)) continue;
    for (const entry of readdirSync(groupDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const pkgDir = resolve(groupDir, entry.name);
      const pkgJsonPath = resolve(pkgDir, "package.json");
      if (!existsSync(pkgJsonPath)) continue;
      const pkg = JSON.parse(readFileSync(pkgJsonPath, "utf-8")) as {
        name?: string;
        exports?: { "."?: { source?: string } };
      };
      const sourceEntry = pkg.exports?.["."]?.source;
      if (pkg.name && sourceEntry) {
        aliases[pkg.name] = resolve(pkgDir, sourceEntry);
      }
    }
  }
  return aliases;
}

export default defineConfig({
  resolve: {
    alias: workspaceSourceAliases(),
  },
  test: {
    projects: [
      {
        extends: true,
        resolve: {
          conditions: ["source", ...defaultServerConditions],
        },
        test: {
          name: "node",
          environment: "node",
          include: [
            "packages/*/src/__tests__/**/*.test.ts",
            "patterns/*/src/__tests__/**/*.test.ts",
            "server/src/__tests__/**/*.test.ts",
          ],
        },
      },
      {
        extends: true,
        resolve: {
          conditions: ["source", ...defaultClientConditions],
        },
        test: {
          name: "frontend",
          environment: "happy-dom",
          include: ["frontend/src/__tests__/**/*.test.{ts,tsx}"],
        },
      },
    ],
  },
});
