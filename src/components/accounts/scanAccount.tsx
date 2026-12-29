"use client";
// "Scan to fill" for the add / edit bank-account dialog.
import ScanFill from "@/components/ai/ScanFill";
import type { ScanAccount } from "@/lib/ai/scan";
import type { Values } from "./FormSheet";

function toFields(a: ScanAccount): Values {
  const out: Values = {};
  const put = (k: string, v: string | number | null) => { if (v !== null && v !== "") out[k] = String(v); };
  put("bank", a.bank);
  put("name", a.name);
  put("type", a.account_type);
  put("last4", a.last4);
  put("balance", a.balance);
  put("balance_as_of", a.balance === null ? "" : a.balance_as_of || new Date().toISOString().slice(0, 10));
  put("apy", a.apy);
  return out;
}

export default function scanAccount(values: Values, fill: (v: Values) => void) {
  return <ScanFill type="bank" last4={values.last4} onFill={(a) => fill(toFields(a))} />;
}
