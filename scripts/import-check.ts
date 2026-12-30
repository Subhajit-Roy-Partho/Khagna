// Unit checks for the import parsers (run: npx tsx scripts/import-check.ts). Synthetic data only. Exits 1 on failure.
import { analyzeImport, type AnalysisRow } from "../src/lib/import/analyze";
import { detectFile, last4FromName } from "../src/lib/import/detect";
import { mergeScans, normalizeScan, parseScan, splitText, toExtraction } from "../src/lib/ai/scan";
import { htmlToText } from "../src/lib/ai/html";
import { redactForModel } from "../src/lib/redact";
import { parseIdList } from "../src/lib/import/ids";

let fails = 0, passes = 0;
const eq = (got: unknown, want: unknown, m: string) => {
  if (JSON.stringify(got) === JSON.stringify(want)) passes++;
  else { fails++; console.log("FAIL", m, "got", JSON.stringify(got), "want", JSON.stringify(want)); }
};
const groups = (name: string, content: string, opts = {}) => {
  const d = detectFile(name, content, opts);
  if (!d.ok) throw new Error(`${name}: ${d.error}`);
  return d.groups;
};

// ---- file names
eq(last4FromName("Chase4321_Activity_20261229.CSV"), "4321", "chase name");
eq(last4FromName("statement_2026.csv"), "", "a year is not a last4");
eq(last4FromName("activity-2026-10-01.csv"), "", "a date is not a last4");
eq(last4FromName("card ending in 2026.csv"), "2026", "explicit last4 that looks like a year");
eq(last4FromName("checking ****9911.ofx"), "9911", "masked digits");

// ---- Chase card
const card = `Transaction Date,Post Date,Description,Category,Type,Amount,Memo
12/02/2026,12/03/2026,TEST CAFE 12,Food & Drink,Sale,-12.50,
12/05/2026,12/06/2026,Payment Thank You-Mobile,,Payment,200.00,
12/07/2026,12/08/2026,TEST MARKET,Groceries,Sale,-80.10,
12/09/2026,12/10/2026,TEST MARKET,Groceries,Return,5.00,
bad,12/10/2026,TEST,Gas,Sale,-1.00,
`;
let g = groups("Chase4321_Activity_20261229.csv", card)[0];
eq([g.format, g.kind, g.institution, g.last4, g.rows.length, g.skipped], ["chase-card", "card", "Chase", "4321", 4, 1], "chase card detected");
eq(g.rows.map((r) => r.amount), [12.5, -200, 80.1, -5], "chase card signs flipped");
eq(g.rows.map((r) => r.category), ["dining", "", "grocery", "grocery"], "chase categories mapped");
eq([g.rows[1].kind, g.rows[1].excluded, g.rows[3].kind], ["payment", 1, "refund"], "payment excluded, return is refund");

// ---- Chase checking with trailing commas
const chk = `Details,Posting Date,Description,Amount,Type,Balance,Check or Slip #
CREDIT,12/15/2026,"ACME PAYROLL PPD ID: 123456789",2500.00,ACH_CREDIT,3100.00,,
DEBIT,12/15/2026,"Payment to Chase card ending in 4321",-200.00,LOAN_PMT,600.00,,
DEBIT,12/10/2026,"Zelle payment to A Friend",-50.00,QUICKPAY_DEBIT,800.00,,
DEBIT,12/09/2026,"MONTHLY SERVICE FEE",-12.00,FEE_TRANSACTION,850.00,,
DSLIP,12/01/2026,"TEST GROCER",-30.00,DEBIT_CARD,862.00,,
`;
g = groups("Chase7777_Activity_20261229.CSV", chk)[0];
eq([g.format, g.kind, g.last4, g.rows.length], ["chase-checking", "account", "7777", 5], "chase checking detected");
eq(g.rows.map((r) => r.amount), [2500, -200, -50, -12, -30], "checking signs kept");
eq(g.rows.map((r) => r.category), ["income", "transfer", "transfer", "fees", ""], "checking categories");
eq(g.rows.map((r) => r.kind), ["deposit", "transfer", "transfer", "fee", "debit_card"], "checking kinds");
eq(g.balance, { amount: 3100, as_of: "2026-12-15" }, "latest balance");
eq(groups("x.csv", chk, { flip: true })[0].rows[0].amount, -2500, "flip");

