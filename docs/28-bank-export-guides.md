# 28 · Getting your data out of your bank (user guide)

Every step below was performed or seen on the bank's site on the date given. Banks change their pages; treat a step that
no longer matches as out of date. These guides are shown inside the import screen. The user does the steps: Khagna never
asks for a bank password and never signs in to a bank.

## Chase (checked 2026-12-29)

1. Sign in at chase.com. The overview lists bank accounts and credit cards with balances.
2. Open any account. Above its activity list, press the **Download account activity** icon (arrow pointing down).
3. **Account**: pick the account. All your checking accounts and cards are in this one list.
4. **File type**: *Spreadsheet (Excel, CSV)*.
5. **Activity**: change it to **All transactions**. The default is only *Since last statement* (or *Previous selection,
   including filters*), which can be empty. Other choices: date range, one statement, last year, year to date.
6. Press **Download**, then **Download other activity** for the next account.
7. Find the files in your browser's download folder, named `Chase<last4>_Activity_<YYYYMMDD>.csv`.

Limit stated by Chase: at most 1,200 transactions per file; use date ranges if you have more.

Columns:
- Card: `Transaction Date,Post Date,Description,Category,Type,Amount,Memo` (purchases are negative, payments positive)
- Checking: `Details,Posting Date,Description,Amount,Type,Balance,Check or Slip #`

**Not in the CSV** (add by pasting the page text, a screenshot, or a statement PDF): pending charges, current and
statement balance, available credit / limit, payment due date, autopay date, APR, rewards points, activated offers.
On the overview, **Details** under a card shows previous balance, payments, purchases and fees since the last statement.

## Other banks

Not yet checked. Do not show step-by-step instructions for a bank until someone has walked through them; show the
general advice instead: look for "Download" or "Export" near the transaction list, choose CSV (or OFX/QFX/QIF), and
choose the longest date range.
