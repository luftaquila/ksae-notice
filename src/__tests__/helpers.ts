import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import * as schema from '@/lib/db/schema';

// ── In-memory DB ──────────────────────────────────────────────
export function createTestDb() {
  const sqlite = new Database(':memory:');
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');

  // Create tables
  sqlite.exec(`
    CREATE TABLE users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      google_id TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL UNIQUE,
      name TEXT,
      avatar TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at TEXT,
      subscription_expires_at TEXT,
      subscription_renewed_at TEXT,
      privacy_consent_at TEXT,
      privacy_consent_version TEXT,
      alerts_paused_at TEXT
    );
    CREATE TABLE subscriptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id),
      category TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE UNIQUE INDEX subscriptions_user_category_idx ON subscriptions(user_id, category);
    CREATE TABLE posts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      board_type TEXT NOT NULL,
      post_number INTEGER NOT NULL,
      title TEXT NOT NULL,
      category TEXT,
      date TEXT NOT NULL,
      is_pinned INTEGER NOT NULL DEFAULT 0,
      url TEXT NOT NULL,
      crawled_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE UNIQUE INDEX posts_board_number_idx ON posts(board_type, post_number);
    CREATE INDEX posts_date_idx ON posts(date);
    CREATE TABLE email_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id),
      post_id INTEGER,
      batch_id TEXT,
      type TEXT NOT NULL,
      status TEXT NOT NULL,
      error TEXT,
      sent_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX email_logs_status_sent_at_idx ON email_logs(status, sent_at);
    CREATE INDEX email_logs_user_id_idx ON email_logs(user_id);
    CREATE TABLE email_queue (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id),
      posts TEXT NOT NULL,
      queued_at TEXT NOT NULL DEFAULT (datetime('now')),
      attempts INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX email_queue_user_id_idx ON email_queue(user_id);
    CREATE TABLE crawl_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      board_type TEXT NOT NULL,
      started_at TEXT NOT NULL,
      finished_at TEXT,
      new_posts_count INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL,
      error TEXT
    );
    CREATE INDEX crawl_logs_status_started_at_idx ON crawl_logs(status, started_at);
    CREATE INDEX crawl_logs_board_started_at_idx ON crawl_logs(board_type, started_at);
    CREATE TABLE admin_actions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      action TEXT NOT NULL,
      user_id INTEGER NOT NULL REFERENCES users(id),
      admin_email TEXT,
      before_expires_at TEXT,
      after_expires_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX admin_actions_user_id_idx ON admin_actions(user_id);
    CREATE TABLE ops_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kind TEXT NOT NULL,
      code TEXT NOT NULL,
      count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX ops_events_kind_created_at_idx ON ops_events(kind, created_at);
    CREATE TABLE settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id TEXT NOT NULL UNIQUE,
      user_id INTEGER NOT NULL REFERENCES users(id),
      user_email TEXT NOT NULL,
      target_year INTEGER NOT NULL,
      amount INTEGER NOT NULL,
      goods_name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      method TEXT,
      tid TEXT,
      granted_from TEXT,
      granted_to TEXT,
      fail_reason TEXT,
      cancel_reason TEXT,
      approved_at TEXT,
      cancelled_at TEXT,
      raw_auth TEXT,
      raw_approve TEXT,
      raw_cancel TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX payments_user_created_idx ON payments(user_id, created_at);
    CREATE INDEX payments_status_created_idx ON payments(status, created_at);
  `);

  const db = drizzle(sqlite, { schema });
  return db;
}

export type TestDb = ReturnType<typeof createTestDb>;

// ── Mock session helper ───────────────────────────────────────
// What the mocked auth()/requireAdmin() hand back. Routes only read user.id,
// user.email, user.name and user.isAdmin, so tests may set any subset.
export type MockSession = {
  user: { id?: number; email?: string; name?: string | null; isAdmin?: boolean };
  expires?: string;
} | null;

export function mockSession(userId: number, email: string, isAdmin = false): MockSession {
  return {
    user: { id: userId, email, name: 'Test User', isAdmin },
    expires: new Date(Date.now() + 86400000).toISOString(),
  };
}

// ── Seed helpers ──────────────────────────────────────────────
// Defaults to a subscription period that has not lapsed, whenever the suite runs.
export const UNEXPIRED = `${new Date().getFullYear() + 1}-12-31T23:59:59.000Z`;
export const EXPIRED = `${new Date().getFullYear() - 1}-12-31T23:59:59.000Z`;

export function seedUser(db: TestDb, overrides: Partial<typeof schema.users.$inferInsert> = {}) {
  const result = db.insert(schema.users).values({
    googleId: `google-${Date.now()}-${Math.random()}`,
    email: `user-${Date.now()}@test.com`,
    name: 'Test User',
    subscriptionExpiresAt: UNEXPIRED,
    ...overrides,
  }).run();
  return Number(result.lastInsertRowid);
}

export function seedPost(db: TestDb, overrides: Partial<typeof schema.posts.$inferInsert> = {}) {
  const result = db.insert(schema.posts).values({
    boardType: 'notice',
    postNumber: Math.floor(Math.random() * 100000),
    title: 'Test Post',
    category: '공통',
    date: '2025-01-15',
    url: 'https://example.com/post',
    ...overrides,
  }).run();
  return Number(result.lastInsertRowid);
}

export function seedAlertPreference(db: TestDb, userId: number, category: string, overrides: Partial<typeof schema.alertPreferences.$inferInsert> = {}) {
  const result = db.insert(schema.alertPreferences).values({
    userId,
    category,
    isActive: 1,
    ...overrides,
  }).run();
  return Number(result.lastInsertRowid);
}

export function seedSetting(db: TestDb, key: string, value: string) {
  db.insert(schema.settings).values({ key, value }).run();
}

export function seedCrawlLog(db: TestDb, overrides: Partial<typeof schema.crawlLogs.$inferInsert> = {}) {
  const result = db.insert(schema.crawlLogs).values({
    boardType: 'notice',
    startedAt: new Date().toISOString(),
    finishedAt: new Date().toISOString(),
    newPostsCount: 0,
    status: 'completed',
    ...overrides,
  }).run();
  return Number(result.lastInsertRowid);
}

export function seedEmailLog(db: TestDb, userId: number, overrides: Partial<typeof schema.emailLogs.$inferInsert> = {}) {
  const result = db.insert(schema.emailLogs).values({
    userId,
    type: 'notification',
    status: 'sent',
    ...overrides,
  }).run();
  return Number(result.lastInsertRowid);
}

export function seedPayment(db: TestDb, overrides: Partial<typeof schema.payments.$inferInsert> = {}) {
  const result = db.insert(schema.payments).values({
    orderId: `order-${Date.now()}-${Math.random()}`,
    userId: 1,
    userEmail: 'user@test.com',
    targetYear: new Date().getFullYear(),
    amount: 1000,
    goodsName: 'KSAE 공지봇 구독',
    ...overrides,
  }).run();
  return Number(result.lastInsertRowid);
}
