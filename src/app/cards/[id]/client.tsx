"use client";
import { useRef, useState } from "react";
import { motion } from "framer-motion";
import { useSession } from "next-auth/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Camera,
  Check,
  CreditCard,
  ExternalLink,
  Globe,
  Pencil,
  Phone,
  Plus,
  Gift,
  ShieldAlert,
  Star,
} from "lucide-react";
import { getOwned, toggleOwned } from "@/lib/owned-cards";
import { effectiveSignupExpiry, hasActiveSignup } from "@/lib/signup-bonus";
import CatalogBonusText from "@/components/wallet/SignupOffer";
import CommunityOffers from "@/components/wallet/CommunityOffers";
import { fmtDate } from "@/components/wallet/wallet-utils";
import CycleCalendar from "@/components/cycles/CycleCalendar";
import ExtrasSection from "@/components/extras/ExtrasSection";
import SuggestButton from "@/components/extras/SuggestButton";

const BEN_CATS = ["grocery", "dining", "travel", "fuel", "online", "pharmacy", "other"];
const BEN_PLACES = ["any", "supermarkets", "grocery", "wholesale", "online", "target", "whole foods", "kroger", "airlines", "anywhere"];
const BEN_TYPES = ["cashback", "points", "miles"];

function needAuth(router: ReturnType<typeof useRouter>): boolean {
  if (confirm("Sign in to manage this card. Go to sign-in?")) router.push("/signin");
  return true;
}

