// 관리자 결제 탭이 읽는 값: 검색·페이지, 연도별 매출, 환불 가능 여부.
import { and, count, desc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import type { getDb } from '../db';
import { payments } from '../db/schema';
import { BACKLOG_TYPE, LIVE_TYPE } from '../email/log-types';
import { likePattern } from './emails';

type Db = ReturnType<typeof getDb>;
type PaymentRow = typeof payments.$inferSelect;

export const PAYMENT_STATUSES = ['pending', 'paid', 'failed', 'cancelled', 'expired'] as const;

export type PaymentSearch = {
  // 이메일 일부 또는 주문번호 일부
  q?: string;
  status?: string;
  offset?: number;
  limit?: number;
};

export function searchPayments(db: Db, search: PaymentSearch): {
  rows: PaymentRow[];
  // 상태 필터를 뺀 검색 결과의 상태별 건수. 칩 숫자를 더하면 all 과 같다.
  counts: Record<string, number> & { all: number };
  total: number;
} {
  const q = search.q?.trim();
  // drizzle 의 like() 는 ESCAPE 를 붙이지 않는다. %·_ 를 글자로 찾으려고 직접 적는다.
  const matchEscaped: SQL | undefined = q
    ? sql`(${payments.userEmail} like ${likePattern(q)} escape '\\' or ${payments.orderId} like ${likePattern(q)} escape '\\')`
    : undefined;

  const byStatus = db
    .select({ status: payments.status, n: count() })
    .from(payments)
    .where(matchEscaped)
    .groupBy(payments.status)
    .all();
  const counts = { all: 0 } as Record<string, number> & { all: number };
  for (const s of PAYMENT_STATUSES) counts[s] = 0;
  for (const row of byStatus) {
    counts[row.status] = row.n;
    counts.all += row.n;
  }

  const status = search.status && (PAYMENT_STATUSES as readonly string[]).includes(search.status) ? search.status : undefined;
  const where = and(matchEscaped, status ? eq(payments.status, status) : undefined);
  const limit = Math.min(Math.max(search.limit ?? 100, 1), 200);
  const offset = Math.max(search.offset ?? 0, 0);
  const rows = db.select().from(payments).where(where).orderBy(desc(payments.id)).limit(limit).offset(offset).all();
  const total = status ? counts[status] ?? 0 : counts.all;
  return { rows, counts, total };
}

export type YearRevenue = {
  targetYear: number;
  // 승인된 카드 결제 (뒤에 취소된 것 포함)
  paidCount: number;
  paidAmount: number;
  // 그중 취소(환불)된 것
  refundedCount: number;
  refundedAmount: number;
  net: number;
  // 0원 무료 주문 (승인된 것, 취소 제외)
  freeCount: number;
  // 전년도 구독을 결제(완료 상태)한 사람이 이 해를 다시 결제한 건수 (취소 제외)
  renewals: number;
};

// 구독 연도(targetYear)별. 결제일이 아니라 "어느 해의 구독을 판 돈인가" 로 묶는다.
export function revenueByYear(db: Db): YearRevenue[] {
  const approved = db
    .select({ userId: payments.userId, targetYear: payments.targetYear, amount: payments.amount, status: payments.status })
    .from(payments)
    .where(and(inArray(payments.status, ['paid', 'cancelled']), sql`${payments.approvedAt} is not null`))
    .all();

  // 그해 구독이 결제(완료)로 남아 있는 사람.
  const holders = new Map<number, Set<number>>();
  for (const p of approved) {
    if (p.status !== 'paid') continue;
    if (!holders.has(p.targetYear)) holders.set(p.targetYear, new Set());
    holders.get(p.targetYear)!.add(p.userId);
  }

  const years = new Map<number, YearRevenue>();
  for (const p of approved) {
    let y = years.get(p.targetYear);
    if (!y) {
      y = { targetYear: p.targetYear, paidCount: 0, paidAmount: 0, refundedCount: 0, refundedAmount: 0, net: 0, freeCount: 0, renewals: 0 };
      years.set(p.targetYear, y);
    }
    if (p.amount === 0) {
      if (p.status === 'paid') y.freeCount++;
      continue;
    }
    y.paidCount++;
    y.paidAmount += p.amount;
    if (p.status === 'cancelled') {
      y.refundedCount++;
      y.refundedAmount += p.amount;
    } else if (holders.get(p.targetYear - 1)?.has(p.userId)) {
      y.renewals++;
    }
  }
  for (const y of years.values()) y.net = y.paidAmount - y.refundedAmount;
  return [...years.values()].sort((a, b) => b.targetYear - a.targetYear);
}

// 환불 규정 (/policy): 결제 후 7일 이내이고, 그 사이 알림 메일을 한 통도 받지 않은 경우에만 전액 환불.
export const REFUND_WINDOW_DAYS = 7;

export type RefundEligibility = {
  approvedAt: string | null;
  // 승인 후 지난 날 수 (내림). 승인 기록이 없으면 null.
  daysSinceApproval: number | null;
  // 승인 뒤로 받은 알림 메일 수 (새 글 알림·다음 날 보낸 알림. 갱신 안내는 세지 않는다)
  mailsSince: number;
  withinWindow: boolean;
  eligible: boolean;
};

export function refundEligibility(db: Db, order: Pick<PaymentRow, 'userId' | 'approvedAt'>, now: Date = new Date()): RefundEligibility {
  if (!order.approvedAt) {
    return { approvedAt: null, daysSinceApproval: null, mailsSince: 0, withinWindow: false, eligible: false };
  }
  // approvedAt 은 toISOString() 형식으로 저장된다. 존 표시가 없는 값이 들어와도 UTC 로 읽는다.
  const approved = new Date(/Z$|[+-]\d\d:?\d\d$/.test(order.approvedAt) ? order.approvedAt : `${order.approvedAt.replace(' ', 'T')}Z`);
  const elapsed = now.getTime() - approved.getTime();
  const withinWindow = elapsed <= REFUND_WINDOW_DAYS * 86_400_000;
  // sent_at 은 datetime('now') 형식(UTC, 공백 구분)이다. 같은 형식으로 맞춰 비교한다.
  const since = approved.toISOString().replace('T', ' ').slice(0, 19);
  const mails = db.get<{ n: number }>(sql`
    select count(distinct coalesce(batch_id, 'id:' || id)) as n from email_logs
    where user_id = ${order.userId} and status = 'sent' and type in (${LIVE_TYPE}, ${BACKLOG_TYPE}) and sent_at >= ${since}`).n;
  return {
    approvedAt: order.approvedAt,
    daysSinceApproval: Math.max(0, Math.floor(elapsed / 86_400_000)),
    mailsSince: mails,
    withinWindow,
    eligible: withinWindow && mails === 0,
  };
}
