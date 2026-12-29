import { createClient, type Client } from "@libsql/client";

let _client: Client | null = null;

export function getDb(): Client {
  if (_client) return _client;
  const url =
    process.env.tursoURL ||
    process.env.TURSO_DATABASE_URL ||
    process.env.TURSO_URL ||
    "";
  const authToken =
    process.env.tursoAPIkey ||
    process.env.TURSO_AUTH_TOKEN ||
    process.env.TURSO_TOKEN ||
    process.env.TURSO_API_KEY ||
    "";
  if (!url) throw new Error("Missing Turso URL (tursoURL in .env)");
  _client = createClient({ url, authToken });
  return _client;
}


// ---------- Extra benefits, per-user activation state and suggestions (docs/19) ----------
// Kept as separate statements so the same list runs in the CREATE schema and in migrate().
export const EXTRAS_SCHEMA: string[] = [
  `CREATE TABLE IF NOT EXISTS card_extras (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    card_id INTEGER,
    bank TEXT DEFAULT '',
    title TEXT NOT NULL,
    kind TEXT DEFAULT 'other',
    merchant TEXT DEFAULT '',
    description TEXT DEFAULT '',
    reward_rate REAL DEFAULT 0,
    reward_type TEXT DEFAULT 'cashback',
    activation_required INTEGER DEFAULT 0,
    activation_steps TEXT DEFAULT '',
    url TEXT DEFAULT '',
    expires_on TEXT NOT NULL,
    status TEXT DEFAULT 'active',
    verified INTEGER DEFAULT 0,
    source TEXT DEFAULT 'community',
    created_by TEXT DEFAULT '',
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
  )`,
  "CREATE INDEX IF NOT EXISTS idx_extras_card ON card_extras(card_id)",
  "CREATE INDEX IF NOT EXISTS idx_extras_bank ON card_extras(bank)",
  "CREATE INDEX IF NOT EXISTS idx_extras_status ON card_extras(status, expires_on)",
  `CREATE TABLE IF NOT EXISTS user_extra_state (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    extra_id INTEGER NOT NULL,
    activated INTEGER DEFAULT 0,
    activated_on TEXT DEFAULT '',
    hidden INTEGER DEFAULT 0,
    updated_at TEXT DEFAULT (datetime('now')),
    UNIQUE(user_id, extra_id)
  )`,
  `CREATE TABLE IF NOT EXISTS suggestions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    target_type TEXT NOT NULL,
    target_id INTEGER,
    card_id INTEGER,
    kind TEXT NOT NULL,
    message TEXT NOT NULL,
    proposed TEXT DEFAULT '',
    reporter_hash TEXT NOT NULL,
    status TEXT DEFAULT 'open',
    admin_note TEXT DEFAULT '',
    created_at TEXT DEFAULT (datetime('now')),
    resolved_at TEXT DEFAULT '',
    via_agent TEXT DEFAULT '',
    UNIQUE(target_type, target_id, kind, reporter_hash)
  )`,
  "CREATE INDEX IF NOT EXISTS idx_sugg_status ON suggestions(status)",
  "CREATE INDEX IF NOT EXISTS idx_sugg_target ON suggestions(target_type, target_id)",
  "CREATE INDEX IF NOT EXISTS idx_sugg_reporter ON suggestions(reporter_hash, created_at)",
];

