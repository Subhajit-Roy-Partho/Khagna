"use client";
import { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { motion } from "framer-motion";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import {
  ArrowLeftRight,
  Bot,
  Check,
  MapPin,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Scale,
  Search,
  ShoppingBasket,
  User,
  X,
} from "lucide-react";
import {
  CITIES,
  CITY_COORDS,
  UNIT_GROUPS,
  UNIT_LABELS,
  DEFAULT_DISPLAY_UNIT,
  convertPrice,
  pricePerKg,
  unitSystem,
} from "@/lib/units";
import { loadLoc, saveLoc, clearLoc } from "@/lib/location-pref";

const StoreMap = dynamic(() => import("@/components/StoreMap"), { ssr: false });

type ItemRow = {
  item: { id: number; name_en: string; name_bn: string; name_alt: string; category: string; image_url: string; base_unit: string };
  options: Record<string, unknown>[];
  displayUnit: string;
};

type StoreRow = {
  id: number;
  name: string;
  city: string;
  address: string;
  lat: number;
  lng: number;
  is_online: number;
};

const STOCK_OPTS = ["in_stock", "low_stock", "out_of_stock", "bad_product"];
const ITEM_CATEGORIES = ["grocery", "produce", "dairy", "meat", "fish", "bakery", "spices", "frozen", "beverages", "household", "other"];

function UnitSelect({
  value,
  onChange,
  id,
  className,
}: {
  value: string;
  onChange: (v: string) => void;
  id?: string;
  className?: string;
}) {
  return (
    <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={className ?? "input"}>
      {UNIT_GROUPS.map((g) => (
        <optgroup key={g.label} label={g.label}>
          {g.units.map((u) => (
            <option key={u} value={u}>
              {u === "piece" ? "per piece" : `per ${UNIT_LABELS[u] ?? u}`}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}

function UnitConverter() {
  const [amount, setAmount] = useState("1");
  const [from, setFrom] = useState<string>("lb");
  const [to, setTo] = useState<string>(DEFAULT_DISPLAY_UNIT);
  const val = parseFloat(amount);
  const out = isFinite(val) ? convertPrice(val, from, to) : NaN;
  const perKg = isFinite(val) ? pricePerKg(val, from) : NaN;
  return (
    <div className="surface surface-pad">
      <div className="flex flex-wrap items-center gap-2">
        <span className="icon-tile"><Scale size={16} aria-hidden /></span>
        <h2 className="section-title">Unit converter</h2>
        <span className="badge badge-brand">SI default</span>
      </div>
      <p className="mt-2 text-xs text-ink-mute">
        Prices are compared per-kg. Type a US quote (lb/oz) to see its SI price, or convert any way you like.
      </p>
      <div className="mt-4 grid grid-cols-1 items-end gap-3 text-sm sm:grid-cols-2 md:grid-cols-5">
        <label className="field-label">Amount ($)
          <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" placeholder="e.g. 2.99" className="input" />
        </label>
        <label className="field-label">From
          <UnitSelect value={from} onChange={setFrom} />
        </label>
        <button
          title="Swap units"
          aria-label="Swap units"
          onClick={() => { setFrom(to); setTo(from); }}
          className="btn btn-secondary w-full px-0"
        ><ArrowLeftRight size={16} aria-hidden /></button>
        <label className="field-label">To
          <UnitSelect value={to} onChange={setTo} />
        </label>
        <div className="tnum flex h-10 items-center justify-end rounded-[10px] border border-brand-line bg-brand-soft px-3 text-sm font-semibold text-brand-strong">
          {isFinite(out) ? `$${out.toFixed(2)}/${to}` : "—"}
        </div>
      </div>
      <p className="mt-2 text-[11px] text-ink-mute">
        {isFinite(perKg) ? <span className="tnum">= ${perKg.toFixed(2)}/kg reference · </span> : null}
        {from === to ? "Same unit." : unitSystem(to) === "si" ? "Converted to SI." : "Tip: switch “To” to kg/g for the SI reference."}
        {from === "piece" || to === "piece" ? " Piece ↔ weight can't convert." : ""}
      </p>
    </div>
  );
}

export default function StoresPage() {
  const { data: session } = useSession();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [city, setCity] = useState("Tempe");
  const [radiusKm, setRadiusKm] = useState(25);
  // SI default: kg. Users can switch to g (SI) or lb/oz (US) via the grouped
  // select + Metric/US quick toggle below.
  const [unit, setUnit] = useState<string>(DEFAULT_DISPLAY_UNIT);
  const [online, setOnline] = useState("include");
  const [lat, setLat] = useState(() => loadLoc().lat);
  const [lng, setLng] = useState(() => loadLoc().lng);
  const [data, setData] = useState<ItemRow[]>([]);
  const [stores, setStores] = useState<StoreRow[]>([]);
  const [loading, setLoading] = useState(false);
  // inline click-to-correct: {priceId, field} + draft value
  const [editing, setEditing] = useState<{ id: string; field: "price" | "quality" | "stock" } | null>(null);
  const [draft, setDraft] = useState("");
  const [locMsg, setLocMsg] = useState("");

  // ---- Add-inventory form state ----
  const [showAdd, setShowAdd] = useState(false);
  const [itemMode, setItemMode] = useState<"existing" | "new">("existing");
  const [storeMode, setStoreMode] = useState<"existing" | "new">("existing");
  const [invItemId, setInvItemId] = useState("");
  const [invStoreId, setInvStoreId] = useState("");
  const [invName, setInvName] = useState("");
  const [invCategory, setInvCategory] = useState("grocery");
  const [invBaseUnit, setInvBaseUnit] = useState<string>(DEFAULT_DISPLAY_UNIT);
  const [invStoreName, setInvStoreName] = useState("");
  const [invStoreCity, setInvStoreCity] = useState("Tempe");
  const [invPrice, setInvPrice] = useState("");
  const [invUnit, setInvUnit] = useState<string>(DEFAULT_DISPLAY_UNIT);
  const [invQuality, setInvQuality] = useState("3");
  const [invStock, setInvStock] = useState("in_stock");
  const [invNote, setInvNote] = useState("");
  const [invOnline, setInvOnline] = useState(false);
  const [invMsg, setInvMsg] = useState("");
  const [invBusy, setInvBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      await fetch("/api/init", { method: "POST" }).catch(() => {});
      if (!cancelled) {
        await Promise.all([search(), loadStores()]);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function search() {
    setLoading(true);
    try {
      const sp = new URLSearchParams({
        q, city, radiusKm: String(radiusKm), unit, online,
        lat: isFinite(lat) ? String(lat) : "",
        lng: isFinite(lng) ? String(lng) : "",
      });
      const r = await fetch(`/api/items?${sp}`);
      const j = await r.json();
      if (j.ok) setData(j.results);
    } finally {
      setLoading(false);
    }
  }

  async function loadStores() {
    try {
      const r = await fetch("/api/stores");
      const j = await r.json();
      if (j.ok) setStores(j.stores as StoreRow[]);
    } catch {
      /* ignore */
    }
  }

  // (initial search runs inside the mount effect above)

  function useMyLocation() {
    if (!navigator.geolocation) return alert("Geolocation not supported");
    navigator.geolocation.getCurrentPosition((p) => {
      setLat(p.coords.latitude); setLng(p.coords.longitude);
    });
  }

  function saveDefault() {
    saveLoc({ lat, lng, city });
    setLocMsg("Saved as your default location ✓");
    setTimeout(() => setLocMsg(""), 2500);
  }

  const mapStores = useMemo(() => {
    const m = new Map<number, { id: number; name: string; lat: number; lng: number; city: string }>();
    for (const r of data) for (const o of r.options as { store_id: number; store_name: string; store_lat: number; store_lng: number; store_city: string }[]) {
      m.set(Number(o.store_id), { id: Number(o.store_id), name: String(o.store_name), lat: Number(o.store_lat), lng: Number(o.store_lng), city: String(o.store_city) });
    }
    return [...m.values()];
  }, [data]);

  const itemOptions = useMemo(() => data.map((r) => r.item), [data]);

  function startEdit(id: string, field: "price" | "quality" | "stock", current: string) {
    if (!session?.user) {
      if (confirm("Sign in to correct prices. Go to sign-in?")) router.push("/signin");
      return;
    }
    setEditing({ id, field });
    setDraft(current);
  }

  async function saveEdit(opt: Record<string, unknown>, itemId: number) {
    if (!editing) return;
    const payload: Record<string, unknown> = {
      item_id: itemId,
      store_id: Number(opt.store_id),
      price: Number(opt.price),
      unit: String(opt.unit),
      quality: Number(opt.quality) || 3,
      stock_level: String(opt.stock_level),
      is_online: Number(opt.is_online),
      comment: "inline correction",
    };
    if (editing.field === "price") {
      const v = parseFloat(draft);
      if (!isFinite(v) || v <= 0) return alert("Enter a valid price");
      payload.price = v;
    } else if (editing.field === "quality") {
      payload.quality = Math.min(5, Math.max(1, parseInt(draft, 10) || 3));
    } else {
      if (!STOCK_OPTS.includes(draft)) return alert("Pick a valid stock status");
      payload.stock_level = draft;
    }
    const r = await fetch("/api/prices", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const j = await r.json();
    if (j.ok === false && r.status === 401) {
      router.push("/signin");
      return;
    }
    setEditing(null);
    alert(j.queued ? "Queued for review (fresh scrape wins)." : "Saved — thanks!");
    search();
  }

  // ---- Add inventory (new price entry, incl. new item / new store) ----
  const invPreview = (() => {
    const v = parseFloat(invPrice);
    if (!isFinite(v) || v <= 0) return null;
    const inDisplay = invUnit === unit ? v : convertPrice(v, invUnit, unit);
    return { inDisplay, perKg: pricePerKg(v, invUnit) };
  })();

  async function submitInventory() {
    if (!session?.user) {
      if (confirm("Sign in to add inventory. Go to sign-in?")) router.push("/signin");
      return;
    }
    const price = parseFloat(invPrice);
    if (!isFinite(price) || price <= 0) return alert("Enter a valid price (e.g. 3.49)");
    let itemId = invItemId ? Number(invItemId) : NaN;
    let storeId = invStoreId ? Number(invStoreId) : NaN;
    if (itemMode === "new" && !invName.trim()) return alert("Give the new item a name");
    if (storeMode === "new" && !invStoreName.trim()) return alert("Give the new store a name");
    if (itemMode === "existing" && !isFinite(itemId)) return alert("Pick an item (or switch to “New item”)");
    if (storeMode === "existing" && !isFinite(storeId)) return alert("Pick a store (or switch to “New store”)");
    setInvBusy(true);
    setInvMsg("");
    try {
      if (itemMode === "new") {
        const r = await fetch("/api/items", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name_en: invName.trim(), category: invCategory, base_unit: invBaseUnit }),
        });
        const j = await r.json();
        if (!j.ok) throw new Error(j.error || "Could not create item");
        // re-search to get the new item's id, then match by name
        await search();
        const r2 = await fetch(`/api/items?q=${encodeURIComponent(invName.trim())}`);
        const j2 = await r2.json();
        const found = (j2.results?.[0]?.item as { id: number } | undefined);
        if (!found) throw new Error("Item created — please re-open the form and pick it from the list.");
        itemId = found.id;
      }
      let isOnline = invOnline;
      if (storeMode === "new") {
        const r = await fetch("/api/stores", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: invStoreName.trim(),
            city: invOnline ? "Online" : invStoreCity.trim() || city,
            address: "",
            lat: invOnline ? 0 : isFinite(lat) ? lat : 0,
            lng: invOnline ? 0 : isFinite(lng) ? lng : 0,
            is_online: invOnline,
          }),
        });
        const j = await r.json();
        if (j.ok === false && r.status === 401) { router.push("/signin"); return; }
        if (!j.ok) throw new Error(j.error || "Could not create store");
        await loadStores();
        const r2 = await fetch("/api/stores");
        const j2 = await r2.json();
        const match = (j2.stores as StoreRow[]).find((s) => s.name === invStoreName.trim());
        if (!match) throw new Error("Store created — please re-open the form and pick it from the list.");
        storeId = match.id;
      } else {
        const picked = stores.find((s) => s.id === storeId);
        if (picked) isOnline = picked.is_online === 1;
      }
      const r = await fetch("/api/prices", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          item_id: itemId,
          store_id: storeId,
          price,
          unit: invUnit,
          quality: Math.min(5, Math.max(1, parseInt(invQuality, 10) || 3)),
          stock_level: invStock,
          is_online: isOnline ? 1 : 0,
          comment: invNote.trim() || "added from /stores inventory form",
        }),
      });
      const j = await r.json();
      if (j.ok === false && r.status === 401) { router.push("/signin"); return; }
      if (!j.ok) throw new Error(j.error || "Could not save price");
      setInvMsg(j.queued ? "Queued for review (fresh scrape wins) ✓" : "Inventory added ✓");
      setInvPrice("");
      setInvNote("");
      search();
    } catch (e) {
      setInvMsg(`Error: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setInvBusy(false);
    }
  }

  return (
    <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45 }} className="grid gap-4">
      <div className="page-header">
        <div>
          <h1 className="page-title">Compare prices near you</h1>
          <p className="page-sub">Per-store prices in SI units, with nearby and online stores in one list.</p>
        </div>
        <button onClick={() => setShowAdd((v) => !v)} className="btn btn-secondary">
          {showAdd ? <X size={16} aria-hidden /> : <Plus size={16} aria-hidden />}
          {showAdd ? "Hide add-inventory" : "Add inventory"}
        </button>
      </div>

      {showAdd && (
        <div className="surface surface-pad grid gap-4">
          <div>
            <h2 className="section-title">Add inventory / report a price</h2>
            <p className="mt-1 text-xs text-ink-mute">
              Add a price you saw in-store or online. Pick an existing item + store, or create them inline.
              Units default to SI (kg/g) — switch to lb/oz only if the shelf tag uses them.
              {session?.user ? "" : " Sign-in required."}
            </p>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            <div className="grid gap-3 rounded-xl border border-line bg-canvas p-4 text-sm">
              <div className="segmented">
                <button onClick={() => setItemMode("existing")} aria-pressed={itemMode === "existing"}>Existing item</button>
                <button onClick={() => setItemMode("new")} aria-pressed={itemMode === "new"}>New item</button>
              </div>
              {itemMode === "existing" ? (
                <label className="field-label">Item
                  <select value={invItemId} onChange={(e) => setInvItemId(e.target.value)} className="input">
                    <option value="">— pick an item —</option>
                    {itemOptions.map((it) => (
                      <option key={it.id} value={it.id}>{it.name_en} ({it.base_unit})</option>
                    ))}
                  </select>
                </label>
              ) : (
                <>
                  <label className="field-label">New item name (English)
                    <input value={invName} onChange={(e) => setInvName(e.target.value)} placeholder="e.g. Basmati Rice 5kg bag" className="input" />
                  </label>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="field-label">Category
                      <select value={invCategory} onChange={(e) => setInvCategory(e.target.value)} className="input">
                        {ITEM_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
                      </select>
                    </label>
                    <label className="field-label">Base unit (SI default)
                      <UnitSelect value={invBaseUnit} onChange={setInvBaseUnit} />
                    </label>
                  </div>
                </>
              )}
            </div>
            <div className="grid gap-3 rounded-xl border border-line bg-canvas p-4 text-sm">
              <div className="segmented">
                <button onClick={() => setStoreMode("existing")} aria-pressed={storeMode === "existing"}>Existing store</button>
                <button onClick={() => setStoreMode("new")} aria-pressed={storeMode === "new"}>New store</button>
              </div>
              {storeMode === "existing" ? (
                <label className="field-label">Store
                  <select value={invStoreId} onChange={(e) => setInvStoreId(e.target.value)} className="input">
                    <option value="">— pick a store —</option>
                    {stores.map((s) => (
                      <option key={s.id} value={s.id}>{s.name} · {s.is_online ? "online" : s.city}</option>
                    ))}
                  </select>
                </label>
              ) : (
                <>
                  <label className="field-label">New store name
                    <input value={invStoreName} onChange={(e) => setInvStoreName(e.target.value)} placeholder="e.g. Fry's Baseline" className="input" />
                  </label>
                  <div className="grid grid-cols-2 items-end gap-3">
                    <label className="field-label">City
                      <input value={invStoreCity} onChange={(e) => setInvStoreCity(e.target.value)} disabled={invOnline} className="input disabled:opacity-50" />
                    </label>
                    <label className="flex h-10 items-center gap-2 text-sm text-ink-soft">
                      <input type="checkbox" checked={invOnline} onChange={(e) => setInvOnline(e.target.checked)} className="h-4 w-4 accent-brand" /> Online store
                    </label>
                  </div>
                </>
              )}
            </div>
          </div>
          <div className="grid gap-3 rounded-xl border border-line bg-canvas p-4 text-sm sm:grid-cols-2 md:grid-cols-5">
            <label className="field-label">Price ($)
              <input value={invPrice} onChange={(e) => setInvPrice(e.target.value)} inputMode="decimal" placeholder="e.g. 4.99" className="input" />
            </label>
            <label className="field-label">Quoted unit (SI default)
              <UnitSelect value={invUnit} onChange={setInvUnit} />
            </label>
            <label className="field-label">Quality
              <select value={invQuality} onChange={(e) => setInvQuality(e.target.value)} className="input">
                {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n} ★</option>)}
              </select>
            </label>
            <label className="field-label">Stock
              <select value={invStock} onChange={(e) => setInvStock(e.target.value)} className="input">
                {STOCK_OPTS.map((s) => <option key={s}>{s}</option>)}
              </select>
            </label>
            <label className="field-label">Note (pack size, shelf tag…)
              <input value={invNote} onChange={(e) => setInvNote(e.target.value)} placeholder="e.g. 2lb bag" className="input" />
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <button onClick={submitInventory} disabled={invBusy} className="btn btn-primary">
              {invBusy ? "Saving…" : "Save inventory"}
            </button>
            {invPreview && (
              <span className="tnum text-xs text-ink-soft">
                Preview: <b>${parseFloat(invPrice).toFixed(2)}/{invUnit}</b>
                {" → "}
                {isFinite(invPreview.inDisplay) ? <b>${invPreview.inDisplay.toFixed(2)}/{unit}</b> : "per piece"}
                {isFinite(invPreview.perKg) ? <span className="text-ink-mute"> (${invPreview.perKg.toFixed(2)}/kg)</span> : null}
              </span>
            )}
            {invMsg && <span className="text-xs font-semibold text-brand-strong">{invMsg}</span>}
          </div>
        </div>
      )}

      <div className="surface surface-pad grid gap-4 md:grid-cols-3">
        <label className="field-label text-sm">Search item (English / বাংলা / alt)
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. basmati, মসুর, ilish" className="input" />
        </label>
        <label className="field-label text-sm">City
          <select value={city} onChange={(e) => {
            setCity(e.target.value);
            const c = CITY_COORDS[e.target.value];
            if (c) { setLat(c.lat); setLng(c.lng); }
          }} className="input">
            <option>All</option>
            {CITIES.map((c) => <option key={c}>{c}</option>)}
            <option>Online</option>
          </select>
        </label>
        <div className="text-sm">
          <label htmlFor="display-unit" className="field-label">Display unit + converter <span className="badge badge-brand ml-1">SI default</span></label>
          <UnitSelect id="display-unit" value={unit} onChange={setUnit} />
          <div className="segmented mt-2 max-w-full overflow-x-auto no-scrollbar">
            <button onClick={() => setUnit("kg")} title="Metric default" aria-pressed={unitSystem(unit) === "si" && unit === "kg"}>kg</button>
            <button onClick={() => setUnit("g")} title="Metric small packs" aria-pressed={unit === "g"}>g</button>
            <button onClick={() => setUnit("lb")} title="US customary" aria-pressed={unit === "lb"}>lb</button>
            <button onClick={() => setUnit("oz")} title="US customary" aria-pressed={unit === "oz"}>oz</button>
            <button onClick={() => setUnit("piece")} title="Count items" aria-pressed={unit === "piece"}>pc</button>
          </div>
        </div>
        <label className="field-label text-sm">Radius: <span className="tnum">{radiusKm}</span> km
          <input type="range" min={2} max={100} value={radiusKm} onChange={(e) => setRadiusKm(Number(e.target.value))} className="mt-3 w-full accent-brand" />
        </label>
        <label className="field-label text-sm">Store vs online
          <select value={online} onChange={(e) => setOnline(e.target.value)} className="input">
            <option value="include">Both</option>
            <option value="only">Online only</option>
            <option value="exclude">Physical stores only</option>
          </select>
        </label>
        <div className="flex flex-wrap items-end gap-2 text-sm">
          <button onClick={useMyLocation} className="btn btn-secondary"><MapPin size={15} aria-hidden />Use my location</button>
          <button onClick={saveDefault} title="Remember this city + coordinates as your default" className="btn btn-secondary"><Save size={15} aria-hidden />Set as default</button>
          <button onClick={() => { clearLoc(); setLat(33.4255); setLng(-111.94); setCity("Tempe"); }} className="btn btn-ghost"><RotateCcw size={15} aria-hidden />Reset to Tempe</button>
          <button onClick={search} className="btn btn-primary"><Search size={15} aria-hidden />{loading ? "Searching…" : "Search"}</button>
        </div>
        <p className="text-xs text-ink-mute md:col-span-3">
          <span className="tnum">Lat {isFinite(lat) ? lat.toFixed(3) : "—"}, Lng {isFinite(lng) ? lng.toFixed(3) : "—"}</span> · default: Tempe, AZ (change + “Set as default” to remember yours)
          {locMsg && <span className="font-medium text-brand-strong"> · {locMsg}</span>} · Scraped prices rank first.
        </p>
      </div>

      <UnitConverter />

      <StoreMap userLat={lat} userLng={lng} radiusKm={radiusKm} stores={mapStores} />

      <p className="flex items-start gap-1.5 text-xs text-ink-mute">
        <Pencil size={13} className="mt-0.5 shrink-0" aria-hidden />
        <span>Click any <b className="font-semibold text-ink-soft">price</b>, <b className="font-semibold text-ink-soft">quality</b> or <b className="font-semibold text-ink-soft">stock badge</b> to correct it inline{session?.user ? "" : " (sign-in required)"}.</span>
      </p>
      <div className="grid gap-4">
        {loading && data.length === 0 && (
          <div className="rounded-xl border border-dashed border-line-strong bg-surface px-4 py-8 text-center text-sm text-ink-mute">
            Searching nearby stores…
          </div>
        )}
        {!loading && data.length === 0 && (
          <div className="rounded-xl border border-dashed border-line-strong bg-surface px-4 py-8 text-center text-sm text-ink-mute">
            No items match these filters. Try a wider radius or clear the search.
          </div>
        )}
        {data.map(({ item, options }) => {
          const rawOptions = options as Record<string, unknown>[];
          const bestCandidate = rawOptions.find((o) => {
            const s = String(o.stock_level);
            return !s.includes("out") && !s.includes("bad");
          });
          const bestId = bestCandidate ? String(bestCandidate.id) : rawOptions[0] ? String(rawOptions[0].id) : null;
          return (
          <section key={item.id} className="surface overflow-hidden">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 px-5 pt-5">
              <h2 className="section-title text-base">{item.name_en}</h2>
              {item.name_bn && <span className="text-sm text-ink-soft">{item.name_bn}</span>}
              <span className="badge">{item.category}</span>
              <span className="text-xs text-ink-mute">{item.name_alt}</span>
            </div>
            {options.length === 0 && <p className="mx-5 mt-3 rounded-lg border border-dashed border-line-strong px-4 py-3 text-sm text-ink-mute">No stores in range.</p>}
            <div className="mt-3 overflow-x-auto slim-scroll border-t border-line">
              <table className="w-full min-w-[720px] text-sm">
                <thead><tr className="border-b border-line text-left text-xs uppercase tracking-wide text-ink-mute">
                  <th className="py-2 pl-5 pr-3 font-semibold">Item</th><th className="px-3 py-2 font-semibold">Store</th><th className="px-3 py-2 font-semibold">Dist</th><th className="px-3 py-2 text-right font-semibold">Quoted</th><th className="px-3 py-2 text-right font-semibold">Per {unit}</th><th className="px-3 py-2 font-semibold">Quality</th><th className="px-3 py-2 font-semibold">Stock</th><th className="py-2 pl-3 pr-5 font-semibold">Source</th>
                </tr></thead>
                <tbody className="divide-y divide-line">
                  {(options as Record<string, unknown>[]).map((o) => {
                    const quoted = Number(o.price);
                    const conv = o.unit === unit ? quoted : convertPrice(quoted, String(o.unit), unit);
                    const dist = Number(o.distanceKm);
                    const oid = String(o.id);
                    const isEd = editing?.id === oid;
                    const isBest = bestId !== null && oid === bestId;
                    return (
                      <tr key={oid} className="hover:bg-canvas">
                        <td className="py-2.5 pl-5 pr-3">
                          {String(o.image_url || "") ? (
                            // Intentional plain <img>: retailer CDN hotlinks aren't in
                            // next/image remotePatterns (see docs/02-architecture.md).
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={String(o.image_url)}
                              alt={item.name_en}
                              loading="lazy"
                              className="h-12 w-12 rounded-lg border border-line object-cover"
                              onError={(e) => { e.currentTarget.style.display = "none"; }}
                            />
                          ) : (
                            <span className="grid h-12 w-12 place-items-center rounded-lg border border-line bg-canvas text-ink-mute"><ShoppingBasket size={18} aria-hidden /></span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 font-medium text-ink">{String(o.store_name)} <span className="text-xs font-normal text-ink-mute">{Number(o.is_online) ? "· online" : `· ${String(o.store_city)}`}</span></td>
                        <td className="tnum whitespace-nowrap px-3 py-2.5 text-ink-soft">{Number(o.store_lat) === 0 ? "online" : isFinite(dist) ? `${dist.toFixed(1)} km` : "—"}</td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right">
                          {isEd && editing.field === "price" ? (
                            <span className="flex items-center justify-end gap-1">
                              <input autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") saveEdit(o, item.id); if (e.key === "Escape") setEditing(null); }} className="input mt-0 h-8 w-20 px-2 text-xs" />
                              <button onClick={() => saveEdit(o, item.id)} aria-label="Save price" className="btn btn-primary btn-sm w-8 px-0"><Check size={14} aria-hidden /></button>
                            </span>
                          ) : (
                            <button title="Click to correct price" onClick={() => startEdit(oid, "price", String(quoted))} className="tnum font-medium text-ink-soft underline decoration-line-strong underline-offset-2 hover:text-ink hover:decoration-ink">
                              ${quoted.toFixed(2)}/{String(o.unit)}
                            </button>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 text-right">
                          <span className="flex items-center justify-end gap-1.5">
                            <span className={`tnum font-semibold ${isBest ? "text-brand-strong" : "text-ink"}`}>{isFinite(conv) ? `$${conv.toFixed(2)}` : `$${quoted.toFixed(2)}/pc`}</span>
                            {isBest && <span className="badge badge-brand">Best price</span>}
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5">
                          {isEd && editing.field === "quality" ? (
                            <span className="flex items-center gap-1">
                              <select autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} className="input mt-0 h-8 w-20 px-2 text-xs">
                                {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n} ★</option>)}
                              </select>
                              <button onClick={() => saveEdit(o, item.id)} aria-label="Save quality" className="btn btn-primary btn-sm w-8 px-0"><Check size={14} aria-hidden /></button>
                            </span>
                          ) : (
                            <button title="Click to correct quality" onClick={() => startEdit(oid, "quality", String(Number(o.quality) || 3))} className="inline-flex items-center gap-1.5 rounded px-1 text-ink-soft hover:text-ink hover:underline">
                              <span aria-hidden className="text-amber-500">{"★".repeat(Number(o.quality) || 3)}</span>
                              <span className="tnum text-xs text-ink-mute">{Number(o.quality) || 3}/5</span>
                            </button>
                          )}
                        </td>
                        <td className="px-3 py-2.5">
                          {isEd && editing.field === "stock" ? (
                            <span className="flex items-center gap-1">
                              <select autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} className="input mt-0 h-8 w-28 px-2 text-xs">
                                {STOCK_OPTS.map((s) => <option key={s}>{s}</option>)}
                              </select>
                              <button onClick={() => saveEdit(o, item.id)} aria-label="Save stock" className="btn btn-primary btn-sm w-8 px-0"><Check size={14} aria-hidden /></button>
                            </span>
                          ) : (
                            <button title="Click to correct stock" onClick={() => startEdit(oid, "stock", String(o.stock_level))} className={`badge cursor-pointer hover:opacity-80 ${String(o.stock_level).includes("out") || String(o.stock_level).includes("bad") ? "badge-red" : String(o.stock_level).includes("low") ? "badge-amber" : "badge-brand"}`}>{String(o.stock_level)}</button>
                          )}
                        </td>
                        <td className="whitespace-nowrap py-2.5 pl-3 pr-5">
                          {String(o.source) === "scraped" ? (
                            <span className="badge badge-blue"><Bot size={12} aria-hidden />Scraped</span>
                          ) : (
                            <span className="badge"><User size={12} aria-hidden />Manual</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="px-5 pb-4 pt-2 text-[11px] text-ink-mute">Sorted cheapest-first in {unit} (per-kg normalized for weight units). {String((options[0] as Record<string, unknown> | undefined)?.source) === "scraped" ? "Top result is auto-scraped." : ""} Best per-kg ref: {(() => { const v = (options[0] as Record<string, unknown> | undefined); return v ? pricePerKg(Number(v.price), String(v.unit)).toFixed(2) : "—"; })()}/kg</p>
          </section>
          );
        })}
      </div>
    </motion.div>
  );
}
