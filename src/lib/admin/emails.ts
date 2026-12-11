// 관리자 발송 탭·유저 상세가 읽는 메일 기록.
//
// email_logs 는 글마다 한 행이다. 한 사람에게 간 한 통은 같은 batchId 를 단 행들이므로,
// "메일 한 통" 은 (batchId, userId) 로 묶어 센다. batchId 가 없는 행(갱신 안내, 이 묶음 규칙
// 전의 실패 행)은 행 하나가 한 통이다.
import { sql, type SQL } from 'drizzle-orm';
import type { getDb } from '../db';
import { emailQueue, users } from '../db/schema';
import { EMAIL_TYPE_FILTERS, type EmailTypeFilter } from '../email/log-types';
import { describeEmailError } from '../email/errors';

type Db = ReturnType<typeof getDb>;

const MAIL_KEY = sql.raw(`coalesce(l.batch_id, 'id:' || l.id)`);

// 이만큼 잇달아 실패하고 그 뒤로 한 통도 못 받았으면 주소를 의심할 만하다. 실시간 알림이
// 실패하면 큐가 두 번 더 보내 보므로(MAX_QUEUE_ATTEMPTS = 3), 3 이면 그 알림을 버린 순간이다.
export const FAILING_STREAK = 3;

// 관리자가 고르는 날짜는 KST 달력 날짜다. sent_at 은 datetime('now') 형식의 UTC.
export function kstDayStartUtc(date: string): string {
  return new Date(`${date}T00:00:00+09:00`).toISOString().replace('T', ' ').slice(0, 19);
}
export function kstDayEndUtc(date: string): string {
  const start = new Date(`${date}T00:00:00+09:00`);
  return new Date(start.getTime() + 86_400_000).toISOString().replace('T', ' ').slice(0, 19);
}
const DATE = /^\d{4}-\d{2}-\d{2}$/;

