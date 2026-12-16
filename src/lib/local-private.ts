// Per-device copies of wallet-derived data (cheat sheet snapshot, nav-dot cache). Removed on sign out.
export const CHEATSHEET_KEY = "khagna:cheatsheet";

export function clearPrivateLocalData(): void {
  try { localStorage.removeItem(CHEATSHEET_KEY); } catch { /* ignore */ }
  try {
    for (const k of Object.keys(sessionStorage)) if (k.startsWith("khagna:deadlines:")) sessionStorage.removeItem(k);
  } catch { /* ignore */ }
}
