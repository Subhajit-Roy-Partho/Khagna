# 21 · Agent access (autonomous agents acting for a user)

Contract written 2026-12-16. Goal (owner request): an autonomous agent (an AI assistant, a script) can edit the
data a user has **explicitly allowed it to edit**, and can submit suggestions: a change to a card, a feature
(benefit) addition, an offer addition. The user stays in control: scoped, expiring, revocable tokens, an optional
approval queue, rate limits and a full audit trail.

## Threat model (what we defend)

- A leaked token must be limited: scopes, expiry (default 30 d, max 90 d), revocable in one click, hashed at rest.
- An agent must never reach: account routes (password, delete), admin routes, token management, other users' data,
  catalog edits. It can only *suggest* catalog changes (admin review, docs/19).
- Prompt-injected agents are the real risk: destructive actions (DELETE) are **never** direct for an agent token; they
  always become a proposal the user approves. A token in `propose` mode turns **every** write into a proposal.
- Issuer credentials (bank passwords, card numbers, CVV) never belong in this system or in an agent prompt.
  Wallet fields stay last-four only (existing rule).

## Data model

```
agent_tokens
  id INTEGER PK; user_email TEXT NOT NULL; name TEXT NOT NULL (≤ 60)
  token_hash TEXT NOT NULL UNIQUE      -- sha256 hex of the secret; the secret is shown ONCE
  prefix TEXT NOT NULL                 -- first 8 chars of the secret (for the list view, e.g. "khg_a1b2")
  scopes TEXT NOT NULL                 -- comma list from: wallet:read, wallet:write, suggest
  mode TEXT DEFAULT 'propose'          -- direct | propose   (default is the safe one)
  expires_at TEXT NOT NULL             -- YYYY-MM-DD
  created_at, last_used_at TEXT, use_count INTEGER DEFAULT 0, revoked_at TEXT DEFAULT ''
  index (user_email), index (token_hash)

agent_hits(token_id INTEGER, window TEXT, n INTEGER, PRIMARY KEY(token_id, window))   -- per-minute rate counter, old rows pruned

agent_proposals
  id PK; user_email TEXT NOT NULL; token_id INTEGER; token_name TEXT
  method TEXT; path TEXT                -- e.g. PATCH /api/wallet/12
  body TEXT                             -- JSON text ≤ 50 KB
  summary TEXT                          -- human sentence built server-side, e.g. "Update 'Freedom Flex': fee_month=3"
  note TEXT DEFAULT ''                  -- optional agent note (header X-Agent-Note, ≤ 300 chars): why it proposes this
  status TEXT DEFAULT 'pending'         -- pending | approved | rejected | failed | expired
  result TEXT DEFAULT ''                -- error text or short result after approval
  created_at; decided_at; index (user_email, status)

suggestions + via_agent TEXT DEFAULT ''   -- token name when it came from an agent (shown to admins as "via agent")
```

Scopes → what they allow:

| Scope | Allowed (Bearer token) |
|---|---|
| `wallet:read` | GET `/api/wallet`, `/api/wallet/[id]`, `/api/wallet/insights`, `/api/wallet/export`, `/api/wallet/deadlines`, `/api/wallet/[id]/statements`, `/api/wallet/accounts*` (docs/27), `/api/extras?mine=1` |
| `wallet:write` | POST/PATCH/PUT on `/api/wallet*` (cards, benefits/choices, offers, transactions, sign-up bonus fields, card statements, bank accounts with their statements and transactions (docs/27), `/api/wallet/import` with `dry_run`, `/api/wallet/upload` with `dry_run` (docs/29)), `PUT /api/extras/[id]/state`. DELETE only as proposal. |
| `suggest` | `POST /api/suggestions`, `POST /api/extras` (unverified extra benefit), `POST /api/offers/community` (community offer report) |

Nothing else accepts a Bearer token: every route stays session-only unless it opts in.

## Authentication helper (single choke point)

`requireUser(req?, scope?)` in `src/lib/require-user.ts`:

