import { NextResponse } from 'next/server';
import { eq, sql, and, gte, desc, isNotNull, isNull } from 'drizzle-orm';
import { requireAdmin } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { users, emailLogs, emailQueue, crawlLogs, posts } from '@/lib/db/schema';
import { getSeatBreakdown } from '@/lib/subscription/capacity';
import { getCrawlHealth } from '@/lib/crawler/health';
import { renewalSeason } from '@/lib/admin/renewal';
import { listSendLog } from '@/lib/admin/emails';

// 실패는 글마다 행이 남는다(lib/email/sender 의 deliver). 실패 수는 메일 한 통 단위로 센다 —
// 한 통 = batchId 하나, batchId 가 없는 행은 행 하나.
const FAILED_MAILS = sql<number>`count(distinct coalesce(${emailLogs.batchId}, 'id:' || ${emailLogs.id}))`;

export async function GET() {
  if (!(await requireAdmin())) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const db = getDb();

  const totalUsers = db
    .select({ count: sql<number>`count(*)` })
    .from(users)
    .get();

  const deletedUsers = db
    .select({ count: sql<number>`count(*)` })
    .from(users)
    .where(isNotNull(users.deletedAt))
    .get();

  const totalEmailsSent = db
    .select({ count: sql<number>`count(*)` })
    .from(emailLogs)
    .where(eq(emailLogs.status, 'sent'))
    .get();

  const totalEmailsFailed = db
    .select({ count: FAILED_MAILS })
    .from(emailLogs)
    .where(eq(emailLogs.status, 'failed'))
    .get();

  const totalEmailsSkipped = db
    .select({ count: sql<number>`count(*)` })
    .from(emailLogs)
    .where(eq(emailLogs.status, 'skipped'))
    .get();

  const today = new Date().toISOString().slice(0, 10);
  const todayEmails = db
    .select({ count: sql<number>`count(*)` })
    .from(emailLogs)
    .where(and(gte(emailLogs.sentAt, today), eq(emailLogs.status, 'sent')))
    .get();

  const todaySkipped = db
    .select({ count: sql<number>`count(*)` })
    .from(emailLogs)
    .where(and(gte(emailLogs.sentAt, today), eq(emailLogs.status, 'skipped')))
    .get();

  // 오늘 실패가 있는지가 관리자가 첫 화면에서 봐야 할 신호다. 누적은 계속 늘기만 한다.
  const todayFailed = db
    .select({ count: FAILED_MAILS })
    .from(emailLogs)
    .where(and(gte(emailLogs.sentAt, today), eq(emailLogs.status, 'failed')))
    .get();

  // Brevo 잔량이 모자라 다음 날로 넘긴 알림. 한 사람에게 쌓인 행은 한 통으로 합쳐
  // 나가므로 사람 수가 곧 기다리는 메일 수다. 그사이 탈퇴·만료·일시중지한 사람은 큐가
  // 보낼 때 버리므로 세지 않는다 (lib/email/sender 의 runFlush 와 같은 조건).
  const queued = db
    .select({ count: sql<number>`count(distinct ${emailQueue.userId})` })
    .from(emailQueue)
    .innerJoin(users, eq(emailQueue.userId, users.id))
    .where(and(
      gte(users.subscriptionExpiresAt, new Date().toISOString()),
      isNull(users.deletedAt),
      isNull(users.alertsPausedAt),
    ))
    .get();

  const totalPosts = db
    .select({ count: sql<number>`count(*)` })
    .from(posts)
    .get();

  const recentCrawls = db
    .select()
    .from(crawlLogs)
    .orderBy(desc(crawlLogs.startedAt))
    .limit(10)
    .all();

  // 최근 실패한 메일 (한 통에 한 줄). 오류는 Brevo 원문 JSON 대신 짧은 이름과 한 줄 설명.
  const recentFailed = listSendLog(db, { status: 'failed', limit: 20 }).rows.map((r) => ({
    id: r.id,
    userId: r.userId,
    email: r.email ?? '',
    type: r.type,
    posts: r.posts,
    error: r.errorDetail,
    errorLabel: r.errorLabel,
    sentAt: r.sentAt,
  }));

  const breakdown = getSeatBreakdown();

  return NextResponse.json({
    totalUsers: totalUsers?.count || 0,
    deletedUsers: deletedUsers?.count || 0,
    seats: breakdown.seats,
    recipients: breakdown.recipients,
    seatsAlertsOff: breakdown.alertsOff,
    seatsPaused: breakdown.paused,
    totalPosts: totalPosts?.count || 0,
    emails: {
      totalSent: totalEmailsSent?.count || 0,
      totalFailed: totalEmailsFailed?.count || 0,
      totalSkipped: totalEmailsSkipped?.count || 0,
      todaySent: todayEmails?.count || 0,
      todaySkipped: todaySkipped?.count || 0,
      todayFailed: todayFailed?.count || 0,
      queued: queued?.count || 0,
      recentFailed,
    },
    recentCrawls,
    crawlHealth: getCrawlHealth(db),
    renewal: renewalSeason(db),
  });
}
