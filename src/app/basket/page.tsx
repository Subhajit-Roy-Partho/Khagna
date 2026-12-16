"use client";
import { Fragment, useEffect, useState } from "react";
import { motion } from "framer-motion";
import { convertPrice } from "@/lib/units";
import { loadLoc } from "@/lib/location-pref";
import { haversineKm, optimizeBasket, type BasketOption } from "@/lib/geo";
import { MapPin, Plus, Trophy, X } from "lucide-react";
import PayWithCard from "@/components/basket/PayWithCard";

type Found = { item: { id: number; name_en: string }; options: Record<string, unknown>[] };

export default function BasketPage() {
  const [lines, setLines] = useState<{ q: string; qty: number; unit: string }[]>([
    { q: "basmati", qty: 2, unit: "kg" },
    { q: "masoor", qty: 1, unit: "kg" },
  ]);
  const [lat, setLat] = useState(() => loadLoc().lat);
  const [lng, setLng] = useState(() => loadLoc().lng);
  const [plans, setPlans] = useState<ReturnType<typeof optimizeBasket>>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => { fetch("/api/init", { method: "POST" }).catch(() => {}); }, []);

  function setLine(i: number, patch: Partial<{ q: string; qty: number; unit: string }>) {
    setLines(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  }

  async function optimize() {
    setLoading(true);
    try {
      const perItem: BasketOption[][] = [];
      const storeCoords = new Map<number, { lat: number; lng: number }>();
      for (const line of lines) {
        if (!line.q.trim()) continue;
        const sp = new URLSearchParams({ q: line.q, lat: String(lat), lng: String(lng), radiusKm: "200", unit: line.unit });
        const r = await fetch(`/api/items?${sp}`);
        const j = await r.json();
        const found: Found[] = j.results || [];
        const best = found[0];
        if (!best) continue;
        const opts: BasketOption[] = (best.options as Record<string, unknown>[]).map((o) => {
          const quoted = Number(o.price);
          const conv = String(o.unit) === line.unit ? quoted : convertPrice(quoted, String(o.unit), line.unit);
          const unitPrice = isFinite(conv) ? conv : quoted;
          storeCoords.set(Number(o.store_id), { lat: Number(o.store_lat), lng: Number(o.store_lng) });
          const dist = Number(o.store_lat) === 0 ? 0 : haversineKm(lat, lng, Number(o.store_lat), Number(o.store_lng));
          return {
            itemId: best.item.id, itemName: best.item.name_en, qty: line.qty,
            storeId: Number(o.store_id), storeName: String(o.store_name),
            unitPrice, lineTotal: +(unitPrice * line.qty).toFixed(2),
            distanceKm: dist, isOnline: Number(o.is_online) === 1,
          };
        }).filter((o) => isFinite(o.unitPrice)).slice(0, 6);
        if (opts.length) perItem.push(opts);
      }
      setPlans(optimizeBasket(perItem, lat, lng, storeCoords));
    } finally {
      setLoading(false);
    }
  }

  return (
    <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45 }} className="grid gap-5">
      <div className="page-header">
        <div>
          <h1 className="page-title">Basket optimizer</h1>
          <p className="page-sub">Least cost, least travel.</p>
        </div>
      </div>

      <div className="surface surface-pad grid gap-4">
        <div>
          <p className="eyebrow">Shopping list</p>
          <h2 className="section-title mt-0.5">Items to compare</h2>
        </div>

        <div className="grid gap-2">
          {lines.map((l, i) => (
            <div key={i} className="grid grid-cols-[6rem_minmax(0,1fr)_auto] items-center gap-2 sm:grid-cols-[minmax(0,1fr)_6rem_8rem_auto]">
              <input
                value={l.q}
                onChange={(e) => setLine(i, { q: e.target.value })}
                placeholder="Item (e.g. basmati)"
                aria-label={`Item ${i + 1}`}
                className="input col-span-3 mt-0 sm:col-span-1"
              />
              <input
                type="number"
                min={0.1}
                step={0.1}
                value={l.qty}
                onChange={(e) => setLine(i, { qty: Number(e.target.value) })}
                aria-label={`Quantity for item ${i + 1}`}
                className="input tnum mt-0"
              />
              <select
                value={l.unit}
                onChange={(e) => setLine(i, { unit: e.target.value })}
                aria-label={`Unit for item ${i + 1}`}
                className="input mt-0"
              >
                {["kg", "g", "lb", "oz", "piece"].map((u) => <option key={u}>{u}</option>)}
              </select>
              <button
                type="button"
                onClick={() => setLines(lines.filter((_, j) => j !== i))}
                aria-label={`Remove item ${i + 1}`}
                className="btn btn-ghost btn-sm shrink-0 justify-self-end px-2 sm:justify-self-auto"
              >
                <X size={16} aria-hidden />
              </button>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => setLines([...lines, { q: "", qty: 1, unit: "kg" }])} className="btn btn-secondary">
            <Plus size={16} aria-hidden />
            Add item
          </button>
          <button
            type="button"
            onClick={() => { if (navigator.geolocation) navigator.geolocation.getCurrentPosition((p) => { setLat(p.coords.latitude); setLng(p.coords.longitude); }); }}
            className="btn btn-secondary"
          >
            <MapPin size={16} aria-hidden />
            My location
          </button>
          <button type="button" onClick={optimize} className="btn btn-primary sm:ml-auto">
            {loading ? "Optimizing…" : "Optimize"}
          </button>
        </div>

        <p className="tnum text-xs text-ink-soft">
          Location: {lat.toFixed(3)}, {lng.toFixed(3)} — travel cost ≈ $0.30/km + $2 per extra store stop.
        </p>
      </div>

      {plans.map((p, i) => (
        <Fragment key={i}>
        <article
          className={`surface surface-pad ${i === 0 ? "border-brand-line bg-brand-soft" : ""}`}
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="section-title">Option {i + 1}</h2>
              {i === 0 && (
                <span className="badge badge-brand">
                  <Trophy size={12} aria-hidden />
                  Best plan
                </span>
              )}
            </div>
            <p className="tnum text-lg font-semibold text-ink">${p.subtotal.toFixed(2)}</p>
          </div>
          <p className="tnum mt-1 text-sm text-ink-soft">
            {p.storeCount} store{p.storeCount > 1 ? "s" : ""} · ~{p.travelKm.toFixed(1)} km round-trip
          </p>
          <ul className="mt-3 divide-y divide-line text-sm">
            {p.assignment.map((a, j) => (
              <li key={j} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-2">
                <span className="min-w-0 text-ink-soft">
                  <span className="tnum">{a.qty} {lines[j]?.unit}</span>{" "}
                  <b className="font-semibold text-ink">{a.itemName}</b> @ {a.storeName}{" "}
                  {a.isOnline ? "(online)" : `(${a.distanceKm.toFixed(1)} km)`}
                </span>
                <span className="tnum font-semibold text-ink">${a.lineTotal.toFixed(2)}</span>
              </li>
            ))}
          </ul>
        </article>
        {i === 0 && <PayWithCard total={p.subtotal} />}
        </Fragment>
      ))}
    </motion.div>
  );
}
