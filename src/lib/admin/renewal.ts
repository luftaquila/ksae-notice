// 갱신 시즌 패널. 올해 12-31 로 끝나는 좌석 중 내년으로 갱신한 사람과 안 한 사람,
// 12월 갱신 안내의 창별 발송 결과, Brevo 잔량 때문에 안내를 건너뛴 날.
import { and, eq, gte, inArray, isNull, lt, sql } from 'drizzle-orm';
import type { getDb } from '../db';
import { adminActions, emailLogs, opsEvents, payments, users } from '../db/schema';
import { RENEWAL_TYPE } from '../email/log-types';
import { RENEWAL_SKIPPED } from '../subscription/renewal';

type Db = ReturnType<typeof getDb>;

// 한국 달력의 연도. 서버 TZ 와 무관하게 KST 로 본다.
export function kstYear(now: Date): number {
  return new Date(now.getTime() + 9 * 3_600_000).getUTCFullYear();
}

// 안내 창 (lib/subscription/renewal 의 checkAndSendRenewalReminders 와 같은 날짜).
export const REMINDER_WINDOWS = [
  { label: '1차', firstDay: 1, lastDay: 7 },
  { label: '2차', firstDay: 14, lastDay: 20 },
] as const;

export type RenewalSeason = {
  year: number;
  // 올해 끝나는 좌석을 아직 들고 있는 사람 (내년 것을 사지 않은 사람)
  pending: number;
  // 내년 좌석을 가진 사람 중 올해 좌석에서 넘어온 사람 / 새로 온 사람
  renewed: number;
  newForNextYear: number;
  windows: { label: string; from: string; to: string; sent: number; failed: number }[];
  skippedDays: { at: string; code: string; recipients: number }[];
};

export function renewalSeason(db: Db, now: Date = new Date()): RenewalSeason {
  const year = kstYear(now);
  const thisYear = `${year}-`;
  const nextYearStart = `${year + 1}-01-01`;
  const yearAfterStart = `${year + 2}-01-01`;

  const pending = db
    .select({ n: sql<number>`count(*)` })
    .from(users)
    .where(and(
      isNull(users.deletedAt),
      gte(users.subscriptionExpiresAt, now.toISOString()),
      lt(users.subscriptionExpiresAt, nextYearStart),
    ))
    .get()!.n;

  const nextYearHolders = db
    .select({ id: users.id })
    .from(users)
    .where(and(
      isNull(users.deletedAt),
      gte(users.subscriptionExpiresAt, nextYearStart),
      lt(users.subscriptionExpiresAt, yearAfterStart),
    ))
    .all()
    .map((u) => u.id);

  // 올해 좌석이 있던 사람: 올해 구독 결제(완료)가 있거나, 관리자 부여·결제 전 만료일이 올해였던 사람.
  let renewed = 0;
  if (nextYearHolders.length > 0) {
    const paidThisYear = new Set(
      db.select({ userId: payments.userId })
        .from(payments)
        .where(and(eq(payments.status, 'paid'), eq(payments.targetYear, year), inArray(payments.userId, nextYearHolders)))
        .all()
        .map((r) => r.userId),
    );
    const extendedFromThisYear = new Set(
      db.select({ userId: adminActions.userId })
        .from(adminActions)
        .where(and(
          eq(adminActions.action, 'grant_year'),
          sql`${adminActions.beforeExpiresAt} like ${`${thisYear}%`}`,
          inArray(adminActions.userId, nextYearHolders),
        ))
        .all()
        .map((r) => r.userId),
    );
    const paidFromThisYear = new Set(
      db.select({ userId: payments.userId })
        .from(payments)
        .where(and(
          eq(payments.status, 'paid'),
          eq(payments.targetYear, year + 1),
          sql`${payments.grantedFrom} like ${`${thisYear}%`}`,
          inArray(payments.userId, nextYearHolders),
        ))
        .all()
        .map((r) => r.userId),
    );
    renewed = nextYearHolders.filter((id) => paidThisYear.has(id) || extendedFromThisYear.has(id) || paidFromThisYear.has(id)).length;
  }

  // 안내는 09:00 KST(= 00:00 UTC)에 나가므로 sent_at 의 UTC 날짜가 곧 KST 날짜다.
  const windows = REMINDER_WINDOWS.map((w) => {
    const day = (d: number) => `${year}-12-${String(d).padStart(2, '0')}`;
    const from = day(w.firstDay);
    const to = day(w.lastDay);
    const rows = db
      .select({ status: emailLogs.status, n: sql<number>`count(distinct ${emailLogs.userId})` })
      .from(emailLogs)
      .where(and(
        eq(emailLogs.type, RENEWAL_TYPE),
        gte(emailLogs.sentAt, from),
        lt(emailLogs.sentAt, day(w.lastDay + 1)),
      ))
      .groupBy(emailLogs.status)
      .all();
    const n = (status: string) => rows.find((r) => r.status === status)?.n ?? 0;
    return { label: w.label, from, to, sent: n('sent'), failed: n('failed') };
  });

  const skippedDays = db
    .select({ at: opsEvents.createdAt, code: opsEvents.code, recipients: opsEvents.count })
    .from(opsEvents)
    .where(and(eq(opsEvents.kind, RENEWAL_SKIPPED), gte(opsEvents.createdAt, `${year}-12-01`), lt(opsEvents.createdAt, nextYearStart)))
    .orderBy(opsEvents.createdAt)
    .all();

  return { year, pending, renewed, newForNextYear: nextYearHolders.length - renewed, windows, skippedDays };
}
