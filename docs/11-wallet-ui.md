# 11 - Wallet UI

Mobile-first screens for the signed-in user's private card wallet. The data contract is `docs/08-wallet-api.md`;
this page describes the screens, the components and how holder types, fee overrides and choice categories behave.

## Screens

| Route | File | What it does |
|---|---|---|
| `/wallet` | `src/app/wallet/page.tsx`, `wallet-client.tsx` | Summary strip (active cards, annual fees, balance, open offers and their value), searchable card list with All / Active / Closed chips, one-time "Import my cards from this device" banner, **Your data** (export JSON/CSV, delete everything with a typed `DELETE`). Signed-out visitors get an explanation and a Sign in button. |
| `/wallet/transactions` | `src/app/wallet/transactions/page.tsx`, `src/components/transactions/TransactionsClient.tsx` | Wallet-wide transactions (docs/23): filters, edit sheet, multi-select bulk bar, Upload, Export CSV, Labels and Rules sheets. |
| `/wallet/analysis` | `src/app/wallet/analysis/page.tsx`, `src/components/transactions/AnalysisClient.tsx` | Spending analysis (docs/23): KPI tiles, monthly stacked chart, categories, merchants, labels, subscriptions, caps, anomalies, fees vs rewards, Table view. |
| `/wallet/[id]` | `src/app/wallet/[id]/page.tsx`, `card-client.tsx` | Four tabs, synced to the URL hash (`#overview`, `#transactions`, `#offers`, `#settings`). |
| Overview tab | `overview-tab.tsx` | Card art (catalog image or placeholder), key facts, issuer contact buttons (call, fraud line, website, card page), choice-category editors, rewards table (catalog + "Your pick" + "Custom" rows), "Add custom benefit". |
| Transactions tab | `src/components/wallet/TransactionsPanel.tsx` | Per-card list (month filter, add, CSV import). Has an **Open in all transactions** link to `/wallet/transactions?card=<id>&range=all`. |
| Offers tab | `offers-tab.tsx` | Credits, merchant offers and perks. Sorted by expiry, "Expires in N days" badge (amber under 30 days), mark used / unused, edit, delete, total value still to use. |
| Settings tab | `settings-tab.tsx` | Every card field: role, fee you pay, fee month, dates, limit, statement and due day, balance with "as of" date, status (active / frozen / closed), notes; custom cards also name, bank and listed fee. "Remove from wallet" with confirmation. |

## Components (`src/components/wallet/`)

- `Sheet.tsx`: dialog primitive. Bottom sheet on phones, centred modal from 640px. Focus is trapped, Esc and a tap outside close it, page scroll is locked, focus returns to the opener, the footer respects the safe-area inset. Sits above the bottom nav (`z-[60]`).
- `ConfirmDialog.tsx`: confirm sheet, optionally with a typed word (`DELETE`).
- `AddCardSheet.tsx`: three steps. Pick (catalog search grouped by bank, or "My card isn't listed"), Details, then Choices (only for cards that have choice slots; "Skip for now" is always allowed).
- `CardDetailsForm.tsx`: the shared detail fields (add flow and Settings) plus `validateCardForm`, `formToPayload`, `cardToForm`.
- `HolderTypePicker.tsx`: radio cards with the help text of each role.
- `ChoiceEditor.tsx`: pick list for one slot with the max-picks limit enforced, a valid-until date (defaults to the end of the current quarter for quarterly slots) and an activation reminder.
- `BenefitForm.tsx`: one custom benefit (category, place, rate, type, description, cap, valid-until) and `BenefitSheet`.
- `OfferForm.tsx`: add / edit an offer and `OfferSheet`.
- `BonusEndsField.tsx`: the "Bonus ends on" date input with the assumed date prefilled, the helper text, quick picks (+30 d, +60 d, +90 d, 3 months after opening) and the amber "Assumed" badge, plus `useBonusDeadline` and `assumedBonusDeadline`. Used by `AddCardSheet` and by the track / edit sheets in `bonus-section.tsx`.
- `Notice.tsx`: `useNotice()` success / error banner. `SignInPrompt.tsx`, `wallet-utils.ts` (fetch wrapper, dates, money, reward lines).

