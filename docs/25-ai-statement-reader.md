# 25 · AI statement & screenshot reader

Optional feature at **Wallet → Scan statement** (`/wallet/ai-import`). The user gives a screenshot, photo, statement
PDF or offer list; a vision model reads it; the user **reviews** the result; then it is saved to the Khagna wallet or only to
the device. Nothing is saved before the review step.

> Since docs/29 this page reads pasted page text too, finds several cards and bank accounts at once, and can use a model
> provided by the server. Where the two documents differ, docs/29 is current.

## Flow

1. **Connection** (`ConnectionCard`): choose a provider, model and API key. "Test" sends a tiny text request.
2. **Files** (`src/lib/ai/files.ts`): images are downscaled in the browser (≤ 1700 px JPEG); PDFs are rendered page by page to
   images with `pdfjs-dist` (client side, worker loaded from the bundle). Up to 6 images per request, batched.
3. **Relay** (`POST /api/ai/extract`): the server forwards one request to the chosen provider and returns the text.
4. **Parse** (`src/lib/ai/extract.ts`): the model's JSON is validated and normalised (see below).
5. **Review**: the user edits or unticks rows, then picks a destination.
6. **Save**: Khagna wallet or device vault.

## Providers (`src/lib/ai/providers.ts`)

| id | wire format | notes |
|---|---|---|
| `opencode_go` | OpenAI chat/completions | base `https://opencode.ai/zen/go/v1`; needs header `x-opencode-session` (random UUID; the relay adds it); returns 404 to a CORS preflight, so calls must go through the server relay |
| `openai` | OpenAI chat/completions | |
| `openrouter` | OpenAI chat/completions | |
| `gemini` | `generateContent` | |
| `anthropic` | Messages API | |
| `custom` | OpenAI-compatible | user types an https base URL (vLLM, LM Studio over a tunnel, Groq, Mistral …) |

Reasoning models can spend the whole token budget on thinking and return empty text (`finish_reason: length`);
the default `max_tokens` is 12000. Checked on 2026-12-27 with the OpenCode Go key: `qwen3.8-flash` and `kimi-k3.2-flash` read a
synthetic statement correctly; `deepseek-v4.1-flash` needs a larger budget.

## Relay security model (`src/lib/ai/relay.ts`)

* Session sign-in only (`requireUser()` without a scope): agent tokens are refused.
* The API key arrives in the request body, is used for the single upstream call and is **never stored or logged**.
* https only, port 443 only; the hostname is resolved at connect time and addresses that are private, loopback, link-local,
  carrier-grade NAT or cloud-metadata are refused (blocks SSRF and DNS rebinding); redirects are not followed.
* Request body ≤ 4.4 MB (Vercel limit 4.5 MB), ≤ 6 images; response ≤ 2 MB; 55 s timeout; per-instance rate limit 20 calls / 10 min.
* Upstream errors are mapped to short messages (bad key, no vision, rate limit, …) without echoing provider bodies verbatim.

## Where the key lives (`src/lib/ai/settings.ts`)

Chosen by the user on the connection card:
* **This tab only** (default): `sessionStorage`.
* **This device**: `localStorage`, readable.
* **This device, encrypted**: AES-GCM with a PBKDF2 key from a passphrase; the passphrase is never stored.

Sign-out clears every readable key (`forgetReadableKey()`); the encrypted copy remains. The key is never part of a backup.

## Extraction schema and validation

The system prompt asks for one JSON object: `doc_kind`, `card {issuer,name,last4}`, `statement {period, due_date, new_balance,
minimum_payment, credit_limit, apr…}`, `transactions[] {date, merchant, amount, category, kind}`, `offers[]`, `notes[]`.
`normalizeExtraction` enforces: ISO dates, numeric amounts, sign convention (purchases/fees positive; payments, refunds,
credits negative), category from the app's list, `last4` only, and any digit run that looks like a card number is replaced.
The prompt tells the model never to output a full card number, but the image itself still leaves the device: see Privacy.

## Destinations

* **Khagna wallet**: transactions through `/api/wallet/transactions/import` (`default_card_id`; dedupe, rules and
  categorisation apply); statement fields via `PATCH /api/wallet/[id]` (balance, due day, statement day, credit limit); offers via
  `POST /api/wallet/[id]/offers` with `share:false`.
* **This device only**: IndexedDB document store (`src/lib/device-vault.ts`). Included in the backup bundle (doc 26).

## Privacy and responsibility

* The images are sent to the third-party provider the user chose, under that provider's terms. The consent text on the page says
  so; `/privacy` repeats it. Users should hide the card number and CVV before photographing a card.
* Statements are sensitive financial data. Organisation or institution rules may forbid sending them to an external model:
  the user is responsible for that decision.
* Output is a draft from a model: wrong numbers are possible, hence the mandatory review step.

## Limits / not done

* PDF text layers are not used; pages are rendered to images (cost: more tokens).
* No server-side storage of images or keys. No batch history.
* Not tested against every provider; OpenCode Go was tested live, others only through request-building unit checks.