// LIKE 의 %·_ 를 글자 그대로 찾게 한다. escape 문자는 역슬래시.
export function likePattern(text: string): string {
  return `%${text.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
}

export type SendLogFilters = {
  userId?: number;
  // 이메일 일부
  user?: string;
  status?: string;
  type?: string;
  from?: string;
  to?: string;
  offset?: number;
  limit?: number;
};

export type SendLogRow = {
  id: number;
  userId: number;
  email: string | null;
  type: string;
  status: string;
  posts: number;
  sentAt: string;
  errorLabel: string | null;
  errorDetail: string | null;
};

export function listSendLog(db: Db, filters: SendLogFilters): { rows: SendLogRow[]; total: number } {
  const where: SQL[] = [];
  if (filters.userId !== undefined) where.push(sql`l.user_id = ${filters.userId}`);
  const user = filters.user?.trim();
  if (user) where.push(sql`u.email like ${likePattern(user)} escape '\\'`);
  if (filters.status && ['sent', 'failed', 'skipped'].includes(filters.status)) {
    where.push(sql`l.status = ${filters.status}`);
  }
  if (filters.type && filters.type in EMAIL_TYPE_FILTERS) {
    where.push(sql`l.type = ${EMAIL_TYPE_FILTERS[filters.type as EmailTypeFilter]}`);
  }
  if (filters.from && DATE.test(filters.from)) where.push(sql`l.sent_at >= ${kstDayStartUtc(filters.from)}`);
  if (filters.to && DATE.test(filters.to)) where.push(sql`l.sent_at < ${kstDayEndUtc(filters.to)}`);
  const whereSql = where.length ? sql`where ${sql.join(where, sql` and `)}` : sql``;

  const limit = Math.min(Math.max(filters.limit ?? 50, 1), 200);
  const offset = Math.max(filters.offset ?? 0, 0);

  const grouped = sql`
    select min(l.id) as id, l.user_id as userId, u.email as email, l.type as type, l.status as status,
           count(l.post_id) as posts, max(l.sent_at) as sentAt, max(l.error) as error
    from email_logs l left join users u on u.id = l.user_id
    ${whereSql}
    group by ${MAIL_KEY}, l.user_id, l.status`;

  const total = db.get<{ n: number }>(sql`select count(*) as n from (${grouped})`).n;
  const raw = db.all<Omit<SendLogRow, 'errorLabel' | 'errorDetail'> & { error: string | null }>(
    sql`${grouped} order by sentAt desc, id desc limit ${limit} offset ${offset}`,
  );
  const rows = raw.map(({ error, ...row }) => {
    if (!error || row.status === 'sent') return { ...row, errorLabel: null, errorDetail: null };
    const described = describeEmailError(error);
    return { ...row, errorLabel: described.label, errorDetail: described.detail };
  });
  return { rows, total };
}

export type PostDelivery = {
  postId: number;
  boardType: string;
  category: string | null;
  title: string;
  crawledAt: string;
  // 받은 사람 (한 번이라도 sent)
  sent: number;
  // 실패만 하고 아직 못 받은 사람
  failed: number;
  // 하루 한도로 건너뛴 사람
  skipped: number;
  // 큐에서 기다리는 사람
  queued: number;
};

// 최근 글마다 몇 명에게 갔는가. 알림이 한 건이라도 남은 글만, 최근 것부터.
export function postDeliveryCounts(db: Db, limit = 30): PostDelivery[] {
  const rows = db.all<Omit<PostDelivery, 'queued'>>(sql`
    select p.id as postId, p.board_type as boardType, p.category as category, p.title as title, p.crawled_at as crawledAt,
      (select count(distinct s.user_id) from email_logs s where s.post_id = p.id and s.status = 'sent') as sent,
      (select count(distinct f.user_id) from email_logs f where f.post_id = p.id and f.status = 'failed'
         and not exists (select 1 from email_logs s2 where s2.post_id = p.id and s2.user_id = f.user_id and s2.status = 'sent')) as failed,
      (select count(distinct k.user_id) from email_logs k where k.post_id = p.id and k.status = 'skipped') as skipped
    from posts p
    where exists (select 1 from email_logs e where e.post_id = p.id)
    order by p.id desc
    limit ${limit}`);

  const queuedBy = new Map<number, Set<number>>();
  for (const row of db.select({ userId: emailQueue.userId, posts: emailQueue.posts }).from(emailQueue).all()) {
    for (const id of queuedPostIds(row.posts)) {
      if (!queuedBy.has(id)) queuedBy.set(id, new Set());
      queuedBy.get(id)!.add(row.userId);
    }
  }
  return rows.map((r) => ({ ...r, queued: queuedBy.get(r.postId)?.size ?? 0 }));
}

function queuedPostIds(json: string): number[] {
  try {
    const parsed: unknown = JSON.parse(json);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((p) => (p && typeof p === 'object' ? (p as { id?: unknown }).id : undefined))
      .filter((id): id is number => typeof id === 'number');
  } catch {
    return [];
  }
}

export type QueueEntry = {
  userId: number;
  email: string | null;
  rows: number;
  posts: number;
  attempts: number;
  since: string;
};

// 큐에서 기다리는 사람. 가장 오래 기다린 사람부터 (보내는 순서와 같다).
export function queueView(db: Db): QueueEntry[] {
  const rows = db
    .select({ id: emailQueue.id, userId: emailQueue.userId, email: users.email, posts: emailQueue.posts, attempts: emailQueue.attempts, queuedAt: emailQueue.queuedAt })
    .from(emailQueue)
    .leftJoin(users, sql`${users.id} = ${emailQueue.userId}`)
    .orderBy(emailQueue.id)
    .all();
  const byUser = new Map<number, QueueEntry & { postIds: Set<number> }>();
  for (const row of rows) {
    let entry = byUser.get(row.userId);
    if (!entry) {
      entry = { userId: row.userId, email: row.email, rows: 0, posts: 0, attempts: 0, since: row.queuedAt, postIds: new Set() };
      byUser.set(row.userId, entry);
    }
    entry.rows++;
    entry.attempts = Math.max(entry.attempts, row.attempts);
    if (row.queuedAt < entry.since) entry.since = row.queuedAt;
    for (const id of queuedPostIds(row.posts)) entry.postIds.add(id);
  }
  return [...byUser.values()].map(({ postIds, ...entry }) => ({ ...entry, posts: postIds.size }));
}

// 마지막으로 받은 뒤 잇달아 실패한 메일 수. 0 인 사람은 빠진다.
export function failingStreaks(db: Db, userId?: number): Map<number, number> {
  const rows = db.all<{ userId: number; n: number }>(sql`
    select l.user_id as userId, count(distinct ${MAIL_KEY}) as n
    from email_logs l
    where l.status = 'failed'
      ${userId === undefined ? sql`` : sql`and l.user_id = ${userId}`}
      and l.sent_at > coalesce((select max(s.sent_at) from email_logs s where s.user_id = l.user_id and s.status = 'sent'), '')
    group by l.user_id`);
  return new Map(rows.map((r) => [r.userId, r.n]));
}

export type UserEmailSummary = {
  sent: number;
  failed: number;
  skipped: number;
  lastSentAt: string | null;
  lastFailedAt: string | null;
  failingStreak: number;
  failing: boolean;
  queue: QueueEntry | null;
  recent: SendLogRow[];
};

export function userEmailSummary(db: Db, userId: number): UserEmailSummary {
  const counts = db.get<{ sent: number; failed: number; skipped: number; lastSentAt: string | null; lastFailedAt: string | null }>(sql`
    select
      count(distinct case when l.status = 'sent' then ${MAIL_KEY} end) as sent,
      count(distinct case when l.status = 'failed' then ${MAIL_KEY} end) as failed,
      count(distinct case when l.status = 'skipped' then ${MAIL_KEY} end) as skipped,
      max(case when l.status = 'sent' then l.sent_at end) as lastSentAt,
      max(case when l.status = 'failed' then l.sent_at end) as lastFailedAt
    from email_logs l where l.user_id = ${userId}`);
  const failingStreak = failingStreaks(db, userId).get(userId) ?? 0;
  return {
    sent: counts.sent,
    failed: counts.failed,
    skipped: counts.skipped,
    lastSentAt: counts.lastSentAt,
    lastFailedAt: counts.lastFailedAt,
    failingStreak,
    failing: failingStreak >= FAILING_STREAK,
    queue: queueView(db).find((q) => q.userId === userId) ?? null,
    recent: listSendLog(db, { userId, limit: 10 }).rows,
  };
}