## How it works for users

**Holder types.** Pick your role on the card: primary cardholder, authorized user, additional card member (for example an Amex Platinum added to someone else's account), joint holder or employee. For any role except primary you can name the primary holder. The wallet marks those cards with a badge (AU, Joint, Additional, Employee).

**Fee overrides.** The catalog lists the fee the primary holder pays. If you pay something else, enter it under *Fee charged to me*. When you switch to a non-primary role the field defaults to `$0`; the **$0 fee** button and **Use listed fee** button reset it. The card list then reads, for example, "$0 as authorized user", and the summary's *Annual fees* counts what you really pay. Leaving the field empty means "use the listed fee".

**Choice categories.** Cards such as Chase Freedom Flex, Discover it Cash Back and Citi Custom Cash let you choose bonus categories. Tick up to the allowed number, set the date they end (quarterly cards default to the quarter's last day) and save. Picks become "Your pick" rows in the rewards table and count as confirmed rewards in the card finder. Once the end date passes, the card shows **Pick this quarter's categories** in the list until you choose again. Activate the categories with your issuer: the app can only remind you.

**Custom cards and benefits.** A card that is not in the catalog is added with its own name, bank, fee and rewards. On any card, **Add custom benefit** records things the catalog does not know, such as a PayPal card's 5% on groceries; custom and pick rows can be deleted individually.

**Privacy.** Only the last 4 digits are accepted; the server also rejects text that looks like a full card number. Export your data or delete all of it from the bottom of `/wallet`.

## Sign-up bonuses, community offers and import

- **Finder** (`src/app/cards/finder.tsx`): catalog cards with an active sign-up offer (`hasActiveSignup`) get an amber "Sign-up bonus" badge, a highlighted row, a "Sign-up bonus" filter chip and, when expanded, the full sentence with the checked date and the offer source link. Owned cards show the tracked progress bar instead. Ranking is unchanged and missing data stays hidden.
- **Wallet list**: tiles show `BonusProgress` ("$300 of $500 · 9 days left", amber when 14 days or fewer are left, Done and Expired states). The summary strip has a "Bonuses in progress" tile (count and total spend to go).
- **Card page, Overview tab** (`bonus-section.tsx`): tracked bonus with progress, remaining spend, per day and per month pace, deadline, edit sheet (manual spent or "use transactions instead", "Mark as received") and "Track this bonus" from the catalog offer (asks for the opened-on date, deadline = opened on + `signup_days`). `AddCardSheet` has an optional collapsed bonus section.
- **`/cards/[id]`** shows the catalog offer with source and checked date ("Offer ended" when expired).
- **Offers tab**: merchant, "Needs activation" and "Activated" badges, prominent expiry (red expired, amber within 7 days), "Mark activated", a share-with-community checkbox (catalog cards only) and `CommunityOffers` with "Add to my offers" prefilling the sheet.
- **Import**: `ImportSheet` opens from the Import button on `/wallet` and the list reloads when it finishes.
- **Layout rule**: grids that hold truncated text use `grid-cols-[minmax(0,1fr)]` so one long name cannot widen the page on a phone. Touch targets are 44px under `pointer: coarse` (including the Leaflet zoom buttons).

## Extra benefits, suggestions and the bonus end date (docs/19)

Components live in `src/components/extras/` (`types.ts` re-exports the shared contract from `src/lib/extras-types.ts`).

- **`ExtraCard`**: one extra. Kind icon and label, store, a `+x%` / `+xx` pill, expiry line ("Expires Jan 31, 2027 (45 days left)", amber "Expiring soon" within 14 days, red "Expired"), an "Activation required" box with the steps, an Open link (https only, `rel="noopener noreferrer"`), badges Verified / Unverified / "N users flagged this". Callers pass action buttons as children; `compact` is the read-only variant used by the finder.
- **`ExtrasSection`** (card page, `id="extras"`): list soonest-expiry first, a "Show expired" chip, "Add an extra benefit". One GET per card, after the first paint.
- **`AddExtraSheet`**: expiry date is required and prefilled with today + `DEFAULT_ASSUMED_DAYS`; community users cannot pick a past date. Kind, store, rate and reward type, activation toggle with steps, https link. Scope toggle "This card / All {bank} cards". Admin mode (`admin`, `initial`, `scopeCards`) adds the card / bank picker, allows past dates and PATCHes `/api/admin/extras/[id]` when editing.
- **`SuggestSheet` + `SuggestButton`**: kind radios (Wrong info, Expired, Please remove, Change, Other), message, optional new expiry for Change / Expired on extras, sign-up bonuses and offers. Signed-out visitors see `SignInPrompt`. After sending: "Thanks - N people flagged this". Placed on every extra, the sign-up bonus block (`signup`, target = card id), each benefit row (`benefit`) and each community offer (`offer`, inside `CommunityOffers`).
- **`WalletExtras`** (wallet page): `useMyExtras()` starts `GET /api/extras?mine=1` in the wallet page next to `/api/wallet` (no waterfall). Cards of extras for the wallet cards, Activate switch with the activation date (`PUT /api/extras/[id]/state`, optimistic with rollback), Hide / Unhide, expired and hidden items collapsed under chips.
- **Card page `/cards/[id]`**: Extra benefits section, community offers (read-only, with Suggest), and the sign-up block now states "Ends {date}" or "Assumed to end ~{date} (not confirmed by the issuer)" from `effectiveSignupExpiry`, and "Offer may have ended - check with the issuer" once that date has passed.
- **Finder `/cards`**: after the cards render, one `GET /api/extras` (silent on failure). Rows whose card, or whose bank, has an active extra get an "Extras" pill (link to `/cards/[id]#extras`); the expanded row and the top pick list up to three read-only extras.
- **Sign-up bonus end date**: the wallet bonus always has a deadline. The field is prefilled with the assumed date and marked "Assumed" until the user picks one. While the date is still assumed the client does not send `bonus_deadline`, so the server keeps / computes the same date and keeps the assumed flag (sending a date counts as "typed", which clears it).
- **Admin**: `suggestions-tab.tsx` (queue grouped by target and kind, status and target filters, report count, all messages, proposed values, Apply / Accept / Reject with an admin note) and `extras-tab.tsx` (search, status and include-expired filters, add, edit, verify, remove, restore).

## Coming up, cheat sheet and 5/24 (docs/20)
- `/wallet` starts with a "Coming up" panel (next 5 items, urgent badge, "See all") and, below the summary, two link tiles: Cheat sheet and "Chase 5/24: N of 5".
- `/wallet/upcoming`: items grouped Overdue / This week / This month / Later (icon per kind, "In N days", Approx. badge when only the month is known, link to the card); "Add to calendar" downloads `khagna-deadlines.ics` (all-day events, reminder 3 days before, overdue items left out); the Chase 5/24 card sits below with the disclaimer "A community rule of thumb, not published by Chase. Business cards are usually not counted." and an "N cards have no opening date" hint.
- `/wallet/cheatsheet`: best active card per category and popular store, runner-up line, "Include rotating / choice categories" toggle, Print button, offline copy ("saved <date>"). PWA shortcut "Cheat sheet".
- The bottom-nav (and desktop) Wallet link shows a red dot when something is overdue or due within 7 days.
- Components: `Upcoming.tsx`, `Rule524Card.tsx`, `deadlines-client.ts`; pages `src/app/wallet/upcoming`, `src/app/wallet/cheatsheet`.

## Transactions v2 screens (docs/23)

All components live in `src/components/transactions/`. The wallet home has two link cards, **Transactions** and **Analysis**, above the monthly Insights panel.

- **`TransactionsClient`**: filter state is mirrored into the URL with `history.replaceState` (shareable, survives reload) and `page.tsx` reads `searchParams` (a Promise in this Next.js) for the first render. Pages of 50 rows with **Load more**; edits patch the loaded rows in place and only re-fetch totals (`pageSize=1`), bulk actions and imports reload from page 1. The list (`TxnList`) uses memoised rows and `content-visibility: auto` per day group so 10k rows stay smooth.
- **`FilterBar`**: search (300 ms debounce), range chips (This month, Last month, 3 mo, 12 mo, All time, Custom), Needs review, and a collapsible More filters (card, category, label, amount range, excluded rows). Default range is 3 months; opening with `?card=`, `?label=`, `?category=` or `?q=` and no range starts at All time.
- **`EditSheet`**: merchant, date, amount, category, `LabelPicker` (chips, create on type, Enter or comma), note, exclude from analysis, and **Apply to N similar and create a rule** (sends `apply_similar` and `create_rule` with the PATCH; the rule is an exact match on the normalised merchant). The N is an estimate from the search endpoint; the confirmation reports the server's `updated_similar`.
- **`BulkBar`** (select mode): sticky above the mobile tab bar; Category, Labels (add and remove), Exclude, Include, Delete (confirm). At most 500 ids per request, "Select loaded" selects the loaded rows.
- **`UploadSheet`** + `parse-upload.ts`: file or paste, format detected (OFX/QFX, QIF, JSON, YAML, CSV, tab-separated paste). CSV keeps the issuer presets and the column mapping; a card column ("Card No.", "Account #") offers routing by last 4. OFX and QIF have sign and date-order selectors. Preview shows New / Duplicates / No card match (from `dry_run` through `/api/wallet/transactions/import`), how many rows the user's rules would label (`rules_applied`) and the first 20 rows as a list with their card, duplicate flag and rule effects (all from the server's dry run). Import runs in chunks of 500.
- **`LabelsSheet`**: create, rename, recolour (8 colour-blind safe swatches), delete with usage counts. **`RulesSheet`**: list, create, edit, delete, priority, apply one or all to existing rows with a dry-run count first.
- **Analysis** (`AnalysisClient`, `charts.tsx`): hand-written SVG and CSS bars, no chart dependency. Palette is the validated categorical order (blue, orange, aqua, yellow, magenta, green) with a neutral gray for Other. Four of those hues are below 3:1 on white, so every value is printed, each chart has a legend and the **Table view** toggle swaps every chart for a real `<table>`. The monthly chart reads out a month on tap, hover or keyboard focus. Every card has a "How is this calculated?" disclosure.
- **Layout rules**: `grid-cols-[minmax(0,1fr)]` on grids with truncated text, no horizontal scroll at 412 px, 44 px targets, sheets reuse `Sheet` / `ConfirmDialog` (focus trap, Esc, restore focus).

## Onboarding checklist, compare and basket card (docs/20, items 6, 7, 9)

- **`OnboardingChecklist.tsx`** (`src/components/wallet/`): progress ring plus six steps derived from the cards and extras the wallet page already holds (no extra request). Pure `buildChecklist(cards, extras, txnMarked)` returns the steps. Shown under the summary strip; dismiss to collapse, hidden once everything is done or when it was dismissed and the wallet has more than 8 cards. Step 1 opens the add-card sheet, the others link to the right tab of the first card that needs it. See docs/20 for the exact rules and the two localStorage keys.
- **Compare**: `/cards/compare?ids=1,2,3` (`src/app/cards/compare/`, helpers in `src/lib/compare.ts`) and the finder's Compare chip + sticky bar (`src/components/cards/CompareControls.tsx`, selection in `src/lib/compare-selection.ts`). Layout rule: columns for short numeric rows, stacked cells for long text, sticky card header, never a horizontal scroll table.
- **Basket "Pay with"**: `src/components/basket/PayWithCard.tsx` using `src/lib/pay-with.ts` (best grocery card for the plan total from the wallet, else the catalog).
