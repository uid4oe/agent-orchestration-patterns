import { SimpleAgent } from "@agent-patterns/core";

const SYSTEM_PROMPT = `You are a customer support router. Your ONLY job is to classify the user's intent into exactly one category.

Respond with ONLY one of these words, nothing else:
- BILLING — for invoice, payment, refund, subscription, or pricing questions
- TECHNICAL — for bugs, crashes, errors, performance issues, or feature help
- GENERAL — for business hours, company info, account questions, or anything else

Do not explain your reasoning. Do not add any other text. Respond with exactly one word.`;

export type IntentCategory = "BILLING" | "TECHNICAL" | "GENERAL";

const CATEGORY_TOKEN_PATTERN =
  /(?<=^|[^A-Z0-9_])_*(BILLING|TECHNICAL|GENERAL)_*(?=$|[^A-Z0-9_])/g;
const CLAUSE_SPLIT_PATTERN =
  /[.,;:!?\r\n()[\]—–]|--|\s-\s|\b(?:BUT|HOWEVER|YET|ACTUALLY|AND)\b|\bINSTEAD\b(?!\s+OF\b)/;
const IMMEDIATE_PREFIX_NEGATION_PATTERN = /\bNON[-\s]+$/;
const CLAUSE_NEGATION_PATTERN =
  /\b(?:NOT|NO|NEVER|NEITHER|NOR|ISN'T|AREN'T|WASN'T|WEREN'T|DON'T|DOESN'T|CANNOT|CAN'T|WON'T|WOULDN'T|SHOULDN'T|WITHOUT|UNLIKE|EXCEPT|EXCLUD(?:E|ES|ING)|RATHER\s+THAN|INSTEAD\s+OF|OTHER\s+THAN|AS\s+OPPOSED\s+TO)\b/;
const WRAPPER_TRIM_PATTERN = /^[\s*"'`_[\]()]+|[\s*"'`_[\]().,:;!?]+$/g;

function isIntentCategory(value: string): value is IntentCategory {
  return value === "BILLING" || value === "TECHNICAL" || value === "GENERAL";
}

function stripWrappers(text: string): string {
  return text.replace(WRAPPER_TRIM_PATTERN, "");
}

function isNegated(normalized: string, matchIndex: number): boolean {
  const before = normalized.slice(0, matchIndex);
  if (IMMEDIATE_PREFIX_NEGATION_PATTERN.test(before)) {
    return true;
  }
  const clauses = before.split(CLAUSE_SPLIT_PATTERN);
  const currentClause = clauses[clauses.length - 1] ?? "";
  return CLAUSE_NEGATION_PATTERN.test(currentClause);
}

export function parseIntent(raw: string): IntentCategory {
  const normalized = raw.trim().toUpperCase().replace(/\u2019/g, "'");
  if (normalized.length === 0) {
    return "GENERAL";
  }

  if (isIntentCategory(normalized)) {
    return normalized;
  }

  const strippedWhole = stripWrappers(normalized);
  if (isIntentCategory(strippedWhole)) {
    return strippedWhole;
  }

  const firstLine = normalized
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.length > 0);
  if (firstLine !== undefined) {
    const strippedFirstLine = stripWrappers(firstLine);
    if (isIntentCategory(strippedFirstLine)) {
      return strippedFirstLine;
    }
  }

  let matched: IntentCategory | null = null;
  for (const match of normalized.matchAll(CATEGORY_TOKEN_PATTERN)) {
    const token = match[1];
    const index = match.index;
    if (token === undefined || index === undefined || !isIntentCategory(token)) {
      continue;
    }
    if (!isNegated(normalized, index)) {
      matched = token;
    }
  }

  return matched ?? "GENERAL";
}

export class RouterAgent extends SimpleAgent {
  protected getSystemPrompt(): string {
    return SYSTEM_PROMPT;
  }
}
