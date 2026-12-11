import { describe, it, expect, beforeEach } from 'vitest';
import { sql } from 'drizzle-orm';
import { createTestDb, seedEmailLog, seedPayment, seedUser, type TestDb } from '../helpers';
import { refundEligibility, revenueByYear, searchPayments } from '@/lib/admin/payments';

let db: TestDb;

beforeEach(() => {
  db = createTestDb();
});

// datetime('now') 형식(UTC, 공백 구분)
const stamp = (d: Date) => d.toISOString().replace('T', ' ').slice(0, 19);

describe('refundEligibility', () => {
  const now = new Date('2026-12-11T03:00:00.000Z');
  const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000).toISOString();

  it('is eligible within 7 days when no alert mail was received', () => {
    const userId = seedUser(db);
    const result = refundEligibility(db, { userId, approvedAt: daysAgo(3) }, now);
    expect(result).toMatchObject({ daysSinceApproval: 3, mailsSince: 0, withinWindow: true, eligible: true });
  });

  it('is not eligible once an alert mail was sent after approval', () => {
    const userId = seedUser(db);
    const approvedAt = daysAgo(2);
    // 승인 전 메일은 세지 않는다
    seedEmailLog(db, userId, { sentAt: stamp(new Date(now.getTime() - 5 * 86_400_000)), batchId: 'b0', postId: 1 });
    // 한 통에 글 두 건 → 한 통
    seedEmailLog(db, userId, { sentAt: stamp(new Date(now.getTime() - 86_400_000)), batchId: 'b1', postId: 2 });
    seedEmailLog(db, userId, { sentAt: stamp(new Date(now.getTime() - 86_400_000)), batchId: 'b1', postId: 3 });
    // 갱신 안내와 실패한 메일은 "받은 알림" 이 아니다
    seedEmailLog(db, userId, { sentAt: stamp(now), type: 'renewal_reminder' });
    seedEmailLog(db, userId, { sentAt: stamp(now), status: 'failed', batchId: 'b2', postId: 4 });

    const result = refundEligibility(db, { userId, approvedAt }, now);
    expect(result).toMatchObject({ mailsSince: 1, withinWindow: true, eligible: false });
  });

  it('is not eligible after 7 days', () => {
    const userId = seedUser(db);
    const result = refundEligibility(db, { userId, approvedAt: daysAgo(8) }, now);
    expect(result).toMatchObject({ daysSinceApproval: 8, withinWindow: false, eligible: false });
  });

  it('is not eligible without an approval time', () => {
    const userId = seedUser(db);
    expect(refundEligibility(db, { userId, approvedAt: null }, now).eligible).toBe(false);
  });
});

describe('revenueByYear', () => {
  it('sums paid, refunded and net per target year and counts renewals', () => {
    const a = seedUser(db, { email: 'a@test.com', googleId: 'ga' });
    const b = seedUser(db, { email: 'b@test.com', googleId: 'gb' });
    const c = seedUser(db, { email: 'c@test.com', googleId: 'gc' });
    const approvedAt = '2026-01-02T00:00:00.000Z';
    seedPayment(db, { userId: a, targetYear: 2026, amount: 1000, status: 'paid', approvedAt });
    seedPayment(db, { userId: b, targetYear: 2026, amount: 1000, status: 'paid', approvedAt });
    // a 는 2027 로 갱신, b 는 2027 을 샀다가 환불, c 는 2027 에 새로
    seedPayment(db, { userId: a, targetYear: 2027, amount: 1500, status: 'paid', approvedAt });
    seedPayment(db, { userId: b, targetYear: 2027, amount: 1500, status: 'cancelled', approvedAt, cancelledAt: approvedAt });
    seedPayment(db, { userId: c, targetYear: 2027, amount: 1500, status: 'paid', approvedAt });
    // 무료 주문, 승인되지 않은 주문은 매출이 아니다
    seedPayment(db, { userId: c, targetYear: 2027, amount: 0, status: 'paid', method: 'free', approvedAt });
    seedPayment(db, { userId: c, targetYear: 2027, amount: 1500, status: 'failed' });
    seedPayment(db, { userId: c, targetYear: 2027, amount: 1500, status: 'expired' });

    const [y2027, y2026] = revenueByYear(db);
    expect(y2027).toEqual({
      targetYear: 2027, paidCount: 3, paidAmount: 4500, refundedCount: 1, refundedAmount: 1500, net: 3000, freeCount: 1, renewals: 1,
    });
    expect(y2026).toMatchObject({ targetYear: 2026, paidCount: 2, paidAmount: 2000, net: 2000, renewals: 0 });
  });
});

describe('searchPayments', () => {
  it('finds by email or order number, counts every status, and pages', () => {
    const userId = seedUser(db);
    for (let i = 0; i < 5; i++) seedPayment(db, { userId, userEmail: 'kim@test.com', orderId: `KN-${i}`, status: 'paid' });
    seedPayment(db, { userId, userEmail: 'kim@test.com', orderId: 'KN-9', status: 'expired' });
    seedPayment(db, { userId, userEmail: 'lee@test.com', orderId: 'KN-X', status: 'pending' });

    const kim = searchPayments(db, { q: 'kim', limit: 2 });
    expect(kim.total).toBe(6);
    expect(kim.counts).toMatchObject({ all: 6, paid: 5, expired: 1, pending: 0 });
    expect(kim.rows.map((r) => r.orderId)).toEqual(['KN-9', 'KN-4']);
    expect(searchPayments(db, { q: 'kim', limit: 2, offset: 2 }).rows.map((r) => r.orderId)).toEqual(['KN-3', 'KN-2']);

    expect(searchPayments(db, { q: 'KN-X' }).rows.map((r) => r.userEmail)).toEqual(['lee@test.com']);
    const expired = searchPayments(db, { status: 'expired' });
    expect(expired.total).toBe(1);
    expect(expired.counts.all).toBe(7);
  });

  it('treats % and _ in the query as plain characters', () => {
    const userId = seedUser(db);
    seedPayment(db, { userId, userEmail: 'a_b@test.com', orderId: 'O-1' });
    seedPayment(db, { userId, userEmail: 'axb@test.com', orderId: 'O-2' });
    expect(searchPayments(db, { q: 'a_b' }).rows.map((r) => r.orderId)).toEqual(['O-1']);
    expect(searchPayments(db, { q: '%' }).total).toBe(0);
  });
});

// seedEmailLog 의 sentAt 기본값이 datetime('now') 인지 — 위 테스트들이 형식을 맞춰 넣는다.
it('stores email log times in the datetime(now) format', () => {
  const userId = seedUser(db);
  seedEmailLog(db, userId);
  const row = db.get<{ sentAt: string }>(sql`select sent_at as sentAt from email_logs`);
  expect(row.sentAt).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
});

it('reads an approval time stored without a zone as UTC', () => {
  const userId = seedUser(db);
  const now = new Date('2026-12-11T03:00:00.000Z');
  const result = refundEligibility(db, { userId, approvedAt: '2026-12-04 03:00:00' }, now);
  expect(result).toMatchObject({ daysSinceApproval: 7, withinWindow: true });
});
