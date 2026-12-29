// Strip account and card numbers from text BEFORE it goes to a model (docs/29). Used in the browser and again on
// the server. Pure. Dates (2026-12-29) and dollar amounts are left alone.
const DATES = /\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}-\d{1,2}-\d{4}\b/g;
const SECRET = /\b(cvv2?|cvc2?|security code|pin)\b(\s*(?:is|:|#)?\s*)\d{3,6}\b/gi;
// grouped like a card (4-4-4-4, 4-6-5) or like an account number with dashes (123-456-7890, SSN)
const GROUPED = /\b\d{4}(?:[ -]\d{4}){2,3}(?:[ -]\d{1,4})?\b|\b\d{4}[ -]\d{6}[ -]\d{5}\b|\b\d{2,6}(?:-\d{2,6}){2,}\b/g;
const RUN = /(?<![$€£\d.,])\d{7,}(?!\.\d{2}\b)(?!\d)/g;

const mask = (run: string) => {
  const d = run.replace(/\D/g, "");
  return d.length >= 7 ? `****${d.slice(-4)}` : run;
};

export function redactForModel(input: string): string {
  const kept: string[] = [];
  return String(input ?? "")
    .replace(DATES, (d) => `\u0000${kept.push(d) - 1}\u0000`)
    .replace(SECRET, "$1$2[removed]")
    .replace(GROUPED, mask)
    .replace(RUN, mask)
    .replace(/\u0000(\d+)\u0000/g, (_, i: string) => kept[Number(i)]);
}