// ---------- Agent access: scoped tokens, rate counters, approval queue (docs/21) ----------
export const AGENT_SCHEMA: string[] = [
  `CREATE TABLE IF NOT EXISTS agent_tokens (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_email TEXT NOT NULL,
    name TEXT NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    prefix TEXT NOT NULL,
    scopes TEXT NOT NULL,
    mode TEXT DEFAULT 'propose',
    expires_at TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now')),
    last_used_at TEXT DEFAULT '',
    use_count INTEGER DEFAULT 0,
    revoked_at TEXT DEFAULT ''
  )`,
  "CREATE INDEX IF NOT EXISTS idx_agent_tokens_user ON agent_tokens(user_email)",
  "CREATE INDEX IF NOT EXISTS idx_agent_tokens_hash ON agent_tokens(token_hash)",
  `CREATE TABLE IF NOT EXISTS agent_hits (
    token_id INTEGER NOT NULL,
    window TEXT NOT NULL,
    n INTEGER DEFAULT 0,
    PRIMARY KEY (token_id, window)
  )`,
  `CREATE TABLE IF NOT EXISTS agent_proposals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_email TEXT NOT NULL,
    token_id INTEGER,
    token_name TEXT DEFAULT '',
    method TEXT NOT NULL,
    path TEXT NOT NULL,
    body TEXT DEFAULT '',
    summary TEXT DEFAULT '',
    note TEXT DEFAULT '',
    status TEXT DEFAULT 'pending',
    result TEXT DEFAULT '',
    created_at TEXT DEFAULT (datetime('now')),
    decided_at TEXT DEFAULT ''
  )`,
  "CREATE INDEX IF NOT EXISTS idx_agent_prop_user ON agent_proposals(user_email, status)",
];

// ---------- Transactions v2: labels, label links, rules (docs/23) ----------
// Separate statements so the same list runs in the CREATE schema and in migrate().
export const TXN_SCHEMA: string[] = [
  `CREATE TABLE IF NOT EXISTS txn_labels (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_email TEXT NOT NULL,
    name TEXT NOT NULL,
    color TEXT DEFAULT '',
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(user_email, name COLLATE NOCASE)
  )`,
  `CREATE TABLE IF NOT EXISTS txn_label_links (
    txn_id INTEGER NOT NULL,
    label_id INTEGER NOT NULL,
    PRIMARY KEY (txn_id, label_id)
  )`,
  "CREATE INDEX IF NOT EXISTS idx_txn_label_links_label ON txn_label_links(label_id)",
  `CREATE TABLE IF NOT EXISTS txn_rules (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_email TEXT NOT NULL,
    pattern TEXT NOT NULL,
    match TEXT DEFAULT 'contains',
    set_category TEXT DEFAULT '',
    set_labels TEXT DEFAULT '[]',
    set_excluded INTEGER DEFAULT 0,
    priority INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now'))
  )`,
  "CREATE INDEX IF NOT EXISTS idx_txn_rules_user ON txn_rules(user_email)",
];

// ---------- Bonus-category cycles + the holder's pick history (docs/24) ----------
export const CYCLES_SCHEMA: string[] = [
  // shared calendar: the rotating / announced categories of one period, same for every holder
  `CREATE TABLE IF NOT EXISTS card_cycles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    card_id INTEGER NOT NULL,
    slot_key TEXT NOT NULL DEFAULT 'rotating',
    period_kind TEXT NOT NULL DEFAULT 'quarter',
    year INTEGER NOT NULL,
    period INTEGER NOT NULL,
    starts_on TEXT NOT NULL,
    ends_on TEXT NOT NULL,
    rate REAL DEFAULT 5,
    reward_type TEXT DEFAULT 'cashback',
    cap TEXT DEFAULT '',
    activation_required INTEGER DEFAULT 0,
    activate_by TEXT DEFAULT '',
    categories TEXT NOT NULL DEFAULT '[]',
    status TEXT DEFAULT 'confirmed',
    confidence TEXT DEFAULT '',
    source_url TEXT DEFAULT '',
    source_quote TEXT DEFAULT '',
    created_by TEXT DEFAULT '',
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    UNIQUE(card_id, slot_key, year, period)
  )`,
  "CREATE INDEX IF NOT EXISTS idx_card_cycles_card ON card_cycles(card_id, starts_on)",
  // what ONE holder picked in a period (kept after the pick expires, so years can be compared)
  `CREATE TABLE IF NOT EXISTS user_choice_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_email TEXT NOT NULL,
    user_card_id INTEGER NOT NULL,
    card_id INTEGER,
    slot_key TEXT NOT NULL,
    period_kind TEXT NOT NULL,
    year INTEGER NOT NULL,
    period INTEGER NOT NULL,
    picks TEXT NOT NULL DEFAULT '[]',
    labels TEXT NOT NULL DEFAULT '[]',
    rate REAL DEFAULT 0,
    saved_at TEXT DEFAULT (datetime('now')),
    UNIQUE(user_card_id, slot_key, year, period)
  )`,
  "CREATE INDEX IF NOT EXISTS idx_uch_user ON user_choice_history(user_email)",
  // "I activated this quarter's categories" (so the reminder stops)
  `CREATE TABLE IF NOT EXISTS user_cycle_activations (
    user_card_id INTEGER NOT NULL,
    cycle_id INTEGER NOT NULL,
    user_email TEXT NOT NULL,
    activated_on TEXT NOT NULL,
    PRIMARY KEY (user_card_id, cycle_id)
  )`,
  "CREATE INDEX IF NOT EXISTS idx_uca_user ON user_cycle_activations(user_email)",
];

