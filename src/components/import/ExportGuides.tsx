// How to download your own files (docs/28). Only steps someone has walked through are shown per bank.
import Link from "next/link";

export default function ExportGuides() {
  return (
    <section className="surface surface-pad grid gap-2 text-[13px] text-ink-soft" aria-labelledby="guides-h">
      <h2 id="guides-h" className="section-title">Where do I get the files?</h2>
      <details data-testid="guide-capitalone">
        <summary className="flex min-h-11 cursor-pointer items-center font-semibold text-ink">Capital One, including a Discover card shown there (checked 2026-12-29)</summary>
        <ol className="list-decimal space-y-1 pl-5">
          <li>Sign in at capitalone.com yourself and press <em>View Account</em> on one account.</li>
          <li>Card: press <em>Download Transactions</em>, choose <em>CSV</em> and <em>Custom Date Range</em>, then <em>Export</em>. One file covers at most a year, back 25 months, so make two.</li>
          <li>Checking, savings or CD: the default is only <em>Last 30 Days</em>. Choose <em>Custom Date Range</em>, then <em>Download</em>.</li>
          <li>Repeat for every account and drop all the files above. If you were sent a replacement card, its two card numbers appear separately: import both onto the same card.</li>
        </ol>
      </details>
      <details data-testid="guide-amex">
        <summary className="flex min-h-11 cursor-pointer items-center font-semibold text-ink">American Express (checked 2026-12-30)</summary>
        <ol className="list-decimal space-y-1 pl-5">
          <li>Sign in at americanexpress.com yourself, pick a card, then open <em>Statements &amp; Activity</em>.</li>
          <li>Press the date range and choose <em>Custom Date Range</em> or a year, then <em>Download</em> and <em>CSV</em>.</li>
          <li>The file is named <code>activity.csv</code> and does not say which card it is, so rename it or import it before downloading the next one, and choose the card here.</li>
        </ol>
      </details>
      <details data-testid="guide-usbank">
        <summary className="flex min-h-11 cursor-pointer items-center font-semibold text-ink">U.S. Bank (checked 2026-12-30)</summary>
        <ol className="list-decimal space-y-1 pl-5">
          <li>Sign in at usbank.com yourself and open the account.</li>
          <li>Press the download icon above <em>Transactions</em>, set the start and end dates (the default is one month), keep <em>Spreadsheet (CSV)</em>, then <em>Download</em>.</li>
        </ol>
      </details>
      <details data-testid="guide-chase">
        <summary className="flex min-h-11 cursor-pointer items-center font-semibold text-ink">Chase (checked 2026-12-29)</summary>
        <ol className="list-decimal space-y-1 pl-5">
          <li>Sign in at chase.com yourself. The overview lists bank accounts and credit cards with balances.</li>
          <li>Open any account. Above its activity list, press the <strong>Download account activity</strong> icon (arrow pointing down).</li>
          <li><strong>Account</strong>: pick the account. All your checking accounts and cards are in this one list.</li>
          <li><strong>File type</strong>: <em>Spreadsheet (Excel, CSV)</em>.</li>
          <li><strong>Activity</strong>: change it to <strong>All transactions</strong>. The default is only <em>Since last statement</em> (or <em>Previous selection, including filters</em>), which can be empty. Other choices: date range, one statement, last year, year to date.</li>
          <li>Press <strong>Download</strong>, then <strong>Download other activity</strong> for the next account.</li>
          <li>Find the files in your browser&apos;s download folder, named <code className="break-all">Chase&lt;last4&gt;_Activity_&lt;YYYYMMDD&gt;.csv</code>, and drop them all above.</li>
        </ol>
        <p className="mt-2">Chase allows at most 1,200 transactions per file; use date ranges if you have more.</p>
        <p className="mt-2"><strong>Not in the CSV</strong>: pending charges, current and statement balance, available credit or limit, payment due date, autopay date, APR, rewards points, activated offers. Add them by <Link href="/wallet/ai-import" className="underline">pasting the page text, a screenshot or a statement PDF</Link>. On the overview, <em>Details</em> under a card shows previous balance, payments, purchases and fees since the last statement.</p>
      </details>
      <details>
        <summary className="flex min-h-11 cursor-pointer items-center font-semibold text-ink">Other banks</summary>
        <p>Look for &quot;Download&quot; or &quot;Export&quot; near the transaction list, choose CSV (or OFX, QFX or QIF), and choose the longest date range.</p>
      </details>
      <p className="text-[12px] text-ink-mute">Khagna never asks for your bank password and never signs in to a bank.</p>
    </section>
  );
}
