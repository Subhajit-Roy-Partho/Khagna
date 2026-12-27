# Community offers

Card-linked deals (Amex Offers style "Spend $50 at Target, get $10 back", statement credits, perks) that members choose to share. A shared offer shows up for everyone who holds the same **catalog** card, with a badge that says how far to trust it.

Code: `src/lib/community-offers.ts` (logic), `src/app/api/offers/community/route.ts` (public API), `src/app/api/admin/offers/route.ts` (moderation), `src/components/wallet/CommunityOffers.tsx` (list), `src/app/admin/offers-tab.tsx` (admin tab). The hook that feeds the list is in `src/app/api/wallet/[id]/offers/route.ts`.

## Model

| Table | Purpose |
| --- | --- |
| `user_card_offers` | a member's own offers (private). Columns used here: `merchant`, `activation_required`, `share` (1 = may be shared, default 0: opt-in), `community_id` (the shared row this offer reported, or NULL) |
| `community_offers` | one row per distinct offer: `card_id` (catalog `cards.id`), `merchant_key` (lower-case alphanumerics of the merchant, or of the title when there is no merchant), `merchant`, `title`, `kind` (`credit`/`offer`/`perk`), `amount`, `min_spend`, `max_reward`, `expires_on`, `activation_required`, `fingerprint`, `status`, `admin_note`, `first_seen`, `last_seen`. `UNIQUE(card_id, merchant_key, fingerprint)` |
| `community_offer_reports` | one row per reporter per offer: `community_id`, `reporter_hash`, `created_at`. `UNIQUE(community_id, reporter_hash)`. `report_count` is `COUNT(*)` of these rows |
| `community_offer_actions` | rate-limit log (`reporter_hash`, `created_at`), one row per report that was added; rows older than 2 days are pruned. Kept separate so withdrawing a report cannot reset the limit |

`fingerprint` = SHA-1 of the normalised `(kind, amount, min_spend, max_reward, expires_on, activation_required)`. The title is not part of it, so two members who word the same deal differently still agree.

## Rules

- **Same offer**: same `(card_id, merchant_key, fingerprint)`. A submission adds a report (once per reporter, repeats never increment) and bumps `last_seen`. The title of the first submission is kept.
- **First submission**: status `unverified`, report count 1.
- **Conflict**: same `(card_id, merchant_key)` but a different fingerprint, among rows that are not expired and not `rejected`/`hidden`. Computed at **read time** (nothing is stored), so it clears by itself when one variant expires, is withdrawn, hidden or rejected. Every variant of the group gets `conflict: true` and `conflict_with` (the ids of the others).
- **Badge** (first match wins): `verified` (admin set the status), `conflict`, `reported` (2 or more reports, shows "Reported by N"), otherwise `unverified`.
- **Expiry**: rows with `expires_on` before today are left out unless `include_expired=1`; they never take part in conflicts. Submitting an offer that has already expired, or one more than 5 years ahead, is refused.
- `rejected` and `hidden` rows are never returned by the public API and later reports of the same terms are ignored (no report is added, the status is returned unchanged).

## What is shared, and privacy

Shared: card catalog id, merchant, title, kind, amount, min spend, max reward, expiry, activation required. **Not shared**: the member's notes, card nickname, last 4, balance, cadence, used/activated state, e-mail, name.

- The reporter is stored only as `HMAC-SHA256(lower-cased e-mail, NEXTAUTH_SECRET)` (a fixed development fallback is used when the secret is unset). No e-mail or user id is in any community table, and the API never returns who reported.
- The link from a member to the shared row lives only in the member's own private `user_card_offers.community_id`.
- Only offers on catalog cards (`card_id` not null) with `share=1` are submitted. The wallet form shows a checkbox, default OFF (opt-in; a targeted offer can identify a person): "Share this offer with the community (no personal info is shared)".
- All text is cleaned (control, bidi and zero-width characters and HTML removed, whitespace collapsed, 120 characters for the title and 80 for the merchant) and refused if it looks like a card number (13 to 19 digits), an e-mail address or a US phone number.
- If a member sets `share=0` on an offer, their report is withdrawn. Changing the terms of a shared offer withdraws the old report and reports the new terms. Deleting an offer does not withdraw the report (the deal may simply have been used up).

## Abuse limits

- Per reporter: at most 30 new reports per hour and 200 per day (HTTP 429). Repeats of an offer the member already reported do not count.
- At most 500 community offers per card (HTTP 409 for new variants; reports on existing offers are still accepted).
- Amount, min spend, max reward: 0 to 100000. `kind` must be one of `credit`, `offer`, `perk`. Dates must be real `YYYY-MM-DD` dates.
- A failure of the community step never fails the member's own save.

## Admin moderation

Admin tab "Offers" (`offers-tab.tsx`, needs wiring in `admin-client.tsx`): filter All / Unverified / Conflicts / Verified / Rejected / Hidden, search merchant, title or card, Verify / Reject / Hide / Reset / Delete with an optional internal note. Every change writes `offer.moderate` or `offer.delete` to the audit log. Verifying one variant of a conflict keeps the others flagged as conflicting until an admin rejects or hides them. Deleting an offer removes its reports and clears the members' `community_id`.

## API

All responses are `{ ok, ... }`; errors carry `error`.

| Method and path | Auth | Purpose |
| --- | --- | --- |
| `GET /api/offers/community?card_id=&merchant=&include_expired=1` | public (`reported_by_me` only filled when signed in) | list. Each offer: `id, card_id, merchant, title, kind, amount, min_spend, max_reward, expires_on, activation_required, status, badge, report_count, conflict, conflict_with, reported_by_me, expired, first_seen, last_seen`. `merchant` is matched on the normalised key (substring) |
| `POST /api/offers/community` `{card_id, title, kind, amount, merchant?, expires_on?, activation_required?, min_spend?, max_reward?}` | signed in | share or report an offer. Returns `{community_id, status, report_count, is_new, badge, conflict}`. 400 invalid or not a catalog card, 409 per-card cap, 429 rate limit |
| `DELETE /api/offers/community?id=` | signed in | withdraw only my report: `{removed, deleted}`. An unverified offer left with no reports is deleted |
| `GET /api/admin/offers?status=&conflicts=1&card_id=&search=&limit=&offset=` | admin | list (all statuses, with `admin_note`) plus `total` and `counts {total, unverified, verified, rejected, hidden, conflicts}` |
| `PATCH /api/admin/offers` `{id, status, admin_note?}` | admin | `status` is `verified`, `rejected`, `hidden` or `unverified`; returns the updated `offer` |
| `DELETE /api/admin/offers` `{id}` | admin | delete the offer and its reports |

Library functions: `submitCommunityOffer(email, cardCatalogId, offer)` (returns `null` when not shareable, invalid or rate limited; never throws), `submitCommunityOfferDetailed` (same with a failure code), `listCommunityOffers(opts)`, `withdrawReport(email, id)`.