1. If an `Authorization: Bearer khg_…` header is present:
   - route did not pass `req` + `scope` → 403 "This endpoint is not available to agents."
   - look up `sha256(secret)`; reject unknown, revoked, expired, wrong scope (403, message names the missing scope).
   - rate limit 60 requests/min/token, 429 with `Retry-After`; update `last_used_at`, `use_count`.
   - if the request is a write (method ≠ GET/HEAD) and (token.mode = `propose` OR method = DELETE): store an
     `agent_proposals` row (body cloned from `req.clone()`, size-checked, secrets are never in bodies) and return
     `{ error: Response 202 { ok:true, queued:true, proposal_id, message } }` so the route returns it unchanged.
   - else return `{ user, via: "agent", tokenName }` and audit-log the action as `agent:<name>:<METHOD path>`.
2. Else the NextAuth session as today (`via: "session"`).
3. Inside `runAs(email, fn)` (AsyncLocalStorage) the helper returns that user as `via:"approved"` and skips interception:
   used ONLY by the approval endpoint after it verified the real signed-in session of the same user.

Audit rows for agent actions use `actor_email = user_email` and `action = "agent:<token name>:<METHOD> <path>"`.

## Endpoints (session auth only, never Bearer)

| Route | What |
|---|---|
| `GET /api/account/agents` | list the user's tokens (never the secret/hash): name, prefix, scopes, mode, expires, last used, count, status |
| `POST /api/account/agents` `{name, scopes[], mode, days}` | creates a token (max 5 active); response includes `secret` ONCE |
| `DELETE /api/account/agents/[id]` | revoke (sets `revoked_at`); pending proposals of that token become `expired` |
| `GET /api/account/agent-proposals?status=pending` | the approval inbox |
| `POST /api/account/agent-proposals/[id]` `{decision:"approve"\|"reject"}` | approve replays the stored request through the real route handler under `runAs(email)` (same validation, same code); status → approved/failed with `result`. Proposals older than 14 days are `expired` and cannot be approved. |
| `GET /api/agent/spec` | public, no auth: machine-readable description of the agent API (endpoints, scopes, body shapes, limits, examples) so any agent can self-configure |

Replay registry: `src/lib/agent-replay.ts` maps `(method, path pattern)` → handler import. Anything not in the table cannot be
proposed (the helper only queues routes that are in the table).

## Suggestions by agents (extends docs/19)

- `kind` gains `add` (new feature / offer / card). `proposed` (≤ 2000 chars JSON) carries the structured payload:
  - benefit addition: `{"add_benefit":{"category":"dining","merchant_place":"any","reward_rate":3,"reward_type":"cashback","cap":"","description":"3% on dining"}}`
  - offer addition: `{"add_offer":{"merchant":"Target","title":"5% back","amount":0,"expires_on":"2027-01-31","activation_required":true}}`
  - change: `{"set":{"annual_fee":95}}`, `{"expires_on":"2027-01-31"}`
- Agent-sourced suggestions are stored with `via_agent`; limits: 30 suggestions/token/24 h; admin UI shows a "via agent" badge.
- Admin `apply` for `add_benefit` inserts a `card_benefits` row (validated like the admin card editor); `add_offer` creates a
  `community_offers` row (status unverified); `set` supports only `annual_fee`, `rating`, `apply_url`, `customer_care`, `bank_website`.

## UI

- **Settings → "Agent access"** (`/settings/agents`): explainer, "Create token" sheet (name, scopes as checkboxes with plain words,
  mode radio: "Ask me first" (propose, default) / "Apply directly", expiry 7/30/90 days), one-time secret display with copy button and
  a ready-made prompt for the agent, token list (revoke), activity (last 20 audit rows for agents).
- **Approval inbox**: card at the top of `/wallet` when proposals are pending (count + list on `/settings/agents`): each shows the summary,
  note, token name, JSON diff view (collapsed), Approve / Reject.
- Plain-language warning: "Give agents the least access that works. Never put bank logins in an agent."
- `docs/22-agent-guide.md`: copy-paste guide for agents (auth, endpoints, import format pointer to docs/15, suggestion examples).

## Out of scope

OAuth for third-party apps, agents with admin rights (admins review suggestions in the panel), MCP server wrapper (later, thin layer over this API).

