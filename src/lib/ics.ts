// Minimal RFC 5545 calendar export for deadlines: all-day events with a reminder 3 days before.
// Contains only titles the user already sees in the app (no card numbers, no balances).
import { isRealDate, type Deadline } from "./deadlines";

const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

/** Fold to 75 octets per RFC 5545 (counts UTF-8 bytes, never splits a character). */
function fold(line: string): string {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const parts: string[] = [];
  let cur = "";
  let bytes = 0;
  let limit = 75;
  for (const ch of line) {
    const b = enc.encode(ch).length;
    if (bytes + b > limit) { parts.push(cur); cur = ch; bytes = b; limit = 74; } else { cur += ch; bytes += b; }
  }
  parts.push(cur);
  return parts.join("\r\n ");
}

const compact = (d: string) => d.replace(/-/g, "");
function nextDay(d: string): string {
  return new Date(new Date(`${d}T00:00:00Z`).getTime() + 86_400_000).toISOString().slice(0, 10).replace(/-/g, "");
}

export function buildIcs(deadlines: Deadline[], stamp = new Date()): string {
  const dtstamp = stamp.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Khagna//Wallet deadlines//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", "X-WR-CALNAME:Khagna wallet deadlines"];
  for (const d of deadlines) {
    if (d.daysLeft < 0) continue; // do not add the past to a calendar
    if (!isRealDate(d.date)) continue; // never write an impossible day such as 2027-02-30 into DTSTART
    lines.push(
      "BEGIN:VEVENT",
      `UID:khagna-${d.id}-${compact(d.date)}@khagna.app`,
      `DTSTAMP:${dtstamp}`,
      `DTSTART;VALUE=DATE:${compact(d.date)}`,
      `DTEND;VALUE=DATE:${nextDay(d.date)}`,
      `SUMMARY:${esc(`${d.title} · ${d.cardName}${d.approx ? " (approx.)" : ""}`)}`,
      `DESCRIPTION:${esc(d.detail)}`,
      "TRANSP:TRANSPARENT",
      "BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${esc(d.title)}`, "TRIGGER:-P3D", "END:VALARM",
      "END:VEVENT"
    );
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}
