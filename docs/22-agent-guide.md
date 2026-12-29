# 22 · Agent guide (copy-paste for an AI assistant or script)

Machine-readable twin of this page: `GET /api/agent/spec` (no auth). Contract and security model: `docs/21-agent-access.md`.

## 1. Get a token

A signed-in person creates it in **Settings → Agent access** (`/settings/agents`): a name, the scopes, the mode and an expiry (7, 30 or 90 days).
The secret (`khg_` + 43 characters) is shown **once**; Khagna keeps only its SHA-256. Agents cannot create, list or revoke tokens.
Revoke it any time in the same screen; up to 5 tokens can be active per person.

Every request carries the header:

```
Authorization: Bearer khg_xxxxxxxx...
```

Optional on writes: `X-Agent-Note: why you make this change` (max 300 characters, shown to the person in the approval inbox).

## 2. Modes

| Mode | What a write does |
|---|---|
| `propose` (default, "Ask me first") | every write is stored and answered with **HTTP 202** `{"ok":true,"queued":true,"proposal_id":17,"message":"..."}`. The person approves or rejects it in Khagna (inbox card on `/wallet`, list on `/settings/agents`). Approval re-runs your request through the real route with the same validation; a request with a bad body is still queued and then shows as `failed` with the validation message. |
| `direct` ("Apply directly") | writes apply immediately and are audit-logged as `agent:<token name>`. |

In **both** modes a `DELETE` is only ever queued (202). Never retry or re-send a queued request: it is already waiting.
Proposals wait 14 days, then expire. Up to 100 proposals can wait per person.

## 3. Scopes (strict: `wallet:write` does not include `wallet:read`)

| Scope | Allows |
|---|---|
| `wallet:read` | the GET routes below |
| `wallet:write` | POST / PATCH / PUT on the wallet routes below; DELETE only as a proposal |
| `suggest` | suggestions, extra benefits, community offer reports |

## 4. The agent API (exactly these routes accept a token; everything else answers 403)

| Method and path | Scope | Notes |
|---|---|---|
| `GET /api/wallet` | `wallet:read` | cards + summary |
| `GET /api/wallet/[id]` | `wallet:read` | `[id]` is the wallet card id from the list |
| `GET /api/wallet/insights?month=YYYY-MM` | `wallet:read` | |
| `GET /api/wallet/export?format=json\|csv\|yaml` | `wallet:read` | yaml re-imports (docs/15) |
| `GET /api/wallet/[id]/offers` | `wallet:read` | |
| `GET /api/wallet/[id]/transactions?from=&to=&q=&limit=&offset=` | `wallet:read` | |
| `GET /api/extras?mine=1` | `wallet:read` | extras for the wallet cards (without `mine=1` the list is public) |
| `POST /api/wallet` | `wallet:write` | `{card_id}` or `{custom:{name,bank,annual_fee}}` + optional fields (docs/08) |
| `PATCH /api/wallet/[id]` | `wallet:write` | any subset of the card fields |
| `DELETE /api/wallet/[id]` | `wallet:write` | always queued |
| `POST /api/wallet/[id]/benefits` | `wallet:write` | custom benefit |
| `DELETE /api/wallet/[id]/benefits?benefit_id=` | `wallet:write` | always queued |
| `PUT /api/wallet/[id]/choices` | `wallet:write` | `{slot_key, picks[], valid_to?}` |
| `POST /api/wallet/[id]/offers` | `wallet:write` | offer / credit |
| `PATCH /api/wallet/[id]/offers` | `wallet:write` | `{offer_id, ...}` (`used:1` marks it used) |
| `DELETE /api/wallet/[id]/offers?offer_id=` | `wallet:write` | always queued |
| `POST /api/wallet/[id]/transactions` | `wallet:write` | `{transactions:[{posted_on,merchant,amount,...}]}` (max 1000) |
| `DELETE /api/wallet/[id]/transactions?txn_id=` or `?all=1` | `wallet:write` | always queued |
| `POST /api/wallet/import` | `wallet:write` | `{content, mode:"preview"\|"apply", on_conflict?}`; **`preview` is the dry run: it never writes and always runs directly, even in propose mode**; `apply` follows the mode |
| `GET /api/wallet/[id]/statements` | `wallet:read` | card statement history (docs/27) |
| `GET /api/wallet/accounts`, `/accounts/[id]`, `/accounts/[id]/statements`, `/accounts/[id]/transactions` | `wallet:read` | bank accounts (docs/27) |
| `POST /api/wallet/[id]/statements` | `wallet:write` | insert or update by `period_end` |
| `POST /api/wallet/accounts`, `PATCH /api/wallet/accounts/[id]` | `wallet:write` | last four digits only |
| `POST /api/wallet/accounts/[id]/statements` | `wallet:write` | insert or update by `period_end` |
| `POST /api/wallet/accounts/[id]/transactions` | `wallet:write` | max 500; in propose mode the body limit is 50 KB, so send smaller chunks |
| `DELETE` on `.../statements?statement_id=`, `/accounts/[id]`, `.../transactions?txn_id=` or `?all=1` | `wallet:write` | always queued |
| `POST /api/wallet/upload` | `wallet:write` | CSV/OFX/QFX/QIF files as text (docs/29); **`dry_run:true` never writes and runs directly**; a queued body is at most 50 KB |
| `GET /api/wallet/upload/analysis?cards=&accounts=` | `wallet:read` | computed spend, cash flow, recurring, fees (docs/29) |
| `POST /api/wallet/transactions/import` | `wallet:write` | card rows across cards; `dry_run:true` previews |
| `PUT /api/extras/[id]/state` | `wallet:write` | `{activated?, hidden?}` |
| `POST /api/suggestions` | `suggest` | see section 6 |
| `POST /api/extras` | `suggest` | share an extra benefit (stored unverified; needs `expires_on`) |
| `POST /api/offers/community` | `suggest` | report an offer on a catalog card (unverified) |