export default function CardDetailClient({
  card,
  benefits,
}: {
  card: Record<string, unknown>;
  benefits: Record<string, unknown>[];
}) {
  const { data: session } = useSession();
  const router = useRouter();
  const authed = !!session?.user;
  // catalog editing (benefits, details, images) is admin-only on the server; other users do not get the forms
  const isAdmin = session?.user?.role === "admin";
  const [mine, setMine] = useState(() => getOwned().includes(Number(card.id)));
  const [ben, setBen] = useState({ category: "grocery", merchant_place: "supermarkets", reward_rate: "5", reward_type: "cashback", cap: "", description: "" });
  const [msg, setMsg] = useState("");
  // edit-details form, prefilled from the card row
  const [edit, setEdit] = useState({
    name: String(card.name || ""),
    bank: String(card.bank || ""),
    annual_fee: String(card.annual_fee ?? 0),
    rating: String(card.rating ?? 0),
    apply_url: String(card.apply_url || ""),
    customer_care: String(card.customer_care || ""),
    fraud_number: String(card.fraud_number || ""),
    bank_website: String(card.bank_website || ""),
  });
  const [editMsg, setEditMsg] = useState("");
  const [imgBusy, setImgBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  async function patchCard(payload: Record<string, unknown>): Promise<boolean> {
    if (!authed) {
      needAuth(router);
      return false;
    }
    const r = await fetch("/api/cards", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: Number(card.id), ...payload }),
    });
    const j = await r.json();
    if (j.ok === false && r.status === 401) {
      router.push("/signin");
      return false;
    }
    return !!j.ok;
  }

  async function addBenefit() {
    if (!authed) {
      needAuth(router);
      return;
    }
    if (!ben.description.trim()) return alert("Describe the benefit first (e.g. 6% at U.S. supermarkets)");
    const rate = Number(ben.reward_rate);
    if (!isFinite(rate) || rate <= 0) return alert("Enter a valid reward rate");
    const r = await fetch("/api/cards", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ card_id: Number(card.id), benefit: { ...ben, reward_rate: rate } }),
    });
    const j = await r.json();
    if (j.ok === false && r.status === 401) {
      router.push("/signin");
      return;
    }
    if (j.ok) {
      setMsg("Benefit added ✓");
      setBen({ ...ben, description: "", cap: "" });
      setTimeout(() => window.location.reload(), 800);
    } else {
      setMsg(`Error: ${j.error}`);
    }
  }

  async function saveDetails() {
    setEditMsg("");
    const ok = await patchCard({
      ...edit,
      annual_fee: Number(edit.annual_fee) || 0,
      rating: Math.min(5, Math.max(0, Number(edit.rating) || 0)),
    });
    setEditMsg(ok ? "Saved ✓" : "Could not save.");
    if (ok) setTimeout(() => window.location.reload(), 800);
  }

  async function uploadImage(file: File) {
    if (!authed) {
      needAuth(router);
      return;
    }
    setImgBusy(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const up = await fetch("/api/upload", { method: "POST", body: form });
      const uj = await up.json();
      if (!uj.ok) {
        alert(`Upload failed: ${uj.error}`);
        return;
      }
      const ok = await patchCard({ image_url: String(uj.url) });
      if (ok) window.location.reload();
    } finally {
      setImgBusy(false);
    }
  }

  const care = String(card.customer_care || "");
  const fraud = String(card.fraud_number || "");
  const site = String(card.bank_website || "");
  const signup = card as unknown as Parameters<typeof hasActiveSignup>[0] & { signup_conditions?: string; signup_checked?: string; signup_source?: string };
  const signupLive = hasActiveSignup(signup);
  const signupEnd = effectiveSignupExpiry(signup);

  return (
    <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <Link href="/cards" className="inline-flex w-fit items-center gap-1.5 text-sm font-medium text-ink-soft hover:text-ink">
        <ArrowLeft size={16} aria-hidden />
        All cards
      </Link>

      <section className="surface surface-pad">
        <div className="flex flex-wrap items-start gap-4">
          {String(card.image_url || "") ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={String(card.image_url)} alt={String(card.name)} referrerPolicy="no-referrer" className="h-28 w-44 shrink-0 rounded-lg border border-line bg-white object-contain" />
          ) : (
            <span className="grid h-28 w-44 shrink-0 place-items-center rounded-lg border border-line bg-canvas text-ink-mute" aria-hidden="true">
              <CreditCard size={28} />
            </span>
          )}
          <div className="min-w-[min(100%,15rem)] flex-1">
            <h1 className="page-title">{String(card.name)}</h1>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span className="badge">{String(card.bank)}</span>
              <span className="badge">
                <Star size={12} aria-hidden />
                {String(card.rating)}
              </span>
              <span className="badge tnum">Annual fee ${String(card.annual_fee)}</span>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {String(card.apply_url || "") && (
                <a href={String(card.apply_url)} target="_blank" rel="noreferrer" className="btn btn-secondary btn-sm">
                  <ExternalLink size={14} aria-hidden />
                  Apply
                </a>
              )}
              {isAdmin && (
              <>
              <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadImage(f); }} />
              <button
                type="button"
                onClick={() => (authed ? fileRef.current?.click() : needAuth(router))}
                disabled={imgBusy}
                className="btn btn-secondary btn-sm"
              >
                <Camera size={14} aria-hidden />
                {imgBusy ? "Uploading…" : String(card.image_url || "") ? "Replace card image" : "Add card image"}
              </button>
              </>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMine(toggleOwned(Number(card.id)).includes(Number(card.id)))}
            aria-pressed={mine}
            className={`btn btn-sm shrink-0 ${mine ? "btn-primary" : "btn-secondary"}`}
          >
            {mine ? <Check size={14} aria-hidden /> : <Plus size={14} aria-hidden />}
            {mine ? "In my wallet" : "I have this card"}
          </button>
        </div>

        {(care || fraud || site) && (
          <div className="mt-5 border-t border-line pt-4">
            <p className="eyebrow">Issuer contact</p>
            <ul className="mt-3 grid gap-3 text-sm sm:grid-cols-3">
              {care && (
                <li className="flex min-w-0 items-center gap-2.5">
                  <span className="icon-tile shrink-0" aria-hidden="true">
                    <Phone size={15} />
                  </span>
                  <span className="min-w-0">
                    <span className="field-label">Customer care</span>
                    <a href={`tel:${care.replace(/[^+\d]/g, "")}`} className="tnum block truncate font-medium text-brand-strong hover:underline">{care}</a>
                  </span>
                </li>
              )}
              {fraud && (
                <li className="flex min-w-0 items-center gap-2.5">
                  <span className="icon-tile shrink-0" aria-hidden="true">
                    <ShieldAlert size={15} />
                  </span>
                  <span className="min-w-0">
                    <span className="field-label">Lost / fraud line</span>
                    <a href={`tel:${fraud.replace(/[^+\d]/g, "")}`} className="tnum block truncate font-medium text-red-700 hover:underline">{fraud}</a>
                  </span>
                </li>
              )}
              {site && (
                <li className="flex min-w-0 items-center gap-2.5">
                  <span className="icon-tile shrink-0" aria-hidden="true">
                    <Globe size={15} />
                  </span>
                  <span className="min-w-0">
                    <span className="field-label">Bank website</span>
                    <a href={site.startsWith("http") ? site : `https://${site}`} target="_blank" rel="noreferrer" className="block truncate font-medium text-brand-strong hover:underline">{site.replace(/^https?:\/\//, "")}</a>
                  </span>
                </li>
              )}
            </ul>
          </div>
        )}
      </section>

      {String(card.signup_text || "") && (
        <section className={`surface surface-pad ${signupLive ? "border-amber-300 ring-1 ring-amber-200" : ""}`} aria-labelledby="signup-h">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="signup-h" className="section-title flex items-center gap-2"><Gift size={16} className="text-amber-700" aria-hidden /> Sign-up bonus</h2>
            {signupLive ? <span className="badge badge-amber">Current offer</span> : <span className="badge">Offer may have ended</span>}
          </div>
          <div className="mt-2">
            <CatalogBonusText c={signup} />
          </div>
          {signupEnd.date && (
            <p className={`mt-2 text-[13px] ${signupLive ? "text-ink-soft" : "font-medium text-amber-900"}`} data-testid="signup-expiry">
              {!signupLive
                ? "Offer may have ended — check with the issuer"
                : signupEnd.assumed
                  ? `Assumed to end ~${fmtDate(signupEnd.date)} (not confirmed by the issuer)`
                  : `Ends ${fmtDate(signupEnd.date)}`}
              {!signupLive && (
                <span className="font-normal text-ink-mute"> ({signupEnd.assumed ? `assumed end ~${fmtDate(signupEnd.date)}` : `ended ${fmtDate(signupEnd.date)}`})</span>
              )}
            </p>
          )}
          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-4">
            {Number(card.signup_spend) > 0 && (<div><dt className="eyebrow">Spend</dt><dd className="tnum font-medium text-ink">${Number(card.signup_spend).toLocaleString("en-US")}</dd></div>)}
            {Number(card.signup_days) > 0 && (<div><dt className="eyebrow">Window</dt><dd className="tnum font-medium text-ink">{Number(card.signup_days)} days</dd></div>)}
            {Number(card.signup_amount) > 0 && (<div><dt className="eyebrow">Reward</dt><dd className="tnum font-medium text-ink">{Number(card.signup_amount).toLocaleString("en-US")} {String(card.signup_type || "")}</dd></div>)}
          </dl>
          <div className="mt-2 -ml-2">
            <SuggestButton targetType="signup" targetId={Number(card.id)} label={`${String(card.name)} sign-up bonus`} />
          </div>
        </section>
      )}

      <section className="surface surface-pad">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="section-title">All benefits</h2>
          <span className="badge tnum">{benefits.length}</span>
        </div>
        <ul className="mt-3 divide-y divide-line text-sm">
          {benefits.map((b) => (
            <li key={String(b.id)} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:gap-3">
              <span className="chip tnum shrink-0 cursor-default self-start font-bold text-ink">
                {String(b.reward_rate)}{String(b.reward_type) === "cashback" ? "%" : "x"} {String(b.reward_type)}
              </span>
              <div className="min-w-0">
                <p className="text-ink">
                  on {String(b.category)} @ {String(b.merchant_place)}
                </p>
                <p className="mt-0.5 text-ink-soft">{String(b.description)}</p>
                {String(b.cap || "") && <p className="mt-1 text-xs text-ink-soft">Cap: {String(b.cap)}</p>}
                <div className="-ml-2 mt-1">
                  <SuggestButton targetType="benefit" targetId={Number(b.id)} label={`${String(b.reward_rate)}${String(b.reward_type) === "cashback" ? "%" : "x"} on ${String(b.category)}`} />
                </div>
              </div>
            </li>
          ))}
          {benefits.length === 0 && <li className="py-3 text-ink-soft">No benefits listed yet.</li>}
        </ul>
      </section>

      <CycleCalendar cardId={Number(card.id)} />

      <ExtrasSection cardId={Number(card.id)} bank={String(card.bank || "")} />

      <CommunityOffers cardId={Number(card.id)} />

      {isAdmin && (
      <>
      <section className="surface surface-pad">
        <h2 className="section-title flex flex-wrap items-center gap-1.5">
          <Plus size={16} className="text-brand-strong" aria-hidden />
          Add a benefit / reward
          {!authed && <span className="text-xs font-normal text-ink-soft">(sign-in required)</span>}
        </h2>
        <p className="mt-1 text-sm text-ink-soft">Spotted a grocery, dining, fuel or travel earn missing above? Add it — it feeds the best-card matcher instantly.</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="field-label">
            Category
            <select value={ben.category} onChange={(e) => setBen({ ...ben, category: e.target.value })} className="input">
              {BEN_CATS.map((c) => <option key={c}>{c}</option>)}
            </select>
          </label>
          <label className="field-label">
            Place
            <select value={ben.merchant_place} onChange={(e) => setBen({ ...ben, merchant_place: e.target.value })} className="input">
              {BEN_PLACES.map((p) => <option key={p}>{p}</option>)}
            </select>
          </label>
          <label className="field-label">
            Reward rate (% or x)
            <input value={ben.reward_rate} onChange={(e) => setBen({ ...ben, reward_rate: e.target.value })} inputMode="decimal" placeholder="e.g. 6" className="input tnum" />
          </label>
          <label className="field-label">
            Reward type
            <select value={ben.reward_type} onChange={(e) => setBen({ ...ben, reward_type: e.target.value })} className="input">
              {BEN_TYPES.map((t) => <option key={t}>{t}</option>)}
            </select>
          </label>
          <label className="field-label">
            Cap (optional)
            <input value={ben.cap} onChange={(e) => setBen({ ...ben, cap: e.target.value })} placeholder="e.g. up to $6,000/yr" className="input" />
          </label>
          <label className="field-label">
            Description
            <input value={ben.description} onChange={(e) => setBen({ ...ben, description: e.target.value })} placeholder="e.g. 6% at U.S. supermarkets" className="input" />
          </label>
        </div>
        <button type="button" onClick={addBenefit} className="btn btn-primary mt-4">Add benefit</button>
        {msg && (
          <p className={`mt-3 ${msg.startsWith("Error") ? "notice notice-error" : "notice notice-info"}`} role="status">{msg}</p>
        )}
      </section>

      <section className="surface surface-pad">
        <h2 className="section-title flex flex-wrap items-center gap-1.5">
          <Pencil size={16} className="text-brand-strong" aria-hidden />
          Edit card details
          {!authed && <span className="text-xs font-normal text-ink-soft">(sign-in required)</span>}
        </h2>
        <p className="mt-1 text-sm text-ink-soft">Fix the fee, add customer-care / fraud numbers, bank website, or an apply link.</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="field-label">
            Card name
            <input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} className="input" />
          </label>
          <label className="field-label">
            Bank / issuer
            <input value={edit.bank} onChange={(e) => setEdit({ ...edit, bank: e.target.value })} className="input" />
          </label>
          <label className="field-label">
            Annual fee ($)
            <input value={edit.annual_fee} onChange={(e) => setEdit({ ...edit, annual_fee: e.target.value })} inputMode="decimal" className="input tnum" />
          </label>
          <label className="field-label">
            Rating (0–5)
            <input value={edit.rating} onChange={(e) => setEdit({ ...edit, rating: e.target.value })} inputMode="decimal" className="input tnum" />
          </label>
          <label className="field-label">
            Customer care
            <input value={edit.customer_care} onChange={(e) => setEdit({ ...edit, customer_care: e.target.value })} placeholder="e.g. 1-800-555-0100" className="input tnum" />
          </label>
          <label className="field-label">
            Lost / fraud line
            <input value={edit.fraud_number} onChange={(e) => setEdit({ ...edit, fraud_number: e.target.value })} placeholder="e.g. 1-800-555-0199" className="input tnum" />
          </label>
          <label className="field-label">
            Bank website
            <input value={edit.bank_website} onChange={(e) => setEdit({ ...edit, bank_website: e.target.value })} placeholder="e.g. https://example-bank.com" className="input" />
          </label>
          <label className="field-label sm:col-span-2">
            Apply link
            <input value={edit.apply_url} onChange={(e) => setEdit({ ...edit, apply_url: e.target.value })} placeholder="https://…" className="input" />
          </label>
        </div>
        <button type="button" onClick={saveDetails} className="btn btn-primary mt-4">Save details</button>
        {editMsg && (
          <p className={`mt-3 ${editMsg === "Saved ✓" ? "notice notice-info" : "notice notice-error"}`} role="status">{editMsg}</p>
        )}
      </section>
      </>
      )}
    </motion.div>
  );
}