// ---- generic CSV
g = groups("mybank-checking.csv", "Date,Description,Amount,Balance\n2026-12-01,DEPOSIT,100.00,500\n2026-12-02,SHOP,-20.00,480\n")[0];
eq([g.kind, g.rows.map((r) => r.amount)], ["account", [100, -20]], "generic bank csv keeps signs");
g = groups("export.csv", "Date,Card No.,Description,Debit,Credit\n2026-12-01,1111,SHOP,20.00,\n2026-12-02,2222,CAFE,5.00,\n2026-12-03,1111,REFUND,,3.00\n", { kind: "card" }).sort((a, b) => (a.last4 < b.last4 ? -1 : 1))[0];
eq([g.last4, g.rows.map((r) => r.amount)], ["1111", [20, -3]], "multi-card file split, debit/credit");
g = groups("strange.csv", "when,what,how much\n2026-12-01,SHOP,-20.00\n2026-12-02,CAFE,-3.00\n")[0];
eq(g.format === "unknown" ? g.needsMapping : true, true, "unknown layout asks for columns");
g = groups("strange.csv", "when,what,how much\n2026-12-01,SHOP,-20.00\n", { mapping: { date: 0, description: 1, amount: 2, debit: -1, credit: -1 }, kind: "account" })[0];
eq([g.needsMapping, g.rows[0].amount], [false, -20], "given mapping");

// ---- OFX / QIF
const ofx = (type: string, from: string, acct: string) => `OFXHEADER:100\n<OFX><${from === "CCACCTFROM" ? "CCSTMTRS" : "STMTRS"}><${from}><ACCTID>${acct}${type ? `<ACCTTYPE>${type}` : ""}</${from}><BANKTRANLIST><STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261201<TRNAMT>-25.00<FITID>a1<NAME>SHOP</STMTTRN><STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261202<TRNAMT>100.00<FITID>a2<NAME>DEPOSIT</STMTTRN></BANKTRANLIST></OFX>`;
g = groups("export.ofx", ofx("SAVINGS", "BANKACCTFROM", "000123456789"))[0];
eq([g.kind, g.last4, g.accountType, g.rows.map((r) => r.amount)], ["account", "6789", "savings", [-25, 100]], "ofx bank signs kept");
g = groups("export.qfx", ofx("", "CCACCTFROM", "4111111111114321"))[0];
eq([g.kind, g.last4, g.rows.map((r) => r.amount)], ["card", "4321", [25, -100]], "ofx card signs turned");
g = groups("a.qif", "!Type:Bank\nD12/01/2026\nT-25.00\nPSHOP\n^\nD12/02/2026\nT100.00\nPDEPOSIT\n^\n")[0];
eq([g.kind, g.rows.map((r) => r.amount)], ["account", [-25, 100]], "qif bank");

// ---- refused input
// Capital One (synthetic rows in the real column layout)
{
  const c = detectFile("2026-01-01_transaction_download.csv", "Transaction Date,Posted Date,Card No.,Description,Category,Debit,Credit\n2026-01-03,2026-01-04,1111,SAMPLE CAFE,Dining,12.50,\n2026-01-02,2026-01-03,1111,CAPITAL ONE MOBILE PYMT,Payment/Credit,,40.00\n2026-01-01,2026-01-02,2222,REFERRAL BONUS,Payment/Credit,,25.00\n");
  eq(c.ok && c.groups.map((g) => [g.format, g.last4, g.rows.length]), [["capitalone-card", "1111", 2], ["capitalone-card", "2222", 1]], "capital one card: one group per card number");
  eq(c.ok && c.groups[0].rows.map((r) => [r.amount, r.category, r.kind]), [[12.5, "dining", "purchase"], [-40, "", "payment"]], "capital one card signs and payment");
  eq(c.ok && c.groups[1].rows[0].excluded, 1, "referral bonus is not spending");
  const b = detectFile("2026-01-01_CD...3333.csv", "Account Number,Transaction Description,Transaction Date,Transaction Type,Transaction Amount,Balance\n3333,Monthly Interest Paid,01/19/26,Credit,5,105\n3333,Withdrawal to 360 Performance Savings,01/02/26,Debit,20,100\n");
  eq(b.ok && [b.groups[0].format, b.groups[0].accountType, b.groups[0].last4], ["capitalone-bank", "cd", "3333"], "capital one bank format and CD");
  eq(b.ok && b.groups[0].rows.map((r) => [r.date, r.amount, r.category]), [["2026-01-19", 5, "income"], ["2026-01-02", -20, "transfer"]], "debit is money out");
}

// U.S. Bank and American Express (synthetic rows in the real column layouts)
{
  const u = detectFile("Credit Card - 4444_01-01-2026_02-01-2026.csv", '"Date","Transaction","Name","Memo","Amount"\n"2026-01-03","DEBIT","SAMPLE SHOP","x","-10.00"\n"2026-01-02","CREDIT","INTERNET PAYMENT THANK YOU","x","40.00"\n"2026-01-01","CREDIT","Cash-back deal \'Grocery\'","x","2.00"\n');
  eq(u.ok && [u.groups[0].format, u.groups[0].kind, u.groups[0].last4], ["usbank", "card", "4444"], "us bank card");
  eq(u.ok && u.groups[0].rows.map((r) => [r.amount, r.kind, r.excluded ?? 0]), [[10, "purchase", 0], [-40, "payment", 1], [-2, "refund", 1]], "us bank signs, payment, cash back");
  const x = detectFile("activity.csv", "Date,Description,Amount\n01/03/2026,SAMPLE SHOP,10.00\n01/02/2026,MOBILE PAYMENT - THANK YOU,-10.00\n");
  eq(x.ok && [x.groups[0].format, x.groups[0].kind, x.groups[0].needsMapping], ["amex", "card", false], "amex by payment wording");
  eq(x.ok && x.groups[0].rows.map((r) => [r.amount, r.kind]), [[10, "purchase"], [-10, "payment"]], "amex signs");
  const g = detectFile("plain.csv", "Date,Description,Amount\n01/03/2026,SAMPLE SHOP,-10.00\n");
  eq(g.ok && g.groups[0].format !== "amex", true, "three columns alone are not amex");
}

