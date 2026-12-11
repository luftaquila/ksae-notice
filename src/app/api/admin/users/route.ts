import { NextRequest, NextResponse } from 'next/server';
import { eq, sql } from 'drizzle-orm';
import { requireAdmin } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { users, alertPreferences, emailLogs, emailQueue } from '@/lib/db/schema';
import { ALERT_CATEGORIES } from '@/lib/constants';
import { disableAlert, disableAllAlerts, enableAlert, enableAllAlerts } from '@/lib/alerts/preferences';
import { endOfYear, renewalTargetYear } from '@/lib/subscription/period';
import { getRenewalOpenMonth } from '@/lib/subscription/capacity';
import { recordAdminAction, seatSources } from '@/lib/admin/actions';
import { FAILING_STREAK, failingStreaks } from '@/lib/admin/emails';
import { renewalStatuses } from '@/lib/admin/renewal';

export async function GET() {
  if (!(await requireAdmin())) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const db = getDb();

  const allUsers = db.select().from(users).all();
  const allAlerts = db.select().from(alertPreferences).all();
  const emailCounts = db
    .select({ userId: emailLogs.userId, count: sql<number>`count(*)` })
    .from(emailLogs)
    .where(eq(emailLogs.status, 'sent'))
    .groupBy(emailLogs.userId)
    .all();

  const skippedCounts = db
    .select({ userId: emailLogs.userId, count: sql<number>`count(*)` })
    .from(emailLogs)
    .where(eq(emailLogs.status, 'skipped'))
    .groupBy(emailLogs.userId)
    .all();

  const alertsByUser = new Map<number, { category: string; isActive: number }[]>();
  for (const row of allAlerts) {
    if (!alertsByUser.has(row.userId)) alertsByUser.set(row.userId, []);
    alertsByUser.get(row.userId)!.push({ category: row.category, isActive: row.isActive });
  }

  const failedCounts = db
    .select({ userId: emailLogs.userId, count: sql<number>`count(distinct coalesce(${emailLogs.batchId}, 'id:' || ${emailLogs.id}))` })
    .from(emailLogs)
    .where(eq(emailLogs.status, 'failed'))
    .groupBy(emailLogs.userId)
    .all();
  const queuedUsers = new Set(
    db.selectDistinct({ userId: emailQueue.userId }).from(emailQueue).all().map((r) => r.userId),
  );

  const emailCountMap = new Map(emailCounts.map((e) => [e.userId, e.count]));
  const skippedCountMap = new Map(skippedCounts.map((e) => [e.userId, e.count]));
  const failedCountMap = new Map(failedCounts.map((e) => [e.userId, e.count]));
  const sources = seatSources(db);
  const streaks = failingStreaks(db);
  const renewal = renewalStatuses(db);

  const result = allUsers.map((user) => ({
    id: user.id,
    email: user.email,
    name: user.name,
    createdAt: user.createdAt,
    deletedAt: user.deletedAt,
    subscriptionExpiresAt: user.subscriptionExpiresAt,
    alerts: alertsByUser.get(user.id) || [],
    alertsPausedAt: user.alertsPausedAt,
    emailsSent: emailCountMap.get(user.id) || 0,
    emailsSkipped: skippedCountMap.get(user.id) || 0,
    // 실패한 메일 수 (한 통 = batchId 하나. 글마다 남는 행을 한 통으로 센다).
    emailsFailed: failedCountMap.get(user.id) || 0,
    queued: queuedUsers.has(user.id),
    seatSource: sources.get(user.id) ?? null,
    // 마지막으로 받은 뒤 FAILING_STREAK 통 넘게 잇달아 실패 — 주소를 확인할 사람.
    failing: (streaks.get(user.id) ?? 0) >= FAILING_STREAK,
    // 올해 갱신 시즌에서의 자리 (pending·renewed·new). 해당 없으면 null.
    renewal: renewal.get(user.id) ?? null,
  }));

  result.sort((a, b) => {
    if (a.deletedAt && !b.deletedAt) return 1;
    if (!a.deletedAt && b.deletedAt) return -1;
    return 0;
  });

  return NextResponse.json({ users: result });
}

