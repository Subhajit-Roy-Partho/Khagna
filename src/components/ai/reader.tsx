"use client";
// Which model reads the user's data: Khagna's built-in one (no key needed) or the user's own provider (docs/25, 29).
import { useCallback, useEffect, useState } from "react";
import { presetOf } from "@/lib/ai/providers";
import { loadSettings, readKey } from "@/lib/ai/settings";
import { api } from "@/components/wallet/wallet-utils";
import ConnectionCard, { type Connection } from "./ConnectionCard";

type Builtin = { available: false } | { available: true; provider: string; model: string; limit: number; used: number };

export type Reader = {
  loading: boolean;
  builtin: Extract<Builtin, { available: true }> | null;
  own: boolean;
  setOwn: (v: boolean) => void;
  conn: Connection | null;
  setConn: (c: Connection | null) => void;
  ready: boolean;
  /** fields every model request carries */
  body: () => Record<string, unknown>;
  /** who receives the data, for consent texts */
  label: string;
  refresh: () => void;
};

export function useReader(): Reader {
  const [state, setState] = useState<Builtin | null>(null);
  const [own, setOwn] = useState(false);
  const [conn, setConn] = useState<Connection | null>(null);

  const refresh = useCallback(() => {
    void api<{ builtin: Builtin }>("/api/ai/extract").then((r) => setState(r.ok ? r.data.builtin : { available: false }));
  }, []);
  useEffect(() => {
    let live = true;
    void api<{ builtin: Builtin }>("/api/ai/extract").then((r) => {
      if (!live) return;
      const settings = loadSettings();
      const apiKey = readKey(settings.keyMode);
      if (apiKey) setConn({ settings, apiKey });
      setState(r.ok ? r.data.builtin : { available: false });
    });
    return () => { live = false; };
  }, []);

  const builtin = state?.available ? state : null;
  const useBuiltin = !!builtin && !own;
  return {
    loading: state === null,
    builtin,
    own,
    setOwn,
    conn,
    setConn,
    ready: useBuiltin || !!conn,
    body: () => (useBuiltin ? { builtin: true } : { provider: conn?.settings.provider, baseUrl: conn?.settings.baseUrl, model: conn?.settings.model, apiKey: conn?.apiKey }),
    label: useBuiltin ? `${builtin.provider} (model ${builtin.model})` : presetOf(conn?.settings.provider ?? "")?.label ?? "your AI provider",
    refresh,
  };
}

export default function ReaderChoice({ reader }: { reader: Reader }) {
  const { builtin, own, setOwn, setConn } = reader;
  if (reader.loading) return <div className="skeleton h-20 w-full" aria-busy="true" aria-label="Loading reader" />;
  if (!builtin) return <ConnectionCard onReady={setConn} />;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
      <fieldset className="surface surface-pad grid gap-1.5">
        <legend className="sr-only">Which AI model reads your data</legend>
        {([false, true] as const).map((v) => (
          <label key={String(v)} className={`flex min-h-[48px] cursor-pointer items-start gap-3 rounded-lg border px-3 py-2 text-sm ${own === v ? "border-brand bg-brand-soft" : "border-line bg-white"}`}>
            <input type="radio" name="reader" className="mt-1 h-4 w-4 accent-emerald-600" checked={own === v} onChange={() => setOwn(v)} />
            <span className="min-w-0">
              <span className="block font-medium text-ink">{v ? "My own AI provider" : "Built-in reader (no key needed)"}</span>
              <span className="block text-[12px] text-ink-mute">{v ? "Choose the provider and model; you pay them directly." : `${builtin.provider}, ${builtin.model}. ${builtin.used} of ${builtin.limit} reads used today.`}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {own && <ConnectionCard onReady={setConn} />}
    </div>
  );
}
