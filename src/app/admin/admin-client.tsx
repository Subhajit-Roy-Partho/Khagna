"use client";
import { useEffect, useState } from "react";
import { CalendarDays, ClipboardList, Database, Flag, LayoutGrid, ScrollText, Shield, Sparkles, Store, Tag, Users } from "lucide-react";
import OverviewTab from "./overview-tab";
import UsersTab from "./users-tab";
import CatalogTab from "./catalog-tab";
import CrawlTab from "./crawl-tab";
import AuditTab from "./audit-tab";
import OffersTab from "./offers-tab";
import SuggestionsTab from "./suggestions-tab";
import ExtrasTab from "./extras-tab";
import CyclesTab from "./cycles-tab";
import ContentTab from "./content-tab";

const TABS = [
  { id: "overview", label: "Overview", Icon: LayoutGrid },
  { id: "users", label: "Users", Icon: Users },
  { id: "catalog", label: "Catalog", Icon: Database },
  { id: "offers", label: "Offers", Icon: Tag },
  { id: "suggestions", label: "Suggestions", Icon: Flag },
  { id: "extras", label: "Extras", Icon: Sparkles },
  { id: "cycles", label: "Cycles", Icon: CalendarDays },
  { id: "content", label: "Content", Icon: Store },
  { id: "crawl", label: "Crawl", Icon: ClipboardList },
  { id: "audit", label: "Audit log", Icon: ScrollText },
] as const;
type TabId = (typeof TABS)[number]["id"];

function fromHash(): TabId {
  const h = typeof window === "undefined" ? "" : window.location.hash.replace("#", "");
  return (TABS.find((t) => t.id === h)?.id ?? "overview") as TabId;
}

export default function AdminClient({ me }: { me: string }) {
  const [tab, setTab] = useState<TabId>("overview");

  // Read the hash after mount (SSR renders "overview") and follow back/forward.
  useEffect(() => {
    const sync = () => setTab(fromHash());
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);

  function pick(id: TabId) {
    setTab(id);
    history.replaceState(null, "", `#${id}`);
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
      <div className="page-header">
        <div>
          <p className="eyebrow flex items-center gap-1.5">
            <Shield size={12} aria-hidden /> Admin
          </p>
          <h1 className="page-title">Admin panel</h1>
          <p className="page-sub">Signed in as {me}. Every change here is written to the audit log.</p>
        </div>
      </div>

      <div className="no-scrollbar -mx-4 overflow-x-auto px-4">
        <div className="segmented" role="group" aria-label="Admin sections">
          {TABS.map(({ id, label, Icon }) => (
            <button key={id} type="button" aria-pressed={tab === id} onClick={() => pick(id)} className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <Icon size={14} aria-hidden /> {label}
            </button>
          ))}
        </div>
      </div>

      <section aria-label={`${tab} section`}>
        {tab === "overview" && <OverviewTab />}
        {tab === "users" && <UsersTab me={me} />}
        {tab === "catalog" && <CatalogTab />}
        {tab === "offers" && <OffersTab />}
        {tab === "suggestions" && <SuggestionsTab />}
        {tab === "extras" && <ExtrasTab />}
        {tab === "cycles" && <CyclesTab />}
        {tab === "content" && <ContentTab />}
        {tab === "crawl" && <CrawlTab />}
        {tab === "audit" && <AuditTab />}
      </section>
    </div>
  );
}
