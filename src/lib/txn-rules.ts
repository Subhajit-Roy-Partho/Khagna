// Rules engine (docs/23). Pure and client-safe.
// A rule matches the NORMALISED merchant text (normalizeDescription), case-insensitively:
//   contains = the normalised pattern occurs in the text; exact = the whole normalised text equals it.
// Rules are evaluated in `priority DESC, id ASC` order:
//   category  = set_category of the FIRST matching rule that sets one
//   excluded  = 1 when ANY matching rule sets set_excluded (rules never un-exclude)
//   labels    = union of set_labels of ALL matching rules
import { normalizeDescription } from "./txn-categorize";

export type RuleInput = {
  id: number;
  pattern: string;
  match: "contains" | "exact";
  set_category: string;
  set_labels: number[];
  set_excluded: number;
  priority: number;
};

export type RuleOutcome = {
  /** category set by a rule, "" = none */
  category: string;
  excluded: boolean;
  labels: number[]; // sorted ascending, unique
  /** ids of every matching rule, in evaluation order */
  matched: number[];
};

export const NO_OUTCOME: RuleOutcome = { category: "", excluded: false, labels: [], matched: [] };

/** Normalised form of a rule pattern; "" means the pattern has no usable text (digits only, noise only). */
export function normalizePattern(pattern: string): string {
  return normalizeDescription(pattern);
}

export function sortRules<T extends { id: number; priority: number }>(rules: T[]): T[] {
  return [...rules].sort((a, b) => b.priority - a.priority || a.id - b.id);
}

export function ruleMatches(rule: Pick<RuleInput, "pattern" | "match">, normMerchant: string): boolean {
  const p = normalizePattern(rule.pattern);
  if (!p || !normMerchant) return false; // an empty pattern never matches (it would match everything)
  return rule.match === "exact" ? normMerchant === p : normMerchant.includes(p);
}

/** Pre-normalised, pre-sorted rule set so that applying it to thousands of rows stays cheap. */
export type CompiledRules = { id: number; p: string; match: "contains" | "exact"; set_category: string; set_labels: number[]; set_excluded: number }[];

export function compileRules(rules: RuleInput[]): CompiledRules {
  return sortRules(rules)
    .map((r) => ({ id: r.id, p: normalizePattern(r.pattern), match: r.match, set_category: r.set_category, set_labels: r.set_labels, set_excluded: r.set_excluded }))
    .filter((r) => r.p !== "");
}

export function applyCompiled(compiled: CompiledRules, merchant: string): RuleOutcome {
  const norm = normalizeDescription(merchant);
  if (!norm || !compiled.length) return NO_OUTCOME;
  let category = "";
  let excluded = false;
  const labels = new Set<number>();
  const matched: number[] = [];
  for (const r of compiled) {
    if (r.match === "exact" ? norm !== r.p : !norm.includes(r.p)) continue;
    matched.push(r.id);
    if (!category && r.set_category) category = r.set_category;
    if (r.set_excluded) excluded = true;
    for (const l of r.set_labels) labels.add(l);
  }
  if (!matched.length) return NO_OUTCOME;
  return { category, excluded, labels: [...labels].sort((a, b) => a - b), matched };
}

/** Evaluate `rules` for one merchant text. */
export function applyRules(rules: RuleInput[], merchant: string): RuleOutcome {
  return applyCompiled(compileRules(rules), merchant);
}
