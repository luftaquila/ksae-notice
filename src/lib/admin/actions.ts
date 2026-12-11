// 관리자가 결제 없이 구독 기간을 바꾼 기록과, 그 기록으로 가르는 좌석의 출처.
import { and, desc, eq, inArray, isNotNull } from 'drizzle-orm';
import type { getDb } from '../db';
import { adminActions, payments, users } from '../db/schema';

type Db = ReturnType<typeof getDb>;

// 기간을 바꾸는 관리자 조작. delete 는 계정 삭제가 기간도 거두므로 같이 남긴다.
export const PERIOD_ACTIONS = ['grant_year', 'revoke_period', 'delete'] as const;
export type PeriodAction = (typeof PERIOD_ACTIONS)[number];

export type AdminActionRecord = {
  id: number;
  action: string;
  adminEmail: string | null;
  beforeExpiresAt: string | null;
  afterExpiresAt: string | null;
  createdAt: string;
};

export function recordAdminAction(
  db: Db,
  entry: { action: PeriodAction; userId: number; adminEmail: string | null; before: string | null; after: string | null },
): void {
  db.insert(adminActions).values({
    action: entry.action,
    userId: entry.userId,
    adminEmail: entry.adminEmail,
    beforeExpiresAt: entry.before,
    afterExpiresAt: entry.after,
  }).run();
}

export function listAdminActions(db: Db, userId: number): AdminActionRecord[] {
  return db
    .select({
      id: adminActions.id,
      action: adminActions.action,
      adminEmail: adminActions.adminEmail,
      beforeExpiresAt: adminActions.beforeExpiresAt,
      afterExpiresAt: adminActions.afterExpiresAt,
      createdAt: adminActions.createdAt,
    })
    .from(adminActions)
    .where(eq(adminActions.userId, userId))
    .orderBy(desc(adminActions.id))
    .all();
}

// 지금 만료일을 만든 것이 무엇인가.
//   paid  — 카드 결제 (만료일이 그 결제의 grantedTo)
//   free  — 0원 무료 주문
//   admin — 관리자의 "1년 부여"
//   other — 어느 기록과도 맞지 않음 (기록을 남기기 전의 부여 등)
export type SeatSource = 'paid' | 'free' | 'admin' | 'other';

export function seatSources(db: Db, userIds?: number[]): Map<number, SeatSource> {
  const holders = db
    .select({ id: users.id, expiresAt: users.subscriptionExpiresAt })
    .from(users)
    .where(userIds ? and(isNotNull(users.subscriptionExpiresAt), inArray(users.id, userIds)) : isNotNull(users.subscriptionExpiresAt))
    .all();
  const ids = holders.map((h) => h.id);
  const result = new Map<number, SeatSource>();
  if (ids.length === 0) return result;

  const paidRows = db
    .select({ userId: payments.userId, grantedTo: payments.grantedTo, amount: payments.amount })
    .from(payments)
    .where(and(eq(payments.status, 'paid'), userIds ? inArray(payments.userId, ids) : undefined))
    .all();
  const grants = db
    .select({ userId: adminActions.userId, after: adminActions.afterExpiresAt })
    .from(adminActions)
    .where(and(eq(adminActions.action, 'grant_year'), userIds ? inArray(adminActions.userId, ids) : undefined))
    .all();

  for (const holder of holders) {
    const payment = paidRows.find((p) => p.userId === holder.id && p.grantedTo === holder.expiresAt);
    if (payment) {
      result.set(holder.id, payment.amount > 0 ? 'paid' : 'free');
    } else if (grants.some((g) => g.userId === holder.id && g.after === holder.expiresAt)) {
      result.set(holder.id, 'admin');
    } else {
      result.set(holder.id, 'other');
    }
  }
  return result;
}
