# 08 — Wallet API contract

Everything here is scoped to the signed-in user's lower-cased email (`requireUser()` from
`src/lib/require-user.ts`; session cookie = NextAuth JWT). 401 `{ok:false,error}` when signed out.
Every handler must verify ownership with `getUserCard(email, id)` from `src/lib/wallet-server.ts`
before touching a card id (404 if it is not the caller's). Types: `src/lib/wallet-types.ts`.
Never store a full card number, CVV or PIN anywhere: `last4` only.

Dynamic route params are Promises in this Next.js version: `{ params }: { params: Promise<{ id: string }> }`.

| Method + path | Body / query | Returns |
|---|---|---|
| `GET /api/wallet` | | `{ok, cards: WalletCard[], summary: WalletSummary}` |
| `POST /api/wallet` | `{card_id?} or {custom:{name,bank,annual_fee,benefits?:[{category,merchant_place,reward_rate,reward_type,cap,description}]}}` plus optional `nickname,last4,holder_type,primary_holder,annual_fee_override(number\|null),fee_month,opened_on,credit_limit,statement_day,due_day,balance,balance_as_of,status,notes` | `{ok,id}` |
| `GET /api/wallet/[id]` | | `{ok, card: WalletCard, slots: ChoiceSlot[]}` (slots from `src/lib/card-options.ts`) |
| `PATCH /api/wallet/[id]` | any subset of the optional fields above (+`custom_name,custom_bank,custom_fee` for custom cards) | `{ok}` |
| `DELETE /api/wallet/[id]` | | `{ok}` (also deletes its benefits, offers, transactions) |
| `PUT /api/wallet/[id]/choices` | `{slot_key, picks: string[] (option ids), valid_to?: "YYYY-MM-DD"}` | `{ok, benefits: UserBenefit[]}` replaces benefits whose `choice_key` starts with `slot_key:` |
| `POST /api/wallet/[id]/benefits` | `{category, merchant_place, reward_rate, reward_type, cap?, description, valid_to?}` | `{ok,id}` (kind='custom') |
| `DELETE /api/wallet/[id]/benefits?benefit_id=` | | `{ok}` |
| `GET /api/wallet/[id]/offers` | | `{ok, offers: UserOffer[]}` |
| `POST /api/wallet/[id]/offers` | `{title, kind, amount, cadence, expires_on?, notes?}` | `{ok,id}` |
| `PATCH /api/wallet/[id]/offers` | `{offer_id, ...fields}` (`used: 0\|1` sets/clears `used_on`) | `{ok}` |
| `DELETE /api/wallet/[id]/offers?offer_id=` | | `{ok}` |
| `GET /api/wallet/[id]/transactions` | `?from=&to=&limit=&offset=&q=` | `{ok, transactions: Txn[], total, sum}` |
| `POST /api/wallet/[id]/transactions` | `{transactions:[{posted_on,merchant,amount,category?,note?,external_id?}], source?:"manual"\|"csv"}` (max 1000 rows; duplicates by `external_id` skipped; category inferred when absent) | `{ok, added, skipped}` |
| `DELETE /api/wallet/[id]/transactions?txn_id=` or `?all=1` | | `{ok, deleted}` |
| `GET /api/wallet/insights` | `?month=YYYY-MM` | `{ok, month, total_spend, earned_est, by_category[], by_card[], missed[]}` |
| `POST /api/wallet/import-local` | `{owned: number[]}` catalog card ids from the old localStorage list | `{ok, added}` |
| `GET /api/wallet/export` | `?format=json\|csv\|yaml` | file download (yaml re-imports cleanly) |
| `POST /api/wallet/import` | `{content, format?: yaml\|json\|auto, mode: preview\|apply, on_conflict?: skip\|merge\|replace, skip_errors?}` | plan with per-item create/update/skip/error; apply is one all-or-nothing transaction (see 15) |
| `GET /api/wallet/import/template` | `?download=1`, `?kind=prompt\|json` | example file or the AI-agent prompt |
| `GET/POST/DELETE /api/offers/community` | see 14 | shared offers with unverified / reported / conflict badges |
| `DELETE /api/wallet` | `{confirm:"DELETE"}` | `{ok}` deletes ALL of the caller's wallet data |

## Sign-up bonus deadline (docs/18, 19)
A card with a tracked bonus (`bonus_text`, `bonus_reward` or `bonus_target_spend`) never has a blank `bonus_deadline`.
`POST`/`PATCH /api/wallet` and the YAML/JSON import fill it when the caller gives none: `opened_on + catalog signup_days` when both
are known, else today + 90 days (`DEFAULT_ASSUMED_DAYS`), and set `bonus_deadline_assumed = 1` (returned as a boolean on each card and as
`bonus.deadlineAssumed`). A typed date sets it to 0. The flag cannot be written by the client. An assumed date stays put on later edits
and only follows `opened_on` when the catalog window is known. Export (yaml) omits an assumed deadline, so a re-import assumes it again.
`GET /api/extras?mine=1` (docs/19) lists extra benefits for the wallet's cards.

## Agent access (docs/21, docs/22)
The wallet routes marked in `docs/22-agent-guide.md` also accept an agent token (`requireUser(req, scope)`): `GET` routes with `wallet:read`,
`POST/PATCH/PUT` with `wallet:write` (applied directly or queued for approval depending on the token mode), `DELETE` always queued for the
owner's approval. Ownership checks are unchanged (an agent only ever sees and changes the token owner's cards). `DELETE /api/wallet`
(erase everything), `POST /api/wallet/import-local` and every route not listed in docs/22 are session only. The wallet page shows a card with pending
proposals (`AgentInbox`).
