// Where sign-in may send the browser: same-origin relative paths only (no open redirect). Pure and client-safe.

/** `raw` when it is a safe same-origin path, else `fallback`. */
export function safeCallbackPath(raw: string | null | undefined, fallback = "/wallet"): string {
  if (!raw || raw[0] !== "/") return fallback;
  // browsers drop tabs and newlines and read "\" as "/", which would turn "/\t/evil.com" or "/\evil.com" into another host
  if (/[\u0000-\u001f\u007f\\]/.test(raw)) return fallback;
  try {
    const base = "http://same.invalid";
    const url = new URL(raw, base);
    // "//evil.com" changes the origin; "/.//evil.com" keeps it but normalises to a path starting with "//"
    if (url.origin !== base || url.pathname.startsWith("//") || url.pathname === "/signin") return fallback;
  } catch {
    return fallback;
  }
  return raw;
}
