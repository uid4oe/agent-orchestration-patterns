export interface AgentColors {
  bg: string;
  text: string;
  bar: string;
}

export const DEFAULT_AGENT_COLORS: AgentColors = {
  bg: "bg-slate-100",
  text: "text-slate-600",
  bar: "bg-slate-500",
};

const ROLE_COLORS: Record<string, AgentColors> = {
  router: { bg: "bg-blue-100", text: "text-blue-700", bar: "bg-blue-600" },
  classifier: { bg: "bg-blue-100", text: "text-blue-700", bar: "bg-blue-600" },
  specialist: {
    bg: "bg-emerald-100",
    text: "text-emerald-700",
    bar: "bg-emerald-600",
  },
  "research expert": {
    bg: "bg-cyan-100",
    text: "text-cyan-700",
    bar: "bg-cyan-600",
  },
  "content writer": {
    bg: "bg-violet-100",
    text: "text-violet-700",
    bar: "bg-violet-600",
  },
  editor: { bg: "bg-teal-100", text: "text-teal-700", bar: "bg-teal-600" },
  planner: {
    bg: "bg-purple-100",
    text: "text-purple-700",
    bar: "bg-purple-600",
  },
  reviewer: { bg: "bg-amber-100", text: "text-amber-700", bar: "bg-amber-700" },
  supervisor: {
    bg: "bg-purple-100",
    text: "text-purple-700",
    bar: "bg-purple-600",
  },
  "information gatherer": {
    bg: "bg-cyan-100",
    text: "text-cyan-700",
    bar: "bg-cyan-600",
  },
  analyst: {
    bg: "bg-indigo-100",
    text: "text-indigo-700",
    bar: "bg-indigo-600",
  },
  summarizer: { bg: "bg-teal-100", text: "text-teal-700", bar: "bg-teal-600" },
  debater: { bg: "bg-rose-100", text: "text-rose-700", bar: "bg-rose-600" },
  judge: { bg: "bg-orange-100", text: "text-orange-700", bar: "bg-orange-600" },
  triage: { bg: "bg-blue-100", text: "text-blue-700", bar: "bg-blue-600" },
  splitter: {
    bg: "bg-fuchsia-100",
    text: "text-fuchsia-700",
    bar: "bg-fuchsia-600",
  },
  mapper: { bg: "bg-sky-100", text: "text-sky-700", bar: "bg-sky-600" },
  reducer: {
    bg: "bg-violet-100",
    text: "text-violet-700",
    bar: "bg-violet-600",
  },
  "content generator": {
    bg: "bg-indigo-100",
    text: "text-indigo-700",
    bar: "bg-indigo-600",
  },
  "content critic": {
    bg: "bg-amber-100",
    text: "text-amber-700",
    bar: "bg-amber-700",
  },
  pipeline: { bg: "bg-cyan-100", text: "text-cyan-700", bar: "bg-cyan-600" },
  worker: { bg: "bg-teal-100", text: "text-teal-700", bar: "bg-teal-600" },
};

/** Agent-name overrides distinguish sibling agents that share a role */
const NAME_COLORS: Record<string, AgentColors> = {
  bull: {
    bg: "bg-emerald-100",
    text: "text-emerald-700",
    bar: "bg-emerald-600",
  },
  bear: { bg: "bg-rose-100", text: "text-rose-700", bar: "bg-rose-600" },
  billing: { bg: "bg-amber-100", text: "text-amber-700", bar: "bg-amber-700" },
  technical: {
    bg: "bg-indigo-100",
    text: "text-indigo-700",
    bar: "bg-indigo-600",
  },
  general: { bg: "bg-sky-100", text: "text-sky-700", bar: "bg-sky-600" },
  support: { bg: "bg-sky-100", text: "text-sky-700", bar: "bg-sky-600" },
  sales: {
    bg: "bg-emerald-100",
    text: "text-emerald-700",
    bar: "bg-emerald-600",
  },
  search: { bg: "bg-cyan-100", text: "text-cyan-700", bar: "bg-cyan-600" },
  analysis: {
    bg: "bg-indigo-100",
    text: "text-indigo-700",
    bar: "bg-indigo-600",
  },
  summary: { bg: "bg-teal-100", text: "text-teal-700", bar: "bg-teal-600" },
  judge: { bg: "bg-orange-100", text: "text-orange-700", bar: "bg-orange-600" },
  "mapper-1": { bg: "bg-sky-100", text: "text-sky-700", bar: "bg-sky-600" },
  "mapper-2": { bg: "bg-cyan-100", text: "text-cyan-700", bar: "bg-cyan-600" },
  "mapper-3": {
    bg: "bg-indigo-100",
    text: "text-indigo-700",
    bar: "bg-indigo-600",
  },
  "mapper-4": { bg: "bg-teal-100", text: "text-teal-700", bar: "bg-teal-600" },
};

const NAME_MONOGRAMS: Record<string, string> = {
  router: "Ro",
  billing: "Bi",
  technical: "Te",
  general: "Ge",
  researcher: "Re",
  writer: "Wr",
  editor: "Ed",
  supervisor: "Sv",
  search: "Se",
  analysis: "An",
  summary: "Su",
  bull: "Bu",
  bear: "Be",
  judge: "Ju",
  triage: "Tr",
  sales: "Sa",
  support: "Sp",
  splitter: "Sl",
  reducer: "Rd",
  generator: "Gn",
  critic: "Cr",
};

export function getAgentColors(role: string, name?: string): AgentColors {
  if (name) {
    const lowerName = name.toLowerCase();
    const byName = Object.hasOwn(NAME_COLORS, lowerName)
      ? NAME_COLORS[lowerName]
      : undefined;
    if (byName) return byName;
  }
  const lowerRole = role.toLowerCase();
  const byRole = Object.hasOwn(ROLE_COLORS, lowerRole)
    ? ROLE_COLORS[lowerRole]
    : undefined;
  return byRole ?? DEFAULT_AGENT_COLORS;
}

export function getAgentMonogram(name: string): string {
  const lower = name.toLowerCase();
  const mapped = Object.hasOwn(NAME_MONOGRAMS, lower)
    ? NAME_MONOGRAMS[lower]
    : undefined;
  if (mapped) return mapped;

  const mapperMatch = /^mapper-(\d+)$/.exec(lower);
  if (mapperMatch?.[1]) {
    return `M${mapperMatch[1]}`;
  }

  const clean = name.trim();
  if (clean.length === 0) return "?";
  if (clean.length === 1) return clean.toUpperCase();
  return `${clean.charAt(0).toUpperCase()}${clean.charAt(1).toLowerCase()}`;
}

interface AgentAvatarProps {
  name: string;
  role: string;
  size?: "sm" | "md";
}

export function AgentAvatar({ name, role, size = "md" }: AgentAvatarProps) {
  const colors = getAgentColors(role, name);
  const monogram = getAgentMonogram(name);

  const sizeClasses =
    size === "sm"
      ? "h-6 w-6 text-[10px]"
      : "h-8 w-8 text-[11px]";

  const title =
    role && role.trim().toLowerCase() !== name.trim().toLowerCase()
      ? `${name} (${role})`
      : name;

  return (
    <div
      className={`${sizeClasses} ${colors.bg} ${colors.text} rounded-full flex items-center justify-center font-semibold leading-none tracking-tight ring-1 ring-inset ring-black/[0.06] shrink-0 select-none`}
      title={title}
      aria-hidden="true"
    >
      {monogram}
    </div>
  );
}
