# 26 - Backup and restore

Settings > **Backup & restore** (`/settings/backup`). A signed-in holder can save a copy of their data to a file on
their own device or to their own Google Drive, and restore from either. Nothing is sent to Khagna except what a
restore writes back into the holder's own account, through the same wallet routes the Wallet page uses.

Code: `src/lib/backup/bundle.ts` (format, validation, encryption; pure), `src/lib/backup/drive.ts` (Google Drive),
`src/components/backup/BackupPanel.tsx`, `src/app/settings/backup/page.tsx`.

## What is in a backup

| Part | Source | Restored by |
|---|---|---|
| `wallet` | `GET /api/wallet/export?format=json`: cards, offers, transactions (with label names), labels, rules, card statements, bank accounts with statements and transactions (docs/27) | kept as the complete readable record; transactions are restored from it (see below) |
| `wallet_yaml` | `GET /api/wallet/export?format=yaml`: the wallet in the import format (`docs/15`) | `POST /api/wallet/import` (cards, offers, sign-up bonuses, picks, custom benefits) |
| `device_docs` | documents of the "on this device" store (`docs/25`, IndexedDB) | `importDocs()`: new ids are added, ids already on the device are kept |
| `ai` | AI provider, model and endpoint | written to the AI settings; the key is not part of it |

**Never in a backup:** the AI API key (no function in `bundle.ts` takes one; extra fields are dropped), passwords,
sessions, agent tokens, Google tokens, original images of statements (the device store keeps extracted data only).

Card statements and bank accounts are restored from `wallet` by `restore-accounts.ts` (add only, safe to repeat; docs/27).

**Not restored automatically (v1):** transaction rules and unused labels (they are saved in the file and readable, but there
is no bulk-restore route; labels come back with the transactions that carry them), the per-transaction "excluded" and
"reviewed" flags, the bonus-category activation marks of `docs/24`, community-offer submissions, and account settings such
as the default location. Use the YAML or JSON export of the wallet if you need those values by hand.

## File format (version 1)

Plain file (JSON, one line):

```json
{"format":"khagna-backup","version":1,"created_at":"2026-12-27T15:30:45.123Z",
 "wallet":{"exported_at":"...","cards":[],"offers":[],"transactions":[],"labels":[],"rules":[]},
 "wallet_yaml":"khagna_wallet: 1\ncards: ...",
 "device_docs":[{"id":"...","title":"...","created_at":"...","card_label":"...","extraction":{"transactions":[]}}],
 "ai":{"provider":"openai","model":"...","baseUrl":""}}
```

Encrypted file:

```json
{"format":"khagna-backup-encrypted","version":1,"data":"v1.<salt>.<iv>.<ciphertext>"}
```

`data` is the plain bundle text, encrypted with AES-GCM (256-bit key) derived from the passphrase with PBKDF2-SHA256
(250,000 rounds, random 16-byte salt, random 12-byte IV, base64 parts). It is the same packed form as `encryptText()` in
`src/lib/ai/settings.ts`, which can open it (for small data). `bundle.ts` has its own copy of the routine because the
one in `settings.ts` builds base64 with a spread, which overflows the call stack for multi-megabyte input.

File names: `khagna-backup-<UTC stamp>.json`, encrypted ones `khagna-backup-<UTC stamp>-enc.json`.

