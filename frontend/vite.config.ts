import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defaultClientConditions, defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function resolveServerPort(env: Record<string, string | undefined>): string {
  for (const raw of [env["SERVER_PORT"], env["PORT"]]) {
    const trimmed = raw?.trim();
    if (trimmed && /^\d+$/.test(trimmed)) {
      const port = Number(trimmed);
      if (Number.isInteger(port) && port >= 1 && port <= 65535) {
        return String(port);
      }
    }
  }
  return "3001";
}

function resolveManualChunk(id: string): string | undefined {
  const normalizedId = id.replace(/\\/g, "/");
  if (!normalizedId.includes("node_modules")) {
    return undefined;
  }
  if (
    normalizedId.includes("/react/") ||
    normalizedId.includes("/react-dom/") ||
    normalizedId.includes("/scheduler/")
  ) {
    return "react-vendor";
  }
  if (
    normalizedId.includes("/react-markdown/") ||
    normalizedId.includes("/remark-") ||
    normalizedId.includes("/rehype-") ||
    normalizedId.includes("/unified/") ||
    normalizedId.includes("/micromark") ||
    normalizedId.includes("/mdast") ||
    normalizedId.includes("/hast") ||
    normalizedId.includes("/unist") ||
    normalizedId.includes("/vfile") ||
    normalizedId.includes("/property-information/") ||
    normalizedId.includes("/decode-named-character-reference/") ||
    normalizedId.includes("/character-entities") ||
    normalizedId.includes("/ccount/") ||
    normalizedId.includes("/markdown-table/")
  ) {
    return "markdown-vendor";
  }
  return undefined;
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, repoRoot, "");
  const isDemoMode = mode === "demo" || process.env["VITE_DEMO_MODE"] === "true";
  const serverPort = resolveServerPort(env);

  return {
    plugins: [react(), tailwindcss()],
    ...(isDemoMode
      ? {
          define: {
            "import.meta.env.VITE_DEMO_MODE": JSON.stringify("true"),
          },
        }
      : {}),
    resolve: {
      conditions: ["source", ...defaultClientConditions],
    },
    build: {
      chunkSizeWarningLimit: 250,
      rollupOptions: {
        output: {
          manualChunks: resolveManualChunk,
        },
      },
    },
    server: {
      port: 3000,
      proxy: {
        "/api": {
          target: `http://localhost:${serverPort}`,
          changeOrigin: true,
        },
      },
    },
  };
});
