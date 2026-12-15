# 11 - Wallet UI

Mobile-first screens for the signed-in user's private card wallet. The data contract is `docs/08-wallet-api.md`;
this page describes the screens, the components and how holder types, fee overrides and choice categories behave.

## Screens

| Route | File | What it does |
|---|---|---|
| `/wallet` | `src/app/wallet/page.tsx`, `wallet-client.tsx` | Summary strip (active cards, annual fees, balance, open offers and their value), searchable card list with All / Active / Closed chips, one-time "Import my cards from this device" banner, **Your data** (export JSON/CSV, delete everything with a typed `DELETE`). Signed-out visitors get an explanation and a Sign in button. |
| `/wallet/[id]` | `src/app/wallet/[id]/page.tsx`, `card-client.tsx` | Four tabs, synced to the URL hash (`#overview`, `#transactions`, `#offers`, `#settings`). |
| Overview tab | `overview-tab.tsx` | Card art (catalog image or placeholder), key facts, issuer contact buttons (call, fraud line, website, card page), choice-category editors, rewards table (catalog + "Your pick" + "Custom" rows), "Add custom benefit". |
| Transactions tab | `src/components/wallet/TransactionsPanel.tsx` | Owned by the transactions work, mounted here with `cardId` and `cardName`. |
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
- `Notice.tsx`: `useNotice()` success / error banner. `SignInPrompt.tsx`, `wallet-utils.ts` (fetch wrapper, dates, money, reward lines).

## How it works for users

**Holder types.** Pick your role on the card: primary cardholder, authorized user, additional card member (for example an Amex Platinum added to someone else's account), joint holder or employee. For any role except primary you can name the primary holder. The wallet marks those cards with a badge (AU, Joint, Additional, Employee).

**Fee overrides.** The catalog lists the fee the primary holder pays. If you pay something else, enter it under *Fee charged to me*. When you switch to a non-primary role the field defaults to `$0`; the **$0 fee** button and **Use listed fee** button reset it. The card list then reads, for example, "$0 as authorized user", and the summary's *Annual fees* counts what you really pay. Leaving the field empty means "use the listed fee".

**Choice categories.** Cards such as Chase Freedom Flex, Discover it Cash Back and Citi Custom Cash let you choose bonus categories. Tick up to the allowed number, set the date they end (quarterly cards default to the quarter's last day) and save. Picks become "Your pick" rows in the rewards table and count as confirmed rewards in the card finder. Once the end date passes, the card shows **Pick this quarter's categories** in the list until you choose again. Activate the categories with your issuer: the app can only remind you.

**Custom cards and benefits.** A card that is not in the catalog is added with its own name, bank, fee and rewards. On any card, **Add custom benefit** records things the catalog does not know, such as a PayPal card's 5% on groceries; custom and pick rows can be deleted individually.

**Privacy.** Only the last 4 digits are accepted; the server also rejects text that looks like a full card number. Export your data or delete all of it from the bottom of `/wallet`.