Never reachable with a token: `/api/account/*` (password, tokens, approvals), `/api/admin/*`, `DELETE /api/wallet` (erase everything),
catalog edits, and any other person's data (another person's card id answers 404).

## 5. Limits and errors

60 requests per minute per token (`429` with `Retry-After` seconds). Queued bodies at most 50 KB (`413`). Wallet limits as in docs/08/15.

| Status | Meaning |
|---|---|
| 401 | token missing, malformed, unknown, revoked or expired |
| 403 | scope missing, or the endpoint is not available to agents |
| 202 | queued for approval (propose mode, or any DELETE) |
| 400 / 404 / 409 | same validation as the app: read `error` |
| 429 | slow down |

## 6. Suggestions (reviewed by an admin, nothing goes live by itself)

`POST /api/suggestions {target_type, target_id, kind, message, proposed?}`; kinds `change | wrong | expired | remove | add | other`;
`proposed` is at most 2000 characters. At most 30 suggestions per token per 24 h. Admins see them with a "via agent" badge.

```json
{"target_type":"card","target_id":12,"kind":"add","message":"Issuer page lists 3% dining",
 "proposed":{"add_benefit":{"category":"dining","merchant_place":"any","reward_rate":3,"reward_type":"cashback","cap":"","description":"3% on dining"}}}
{"target_type":"card","target_id":12,"kind":"add","message":"Seen in the issuer app",
 "proposed":{"add_offer":{"merchant":"Target","title":"5% back","amount":0,"expires_on":"2027-01-31","activation_required":true}}}
{"target_type":"card","target_id":12,"kind":"change","message":"Annual fee is now 95","proposed":{"set":{"annual_fee":95}}}
{"target_type":"extra","target_id":7,"kind":"change","message":"Extended","proposed":{"expires_on":"2027-01-31"}}
{"target_type":"extra","target_id":7,"kind":"expired","message":"Ended last week"}
```

Rules: `add` is suggested on a catalog card (`target_type:"card"`); one open `add` per card per person, so put `add_benefit` and `add_offer`
in the same `proposed` object (a repeat before review replaces the earlier one; after it was decided a new one opens again).
`set` takes only `annual_fee`, `rating`, `apply_url`, `customer_care`, `bank_website`. `category` is one of
`grocery, dining, fuel, travel, online, pharmacy, shopping, utilities, transit, entertainment, other`.

## 7. Safety rules for the agent

- Never ask for, store or send bank logins, full card numbers, CVV, PINs or SSN. Khagna keeps the last four digits only and rejects anything that looks like a full number.
- Use the least scope that works; prefer propose mode; add an `X-Agent-Note`.
- Do not re-send a queued request; poll `GET /api/wallet` or wait for the person.
- To load many cards at once, build the YAML/JSON import file (docs/15), call `POST /api/wallet/import` with `mode:"preview"`, show the plan to the person, then `apply`.

A plain-text version of this guide for agents is public at `/api/agent/instructions` and `/llms.txt`.

## 8. Minimal example

```bash
H='Authorization: Bearer khg_...'
curl -s -H "$H" https://khagna.vercel.app/api/wallet
curl -s -H "$H" -H 'Content-Type: application/json' -H 'X-Agent-Note: due day from the March statement' \
  -X PATCH https://khagna.vercel.app/api/wallet/12 -d '{"due_day":14}'      # propose mode -> 202 queued
```