// ---------- Card statements, bank accounts and their statements / transactions (docs/27) ----------
export const ACCOUNTS_SCHEMA: string[] = [
  `CREATE TABLE IF NOT EXISTS card_statements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_email TEXT NOT NULL,
    user_card_id INTEGER NOT NULL,
    period_start TEXT DEFAULT '',
    period_end TEXT NOT NULL,
    due_date TEXT DEFAULT '',
    statement_balance REAL,
    minimum_payment REAL,
    previous_balance REAL,
    payments_credits REAL,
    purchases REAL,
    fees REAL,
    interest REAL,
    credit_limit REAL,
    available_credit REAL,
    purchase_apr REAL,
    cash_apr REAL,
    rewards_earned REAL,
    rewards_balance REAL,
    source TEXT DEFAULT 'manual',
    notes TEXT DEFAULT '',
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    UNIQUE(user_card_id, period_end)
  )`,
  "CREATE INDEX IF NOT EXISTS idx_card_stmt_user ON card_statements(user_email)",
  `CREATE TABLE IF NOT EXISTS bank_accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_email TEXT NOT NULL,
    bank TEXT NOT NULL,
    name TEXT NOT NULL,
    type TEXT DEFAULT 'checking',
    last4 TEXT DEFAULT '',
    holder_type TEXT DEFAULT 'primary',
    apy REAL,
    balance REAL,
    balance_as_of TEXT DEFAULT '',
    monthly_fee REAL,
    min_balance REAL,
    status TEXT DEFAULT 'active',
    notes TEXT DEFAULT '',
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
  )`,
  "CREATE INDEX IF NOT EXISTS idx_bank_acct_user ON bank_accounts(user_email)",
  `CREATE TABLE IF NOT EXISTS account_statements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_email TEXT NOT NULL,
    account_id INTEGER NOT NULL,
    period_start TEXT DEFAULT '',
    period_end TEXT NOT NULL,
    opening_balance REAL,
    closing_balance REAL,
    deposits REAL,
    withdrawals REAL,
    fees REAL,
    interest_earned REAL,
    apy REAL,
    source TEXT DEFAULT 'manual',
    notes TEXT DEFAULT '',
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    UNIQUE(account_id, period_end)
  )`,
  "CREATE INDEX IF NOT EXISTS idx_acct_stmt_user ON account_statements(user_email)",
  `CREATE TABLE IF NOT EXISTS account_transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_email TEXT NOT NULL,
    account_id INTEGER NOT NULL,
    date TEXT NOT NULL,
    description TEXT NOT NULL,
    amount REAL NOT NULL,
    category TEXT DEFAULT 'other',
    kind TEXT DEFAULT 'other',
    balance_after REAL,
    dedupe_key TEXT NOT NULL,
    source TEXT DEFAULT 'manual',
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(account_id, dedupe_key)
  )`,
  "CREATE INDEX IF NOT EXISTS idx_acct_txn_acct ON account_transactions(account_id, date)",
  "CREATE INDEX IF NOT EXISTS idx_acct_txn_user ON account_transactions(user_email)",
  // calls to the server-provided model, per user and day; user_email "*" is the global count (docs/29)
  `CREATE TABLE IF NOT EXISTS llm_usage (
    user_email TEXT NOT NULL,
    day TEXT NOT NULL,
    n INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (user_email, day)
  )`,
];

