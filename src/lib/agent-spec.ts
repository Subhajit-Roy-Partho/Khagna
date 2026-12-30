// Machine-readable description of the agent API (served by GET /api/agent/spec, no auth). Hand-written on purpose:
// it is the contract an external agent configures itself from. scripts/agent-spec-check.ts fails when a route that
// accepts a token is missing here, or a listed write route is not in the replay registry. Contract: docs/21, guide: docs/22.
import { AGENT_LIMITS, AGENT_SCOPES, type AgentScope } from "./agent-types";

export type SpecEndpoint = {
  method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  /** path with [name] segments, exactly as in the replay registry */
  path: string;
  scope: AgentScope;
  summary: string;
  query?: Record<string, string>;
  body?: Record<string, string>;
  example?: unknown;
  /** reads never change data; some POST bodies (an import preview) are read-only too */
  readOnly?: boolean;
  /** how a write behaves */
  writes?: "direct-or-queued" | "always-queued";
};

const W = "direct-or-queued" as const;

export const AGENT_ENDPOINTS: SpecEndpoint[] = [
  // ---- wallet:read
  { method: "GET", path: "/api/wallet", scope: "wallet:read", readOnly: true, summary: "All cards in the user's wallet plus a summary." },
  { method: "GET", path: "/api/wallet/[id]", scope: "wallet:read", readOnly: true, summary: "One wallet card (id = wallet card id from GET /api/wallet) with its choice slots." },
  { method: "GET", path: "/api/wallet/insights", scope: "wallet:read", readOnly: true, query: { month: "YYYY-MM (default: this month)" }, summary: "Spend and rewards insights for a month." },
  { method: "GET", path: "/api/wallet/export", scope: "wallet:read", readOnly: true, query: { format: "json | csv | yaml (yaml re-imports via POST /api/wallet/import)" }, summary: "Everything stored about the wallet." },
  { method: "GET", path: "/api/wallet/deadlines", scope: "wallet:read", readOnly: true, query: { horizon: "days ahead (default 400)", format: "ics for a calendar file" }, summary: "Upcoming dated things: sign-up bonus deadlines, offers, extras, annual fees, payment due dates." },
  { method: "GET", path: "/api/wallet/transactions", scope: "wallet:read", readOnly: true, query: { from: "YYYY-MM-DD", to: "YYYY-MM-DD", card: "wallet card id", category: "id", label: "label id or name", q: "text", min: "number", max: "number", excluded: "0 | 1 | all", review: "1 = needs review", sort: "date | amount", page: "1..", pageSize: "<= 200" }, summary: "Wallet-wide transactions with labels, filters and paging." },
  { method: "GET", path: "/api/wallet/transactions/[txnId]", scope: "wallet:read", readOnly: true, summary: "One transaction with its labels." },
  { method: "GET", path: "/api/wallet/transactions/export", scope: "wallet:read", readOnly: true, query: { format: "csv", "...": "same filters as the list" }, summary: "CSV export of the filtered transactions." },
  { method: "GET", path: "/api/wallet/labels", scope: "wallet:read", readOnly: true, summary: "Transaction labels with usage counts." },
  { method: "GET", path: "/api/wallet/rules", scope: "wallet:read", readOnly: true, summary: "Auto-label rules." },
  { method: "GET", path: "/api/wallet/analysis", scope: "wallet:read", readOnly: true, query: { from: "YYYY-MM-DD", to: "YYYY-MM-DD", card: "wallet card id", label: "label", excluded: "0 | 1 | all" }, summary: "Spending analysis: totals, monthly trend, categories, merchants, subscriptions, caps, anomalies, fees vs rewards." },
  { method: "GET", path: "/api/wallet/offers", scope: "wallet:read", readOnly: true, summary: "Offers and credits across all wallet cards, with the card name." },
  { method: "GET", path: "/api/wallet/[id]/offers", scope: "wallet:read", readOnly: true, summary: "Offers and credits on a wallet card." },
  { method: "GET", path: "/api/wallet/[id]/transactions", scope: "wallet:read", readOnly: true, query: { from: "YYYY-MM-DD", to: "YYYY-MM-DD", q: "text", limit: "1-500", offset: "number" }, summary: "Transactions of a wallet card." },
  { method: "GET", path: "/api/wallet/[id]/choices", scope: "wallet:read", readOnly: true, summary: "The holder's pick history for a card: which category was picked in each month / quarter (kept after picks expire, for year-over-year comparison)." },
  { method: "GET", path: "/api/extras", scope: "wallet:read", readOnly: true, query: { mine: "1 = extras for the user's wallet cards", card_id: "catalog card id", bank: "text", include_expired: "1" }, summary: "Extra benefits (shopping portals, activations ...). mine=1 needs this scope; without it the list is public." },

  { method: "GET", path: "/api/wallet/[id]/statements", scope: "wallet:read", readOnly: true, summary: "Statement history of a wallet card, newest first (docs/27)." },
  { method: "GET", path: "/api/wallet/accounts", scope: "wallet:read", readOnly: true, summary: "Bank accounts plus a summary." },
  { method: "GET", path: "/api/wallet/accounts/[id]", scope: "wallet:read", readOnly: true, summary: "One bank account." },
  { method: "GET", path: "/api/wallet/accounts/[id]/statements", scope: "wallet:read", readOnly: true, summary: "Statements of a bank account, newest first." },
  { method: "GET", path: "/api/wallet/accounts/[id]/transactions", scope: "wallet:read", readOnly: true, query: { from: "YYYY-MM-DD", to: "YYYY-MM-DD", q: "text", limit: "1-500", offset: "number" }, summary: "Transactions of a bank account." },

  // ---- wallet:write
  { method: "POST", path: "/api/wallet/[id]/statements", scope: "wallet:write", writes: W, summary: "Insert or update a card statement (one per card and period_end). All fields: docs/27.", body: { period_end: "YYYY-MM-DD (required, closing date)", period_start: "YYYY-MM-DD?", due_date: "YYYY-MM-DD?", "statement_balance, minimum_payment, previous_balance, payments_credits, purchases, fees, interest, credit_limit, available_credit, purchase_apr, cash_apr, rewards_earned, rewards_balance": "number?", source: "manual|ai|import|agent?", notes: "text?", replace: "true = also clear omitted fields", update_card: "false = do not refresh the card's balance/limit/APR" }, example: { period_end: "2026-11-15", due_date: "2026-12-10", statement_balance: 842.17, minimum_payment: 35, credit_limit: 8000, purchase_apr: 24.99, source: "agent" } },
  { method: "DELETE", path: "/api/wallet/[id]/statements", scope: "wallet:write", writes: "always-queued", query: { statement_id: "statement id" }, summary: "Remove a card statement (always a proposal)." },
  { method: "POST", path: "/api/wallet/accounts", scope: "wallet:write", writes: W, summary: "Add a bank account. Last four digits only.", body: { bank: "text", name: "text", type: "checking|savings|cd|money_market|other", last4: "4 digits?", holder_type: "primary|...?", "apy, balance, monthly_fee, min_balance": "number?", balance_as_of: "YYYY-MM-DD?", status: "active|frozen|closed?", notes: "text?" }, example: { bank: "Example Bank", name: "Everyday checking", type: "checking", last4: "0123", balance: 1500.25, balance_as_of: "2026-11-30" } },
  { method: "PATCH", path: "/api/wallet/accounts/[id]", scope: "wallet:write", writes: W, summary: "Change fields of a bank account.", body: { "...": "any subset of the POST /api/wallet/accounts fields" } },
  { method: "DELETE", path: "/api/wallet/accounts/[id]", scope: "wallet:write", writes: "always-queued", summary: "Delete a bank account with its statements and transactions (always a proposal)." },
  { method: "POST", path: "/api/wallet/accounts/[id]/statements", scope: "wallet:write", writes: W, summary: "Insert or update a bank statement (one per account and period_end).", body: { period_end: "YYYY-MM-DD (required)", period_start: "YYYY-MM-DD?", "opening_balance, closing_balance, deposits, withdrawals, fees, interest_earned, apy": "number?", source: "manual|ai|import|agent?", notes: "text?", replace: "true = also clear omitted fields", update_account: "false = do not refresh the account's balance/APY" } },
  { method: "DELETE", path: "/api/wallet/accounts/[id]/statements", scope: "wallet:write", writes: "always-queued", query: { statement_id: "statement id" }, summary: "Remove a bank statement (always a proposal)." },
  { method: "POST", path: "/api/wallet/accounts/[id]/transactions", scope: "wallet:write", writes: W, summary: "Add up to 500 bank transactions; duplicates are skipped.", body: { transactions: "[{date, description, amount (money in positive), category?, kind?, balance_after?, external_id?}]", source: "manual|ai|import|agent?", dedupe: "false = insert even if identical" } },
  { method: "DELETE", path: "/api/wallet/accounts/[id]/transactions", scope: "wallet:write", writes: "always-queued", query: { txn_id: "transaction id", all: "1 = every transaction of the account" }, summary: "Remove bank transactions (always a proposal)." },
  { method: "POST", path: "/api/wallet", scope: "wallet:write", writes: W, summary: "Add a card to the wallet.", body: { card_id: "catalog card id", custom: "{name, bank, annual_fee, benefits?} instead of card_id", "...": "optional nickname, last4 (last four digits only), opened_on, statement_day, due_day, status, notes, bonus_* ..." }, example: { card_id: 12, nickname: "Everyday", last4: "0123", opened_on: "2026-03-01" } },
  { method: "PATCH", path: "/api/wallet/[id]", scope: "wallet:write", writes: W, summary: "Change fields of a wallet card.", body: { "...": "any subset of the POST /api/wallet optional fields, e.g. fee_month, annual_fee_override, balance, status, bonus_deadline" }, example: { fee_month: 3, notes: "fee waived in March" } },
  { method: "DELETE", path: "/api/wallet/[id]", scope: "wallet:write", writes: "always-queued", summary: "Remove a card (with its benefits, offers and transactions). ALWAYS a proposal the user must approve." },
  { method: "POST", path: "/api/wallet/[id]/benefits", scope: "wallet:write", writes: W, summary: "Add a custom benefit to a wallet card.", body: { category: "grocery|dining|fuel|travel|online|pharmacy|shopping|utilities|transit|entertainment|other", merchant_place: "any or a place id", reward_rate: "0-100", reward_type: "cashback|points|miles", cap: "text?", description: "text", valid_to: "YYYY-MM-DD?" } },
  { method: "DELETE", path: "/api/wallet/[id]/benefits", scope: "wallet:write", writes: "always-queued", query: { benefit_id: "custom benefit id" }, summary: "Remove a custom benefit (always a proposal)." },
  { method: "PUT", path: "/api/wallet/[id]/choices", scope: "wallet:write", writes: W, summary: "Set the picks of a reward option group on a card.", body: { slot_key: "option group key from GET /api/wallet/[id] slots", picks: "string[] of option ids", valid_to: "YYYY-MM-DD?" } },
  { method: "PUT", path: "/api/wallet/[id]/activation", scope: "wallet:write", writes: W, summary: "Mark a bonus-category cycle (e.g. this quarter's rotating 5%) as activated, or clear the mark. Cycles come from GET /api/cycles?card_id=.", body: { cycle_id: "cycle id from GET /api/cycles", activated: "true | false" } },
  { method: "POST", path: "/api/wallet/[id]/offers", scope: "wallet:write", writes: W, summary: "Add an offer or credit to a wallet card.", body: { title: "text", kind: "credit|offer|perk", amount: "number", cadence: "once|monthly|quarterly|semiannual|annual", expires_on: "YYYY-MM-DD?", merchant: "text?", activation_required: "boolean?", share: "boolean? (share anonymously with the community, default false: opt-in)", notes: "text?" } },
  { method: "PATCH", path: "/api/wallet/[id]/offers", scope: "wallet:write", writes: W, summary: "Change an offer (offer_id in the body); used:1 marks it used.", body: { offer_id: "number", "...": "any POST field, used: 0|1" } },
  { method: "DELETE", path: "/api/wallet/[id]/offers", scope: "wallet:write", writes: "always-queued", query: { offer_id: "offer id" }, summary: "Remove an offer (always a proposal)." },
  { method: "POST", path: "/api/wallet/[id]/transactions", scope: "wallet:write", writes: W, summary: "Add up to 1000 transactions (duplicates by external_id are skipped).", body: { transactions: "[{posted_on, merchant, amount, category?, note?, external_id?}]", source: "manual|csv?" } },
  { method: "DELETE", path: "/api/wallet/[id]/transactions", scope: "wallet:write", writes: "always-queued", query: { txn_id: "transaction id", all: "1 = every transaction of the card" }, summary: "Remove transactions (always a proposal)." },
  { method: "POST", path: "/api/wallet/import", scope: "wallet:write", writes: W, summary: "Import a wallet YAML/JSON file (docs/15). mode:'preview' is a dry run that never writes and is always direct; mode:'apply' follows the token mode.", body: { content: "file text", format: "yaml|json|auto?", mode: "preview|apply", on_conflict: "skip|merge|replace?", skip_errors: "boolean?" } },
  { method: "POST", path: "/api/wallet/upload", scope: "wallet:write", writes: W, summary: "Upload CSV/OFX/QFX/QIF files as text; format, card or account and duplicates are worked out by the server. dry_run first. A proposal body is at most 50 KB: send small files, or use a token that writes directly.", body: { files: "[{name, content, card_id?, account_id?, create?: {bank, name, type?, last4?}, kind?: card|account, flip?}] up to 10", dry_run: "true = preview only, never writes", create_missing: "true = create the card / account when none matches" } },
  { method: "GET", path: "/api/wallet/upload/analysis", scope: "wallet:read", readOnly: true, query: { cards: "wallet card ids, comma separated", accounts: "bank account ids, comma separated" }, summary: "Spend by category and month, money in and out, recurring charges, fees, interest and better-card figures for stored transactions." },
  { method: "POST", path: "/api/wallet/transactions/import", scope: "wallet:write", writes: W, body: { rows: "[{posted_on, merchant, amount, category?, note?, labels?, card? (last4 or name), external_id?}] up to 1000", default_card_id: "wallet card id (optional)", dry_run: "true = preview only, never writes" }, summary: "Import transactions across cards; dry_run previews without changing anything." },
  { method: "PATCH", path: "/api/wallet/transactions/[txnId]", scope: "wallet:write", writes: W, body: { "...": "posted_on, merchant, amount, category, note, excluded, reviewed, labels (names)" }, summary: "Edit or label one transaction." },
  { method: "DELETE", path: "/api/wallet/transactions/[txnId]", scope: "wallet:write", writes: "always-queued", summary: "Delete one transaction (always needs the user's approval)." },
  { method: "POST", path: "/api/wallet/transactions/bulk", scope: "wallet:write", writes: W, body: { ids: "[ids] <= 500", set: "{category?, excluded?}", add_labels: "[names]", remove_labels: "[names]", delete: "true = delete them (always needs the user's approval)" }, summary: "Edit, label or delete many transactions at once." },
  { method: "POST", path: "/api/wallet/labels", scope: "wallet:write", writes: W, body: { name: "text <= 40", color: "optional" }, summary: "Create a label." },
  { method: "PATCH", path: "/api/wallet/labels/[id]", scope: "wallet:write", writes: W, body: { name: "text", color: "text" }, summary: "Rename or recolour a label." },
  { method: "DELETE", path: "/api/wallet/labels/[id]", scope: "wallet:write", writes: "always-queued", summary: "Delete a label (transactions stay)." },
  { method: "POST", path: "/api/wallet/rules", scope: "wallet:write", writes: W, body: { pattern: "text", match: "contains | exact", set_category: "id", set_labels: "[label ids]", set_excluded: "0|1", priority: "number" }, summary: "Create an auto-label rule." },
  { method: "PATCH", path: "/api/wallet/rules/[id]", scope: "wallet:write", writes: W, body: { "...": "any rule field" }, summary: "Edit a rule." },
  { method: "DELETE", path: "/api/wallet/rules/[id]", scope: "wallet:write", writes: "always-queued", summary: "Delete a rule." },
  { method: "POST", path: "/api/wallet/rules/apply", scope: "wallet:write", writes: W, body: { rule_id: "optional", dry_run: "true = count only" }, summary: "Apply rules to existing transactions (reviewed rows are never changed)." },
  { method: "PUT", path: "/api/extras/[id]/state", scope: "wallet:write", writes: W, summary: "Set the user's own state on an extra benefit.", body: { activated: "boolean?", hidden: "boolean?" } },

  // ---- suggest
  { method: "POST", path: "/api/suggestions", scope: "suggest", writes: W, summary: "Suggest a change, a removal, or an addition (kind 'add') to the Khagna team. Reviewed by an admin; nothing goes live by itself.", body: { target_type: "extra|benefit|signup|offer|card|other", target_id: "number (not for 'other')", kind: "change|wrong|expired|remove|add|other", message: "text, max 1000", proposed: "optional structured payload, see `suggestions`" } },
  { method: "POST", path: "/api/extras", scope: "suggest", writes: W, summary: "Share an extra benefit (stored unverified).", body: { card_id: "catalog card id (or bank)", bank: "text", title: "text", kind: "shopping_portal|browser_extension|activation|category_boost|perk|other", expires_on: "YYYY-MM-DD (required)", description: "text?", reward_rate: "number?", reward_type: "cashback|points|miles?", url: "https link?" } },
  { method: "POST", path: "/api/offers/community", scope: "suggest", writes: W, summary: "Report an offer on a catalog card to the community list (unverified).", body: { card_id: "catalog card id", title: "text", kind: "credit|offer|perk", amount: "number", merchant: "text?", expires_on: "YYYY-MM-DD?", activation_required: "boolean?" } },
];