eq(detectFile("a.pdf", "%PDF-1.7 ...").ok, false, "pdf refused");
eq(detectFile("a.csv", "").ok, false, "empty refused");
eq(detectFile("a.csv", "just one line").ok, false, "no rows refused");

// ---- redaction
eq(redactForModel("Account 123456789012 ref"), "Account ****9012 ref", "long run");
eq(redactForModel("card 4111 1111 1111 1111."), "card ****1111.", "grouped card");
eq(redactForModel("3782 822463 10005"), "****0005", "amex grouping");
eq(redactForModel("routing 021000021, SSN 123-45-6789"), "routing ****0021, SSN ****6789", "routing and ssn");
eq(redactForModel("CVV: 123 PIN 4321"), "CVV: [removed] PIN [removed]", "secrets");
eq(redactForModel("2026-12-29 and 12-29-2026, $1,234,567.89 and 1234567.89"), "2026-12-29 and 12-29-2026, $1,234,567.89 and 1234567.89", "dates and amounts stay");
eq(htmlToText("<html><head><style>x{}</style></head><body><script>bad()</script><div>Balance</div><p>$5</p></body></html>"), "Balance\n$5", "html to text");

// ---- scan normalisation
const scan = normalizeScan({ accounts: [
  { type: "card", bank: "Chase", name: "Freedom", last4: "xxxx4321", credit_limit: "5,000", apr: 24.99, due_date: "2027-01-15", transactions: [
    { date: "2026-12-01", description: "SHOP 1234567890", amount: 10 }, { date: "2026-12-02", description: "Payment", amount: 50, kind: "payment" }, { date: "nope", description: "x", amount: 1 } ] },
  { type: "bank", bank: "Chase", last4: "7777", account_type: "Savings", balance: 100, transactions: [{ date: "2026-12-01", description: "IN", amount: 5 }] },
  {},
], offers: [{ title: "5% back", last4: "4321" }] });
eq(scan.scan.accounts.length, 2, "empty entry dropped");
eq([scan.scan.accounts[0].last4, scan.scan.accounts[0].credit_limit, scan.scan.accounts[0].due_day], ["4321", 5000, 15], "card fields");
eq(scan.scan.accounts[0].transactions.map((t) => [t.amount, t.description]), [[10, "SHOP ****7890"], [-50, "Payment"]], "signs and masking");
eq([scan.scan.accounts[1].account_type, scan.warnings.length], ["savings", 1], "bank type and warning");
eq(mergeScans([scan.scan, scan.scan]).accounts.map((a) => a.transactions.length), [2, 1], "overlap merged");
eq(toExtraction(scan.scan.accounts[1], [], []).transactions[0].amount, -5, "device documents: spending positive");
eq(parseScan("no json").ok, false, "unreadable reply");
eq(splitText("a\n".repeat(30), 20).every((p) => p.length <= 20), true, "split size");
eq(parseIdList("1,2,2,x,-3"), [1, 2], "ids");

// ---- analysis
const row = (o: Partial<AnalysisRow>): AnalysisRow => ({ source: "card", owner: 1, id: 1, date: "2026-12-01", description: "SHOP", amount: 10, category: "shopping", merchant_id: "", kind: "", excluded: 0, ...o });
const a = analyzeImport([
  row({ amount: 100, category: "dining" }), row({ amount: -200, description: "Payment", excluded: 1 }),
  row({ amount: 9, description: "INTEREST CHARGE ON PURCHASES", category: "fees" }),
  row({ source: "account", amount: 1000, category: "income", kind: "deposit" }),
  row({ source: "account", amount: -300, category: "transfer", kind: "transfer" }),
  row({ source: "account", amount: -12, category: "fees", kind: "fee", description: "SERVICE FEE" }),
  row({ source: "account", amount: -600, category: "housing", description: "RENT" }),
], []);
eq(a.spend.total, 721, "spend excludes payments and transfers");
eq([a.bank?.money_in, a.bank?.money_out, a.bank?.transfers_out], [1000, 612, 300], "cash flow");
eq([a.costs.fees, a.costs.interest_charged], [12, 9], "fees and interest");
eq(a.large.map((x) => x.amount), [600], "large items: 100 is not 3x the median");

console.log(`import-check: ${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