export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS stores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  city TEXT NOT NULL DEFAULT '',
  address TEXT DEFAULT '',
  lat REAL NOT NULL DEFAULT 0,
  lng REAL NOT NULL DEFAULT 0,
  phone TEXT DEFAULT '',
  is_online INTEGER DEFAULT 0,
  image_url TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name_en TEXT NOT NULL,
  name_bn TEXT DEFAULT '',
  name_alt TEXT DEFAULT '',
  category TEXT DEFAULT 'grocery',
  image_url TEXT DEFAULT '',
  base_unit TEXT DEFAULT 'kg'
);
CREATE TABLE IF NOT EXISTS prices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  item_id INTEGER NOT NULL REFERENCES items(id),
  store_id INTEGER NOT NULL REFERENCES stores(id),
  price REAL NOT NULL,
  unit TEXT NOT NULL DEFAULT 'kg',
  quality INTEGER DEFAULT 3,
  stock_level TEXT DEFAULT 'in_stock',
  is_online INTEGER DEFAULT 0,
  source TEXT DEFAULT 'manual',
  updated_at TEXT DEFAULT (datetime('now')),
  note TEXT DEFAULT '',
  image_url TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS cards (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  bank TEXT DEFAULT '',
  image_url TEXT DEFAULT '',
  annual_fee REAL DEFAULT 0,
  rating REAL DEFAULT 0,
  apply_url TEXT DEFAULT '',
  customer_care TEXT DEFAULT '',
  fraud_number TEXT DEFAULT '',
  bank_website TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS card_benefits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  card_id INTEGER NOT NULL REFERENCES cards(id),
  category TEXT NOT NULL,
  merchant_place TEXT DEFAULT '',
  reward_rate REAL DEFAULT 0,
  reward_type TEXT DEFAULT 'cashback',
  cap TEXT DEFAULT '',
  description TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS corrections (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  price_id INTEGER,
  item_id INTEGER,
  store_id INTEGER,
  old_price REAL,
  new_price REAL NOT NULL,
  comment TEXT DEFAULT '',
  status TEXT DEFAULT 'pending',
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  store_id INTEGER,
  item_id INTEGER,
  text TEXT NOT NULL,
  tag TEXT DEFAULT 'info',
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_prices_item ON prices(item_id);
CREATE INDEX IF NOT EXISTS idx_prices_store ON prices(store_id);
CREATE INDEX IF NOT EXISTS idx_benefits_card ON card_benefits(card_id);
CREATE INDEX IF NOT EXISTS idx_benefits_cat ON card_benefits(category);
CREATE TABLE IF NOT EXISTS crawl_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  retailer TEXT NOT NULL,
  query TEXT NOT NULL DEFAULT '',
  status TEXT DEFAULT 'ok',
  items_found INTEGER DEFAULT 0,
  prices_upserted INTEGER DEFAULT 0,
  started_at TEXT DEFAULT (datetime('now')),
  finished_at TEXT DEFAULT '',
  error TEXT DEFAULT '',
  sample_url TEXT DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_crawl_runs_retailer ON crawl_runs(retailer);
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT DEFAULT '',
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT DEFAULT '',
  image TEXT DEFAULT '',
  role TEXT DEFAULT 'user',
  created_at TEXT DEFAULT (datetime('now'))
);

-- ---------- Wallet: a user's own cards (all rows are scoped by user_email) ----------
CREATE TABLE IF NOT EXISTS user_cards (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_email TEXT NOT NULL,
  card_id INTEGER,
  custom_name TEXT DEFAULT '',
  custom_bank TEXT DEFAULT '',
  custom_fee REAL DEFAULT 0,
  nickname TEXT DEFAULT '',
  last4 TEXT DEFAULT '',
  holder_type TEXT DEFAULT 'primary',
  primary_holder TEXT DEFAULT '',
  annual_fee_override REAL,
  fee_month INTEGER,
  opened_on TEXT DEFAULT '',
  credit_limit REAL,
  statement_day INTEGER,
  due_day INTEGER,
  balance REAL,
  balance_as_of TEXT DEFAULT '',
  apr REAL,
  status TEXT DEFAULT 'active',
  notes TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_user_cards_email ON user_cards(user_email);
CREATE TABLE IF NOT EXISTS user_card_benefits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_card_id INTEGER NOT NULL,
  category TEXT NOT NULL,
  merchant_place TEXT DEFAULT 'any',
  reward_rate REAL DEFAULT 0,
  reward_type TEXT DEFAULT 'cashback',
  cap TEXT DEFAULT '',
  description TEXT DEFAULT '',
  kind TEXT DEFAULT 'custom',
  choice_key TEXT DEFAULT '',
  valid_from TEXT DEFAULT '',
  valid_to TEXT DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_ucb_card ON user_card_benefits(user_card_id);
CREATE TABLE IF NOT EXISTS user_card_offers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_card_id INTEGER NOT NULL,
  title TEXT NOT NULL,
  kind TEXT DEFAULT 'credit',
  amount REAL DEFAULT 0,
  cadence TEXT DEFAULT 'once',
  expires_on TEXT DEFAULT '',
  used INTEGER DEFAULT 0,
  used_on TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  merchant TEXT DEFAULT '',
  activation_required INTEGER DEFAULT 0,
  activated INTEGER DEFAULT 0,
  activated_on TEXT DEFAULT '',
  source TEXT DEFAULT 'manual',
  share INTEGER DEFAULT 0,
  community_id INTEGER,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_uco_card ON user_card_offers(user_card_id);
CREATE TABLE IF NOT EXISTS community_offers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  card_id INTEGER NOT NULL,
  merchant_key TEXT NOT NULL DEFAULT '',
  merchant TEXT DEFAULT '',
  title TEXT NOT NULL DEFAULT '',
  kind TEXT DEFAULT 'offer',
  amount REAL DEFAULT 0,
  min_spend REAL DEFAULT 0,
  max_reward REAL DEFAULT 0,
  expires_on TEXT DEFAULT '',
  activation_required INTEGER DEFAULT 0,
  fingerprint TEXT NOT NULL,
  status TEXT DEFAULT 'unverified',
  admin_note TEXT DEFAULT '',
  first_seen TEXT DEFAULT (datetime('now')),
  last_seen TEXT DEFAULT (datetime('now')),
  UNIQUE(card_id, merchant_key, fingerprint)
);
CREATE INDEX IF NOT EXISTS idx_co_card ON community_offers(card_id, merchant_key);
CREATE INDEX IF NOT EXISTS idx_co_status ON community_offers(status);
CREATE TABLE IF NOT EXISTS community_offer_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  community_id INTEGER NOT NULL,
  reporter_hash TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now')),
  UNIQUE(community_id, reporter_hash)
);
CREATE INDEX IF NOT EXISTS idx_cor_reporter ON community_offer_reports(reporter_hash, created_at);
CREATE TABLE IF NOT EXISTS community_offer_actions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reporter_hash TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_coa_reporter ON community_offer_actions(reporter_hash, created_at);
CREATE TABLE IF NOT EXISTS card_transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_card_id INTEGER NOT NULL,
  user_email TEXT NOT NULL,
  posted_on TEXT NOT NULL,
  merchant TEXT DEFAULT '',
  amount REAL NOT NULL,
  category TEXT DEFAULT 'other',
  merchant_id TEXT DEFAULT '',
  note TEXT DEFAULT '',
  source TEXT DEFAULT 'manual',
  external_id TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now')),
  excluded INTEGER DEFAULT 0,
  reviewed INTEGER DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_txn_user_date ON card_transactions(user_email, posted_on);
