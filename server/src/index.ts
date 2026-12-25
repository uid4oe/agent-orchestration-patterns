import type { Server } from "node:http";
import { config } from "dotenv";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import cors from "cors";
import type { PatternRunner, ProviderConfig } from "@agent-patterns/core";
import {
  flushLangfuse,
  isRecord,
  resolveProviderFromEnv,
} from "@agent-patterns/core";
import { createPatternRoutes } from "./routes/patterns.js";
import type { PatternEntry, PatternMap } from "./routes/patterns.js";
import { createEvalRoutes } from "./routes/evals.js";
import { requestLogger } from "./middleware/request-logger.js";
import { createRateLimiter } from "./middleware/rate-limiter.js";
import { sanitizeClientError, sanitizeLogValue } from "./utils/error-sanitizer.js";

const DEFAULT_PORT = 3001;
const DEFAULT_CORS_ORIGIN = "http://localhost:3000";
const DEFAULT_RATE_LIMIT_MAX = 20;
const DEFAULT_EVAL_RATE_LIMIT_MAX = 5;
const DEFAULT_RATE_LIMIT_WINDOW_MS = 60_000;
const SHUTDOWN_TIMEOUT_MS = 10_000;
export const SERVER_HEADERS_TIMEOUT_MS = 15_000;
export const SERVER_KEEP_ALIVE_TIMEOUT_MS = 65_000;

export type TrustProxySetting = boolean | number | string;

export interface CreateAppOptions {
  corsOrigin?: string | string[];
  rateLimitMax?: number;
  evalRateLimitMax?: number;
  rateLimitWindowMs?: number;
  trustProxy?: TrustProxySetting;
  patternModel?: string;
  shutdownSignal?: AbortSignal;
}

export interface GracefulShutdownOptions {
  server: Server;
  shutdownController: AbortController;
  flush?: () => Promise<void>;
  timeoutMs?: number;
}

interface PatternModule {
  readonly name: string;
  readonly description: string;
  readonly createRunner: (config: ProviderConfig) => PatternRunner;
}

const PATTERN_PACKAGES: ReadonlyArray<string> = [
  "@agent-patterns/router",
  "@agent-patterns/pipeline",
  "@agent-patterns/supervisor",
  "@agent-patterns/debate",
  "@agent-patterns/swarm",
  "@agent-patterns/map-reduce",
  "@agent-patterns/reflection",
];

function isPatternModule(value: unknown): value is PatternModule {
  return (
    isRecord(value) &&
    typeof value["name"] === "string" &&
    typeof value["description"] === "string" &&
    typeof value["createRunner"] === "function"
  );
}