// 두 축이 따로 있다: 알림 설정(enable_/disable_ 계열)과 구독 기간(grant_year·revoke_period).
// 어느 쪽 손잡이도 다른 축을 건드리지 않는다 — delete 만 예외로 둘 다 거둔다.
export async function PATCH(request: NextRequest) {
  const session = await requireAdmin();
  if (!session) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  // 기간을 바꾼 조작은 누가 했는지와 함께 admin_actions 에 남는다.
  const adminEmail = session.user?.email ?? null;
  const body = await request.json();
  const { userId, action, category } = body;

  if (!userId || !action) {
    return NextResponse.json({ error: 'Missing userId or action' }, { status: 400 });
  }

  const db = getDb();

  if (action === 'disable_all_alerts') {
    disableAllAlerts(userId);
    return NextResponse.json({ ok: true });
  }

  if (action === 'delete') {
    // 사용자 탈퇴와 같은 규칙: 기간까지 거두고 일시중지도 푼다. 남겨두면 재로그인으로 부활한다.
    // 다음 날로 넘겨 둔 알림도 지운다.
    const before = db.select({ expiresAt: users.subscriptionExpiresAt }).from(users).where(eq(users.id, userId)).get();
    if (!before) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }
    disableAllAlerts(userId);
    db.delete(emailQueue).where(eq(emailQueue.userId, userId)).run();
    db.update(users)
      .set({ deletedAt: new Date().toISOString(), subscriptionExpiresAt: null, alertsPausedAt: null })
      .where(eq(users.id, userId))
      .run();
    recordAdminAction(db, { action: 'delete', userId, adminEmail, before: before.expiresAt, after: null });
    return NextResponse.json({ ok: true });
  }

  if (action === 'enable_alert' && category) {
    if (!ALERT_CATEGORIES.some((c) => c.id === category)) {
      return NextResponse.json({ error: 'Invalid category' }, { status: 400 });
    }
    enableAlert(userId, category);
    return NextResponse.json({ ok: true });
  }

  if (action === 'disable_alert' && category) {
    disableAlert(userId, category);
    return NextResponse.json({ ok: true });
  }

  if (action === 'enable_all_alerts') {
    enableAllAlerts(userId);
    return NextResponse.json({ ok: true });
  }

  // 알림 설정은 무료지만 기간은 아니므로, 카드 없이 좌석을 내줄 손잡이가 필요하다 —
  // 무상 제공이나 계좌이체 정산. 결제와 같은 규칙으로 한 번에 정확히 한 해를 준다.
  if (action === 'grant_year') {
    const account = db
      .select({ expiresAt: users.subscriptionExpiresAt })
      .from(users)
      .where(eq(users.id, userId))
      .get();
    if (!account) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }
    const now = new Date();
    const after = endOfYear(renewalTargetYear(now, account.expiresAt ?? null, getRenewalOpenMonth(db)));
    db.update(users)
      .set({
        subscriptionExpiresAt: after,
        subscriptionRenewedAt: now.toISOString(),
      })
      .where(eq(users.id, userId))
      .run();
    recordAdminAction(db, { action: 'grant_year', userId, adminEmail, before: account.expiresAt ?? null, after });
    return NextResponse.json({ ok: true, expiresAt: after });
  }

  if (action === 'revoke_period') {
    const account = db
      .select({ expiresAt: users.subscriptionExpiresAt })
      .from(users)
      .where(eq(users.id, userId))
      .get();
    if (!account) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }
    db.update(users)
      .set({ subscriptionExpiresAt: null })
      .where(eq(users.id, userId))
      .run();
    recordAdminAction(db, { action: 'revoke_period', userId, adminEmail, before: account.expiresAt ?? null, after: null });
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: 'Unknown action' }, { status: 400 });
}
