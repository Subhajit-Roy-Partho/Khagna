"use client";
import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ClipboardList, CreditCard, Eye, MessageSquare, Play, RefreshCw, ShoppingCart, Store } from "lucide-react";

function tagBadge(tag: string) {
  if (tag === "good_deal") return "badge badge-brand";
  if (tag === "bad_product" || tag === "price_wrong") return "badge badge-red";
  if (tag === "low_stock" || tag === "out_of_stock") return "badge badge-amber";
  return "badge badge-blue";
}

function statusBadge(status: string) {
  if (status === "approved") return "badge badge-brand";
  if (status === "rejected") return "badge badge-red";
  if (status === "pending") return "badge badge-amber";
  return "badge";
}

export default function DashboardPage() {
  const { data: session } = useSession();
  const router = useRouter();
  const authed = !!session?.user;
  const [data, setData] = useState<{ corrections: Record<string, unknown>[]; comments: Record<string, unknown>[]; signedIn?: boolean }>({ corrections: [], comments: [] });
  const [comment, setComment] = useState({ store_id: "", item_id: "", text: "", tag: "info" });
  const [storeForm, setStoreForm] = useState({ name: "", city: "Tempe", address: "", lat: "", lng: "", is_online: false });
  const [msg, setMsg] = useState("");

  async function load() {
    const r = await fetch("/api/comments");
    const j = await r.json();
    if (j.ok) setData(j);
    await fetch("/api/init", { method: "POST" }).catch(() => {});
  }
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const r = await fetch("/api/comments");
      const j = await r.json();
      if (!cancelled && j.ok) setData(j);
      await fetch("/api/init", { method: "POST" }).catch(() => {});
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  function needAuth(): boolean {
    if (!authed) {
      if (confirm("Sign in to make changes. Go to sign-in?")) router.push("/signin");
      return true;
    }
    return false;
  }

  async function postComment() {
    if (needAuth()) return;
    if (!comment.text.trim()) return alert("Write a comment first");
    const r = await fetch("/api/comments", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ store_id: comment.store_id ? Number(comment.store_id) : null, item_id: comment.item_id ? Number(comment.item_id) : null, text: comment.text, tag: comment.tag }),
    });
    const j = await r.json();
    if (j.ok === false && r.status === 401) { router.push("/signin"); return; }
    if (j.ok) { setComment({ ...comment, text: "" }); load(); }
  }

  async function addStore() {
    if (needAuth()) return;
    if (!storeForm.name.trim()) return alert("Store name required");
    const r = await fetch("/api/stores", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...storeForm, lat: Number(storeForm.lat) || 0, lng: Number(storeForm.lng) || 0 }),
    });
    const j = await r.json();
    if (j.ok === false && r.status === 401) { router.push("/signin"); return; }
    setMsg(j.ok ? "Store added ✓" : `Error: ${j.error}`);
  }

  async function runScrape() {
    setMsg("Scraping…");
    const r = await fetch("/api/scrape", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ runAll: true }) });
    const j = await r.json();
    setMsg(j.ok ? `Scraper updated ${j.updated} prices (scraped wins over manual) ✓` : `Error: ${j.error}`);
  }

  async function seedCards() {
    if (needAuth()) return;
    setMsg("Seeding USA cards catalog…");
    const r = await fetch("/api/seed-usa-cards", { method: "POST" });
    const j = await r.json();
    if (j.ok === false && r.status === 401) { router.push("/signin"); return; }
    setMsg(j.ok ? `USA cards: +${j.cardsAdded} new, ${j.cardsKept} kept · +${j.bensAdded} benefits ✓` : `Error: ${j.error}`);
  }

  async function runCrawl() {    setMsg("Crawling Tempe groceries (Fry's direct + Google Shopping backfill)…");
    const r = await fetch("/api/crawl", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ retailers: ["frys", "target", "walmart", "samsclub", "costco"], limit: 3 }),
    });
    const j = await r.json();
    if (j.ok) {
      const by: Record<string, number> = {};
      for (const a of j.attempts as { status: string }[]) by[a.status] = (by[a.status] ?? 0) + 1;
      setMsg(`Crawl done: +${j.pricesUpserted} prices (${Object.entries(by).map(([k, v]) => `${v} ${k}`).join(", ")}) ✓`);
    } else {
      setMsg(`Error: ${j.error}`);
    }
  }

  return (
    <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45 }} className="grid gap-6">
      <div className="page-header">
        <div>
          <h1 className="page-title">User dashboard</h1>
          <p className="page-sub">Submit price corrections and comments, add stores, and run catalog maintenance jobs.</p>
        </div>
      </div>

      {!authed && (
        <div className="notice flex items-start gap-2.5">
          <Eye size={16} aria-hidden className="mt-0.5 shrink-0" />
          <p className="min-w-0">
            Browsing is public, but changes need an account —{" "}
            <a href="/signin" className="font-semibold text-brand-strong underline underline-offset-2">sign in</a>{" "}
            to correct prices, comment, or add stores &amp; cards. Your name/avatar will appear on everything you post.
          </p>
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="surface surface-pad">
          <div className="flex items-start gap-3">
            <span className="icon-tile shrink-0"><MessageSquare size={16} aria-hidden /></span>
            <div className="min-w-0">
              <h2 className="section-title">Leave a comment / flag</h2>
              <p className="mt-0.5 text-sm text-ink-mute">Tags: low_stock, bad_product, good_deal, info…</p>
            </div>
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="comment-store" className="field-label">Store ID (optional)</label>
              <input id="comment-store" value={comment.store_id} onChange={(e) => setComment({ ...comment, store_id: e.target.value })} placeholder="Enter store ID" className="input" />
            </div>
            <div>
              <label htmlFor="comment-item" className="field-label">Item ID (optional)</label>
              <input id="comment-item" value={comment.item_id} onChange={(e) => setComment({ ...comment, item_id: e.target.value })} placeholder="Enter item ID" className="input" />
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="comment-tag" className="field-label">Tag</label>
              <select id="comment-tag" value={comment.tag} onChange={(e) => setComment({ ...comment, tag: e.target.value })} className="input">
                {["info", "low_stock", "out_of_stock", "bad_product", "good_deal", "price_wrong"].map((t) => <option key={t}>{t}</option>)}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="comment-text" className="field-label">Comment</label>
              <textarea id="comment-text" value={comment.text} onChange={(e) => setComment({ ...comment, text: e.target.value })} placeholder="e.g. Eggs running low at Fry's Baseline…" className="input" rows={3} />
            </div>
          </div>
          <div className="mt-4 flex justify-end">
            <button onClick={postComment} className="btn btn-primary w-full sm:w-auto">
              Post{authed ? ` as ${(session?.user as { name?: string })?.name}` : ""}
            </button>
          </div>
        </section>

        <section className="surface surface-pad">
          <div className="flex items-start gap-3">
            <span className="icon-tile shrink-0"><Store size={16} aria-hidden /></span>
            <div className="min-w-0">
              <h2 className="section-title">Add a store</h2>
              <p className="mt-0.5 text-sm text-ink-mute">Add a grocery store to the price comparison directory.</p>
            </div>
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label htmlFor="store-name" className="field-label">Store name</label>
              <input id="store-name" value={storeForm.name} onChange={(e) => setStoreForm({ ...storeForm, name: e.target.value })} placeholder="Store name" className="input" />
            </div>
            <div>
              <label htmlFor="store-city" className="field-label">City</label>
              <input id="store-city" value={storeForm.city} onChange={(e) => setStoreForm({ ...storeForm, city: e.target.value })} placeholder="City" className="input" />
            </div>
            <div>
              <label htmlFor="store-address" className="field-label">Address</label>
              <input id="store-address" value={storeForm.address} onChange={(e) => setStoreForm({ ...storeForm, address: e.target.value })} placeholder="Address" className="input" />
            </div>
            <div>
              <label htmlFor="store-lat" className="field-label">Latitude</label>
              <input id="store-lat" value={storeForm.lat} onChange={(e) => setStoreForm({ ...storeForm, lat: e.target.value })} placeholder="lat" className="input" />
            </div>
            <div>
              <label htmlFor="store-lng" className="field-label">Longitude</label>
              <input id="store-lng" value={storeForm.lng} onChange={(e) => setStoreForm({ ...storeForm, lng: e.target.value })} placeholder="lng" className="input" />
            </div>
            <label className="flex items-center gap-2 text-sm font-medium text-ink-soft sm:col-span-2">
              <input type="checkbox" checked={storeForm.is_online} onChange={(e) => setStoreForm({ ...storeForm, is_online: e.target.checked })} className="h-4 w-4 accent-brand" /> Online store
            </label>
          </div>
          <div className="mt-4 flex justify-end">
            <button onClick={addStore} className="btn btn-primary w-full sm:w-auto">Add store</button>
          </div>
        </section>
      </div>

      {msg && (
        <div role="status" className={`notice ${msg.startsWith("Error") ? "notice-error" : "notice-info"}`}>{msg}</div>
      )}

      <section className="surface surface-pad">
        <div className="flex items-start gap-3">
          <span className="icon-tile shrink-0"><ShoppingCart size={16} aria-hidden /></span>
          <div className="min-w-0">
            <h2 className="section-title">Grocery crawl (server)</h2>
            <p className="mt-0.5 text-sm text-ink-mute">
              Fry&apos;s direct plus Google Shopping backfill for Target, Walmart, Costco and Sam&apos;s Club. Also runs weekly automatically.
            </p>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <button onClick={runCrawl} className="btn btn-primary">
            <Play size={14} aria-hidden /> Run grocery crawl now
          </button>
          <button onClick={seedCards} className="btn btn-secondary">
            <CreditCard size={14} aria-hidden /> Seed USA cards
          </button>
          <button onClick={runScrape} className="btn btn-ghost">
            <RefreshCw size={14} aria-hidden /> Legacy scraper
          </button>
        </div>
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="surface surface-pad">
          <div className="flex items-start gap-3">
            <span className="icon-tile shrink-0"><ClipboardList size={16} aria-hidden /></span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="section-title">Recent corrections</h2>
                <span className="badge tnum">{data.corrections.length}</span>
              </div>
              <p className="mt-0.5 text-sm text-ink-mute">Latest price corrections submitted by the community.</p>
            </div>
          </div>
          <ul className="mt-3 max-h-80 divide-y divide-line overflow-auto text-sm">
            {data.corrections.map((c) => (
              <li key={String(c.id)} className="flex flex-col gap-1.5 py-2.5">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="tnum text-xs font-medium text-ink-mute">#{String(c.id)}</span>
                  <span className="text-ink">Item {String(c.item_id)} at store {String(c.store_id)}</span>
                  <span className={statusBadge(String(c.status))}>{String(c.status)}</span>
                  {c.created_at ? <span className="tnum ml-auto text-xs text-ink-mute">{String(c.created_at).slice(0, 10)}</span> : null}
                </div>
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-ink-soft">
                  <span className="tnum line-through">{String(c.old_price)}</span>
                  <span aria-hidden="true">→</span>
                  <span className="tnum font-semibold text-ink">{String(c.new_price)}</span>
                  {String(c.comment || "") && <span className="break-words text-ink-mute">· {String(c.comment)}</span>}
                  {String(c.author_name || "") && <span className="text-brand-strong">· by {String(c.author_name)}</span>}
                </div>
              </li>
            ))}
            {data.corrections.length === 0 && (
              <li className="py-3 text-sm text-ink-mute">
                {authed || data.signedIn ? "None yet." : (
                  <>
                    <Link href="/signin" className="font-medium text-brand-strong underline underline-offset-2">Sign in</Link> to see the corrections log.
                  </>
                )}
              </li>
            )}
          </ul>
        </section>

        <section className="surface surface-pad">
          <div className="flex items-start gap-3">
            <span className="icon-tile shrink-0"><MessageSquare size={16} aria-hidden /></span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="section-title">Recent comments</h2>
                <span className="badge tnum">{data.comments.length}</span>
              </div>
              <p className="mt-0.5 text-sm text-ink-mute">Recent notes and flags from shoppers.</p>
            </div>
          </div>
          <ul className="mt-3 max-h-80 divide-y divide-line overflow-auto text-sm">
            {data.comments.map((c) => (
              <li key={String(c.id)} className="flex flex-col gap-1.5 py-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={tagBadge(String(c.tag))}>{String(c.tag)}</span>
                  <span className="break-words text-ink-soft">{String(c.text)}</span>
                </div>
                {(String(c.author_name || "") !== "" || Boolean(c.created_at)) && (
                  <div className="flex flex-wrap items-center gap-2 text-xs text-ink-mute">
                    {String(c.author_name || "") && (
                      <span className="inline-flex items-center gap-1.5">
                        {String(c.author_image || "") ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={String(c.author_image)} alt="" className="h-4 w-4 rounded-full border border-line object-cover" />
                        ) : null}
                        {String(c.author_name)}
                      </span>
                    )}
                    {c.created_at ? <span className="tnum">{String(c.created_at).slice(0, 10)}</span> : null}
                  </div>
                )}
              </li>
            ))}
            {data.comments.length === 0 && <li className="py-3 text-sm text-ink-mute">None yet.</li>}
          </ul>
        </section>
      </div>
    </motion.div>
  );
}
