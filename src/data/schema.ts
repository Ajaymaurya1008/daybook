/**
 * Schema migrations. Each entry upgrades the database by one version, tracked with
 * `PRAGMA user_version`. Never edit a shipped migration; append a new one instead.
 */
export const migrations: string[] = [
  // 1. Initial schema.
  `
  CREATE TABLE accounts (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('bank','credit_card','wallet','cash')),
    institution TEXT NOT NULL DEFAULT '',
    last4 TEXT NOT NULL DEFAULT '',
    opening_balance INTEGER NOT NULL DEFAULT 0,
    hue TEXT NOT NULL DEFAULT 'iris',
    is_sample INTEGER NOT NULL DEFAULT 0,
    archived INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE categories (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    icon TEXT NOT NULL,
    hue TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('expense','income')),
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_system INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE transactions (
    id TEXT PRIMARY KEY,
    type TEXT NOT NULL CHECK (type IN ('expense','income','transfer')),
    amount INTEGER NOT NULL CHECK (amount >= 0),
    currency TEXT NOT NULL DEFAULT 'INR',
    category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
    account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    to_account_id TEXT REFERENCES accounts(id) ON DELETE SET NULL,
    occurred_at INTEGER NOT NULL,
    merchant TEXT NOT NULL DEFAULT '',
    merchant_key TEXT NOT NULL DEFAULT '',
    note TEXT NOT NULL DEFAULT '',
    tags TEXT NOT NULL DEFAULT '[]',
    payment_method TEXT NOT NULL DEFAULT 'upi',
    source TEXT NOT NULL DEFAULT 'manual',
    status TEXT NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed','pending')),
    reimbursable INTEGER NOT NULL DEFAULT 0,
    receipt_path TEXT,
    external_ref TEXT,
    is_sample INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX idx_txn_time ON transactions (occurred_at DESC);
  CREATE INDEX idx_txn_category_time ON transactions (category_id, occurred_at);
  CREATE INDEX idx_txn_account_time ON transactions (account_id, occurred_at);
  CREATE INDEX idx_txn_merchant ON transactions (merchant_key);
  CREATE INDEX idx_txn_external_ref ON transactions (external_ref) WHERE external_ref IS NOT NULL;
  CREATE INDEX idx_txn_pending ON transactions (status) WHERE status = 'pending';
  CREATE INDEX idx_txn_amount ON transactions (amount);

  CREATE TABLE transaction_splits (
    id TEXT PRIMARY KEY,
    transaction_id TEXT NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
    category_id TEXT NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
    amount INTEGER NOT NULL CHECK (amount >= 0),
    note TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX idx_split_transaction ON transaction_splits (transaction_id);

  -- One row per spending line: a split transaction contributes one line per split, an
  -- unsplit transaction one line for its full amount. Category analytics read from here.
  CREATE VIEW transaction_lines AS
    SELECT t.id AS transaction_id, t.type, t.status, t.occurred_at, t.account_id, t.merchant, t.merchant_key,
           COALESCE(s.category_id, t.category_id) AS category_id,
           COALESCE(s.amount, t.amount) AS amount
    FROM transactions t
    LEFT JOIN transaction_splits s ON s.transaction_id = t.id;

  CREATE VIRTUAL TABLE transactions_fts USING fts5(
    merchant, note, tags,
    content = 'transactions', content_rowid = 'rowid',
    tokenize = 'unicode61 remove_diacritics 2', prefix = '2 3'
  );
  CREATE TRIGGER transactions_fts_insert AFTER INSERT ON transactions BEGIN
    INSERT INTO transactions_fts (rowid, merchant, note, tags) VALUES (new.rowid, new.merchant, new.note, new.tags);
  END;
  CREATE TRIGGER transactions_fts_delete AFTER DELETE ON transactions BEGIN
    INSERT INTO transactions_fts (transactions_fts, rowid, merchant, note, tags) VALUES ('delete', old.rowid, old.merchant, old.note, old.tags);
  END;
  CREATE TRIGGER transactions_fts_update AFTER UPDATE OF merchant, note, tags ON transactions BEGIN
    INSERT INTO transactions_fts (transactions_fts, rowid, merchant, note, tags) VALUES ('delete', old.rowid, old.merchant, old.note, old.tags);
    INSERT INTO transactions_fts (rowid, merchant, note, tags) VALUES (new.rowid, new.merchant, new.note, new.tags);
  END;

  CREATE TABLE budgets (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    category_id TEXT REFERENCES categories(id) ON DELETE CASCADE,
    amount INTEGER NOT NULL CHECK (amount > 0),
    period TEXT NOT NULL CHECK (period IN ('monthly','weekly','custom')),
    start_date INTEGER,
    end_date INTEGER,
    alert_at REAL NOT NULL DEFAULT 0.8,
    is_sample INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE goals (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    icon TEXT NOT NULL,
    hue TEXT NOT NULL,
    target_amount INTEGER NOT NULL CHECK (target_amount > 0),
    target_date INTEGER,
    is_sample INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE goal_contributions (
    id TEXT PRIMARY KEY,
    goal_id TEXT NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
    amount INTEGER NOT NULL,
    occurred_at INTEGER NOT NULL,
    note TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX idx_contribution_goal ON goal_contributions (goal_id, occurred_at);

  CREATE TABLE recurring_payments (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    merchant TEXT NOT NULL DEFAULT '',
    merchant_key TEXT NOT NULL DEFAULT '',
    amount INTEGER NOT NULL,
    category_id TEXT REFERENCES categories(id) ON DELETE SET NULL,
    account_id TEXT REFERENCES accounts(id) ON DELETE SET NULL,
    cadence TEXT NOT NULL CHECK (cadence IN ('weekly','monthly','quarterly','yearly')),
    next_due INTEGER NOT NULL,
    is_subscription INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','suggested','dismissed')),
    remind_days_before INTEGER NOT NULL DEFAULT 2,
    is_sample INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX idx_recurring_due ON recurring_payments (status, next_due);
  CREATE UNIQUE INDEX idx_recurring_merchant ON recurring_payments (merchant_key, cadence) WHERE merchant_key <> '';

  -- Categories the user taught Daybook by correcting a suggestion.
  CREATE TABLE category_rules (
    merchant_key TEXT PRIMARY KEY,
    category_id TEXT NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
    hits INTEGER NOT NULL DEFAULT 1,
    updated_at INTEGER NOT NULL
  );
  `,
  // 2. Foreign keys are enforced from this version: remove rows orphaned before that, and add
  //    Account Aggregator links. Consent tokens live in the secure store, never in this table.
  `
  DELETE FROM transaction_splits WHERE transaction_id NOT IN (SELECT id FROM transactions);
  DELETE FROM transaction_splits WHERE category_id NOT IN (SELECT id FROM categories);
  DELETE FROM goal_contributions WHERE goal_id NOT IN (SELECT id FROM goals);
  DELETE FROM category_rules WHERE category_id NOT IN (SELECT id FROM categories);
  DELETE FROM budgets WHERE category_id IS NOT NULL AND category_id NOT IN (SELECT id FROM categories);
  UPDATE transactions SET category_id = NULL WHERE category_id IS NOT NULL AND category_id NOT IN (SELECT id FROM categories);
  UPDATE transactions SET to_account_id = NULL WHERE to_account_id IS NOT NULL AND to_account_id NOT IN (SELECT id FROM accounts);
  UPDATE recurring_payments SET category_id = NULL WHERE category_id IS NOT NULL AND category_id NOT IN (SELECT id FROM categories);
  UPDATE recurring_payments SET account_id = NULL WHERE account_id IS NOT NULL AND account_id NOT IN (SELECT id FROM accounts);

  CREATE TABLE bank_links (
    id TEXT PRIMARY KEY,
    provider_id TEXT NOT NULL,
    account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    fip_name TEXT NOT NULL,
    masked_number TEXT NOT NULL,
    account_type TEXT NOT NULL,
    consent_id TEXT NOT NULL,
    consent_expires_at INTEGER NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('active','revoked','expired')),
    balance INTEGER,
    balance_at INTEGER,
    last_sync_at INTEGER,
    linked_at INTEGER NOT NULL,
    is_demo INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX idx_bank_link_account ON bank_links (account_id);
  `,
  // 3. Bill images were stored by absolute path, but iOS moves the app's container on every update.
  //    Keep only the part from "receipts/" on; it is resolved against the documents folder.
  `
  UPDATE transactions SET receipt_path = substr(receipt_path, instr(receipt_path, '/receipts/') + 1)
  WHERE receipt_path LIKE '/%' AND instr(receipt_path, '/receipts/') > 0;
  `,
]