CREATE INDEX IF NOT EXISTS idx_txn_card ON card_transactions(user_card_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_txn_dedupe ON card_transactions(user_card_id, external_id) WHERE external_id != '';
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_email TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT DEFAULT '',
  detail TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
);
${EXTRAS_SCHEMA.join(";\n")};
${AGENT_SCHEMA.join(";\n")};
${TXN_SCHEMA.join(";\n")};
${CYCLES_SCHEMA.join(";\n")};
${ACCOUNTS_SCHEMA.join(";\n")};
`;

// Schema + migrations are idempotent but cost ~15 round-trips to Turso. Run them
// once per server instance (a failed attempt is not cached, so it retries).
let _ready: Promise<boolean> | null = null;

export function initDb(): Promise<boolean> {
  if (!_ready) {
    _ready = (async () => {
      const db = getDb();
      const statements = SCHEMA_SQL.split(";")
        .map((s) => s.trim())
        .filter(Boolean);
      await db.batch(statements, "write");
      await migrate();
      return true;
    })().catch((e) => {
      _ready = null;
      throw e;
    });
  }
  return _ready;
}

// Additive migrations for databases created before a column/table existed.
// Safe to run on every boot: each step checks first.
export async function migrate() {
  const db = getDb();
  const info = await db.execute("PRAGMA table_info(prices)");
  const cols = new Set(
    info.rows.map((r) => String((r as unknown as Record<string, unknown>).name))
  );
  if (!cols.has("image_url")) {
    await db.execute("ALTER TABLE prices ADD COLUMN image_url TEXT DEFAULT ''");
  }
  for (const table of ["corrections", "comments"] as const) {
    const tinfo = await db.execute(`PRAGMA table_info(${table})`);
    const tcols = new Set(
      tinfo.rows.map((r) => String((r as unknown as Record<string, unknown>).name))
    );
    if (!tcols.has("author_name")) {
      await db.execute(`ALTER TABLE ${table} ADD COLUMN author_name TEXT DEFAULT ''`);
    }
    if (!tcols.has("author_image")) {
      await db.execute(`ALTER TABLE ${table} ADD COLUMN author_image TEXT DEFAULT ''`);
    }
  }
  // users.role: 'user' | 'admin' (older databases have no column)
  const uinfo = await db.execute("PRAGMA table_info(users)");
  const ucols = new Set(
    uinfo.rows.map((r) => String((r as unknown as Record<string, unknown>).name))
  );
  if (!ucols.has("role")) {
    await db.execute("ALTER TABLE users ADD COLUMN role TEXT DEFAULT 'user'");
  }
  // Issuer contact fields on cards (customer care, fraud line, bank website).
  const cinfo = await db.execute("PRAGMA table_info(cards)");
  const ccols = new Set(
    cinfo.rows.map((r) => String((r as unknown as Record<string, unknown>).name))
  );
  // Catalog sign-up bonus (welcome offer) columns.
  for (const [col, def] of [
    ["signup_text", "TEXT DEFAULT ''"], ["signup_amount", "REAL"], ["signup_type", "TEXT DEFAULT ''"],
    ["signup_spend", "REAL"], ["signup_days", "INTEGER"], ["signup_expires", "TEXT DEFAULT ''"],
    ["signup_conditions", "TEXT DEFAULT ''"], ["signup_source", "TEXT DEFAULT ''"], ["signup_checked", "TEXT DEFAULT ''"],
  ] as const) {
    if (!ccols.has(col)) await db.execute(`ALTER TABLE cards ADD COLUMN ${col} ${def}`);
  }
  // The holder's own tracked sign-up bonus on user_cards.
  const uc2 = await db.execute("PRAGMA table_info(user_cards)");
  const uc2cols = new Set(uc2.rows.map((r) => String((r as unknown as Record<string, unknown>).name)));
  for (const [col, def] of [
    ["bonus_text", "TEXT DEFAULT ''"], ["bonus_reward", "TEXT DEFAULT ''"], ["bonus_target_spend", "REAL"],
    ["bonus_deadline", "TEXT DEFAULT ''"], ["bonus_spent", "REAL"], ["bonus_done", "INTEGER DEFAULT 0"], ["bonus_skipped", "INTEGER DEFAULT 0"],
    ["bonus_deadline_assumed", "INTEGER DEFAULT 0"],
    ["apr", "REAL"],
  ] as const) {
    if (!uc2cols.has(col)) await db.execute(`ALTER TABLE user_cards ADD COLUMN ${col} ${def}`);
  }
  for (const col of ["customer_care", "fraud_number", "bank_website"] as const) {
    if (!ccols.has(col)) {
      await db.execute(`ALTER TABLE cards ADD COLUMN ${col} TEXT DEFAULT ''`);
    }
  }
  // Offer fields added for activation tracking + community sharing (user_card_offers).
  const oinfo = await db.execute("PRAGMA table_info(user_card_offers)");
  const ocols = new Set(
    oinfo.rows.map((r) => String((r as unknown as Record<string, unknown>).name))
  );
  const offerCols: [string, string][] = [
    ["merchant", "TEXT DEFAULT ''"],
    ["activation_required", "INTEGER DEFAULT 0"],
    ["activated", "INTEGER DEFAULT 0"],
    ["activated_on", "TEXT DEFAULT ''"],
    ["source", "TEXT DEFAULT 'manual'"],
    ["share", "INTEGER DEFAULT 1"],
    ["community_id", "INTEGER"],
  ];
  for (const [col, def] of offerCols) {
    if (!ocols.has(col)) await db.execute(`ALTER TABLE user_card_offers ADD COLUMN ${col} ${def}`);
  }
  // Extras + suggestions tables for databases that predate them (idempotent; also run at boot above).
  await db.batch(EXTRAS_SCHEMA, "write");
  await db.batch(AGENT_SCHEMA, "write");
  // suggestions.via_agent (docs/21): the token name when a suggestion came from an agent
  const scols = new Set((await db.execute("PRAGMA table_info(suggestions)")).rows.map((r) => String((r as unknown as Record<string, unknown>).name)));
  if (!scols.has("via_agent")) await db.execute("ALTER TABLE suggestions ADD COLUMN via_agent TEXT DEFAULT ''");
  // Transactions v2 (docs/23): columns on card_transactions, then labels / links / rules tables.
  const tinfo2 = await db.execute("PRAGMA table_info(card_transactions)");
  const tcols2 = new Set(tinfo2.rows.map((r) => String((r as unknown as Record<string, unknown>).name)));
  for (const col of ["excluded", "reviewed"] as const) {
    if (!tcols2.has(col)) await db.execute(`ALTER TABLE card_transactions ADD COLUMN ${col} INTEGER DEFAULT 0`);
  }
  await db.batch([...TXN_SCHEMA, "CREATE INDEX IF NOT EXISTS idx_txn_user_review ON card_transactions(user_email, reviewed, category)"], "write");
  await db.batch(CYCLES_SCHEMA, "write");
  await db.batch(ACCOUNTS_SCHEMA, "write");
  return true;
}

// ---------- Types ----------
export type Store = {
  id: number;
  name: string;
  city: string;
  address: string;
  lat: number;
  lng: number;
  phone: string;
  is_online: number;
  image_url: string;
};

export type Item = {
  id: number;
  name_en: string;
  name_bn: string;
  name_alt: string;
  category: string;
  image_url: string;
  base_unit: string;
};

export type PriceRow = {
  id: number;
  item_id: number;
  store_id: number;
  price: number;
  unit: string;
  quality: number;
  stock_level: string;
  is_online: number;
  source: string;
  updated_at: string;
  note: string;
  image_url?: string;
  store_name?: string;
  store_city?: string;
  store_lat?: number;
  store_lng?: number;
  item_name_en?: string;
};

export type Card = {
  id: number;
  name: string;
  bank: string;
  image_url: string;
  annual_fee: number;
  rating: number;
  apply_url: string;
  customer_care: string;
  fraud_number: string;
  bank_website: string;
};

export type CardBenefit = {
  id: number;
  card_id: number;
  category: string;
  merchant_place: string;
  reward_rate: number;
  reward_type: string;
  cap: string;
  description: string;
  card_name?: string;
  bank?: string;
};

export type CrawlRun = {
  id: number;
  retailer: string;
  query: string;
  status: string;
  items_found: number;
  prices_upserted: number;
  started_at: string;
  finished_at: string;
  error: string;
  sample_url: string;
};
