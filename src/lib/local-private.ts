// Per-device copies of wallet-derived data (cheat sheet snapshot, nav-dot cache). Removed on sign out.
export const CHEATSHEET_KEY = "khagna:cheatsheet";

import { forgetReadableKey } from "./ai/settings";

export function clearPrivateLocalData(): void {
  forgetReadableKey(); // AI key kept in session / device storage (docs/25); an encrypted copy stays
  try { localStorage.removeItem(CHEATSHEET_KEY); } catch { /* ignore */ }
  try {
    for (const k of Object.keys(sessionStorage)) if (k.startsWith("khagna:deadlines:")) sessionStorage.removeItem(k);
  } catch { /* ignore */ }
}