export const AGENT_SPEC = {
  name: "Khagna agent API",
  version: 1,
  docs: "docs/22-agent-guide.md",
  instructions: "/api/agent/instructions (also /llms.txt): plain-text guide for an AI agent",
  auth: {
    type: "bearer",
    header: "Authorization: Bearer khg_<secret>",
    how_to_get_a_token: "A signed-in user creates one in Settings > Agent access (/settings/agents). The secret is shown once. Agents cannot create, list or revoke tokens.",
    errors: { "401": "missing, malformed, unknown, revoked or expired token", "403": "scope missing, or the endpoint is not available to agents", "429": "rate limit (see Retry-After seconds)" },
  },
  scopes: Object.fromEntries(AGENT_SCOPES.map((s) => [s, s === "wallet:read" ? "read the user's wallet data" : s === "wallet:write" ? "change the user's wallet data (DELETE is always a proposal)" : "submit suggestions, extra benefits and community offer reports"])),
  scope_rule: "Scopes are strict: wallet:write does not include wallet:read.",
  modes: {
    propose: "Default. Every write is stored as a proposal and answered with HTTP 202 {ok:true, queued:true, proposal_id}. The user approves or rejects it in Khagna; approval replays the request through the real route with the same validation.",
    direct: "Writes apply immediately and are audit-logged as agent:<token name>. DELETE is still always a proposal.",
  },
  queued_response: { status: 202, body: { ok: true, queued: true, proposal_id: "number", message: "text" } },
  headers: { "X-Agent-Note": `optional, max ${AGENT_LIMITS.noteMax} characters: why you propose this (shown to the user in the inbox)` },
  limits: {
    requests_per_minute_per_token: AGENT_LIMITS.ratePerMinute,
    max_active_tokens_per_user: AGENT_LIMITS.maxActiveTokens,
    token_lifetime_days: { default: AGENT_LIMITS.defaultDays, max: AGENT_LIMITS.maxDays },
    max_queued_body_bytes: AGENT_LIMITS.proposalBodyMax,
    max_pending_proposals_per_user: AGENT_LIMITS.maxPendingPerUser,
    proposal_expiry_days: AGENT_LIMITS.proposalExpiryDays,
    suggestions_per_token_per_24h: AGENT_LIMITS.suggestionsPerDay,
  },
  never_available_to_agents: ["/api/account/*", "/api/admin/*", "/api/agent token management", "DELETE /api/wallet (erase everything)", "any other user's data", "catalog edits (suggest them instead)"],
  never_send: "Bank logins, full card numbers, CVV, PINs, SSN. Khagna stores the last four digits only and rejects anything that looks like a full number.",
  endpoints: AGENT_ENDPOINTS,
  suggestions: {
    note: "Use POST /api/suggestions. Agent suggestions are shown to admins with a 'via agent' badge. One open 'add' suggestion per card per person: put add_benefit and add_offer in the same `proposed` object; a repeat before review replaces it.",
    limits: `${AGENT_LIMITS.suggestionsPerDay} per token per 24 h`,
    examples: [
      { what: "add a benefit to a catalog card", body: { target_type: "card", target_id: 12, kind: "add", message: "Card pages list 3% dining", proposed: { add_benefit: { category: "dining", merchant_place: "any", reward_rate: 3, reward_type: "cashback", cap: "", description: "3% on dining" } } } },
      { what: "add an offer", body: { target_type: "card", target_id: 12, kind: "add", message: "Seen in the issuer app", proposed: { add_offer: { merchant: "Target", title: "5% back", amount: 0, expires_on: "2027-01-31", activation_required: true } } } },
      { what: "change catalog fields (set: annual_fee, rating, apply_url, customer_care, bank_website)", body: { target_type: "card", target_id: 12, kind: "change", message: "Fee changed", proposed: { set: { annual_fee: 95 } } } },
      { what: "change an expiry date", body: { target_type: "extra", target_id: 7, kind: "change", message: "Extended", proposed: { expires_on: "2027-01-31" } } },
      { what: "report something expired", body: { target_type: "extra", target_id: 7, kind: "expired", message: "Offer ended last week" } },
    ],
  },
} as const;
