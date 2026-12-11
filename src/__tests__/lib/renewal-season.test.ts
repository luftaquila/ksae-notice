import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createTestDb, seedEmailLog, seedPayment, seedUser, type TestDb } from '../helpers';
import { adminActions, emailLogs, opsEvents } from '@/lib/db/schema';

let db: TestDb;
let remaining = 300;
let creditsDown = false;

vi.mock('@/lib/db', () => ({
  getDb: () => db,
}));

vi.mock('@/lib/email/brevo', () => ({
  getRemainingCredits: vi.fn(async () => {
    if (creditsDown) throw new Error('Brevo account API error 503');
    return remaining;
  }),
  sendEmail: vi.fn(async () => ({ messageId: 'm' })),
}));

const { checkAndSendRenewalReminders } = await import('@/lib/subscription/renewal');
const { renewalSeason, renewalStatuses } = await import('@/lib/admin/renewal');

const END_2026 = '2026-12-31T23:59:59.000Z';
const END_2027 = '2027-12-31T23:59:59.000Z';

beforeEach(() => {
  db = createTestDb();
  remaining = 300;
  creditsDown = false;
});

afterEach(() => {
  vi.useRealTimers();
});

describe('renewalSeason', () => {
  const now = new Date('2026-12-11T10:00:00+09:00');

  it('splits next-year seats into renewals and newcomers and counts who has not renewed', () => {
    seedUser(db, { googleId: 'p1', email: 'p1@test.com', subscriptionExpiresAt: END_2026 });
    seedUser(db, { googleId: 'p2', email: 'p2@test.com', subscriptionExpiresAt: END_2026 });
    seedUser(db, { googleId: 'gone', email: 'gone@test.com', subscriptionExpiresAt: END_2026, deletedAt: '2026-12-01' });
    // 결제로 갱신: 내년 주문의 grantedFrom 이 올해 만료일
    const paid = seedUser(db, { googleId: 'r1', email: 'r1@test.com', subscriptionExpiresAt: END_2027 });
    seedPayment(db, { userId: paid, targetYear: 2027, status: 'paid', grantedFrom: END_2026, grantedTo: END_2027 });
    // 관리자 부여로 갱신
    const granted = seedUser(db, { googleId: 'r2', email: 'r2@test.com', subscriptionExpiresAt: END_2027 });
    db.insert(adminActions).values({ action: 'grant_year', userId: granted, beforeExpiresAt: END_2026, afterExpiresAt: END_2027 }).run();
    // 올해 구독이 없던 사람이 내년 것을 샀다
    const newcomer = seedUser(db, { googleId: 'n1', email: 'n1@test.com', subscriptionExpiresAt: END_2027 });
    seedPayment(db, { userId: newcomer, targetYear: 2027, status: 'paid', grantedFrom: null, grantedTo: END_2027 });

    expect(renewalSeason(db, now)).toMatchObject({ year: 2026, pending: 2, renewed: 2, newForNextYear: 1 });
    // 유저 탭의 갱신 필터가 같은 판정을 쓴다
    const statuses = renewalStatuses(db, now);
    expect([statuses.get(paid), statuses.get(granted), statuses.get(newcomer)]).toEqual(['renewed', 'renewed', 'new']);
    expect(statuses.size).toBe(5);
  });

  it('reports reminder results per window and the days skipped', () => {
    const a = seedUser(db, { googleId: 'a', email: 'a@test.com', subscriptionExpiresAt: END_2026 });
    const b = seedUser(db, { googleId: 'b', email: 'b@test.com', subscriptionExpiresAt: END_2026 });
    seedEmailLog(db, a, { type: 'renewal_reminder', sentAt: '2026-12-02 00:00:05' });
    seedEmailLog(db, b, { type: 'renewal_reminder', status: 'failed', sentAt: '2026-12-07 00:00:05' });
    seedEmailLog(db, b, { type: 'renewal_reminder', sentAt: '2026-12-08 00:00:05' }); // 창 밖
    db.insert(opsEvents).values({ kind: 'renewal_skipped', code: 'brevo_short', count: 4, createdAt: '2026-12-03 00:00:01' }).run();
    db.insert(opsEvents).values({ kind: 'renewal_skipped', code: 'brevo_short', count: 4, createdAt: '2025-12-03 00:00:01' }).run();

    const season = renewalSeason(db, now);
    expect(season.windows).toEqual([
      { label: '1차', from: '2026-12-01', to: '2026-12-07', sent: 1, failed: 1 },
      { label: '2차', from: '2026-12-14', to: '2026-12-20', sent: 0, failed: 0 },
    ]);
    expect(season.skippedDays).toEqual([{ at: '2026-12-03 00:00:01', code: 'brevo_short', recipients: 4 }]);
  });
});

describe('checkAndSendRenewalReminders', () => {
  // userId % 7 로 나뉜 그날 몫. 12월 1일 + (id % 7).
  function dueToday() {
    vi.useFakeTimers({ toFake: ['Date'] });
    const id = seedUser(db, { googleId: 'u', email: 'u@test.com', subscriptionExpiresAt: END_2026 });
    vi.setSystemTime(new Date(`2026-12-0${1 + (id % 7)}T09:00:00+09:00`));
    return id;
  }

  it('records a day it skips for lack of Brevo credits', async () => {
    dueToday();
    remaining = 0;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await checkAndSendRenewalReminders();
    warn.mockRestore();

    expect(db.select().from(opsEvents).all()).toEqual([
      expect.objectContaining({ kind: 'renewal_skipped', code: 'brevo_short', count: 1 }),
    ]);
    expect(db.select().from(emailLogs).all()).toEqual([]);
  });

  it('records a day it skips because the credits could not be read', async () => {
    dueToday();
    creditsDown = true;
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    await checkAndSendRenewalReminders();
    error.mockRestore();

    expect(db.select().from(opsEvents).all().map((e) => e.code)).toEqual(['brevo_unavailable']);
  });

  it('sends and logs the reminder without writing the address to the log', async () => {
    const id = dueToday();
    const lines: string[] = [];
    const log = vi.spyOn(console, 'log').mockImplementation((...args) => { lines.push(args.join(' ')); });
    await checkAndSendRenewalReminders();
    log.mockRestore();

    expect(db.select().from(emailLogs).all()).toEqual([expect.objectContaining({ userId: id, type: 'renewal_reminder', status: 'sent' })]);
    expect(lines.join('\n')).not.toContain('@');
    expect(db.select().from(opsEvents).all()).toEqual([]);
  });
});
