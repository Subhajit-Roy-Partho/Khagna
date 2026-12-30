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

## Capital One (checked 2026-12-29)

Also covers a Discover card that shows up in your Capital One sign-in.

1. Sign in at capitalone.com and press **View Account** on one account.
2. **Cards**: in the activity list press **Download Transactions** (beside a statement heading). **File type** *CSV*;
   **Time period** *Custom Date Range*; **Export**. A card export covers at most one year and reaches back 25 months,
   so make two files to get everything. The other choices are one statement or a yearly report.
3. **Checking, savings, CD**: **Download Transactions** above *Past Transactions*. The default is *Last 30 Days*:
   choose *Custom Date Range*, then **Download**.
4. Repeat for every account. Card files are all named `<date>_transaction_download.csv` (the card is in the
   `Card No.` column; a replaced card appears as two numbers, so import both onto the same card). Account files are
   named `<date>_<account>...<last4>.csv`.

Columns:
- Card: `Transaction Date,Posted Date,Card No.,Description,Category,Debit,Credit`
- Bank: `Account Number,Transaction Description,Transaction Date,Transaction Type,Transaction Amount,Balance`
  (amounts have no sign; *Debit* is money out, *Credit* money in)

## American Express (checked 2026-12-30)

1. Sign in, pick a card, open **Statements & Activity**.
2. Choose the date range (*Custom Date Range* or a year), then **Download** and *CSV*.
3. The file is always `activity.csv` and names no card. Columns: `Date,Description,Amount`; a charge is positive.

## U.S. Bank (checked 2026-12-30)

1. Sign in and open the account.
2. Press the download icon above **Transactions**, set the dates, *Spreadsheet (CSV)*, **Download**.
3. File `<account type> - <last4>_<from>_<to>.csv`. Columns: `"Date","Transaction","Name","Memo","Amount"`;
   money out is negative.

## Other banks

Not yet checked. Do not show step-by-step instructions for a bank until someone has walked through them; show the
general advice instead: look for "Download" or "Export" near the transaction list, choose CSV (or OFX/QFX/QIF), and
choose the longest date range.
