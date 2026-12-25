interface PatternIconProps {
  pattern: string;
  size?: "sm" | "md" | "lg";
  framed?: boolean;
  className?: string;
}

const UNFRAMED_SIZE_CLASS: Record<NonNullable<PatternIconProps["size"]>, string> = {
  sm: "h-4 w-4",
  md: "h-5 w-5",
  lg: "h-6 w-6",
};

const FRAMED_WRAPPER_SIZE_CLASS: Record<
  NonNullable<PatternIconProps["size"]>,
  string
> = {
  sm: "h-8 w-8",
  md: "h-9 w-9",
  lg: "h-10 w-10",
};

const FRAMED_ICON_SIZE_CLASS: Record<
  NonNullable<PatternIconProps["size"]>,
  string
> = {
  sm: "h-4 w-4",
  md: "h-5 w-5",
  lg: "h-5 w-5",
};

function renderPatternPaths(pattern: string) {
  switch (pattern) {
    case "router":
      return (
        <>
          <path d="M3 12h5" />
          <path d="M8 12c2.5 0 3.5-5 6.5-5H20" />
          <path d="M17.5 4.5 20.5 7l-3 2.5" />
          <path d="M8 12c2.5 0 3.5 5 6.5 5H20" />
          <path d="M17.5 14.5 20.5 17l-3 2.5" />
        </>
      );
    case "pipeline":
      return (
        <>
          <rect x="2.5" y="8.5" width="4.5" height="7" rx="1.5" />
          <rect x="9.75" y="8.5" width="4.5" height="7" rx="1.5" />
          <rect x="17" y="8.5" width="4.5" height="7" rx="1.5" />
          <path d="M7 12h2.75" />
          <path d="M14.25 12H17" />
        </>
      );
    case "supervisor":
      return (
        <>
          <circle cx="12" cy="5.5" r="2.75" />
          <circle cx="5" cy="18" r="2.25" />
          <circle cx="12" cy="18" r="2.25" />
          <circle cx="19" cy="18" r="2.25" />
          <path d="M12 8.25v7.5" />
          <path d="M10.2 7.6 6.2 15.9" />
          <path d="M13.8 7.6 17.8 15.9" />
        </>
      );
    case "debate":
      return (
        <>
          <path d="M12 3.5v16.5" />
          <path d="M8 20h8" />
          <path d="M4 7h16" />
          <path d="M6 7 3.5 13.5a2.75 2.75 0 0 0 5 0L6 7Z" />
          <path d="M18 7 15.5 13.5a2.75 2.75 0 0 0 5 0L18 7Z" />
        </>
      );
    case "swarm":
      return (
        <>
          <circle cx="12" cy="5.5" r="2.25" />
          <circle cx="5.5" cy="17.5" r="2.25" />
          <circle cx="18.5" cy="17.5" r="2.25" />
          <path d="M10.9 7.5 6.6 15.5" />
          <path d="M13.1 7.5 17.4 15.5" />
          <path d="M7.75 17.5h8.5" />
        </>
      );
    case "map-reduce":
      return (
        <>
          <circle cx="4.25" cy="12" r="1.75" />
          <circle cx="19.75" cy="12" r="1.75" />
          <path d="M5.75 11 10 6h4l4.25 5" />
          <path d="M6 12h12" />
          <path d="M5.75 13 10 18h4l4.25-5" />
        </>
      );
    case "reflection":
      return (
        <>
          <path d="M19.5 10.5A7.5 7.5 0 0 0 6.7 6.7L4.5 9" />
          <path d="M4.5 4.75V9h4.25" />
          <path d="M4.5 13.5a7.5 7.5 0 0 0 12.8 3.8l2.2-2.3" />
          <path d="M19.5 19.25V15h-4.25" />
        </>
      );
    default:
      return (
        <>
          <rect x="4" y="4" width="6.5" height="6.5" rx="1.5" />
          <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5" />
          <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5" />
          <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5" />
        </>
      );
  }
}

export function PatternIcon({
  pattern,
  size = "sm",
  framed = false,
  className = "",
}: PatternIconProps) {
  const iconSizeClass = framed
    ? FRAMED_ICON_SIZE_CLASS[size]
    : UNFRAMED_SIZE_CLASS[size];
  const hasExplicitSize = !framed && /\b(?:h|w|size)-/.test(className);
  const svgClasses = [
    hasExplicitSize ? "" : iconSizeClass,
    /\bshrink-/.test(className) && !framed ? "" : "shrink-0",
    !framed ? className : "",
  ]
    .filter(Boolean)
    .join(" ");

  const svg = (
    <svg
      className={svgClasses}
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {renderPatternPaths(pattern)}
    </svg>
  );

  if (!framed) {
    return svg;
  }

  return (
    <span
      aria-hidden="true"
      className={`inline-flex items-center justify-center rounded-xl bg-[var(--color-accent-light)] border border-blue-200/70 text-[var(--color-accent)] shrink-0 shadow-2xs ${FRAMED_WRAPPER_SIZE_CLASS[size]}${className ? ` ${className}` : ""}`}
    >
      {svg}
    </span>
  );
}