Reading is strict (`parseBackup`): at most 20 MB, valid JSON of the right `format` and `version` (a newer version is
refused with a message to update), unknown keys dropped at every level, control characters removed from text, at most 2,000
device documents (each needs `id`, `title`, `created_at`, `card_label` and `extraction.transactions` as a list), wallet
lists capped (cards 200, offers 10,000, transactions 50,000, labels 2,000, rules 2,000), `wallet_yaml` at most 512 KB (the
wallet importer's limit). A bad document makes the whole file be refused with a message naming it, rather than half
restoring. The wallet importer then validates the YAML again on the server, including its refusal of anything that looks
like a full card number or a secret.

## Restore flow

1. Choose a file, or tap Restore on a Google Drive backup. An encrypted file asks for its passphrase (a wrong one is
   reported and can be retried; nothing is stored).
2. A preview shows the counts (cards, offers, transactions, device documents). For the wallet the importer is asked for a
   **preview** (`mode: "preview"`, writes nothing) and the planned additions, updates, keeps and errors are shown. The
   conflict policy defaults to **skip** (keep mine; add what is missing); `merge` and `replace` are explained in place.
   If some items have errors the holder must tick "skip items with errors" before Restore is enabled.
3. **Restore** applies, in this order, only what is ticked: wallet (`mode: "apply"`, one all-or-nothing transaction),
   transactions (`POST /api/wallet/transactions/import`, 500 rows per request), device documents, AI settings. A summary
   lists what was added and what was already there. Restoring twice is safe: the routes de-duplicate.

Transactions are matched to cards by last 4 digits (when unique in the backup) or by nickname / name, so restore the cards
first (the default does). Rows whose card is not in the wallet are reported as "not matched", never guessed. The holder's
current rules and labels apply while importing, exactly as for any import.

## Google Drive

Optional, and entirely browser to Google; Khagna has no server code for it and never sees a Google token.

- Sign-in: Google Identity Services, token model, scope `https://www.googleapis.com/auth/drive.appdata` **only**. That is a
  hidden folder belonging to the OAuth client; the app cannot see, list or change any other file in the holder's Drive, and
  the holder does not see the folder in the Drive web page (it can be cleared in Drive settings > Manage apps).
- Because Khagna has no operator-wide Google project, **each holder creates their own OAuth client**: Google Cloud Console
  > enable the Google Drive API > OAuth consent screen (External; add yourself as test user) > Credentials > OAuth client ID
  > Web application > Authorized JavaScript origins: this site's origin. No redirect URI and no client secret. The client
  ID is a public name; it is kept in `localStorage` (`khagna:backup:gclient`). While the consent screen is in "Testing",
  Google lets only listed test users sign in and may expire the grant after 7 days; the holder just connects again.
- The access token is held in memory only (never in storage or a URL) and is gone on reload. Disconnect revokes it at Google.
- Saving uploads one new file (multipart, or resumable above 4 MB) and then keeps the newest 5 `khagna-backup-*.json` files,
  deleting older ones. Listing, restoring and deleting act on those files only.
- Errors are shown in plain words: expired sign-in, permission refused, Drive API not enabled, Drive full, rate limiting,
  blocked pop-up or script, offline.

The last successful backup time is kept in `localStorage` (`khagna:backup:last`) and shown as "Last backup: 12 days ago".

## Threat notes

- A plain backup is readable financial data (balances, merchants, last 4 digits, notes). The page warns when no passphrase
  is set. Encrypt anything that leaves the device. Khagna cannot recover a forgotten passphrase.
- Encryption protects the file at rest only. The passphrase is typed into this page; a compromised browser or extension can
  read it, as it can read everything on the page.
- AES-GCM authenticates the data: a wrong passphrase and a tampered file are both rejected, and indistinguishable.
- A backup file is untrusted input when restored: size-capped, shape-checked, unknown keys dropped, rendered by React
  (no raw HTML), and the wallet part goes through the server's own validation and the holder's confirmation.
- Restoring overwrites nothing by default. `merge` and `replace` change existing cards and offers and are labelled so.
- The OAuth client ID is not a secret, but it identifies the holder's Cloud project; anyone with it could only start a
  sign-in that the holder's Google account must approve.
- No Content-Security-Policy is configured today (`next.config.ts` sets only cache headers; there is no middleware or
  proxy). If one is added, Google sign-in needs: `script-src https://accounts.google.com/gsi/client`, `connect-src
  https://accounts.google.com https://www.googleapis.com`, `frame-src https://accounts.google.com`, `style-src
  https://accounts.google.com/gsi/style`.