## Implementation notes (2026-12-16, branch feat/agent) and deviations from the text above

Code: `src/lib/agent-types.ts` (shared constants), `agent-context.ts` (AsyncLocalStorage `runAs`), `agent-store.ts` (tokens, rate counters, proposals),
`agent-replay.ts` (replay registry), `agent-spec.ts` (machine-readable spec), `agent-session.ts` (session-only guard for the account endpoints),
`require-user.ts` (the choke point). Routes: `src/app/api/account/agents*`, `src/app/api/account/agent-proposals*`, `src/app/api/agent/spec`.
UI: `src/app/settings/agents/page.tsx`, `src/components/agents/AgentInbox.tsx` (card on `/wallet`). Check: `npx tsx scripts/agent-spec-check.ts`.

- **Secure by default.** Plain `requireUser()` (no arguments) reads the request headers through `next/headers` and answers 403 to any
  `Authorization: Bearer ...`, so a route that was never migrated cannot be reached with a token. `requireAdmin()` additionally requires
  `via:"session"`. A Bearer header always wins over a session cookie (a browser session never "adds" privileges to a token or the reverse).
- **Add a route to the agent API = one line** in `REPLAY_TABLE` (`agent-replay.ts`) + `requireUser(req, scope)` in the handler + one entry in
  `AGENT_ENDPOINTS` (`agent-spec.ts`). `scripts/agent-spec-check.ts` fails when the three disagree, when a GET is listed as a write, when a DELETE is not
  "always-queued", or when `/api/account|admin|agent` or `DELETE /api/wallet` ever become replayable.
- **Writes need a registry entry in every mode** (also direct); the entry's scope must equal the scope the route passes. Path ids must be plain integers.
- **Query strings** are stored with the path (DELETE routes carry `benefit_id`, `offer_id`, `txn_id`, `all`).
- **Replay** rebuilds the request from method + path + body only (never stored headers), calls the real handler under `runAs`, and treats
  HTTP >= 400 or `ok:false` as `failed` with the error text in `result`. The decision endpoint answers HTTP 200 `{ok:true, status:"approved"|"failed"|"rejected", result}`.
  Approval claims the proposal with `UPDATE ... WHERE status='pending'` first, so it runs at most once even under concurrent clicks.
- **`wallet:write` read-only bodies**: `POST /api/wallet/import` with `mode:"preview"` (the "dry_run" of the table above; the route has no separate `dry_run` flag) runs directly in propose mode.
- **Extra routes opted in beyond the table** (natural reads, `wallet:read`): `GET /api/wallet/[id]/offers`, `GET /api/wallet/[id]/transactions`.
  `GET /api/wallet/deadlines` from the table does not exist in this codebase (deadlines are computed in the client), so it is not listed.
- **Admin rights never travel with a token**: `POST /api/extras` by an agent acting for an admin creates an unverified community extra.
- **Rate limit** is counted per token and minute in `agent_hits` (atomic upsert); reads are audit-logged once per token-minute, writes always.
- **Audit**: direct writes `agent:<name>:<METHOD> <path>` (`target` = `token#<id>`), queued ones the same action with `target` = `proposal#<id>`;
  approvals `agent-proposal.approve|failed|reject`; tokens `agent-token.create|revoke`. Token names cannot contain `:`.
- **Suggestions**: `EXTRA_LIMITS.proposed` is now 2000. `kind:"add"` needs `target_type:"card"` and `proposed.add_benefit` and/or `proposed.add_offer`;
  `proposed.set` needs `target_type:"card"` and `kind:"change"`. `suggestions` has a unique key (target, kind, reporter), so a person has **one open `add` per card**:
  a repeat replaces it, and once it was accepted/applied/rejected a new one re-opens. Additions are separate groups in the admin list and are decided and applied one by one
  (applying twice answers 409, an applied addition cannot be flipped). The per-person limit (20/24 h) counts only non-agent suggestions; agent suggestions use the
  30/token-name/24 h limit.
- **Extras** `via_agent`: set from the token name, also for approved replays (`via:"approved"` carries `tokenName`).