export function parsePort(raw?: string): number {
  const trimmed = raw?.trim();
  if (!trimmed) {
    return DEFAULT_PORT;
  }
  if (!/^\d+$/.test(trimmed)) {
    throw new Error(`Invalid port "${raw}": must be an integer between 1 and 65535`);
  }
  const port = Number(trimmed);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid port "${raw}": must be an integer between 1 and 65535`);
  }
  return port;
}

function validateCorsOrigin(origin: string): string {
  if (origin === "*") {
    throw new Error(
      `Invalid CORS origin "${origin}": wildcard "*" is not allowed`,
    );
  }
  let parsed: URL;
  try {
    parsed = new URL(origin);
  } catch {
    throw new Error(
      `Invalid CORS origin "${origin}": must be a valid http or https origin`,
    );
  }
  if (
    (parsed.protocol !== "http:" && parsed.protocol !== "https:") ||
    parsed.origin !== origin
  ) {
    throw new Error(
      `Invalid CORS origin "${origin}": must be an exact http or https origin without paths, query, or hash`,
    );
  }
  return origin;
}

function normalizeCorsOrigin(origin: string | string[]): string | string[] {
  if (Array.isArray(origin)) {
    if (origin.length === 0) {
      return DEFAULT_CORS_ORIGIN;
    }
    const validated = origin.map((entry) => validateCorsOrigin(entry.trim()));
    return validated.length === 1
      ? (validated[0] ?? DEFAULT_CORS_ORIGIN)
      : validated;
  }
  return validateCorsOrigin(origin.trim());
}

export function parseCorsOrigins(raw?: string): string | string[] {
  const trimmed = raw?.trim();
  if (!trimmed) {
    return DEFAULT_CORS_ORIGIN;
  }
  const origins = trimmed
    .split(",")
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);
  if (origins.length === 0) {
    return DEFAULT_CORS_ORIGIN;
  }
  const validated = origins.map(validateCorsOrigin);
  if (validated.length === 1) {
    return validated[0] ?? DEFAULT_CORS_ORIGIN;
  }
  return validated;
}

export function parseTrustProxy(raw?: string): TrustProxySetting {
  const trimmed = raw?.trim();
  if (!trimmed) {
    return false;
  }
  const lower = trimmed.toLowerCase();
  if (lower === "false") {
    return false;
  }
  if (lower === "true") {
    return true;
  }
  if (/^\d+$/.test(trimmed)) {
    const hops = Number(trimmed);
    if (Number.isSafeInteger(hops) && hops >= 0) {
      return hops;
    }
  }
  return trimmed;
}

export function configureServerTimeouts(server: Server): Server {
  server.keepAliveTimeout = SERVER_KEEP_ALIVE_TIMEOUT_MS;
  server.headersTimeout = SERVER_HEADERS_TIMEOUT_MS;
  return server;
}

export function createApp(
  patterns: PatternMap,
  options?: CreateAppOptions,
): express.Express {
  const app = express();

  app.disable("x-powered-by");
  const trustProxy =
    options?.trustProxy !== undefined
      ? options.trustProxy
      : parseTrustProxy(process.env["TRUST_PROXY"]);
  app.set("trust proxy", trustProxy);

  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader(
      "Permissions-Policy",
      "camera=(), microphone=(), geolocation=()",
    );
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'none'; frame-ancestors 'none'",
    );
    res.setHeader("Cache-Control", "no-store");
    next();
  });

  app.use(requestLogger);

  const rawCorsEnv = process.env["FRONTEND_URL"]?.trim()
    ? process.env["FRONTEND_URL"]
    : process.env["CORS_ORIGIN"];
  const corsOrigin =
    options?.corsOrigin !== undefined
      ? normalizeCorsOrigin(options.corsOrigin)
      : parseCorsOrigins(rawCorsEnv);
  const allowedOrigins = Array.isArray(corsOrigin) ? corsOrigin : [corsOrigin];
  app.use(
    cors({
      origin: allowedOrigins,
      methods: ["GET", "POST", "OPTIONS"],
      allowedHeaders: ["Content-Type"],
      exposedHeaders: [
        "Retry-After",
        "X-RateLimit-Limit",
        "X-RateLimit-Remaining",
        "X-RateLimit-Reset",
      ],
    }),
  );

  const rateLimitWindowMs =
    options?.rateLimitWindowMs ?? DEFAULT_RATE_LIMIT_WINDOW_MS;
  const patternRateLimiter = createRateLimiter(
    options?.rateLimitMax ?? DEFAULT_RATE_LIMIT_MAX,
    rateLimitWindowMs,
  );
  const evalRateLimiter = createRateLimiter(
    options?.evalRateLimitMax ?? DEFAULT_EVAL_RATE_LIMIT_MAX,
    rateLimitWindowMs,
  );
  const disposeRateLimiters = (): void => {
    patternRateLimiter.dispose();
    evalRateLimiter.dispose();
  };
  if (options?.shutdownSignal) {
    if (options.shutdownSignal.aborted) {
      disposeRateLimiters();
    } else {
      options.shutdownSignal.addEventListener("abort", disposeRateLimiters, {
        once: true,
      });
    }
  }
  app.post("/api/patterns/:name/run", patternRateLimiter);
  app.post("/api/evals/:name/run", evalRateLimiter);

  app.use(express.json({ limit: "64kb" }));

  app.use(
    "/api/patterns",
    createPatternRoutes(patterns, { shutdownSignal: options?.shutdownSignal }),
  );
  app.use(
    "/api/evals",
    createEvalRoutes(patterns, {
      patternModel: options?.patternModel,
      shutdownSignal: options?.shutdownSignal,
    }),
  );

  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  app.use((_req, res) => {
    res.status(404).json({ error: "Not found" });
  });

  app.use(
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      next: express.NextFunction,
    ): void => {
      if (res.headersSent) {
        next(err);
        return;
      }
      if (isRecord(err)) {
        const errType = err["type"];
        const errStatus =
          typeof err["status"] === "number"
            ? err["status"]
            : typeof err["statusCode"] === "number"
              ? err["statusCode"]
              : undefined;
        if (
          errType === "entity.parse.failed" ||
          (err instanceof SyntaxError && errStatus === 400)
        ) {
          res.status(400).json({ error: "Invalid JSON payload" });
          return;
        }
        if (errType === "entity.too.large" || errStatus === 413) {
          res.status(413).json({ error: "Payload too large" });
          return;
        }
        if (errStatus !== undefined && errStatus >= 400 && errStatus < 500) {
          const message = sanitizeClientError(err, "Bad request");
          res.status(errStatus).json({ error: message });
          return;
        }
      }
      res.status(500).json({ error: "Internal server error" });
    },
  );

  return app;
}

async function loadPatterns(config: ProviderConfig): Promise<Map<string, PatternEntry>> {
  const patterns = new Map<string, PatternEntry>();

  for (const pkg of PATTERN_PACKAGES) {
    try {
      const mod: unknown = await import(pkg);
      if (!isPatternModule(mod)) {
        console.warn(`  Pattern module invalid (${pkg}): missing required exports`);
        continue;
      }
      patterns.set(mod.name, {
        name: mod.name,
        description: mod.description,
        runner: mod.createRunner(config),
      });
      console.log(`  Loaded pattern: ${mod.name}`);
    } catch (err: unknown) {
      const detail = sanitizeLogValue(
        err instanceof Error ? err.message : String(err),
      );
      console.warn(`  Pattern not available (${pkg}): ${detail}`);
    }
  }

  return patterns;
}

export function createGracefulShutdown(
  options: GracefulShutdownOptions,
): () => Promise<boolean> {
  const {
    server,
    shutdownController,
    flush = flushLangfuse,
    timeoutMs = SHUTDOWN_TIMEOUT_MS,
  } = options;
  let shutdownPromise: Promise<boolean> | null = null;

  return () => {
    if (shutdownPromise !== null) {
      return shutdownPromise;
    }

    shutdownPromise = new Promise<boolean>((resolveShutdown) => {
      let settled = false;
      const finish = (graceful: boolean): void => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(forceExitTimer);
        resolveShutdown(graceful);
      };

      const forceExitTimer = setTimeout(() => {
        console.warn("Graceful shutdown timed out; forcing exit.");
        server.closeAllConnections();
        finish(false);
      }, timeoutMs);
      forceExitTimer.unref();

      if (!shutdownController.signal.aborted) {
        shutdownController.abort(new Error("Server shutting down"));
      }

      server.close(() => {
        flush()
          .catch((err: unknown) => {
            const msg = sanitizeLogValue(
              err instanceof Error ? err.message : String(err),
            );
            console.warn(`Failed to flush Langfuse during shutdown: ${msg}`);
          })
          .finally(() => {
            finish(true);
          });
      });
      server.closeIdleConnections();
    });

    return shutdownPromise;
  };
}

async function main(): Promise<void> {
  const serverPort = process.env["SERVER_PORT"]?.trim();
  const rawPort =
    serverPort && serverPort.length > 0 ? serverPort : process.env["PORT"];
  const port = parsePort(rawPort);

  const providerConfig = resolveProviderFromEnv();
  console.log(
    `LLM_PROVIDER=${providerConfig.providerName}, LLM_MODEL=${providerConfig.modelName}`,
  );
  console.log("Loading patterns...");
  const patterns = await loadPatterns(providerConfig);

  const shutdownController = new AbortController();
  const app = createApp(patterns, {
    patternModel: providerConfig.modelName,
    shutdownSignal: shutdownController.signal,
  });

  const server = configureServerTimeouts(
    app.listen(port, () => {
      console.log(`Server listening on http://localhost:${port}`);
      console.log(`Registered patterns: ${patterns.size}`);
    }),
  );

  const runShutdown = createGracefulShutdown({
    server,
    shutdownController,
  });

  let signalHandled = false;
  const handleSignal = (signal: string): void => {
    if (signalHandled) {
      return;
    }
    signalHandled = true;
    console.log(`Received ${signal}, shutting down...`);
    void runShutdown().then((graceful) => {
      process.exit(graceful ? 0 : 1);
    });
  };

  process.on("SIGTERM", () => handleSignal("SIGTERM"));
  process.on("SIGINT", () => handleSignal("SIGINT"));
}

function isEntrypoint(): boolean {
  const entryArg = process.argv[1];
  if (!entryArg) {
    return false;
  }
  return resolve(entryArg) === resolve(fileURLToPath(import.meta.url));
}

if (isEntrypoint()) {
  const currentDir = dirname(fileURLToPath(import.meta.url));
  config({ path: resolve(currentDir, "../../.env") });
  main().catch((err: unknown) => {
    console.error("Failed to start server:", err);
    process.exit(1);
  });
}
