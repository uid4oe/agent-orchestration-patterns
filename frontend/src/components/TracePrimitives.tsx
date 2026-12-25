import { memo } from "react";

export interface TokenSplitBarProps {
  inputTokens: number;
  outputTokens: number;
  title?: string;
}

export const TokenSplitBar = memo(function TokenSplitBar({
  inputTokens,
  outputTokens,
  title,
}: TokenSplitBarProps) {
  const totalTokens = inputTokens + outputTokens;
  const inPct =
    totalTokens > 0 ? Math.round((inputTokens / totalTokens) * 100) : 0;
  const outPct = totalTokens > 0 ? 100 - inPct : 0;
  const tooltip =
    title ??
    `${inputTokens.toLocaleString()} input tokens, ${outputTokens.toLocaleString()} output tokens`;

  return (
    <div
      className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden flex"
      title={tooltip}
    >
      <div className="h-full bg-blue-600" style={{ width: `${inPct}%` }} />
      <div className="h-full bg-emerald-600" style={{ width: `${outPct}%` }} />
    </div>
  );
});

export interface WaterfallBarTrackProps {
  leftPct: number;
  widthPct: number;
  barClassName: string;
  title?: string;
  isRunning?: boolean;
  isError?: boolean;
}

export const WaterfallBarTrack = memo(function WaterfallBarTrack({
  leftPct,
  widthPct,
  barClassName,
  title,
  isRunning = false,
  isError = false,
}: WaterfallBarTrackProps) {
  return (
    <div className="relative h-4 rounded bg-slate-100 overflow-hidden">
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-1/2 w-px bg-slate-300/45"
      />
      <div
        className={`absolute top-0.5 bottom-0.5 rounded-sm ${
          isError ? "bg-red-600" : barClassName
        } ${isRunning ? "ring-1 ring-inset ring-white/40" : ""}`}
        style={{
          left: `${leftPct}%`,
          width: `${widthPct}%`,
        }}
        title={title}
      >
        {isRunning && (
          <span
            aria-hidden="true"
            className="absolute inset-y-0 right-0 w-1.5 rounded-r-sm bg-white/45 animate-pulse"
          />
        )}
      </div>
    </div>
  );
});
