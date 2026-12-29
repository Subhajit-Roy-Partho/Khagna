// Investment tables (all rows scoped by user_email). AUTOINCREMENT keeps ids from being reused.
export const INVEST_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS investments (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_email TEXT NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL,
    account TEXT DEFAULT '', symbol TEXT DEFAULT '', value REAL, value_as_of TEXT DEFAULT '', created_at TEXT DEFAULT (datetime('now')))`,
  `CREATE TABLE IF NOT EXISTS investment_flows (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_email TEXT NOT NULL, investment_id INTEGER NOT NULL, date TEXT NOT NULL,
    type TEXT NOT NULL, amount REAL NOT NULL, note TEXT DEFAULT '', plan_id INTEGER, plan_date TEXT DEFAULT '', created_at TEXT DEFAULT (datetime('now')))`,
  `CREATE TABLE IF NOT EXISTS investment_plans (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_email TEXT NOT NULL, investment_id INTEGER NOT NULL, amount REAL NOT NULL,
    frequency TEXT NOT NULL, start_date TEXT NOT NULL, end_date TEXT DEFAULT '', active INTEGER DEFAULT 1, created_at TEXT DEFAULT (datetime('now')))`,
  "CREATE INDEX IF NOT EXISTS idx_inv_user ON investments(user_email)",
  "CREATE INDEX IF NOT EXISTS idx_invflow_user ON investment_flows(user_email, date)",
  "CREATE INDEX IF NOT EXISTS idx_invplan_user ON investment_plans(user_email)",
  "CREATE UNIQUE INDEX IF NOT EXISTS idx_invflow_plan ON investment_flows(plan_id, plan_date) WHERE plan_id IS NOT NULL",
];
