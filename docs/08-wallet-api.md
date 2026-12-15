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
