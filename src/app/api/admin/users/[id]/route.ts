import { NextRequest, NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { requireAdmin } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { users } from '@/lib/db/schema';
import { listOrders } from '@/lib/payment/orders';
import { listAdminActions, seatSources } from '@/lib/admin/actions';
import { userEmailSummary } from '@/lib/admin/emails';

// 유저 한 사람의 상세: 결제, 메일(마지막 발송·실패·큐), 관리자 기간 조작 기록.
export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  if (!(await requireAdmin())) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }
  const { id } = await params;
  if (!/^\d+$/.test(id)) {
    return NextResponse.json({ error: 'Invalid id' }, { status: 400 });
  }
  const userId = Number(id);
  const db = getDb();
  const account = db
    .select({
      id: users.id,
      email: users.email,
      expiresAt: users.subscriptionExpiresAt,
      renewedAt: users.subscriptionRenewedAt,
      pausedAt: users.alertsPausedAt,
      deletedAt: users.deletedAt,
    })
    .from(users)
    .where(eq(users.id, userId))
    .get();
  if (!account) {
    return NextResponse.json({ error: 'User not found' }, { status: 404 });
  }

  return NextResponse.json({
    user: account,
    seatSource: seatSources(db, [userId]).get(userId) ?? null,
    payments: listOrders(userId, 50).map((p) => ({
      orderId: p.orderId,
      targetYear: p.targetYear,
      amount: p.amount,
      status: p.status,
      method: p.method,
      createdAt: p.createdAt,
      approvedAt: p.approvedAt,
      cancelledAt: p.cancelledAt,
    })),
    emails: userEmailSummary(db, userId),
    actions: listAdminActions(db, userId),
  });
}
