import type { Request, Response, NextFunction } from "express";
import { sanitizeLogValue } from "../utils/error-sanitizer.js";

const MAX_METHOD_LOG_LENGTH = 32;

function padTwo(n: number): string {
  return n.toString().padStart(2, "0");
}

function formatTime(): string {
  const now = new Date();
  return `${padTwo(now.getHours())}:${padTwo(now.getMinutes())}:${padTwo(now.getSeconds())}`;
}

export function requestLogger(req: Request, res: Response, next: NextFunction): void {
  const start = Date.now();
  let logged = false;

  const writeLog = (aborted: boolean): void => {
    if (logged) {
      return;
    }
    logged = true;
    const duration = Date.now() - start;
    const method = sanitizeLogValue(req.method, MAX_METHOD_LOG_LENGTH);
    const url = sanitizeLogValue(req.originalUrl || req.path);
    const suffix = aborted ? " (aborted)" : "";
    console.log(
      `[${formatTime()}] ${method} ${url} ${res.statusCode} ${duration}ms${suffix}`,
    );
  };

  res.on("finish", () => {
    writeLog(false);
  });

  res.on("close", () => {
    writeLog(!res.writableEnded);
  });

  next();
}
