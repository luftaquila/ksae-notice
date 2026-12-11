import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createTestDb, seedEmailLog, seedPayment, seedUser, UNEXPIRED, type MockSession, type TestDb } from '../helpers';
import { adminActions, emailQueue } from '@/lib/db/schema';

let db: TestDb;
let mockAdminSession: MockSession = null;

vi.mock('@/lib/db', () => ({
  getDb: () => db,
}));

vi.mock('@/lib/auth', () => ({
  requireAdmin: () => mockAdminSession,
}));

const { GET: userDetail } = await import('@/app/api/admin/users/[id]/route');
const { GET: refundCheck } = await import('@/app/api/admin/payments/refund-check/route');
const { GET: sendLog } = await import('@/app/api/admin/emails/route');
const { GET: deliveries } = await import('@/app/api/admin/deliveries/route');

const detail = (id: string) => userDetail(new NextRequest(`http://localhost/api/admin/users/${id}`), { params: Promise.resolve({ id }) });

beforeEach(() => {
  db = createTestDb();
  mockAdminSession = { user: { id: 1, email: 'admin@test.com', isAdmin: true } };
});

describe('admin detail routes', () => {
  it('refuse a non-admin', async () => {
    mockAdminSession = null;
    expect((await detail('1')).status).toBe(403);
    expect((await refundCheck(new NextRequest('http://localhost/api/admin/payments/refund-check?orderId=x'))).status).toBe(403);
    expect((await sendLog(new NextRequest('http://localhost/api/admin/emails'))).status).toBe(403);
    expect((await deliveries()).status).toBe(403);
  });

  it('returns a user\'s payments, mail summary, queue state and admin actions', async () => {
    const userId = seedUser(db, { googleId: 'g', email: 'a@test.com', subscriptionExpiresAt: UNEXPIRED });
    seedPayment(db, { userId, orderId: 'O-1', status: 'paid', grantedTo: UNEXPIRED, approvedAt: '2026-12-01T00:00:00.000Z' });
    seedEmailLog(db, userId, { batchId: 'b1', postId: 1, sentAt: '2026-12-02 00:00:00' });
    db.insert(emailQueue).values({ userId, posts: JSON.stringify([{ id: 2 }]), attempts: 1 }).run();
    db.insert(adminActions).values({ action: 'revoke_period', userId, adminEmail: 'admin@test.com', beforeExpiresAt: UNEXPIRED }).run();

    const res = await detail(String(userId));
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.seatSource).toBe('paid');
    expect(data.payments.map((p: { orderId: string }) => p.orderId)).toEqual(['O-1']);
    expect(data.emails).toMatchObject({ sent: 1, failed: 0, lastSentAt: '2026-12-02 00:00:00', failing: false });
    expect(data.emails.queue).toMatchObject({ posts: 1, attempts: 1 });
    expect(data.actions).toEqual([expect.objectContaining({ action: 'revoke_period', adminEmail: 'admin@test.com' })]);
  });

  it('answers 400 for a bad id and 404 for an unknown user', async () => {
    expect((await detail('abc')).status).toBe(400);
    expect((await detail('999')).status).toBe(404);
  });

  it('checks refund eligibility for an order', async () => {
    const userId = seedUser(db);
    seedPayment(db, { userId, orderId: 'O-2', status: 'paid', approvedAt: new Date().toISOString() });
    const res = await refundCheck(new NextRequest('http://localhost/api/admin/payments/refund-check?orderId=O-2'));
    expect(await res.json()).toMatchObject({ daysSinceApproval: 0, mailsSince: 0, eligible: true });
    expect((await refundCheck(new NextRequest('http://localhost/api/admin/payments/refund-check?orderId=nope'))).status).toBe(404);
  });
});
