# 17 — Data sources for balances, transactions and offers

Research date **2026-12-15** (first draft by a research agent; key claims below were re-checked against the
primary pages and are marked). Not legal advice.

## Bottom line

- **There is no public API that returns a person's existing card offers** (Amex Offers, Chase Offers, Capital One
  Offers, Citi Shop, BankAmeriDeals, U.S. Bank deals). Issuer developer portals (Amex, Chase, Capital One, Citi,
  Discover) are partner/contract only. Card-linked-offer networks (Cardlytics, Visa Offers Network, Fidel, Rakuten)
  need publisher/merchant agreements.
- **Plaid is the only self-serve, individual-friendly path for balances, transactions, due dates / APR** (Balance,
  Transactions, Liabilities products). Verified: the free **Trial plan** gives "a limit of 10 Production Items" for new
  Plaid teams (US/Canada, created on or after 2026-04-15) per plaid.com/pricing. Plaid does not return card offers or
  points balances. Needs an account, API keys and a consent flow (Plaid Link); not implemented yet.
- MX, Finicity, Yodlee, Akoya, Teller and Stripe Financial Connections are sales-contract / business-verification
  gated for production (Teller has a free 100-enrollment development tier but production needs KYB).
- **CFPB Section 1033** (personal financial data rights): compliance dates were stayed by a court on 2025-10-29 and
  the rule is being reconsidered; do not plan around it in 2026.
- **Terms of use matter.** Verified quotes: American Express (last modified 2026-11-16) restricts "automated agents
  (like artificial intelligence systems, bots, crawlers, and similar programmatic tools)" in "both public and
  password-protected areas" and says "Do not share your credentials with any third party ... or any automated tool or
  AI agent"; Chase's terms list "agents, including AI agents or agentic AI, robots, spiders, scripts" as unauthorized
  access and require AI agents to identify themselves. The report also found explicit robot/scraping clauses at Capital
  One, Synchrony, PayPal and Bilt, and an "AI Agent" / screen-scraping definition at Bank of America (not re-verified:
  the PDF could not be read as text). Discover and Barclays general terms were silent, which is not permission.

## What Khagna does instead

| Need | Approach in Khagna |
|---|---|
| Offers (merchant, amount, expiry, activation) | Manual entry, YAML/JSON import (docs/15), community offers with unverified / reported / conflict badges (docs/14) |
| Balances, due dates | Manual fields on each wallet card |
| Transactions | Manual entry and CSV import from the issuer's own export (docs/10) |
| Sign-up bonus | Catalog bonus (verified against issuer pages) and per-card tracking with target spend and deadline (docs/18) |
| Live sync | Possible later with Plaid (Trial: 10 live Items), see above |

## Official exports that exist (from the report; verify before relying)

Amex: 2 years of transactions as CSV/PDF/Excel. Chase: Spending Planner downloads CSV/QFX/QIF/QBO. U.S. Bank: CSV/QFX/QBO
up to 3 years (web only). Discover: 24 months, CSV widely documented. Bank of America: transactions downloadable for
financial software. Apple Card: transactions exportable from Wallet. PayPal: CSV/PDF/Quicken up to 7 years. No issuer
documents an export for the offers wallet itself.
