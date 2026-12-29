/** "1,2" or [1,2] -> positive ids (at most 100). */
export function parseIdList(v: unknown): number[] {
  const list = Array.isArray(v) ? v : typeof v === "string" ? v.split(",") : [];
  return [...new Set(list.map(Number).filter((n) => Number.isSafeInteger(n) && n > 0))].slice(0, 100);
}
