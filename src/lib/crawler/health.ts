// 게시판별 크롤 상태 — 관리자 개요의 "크롤링" 카드. 예전 카드는 crawl_logs 의 가장 최근 행
// 하나만 보여 줘서, 네 게시판 중 하나만 계속 실패해도 다른 게시판이 성공하면 드러나지 않았다.
import { and, desc, eq, gt, min } from 'drizzle-orm';
import type { getDb } from '../db';
import { crawlLogs } from '../db/schema';
import { BOARDS } from '../constants';
import { lastCrawlBoundaryAt, nextCrawlAt } from './schedule';

export { crawlErrorCode, crawlErrorLabel, STALE_CRAWL_ERROR, type CrawlErrorCode } from './errors';

type Db = ReturnType<typeof getDb>;

// 경계(cron 시각)가 지나고 이만큼 지나도 그 경계 뒤에 시작한 크롤이 없으면 놓친 것으로 본다.
// 크롤은 네 게시판을 차례로 한 번씩 읽어 수 초면 끝난다.
export const MISSED_CRAWL_GRACE_MS = 3 * 60_000;
// cron 이 경계보다 아주 조금 일찍 깨어나도 그 경계의 크롤로 친다.
const BOUNDARY_TOLERANCE_MS = 5_000;

export type BoardCrawlState = 'ok' | 'running' | 'failing' | 'missed' | 'never';

export type BoardCrawlHealth = {
  boardType: string;
  state: BoardCrawlState;
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  lastNewPosts: number | null;
  lastFailureAt: string | null;
  lastFailureReason: string | null;
  // 마지막 성공 뒤로 실패가 이어지고 있으면 그 첫 실패의 시작 시각.
  failingSince: string | null;
  missed: boolean;
};

export type CrawlHealth = {
  dueAt: string;
  nextCrawlAt: string;
  boards: BoardCrawlHealth[];
};

export function getCrawlHealth(db: Db, now: Date = new Date()): CrawlHealth {
  const due = lastCrawlBoundaryAt(now);
  const checkMissed = now.getTime() - due.getTime() >= MISSED_CRAWL_GRACE_MS;

  const boards = BOARDS.map(({ type }): BoardCrawlHealth => {
    const latest = db
      .select()
      .from(crawlLogs)
      .where(eq(crawlLogs.boardType, type))
      .orderBy(desc(crawlLogs.startedAt), desc(crawlLogs.id))
      .limit(1)
      .get();
    const success = db
      .select()
      .from(crawlLogs)
      .where(and(eq(crawlLogs.boardType, type), eq(crawlLogs.status, 'completed')))
      .orderBy(desc(crawlLogs.startedAt), desc(crawlLogs.id))
      .limit(1)
      .get();
    const failure = db
      .select()
      .from(crawlLogs)
      .where(and(eq(crawlLogs.boardType, type), eq(crawlLogs.status, 'failed')))
      .orderBy(desc(crawlLogs.startedAt), desc(crawlLogs.id))
      .limit(1)
      .get();

    let failingSince: string | null = null;
    if (failure && (!success || failure.startedAt > success.startedAt)) {
      const first = db
        .select({ at: min(crawlLogs.startedAt) })
        .from(crawlLogs)
        .where(and(
          eq(crawlLogs.boardType, type),
          eq(crawlLogs.status, 'failed'),
          success ? gt(crawlLogs.startedAt, success.startedAt) : undefined,
        ))
        .get();
      failingSince = first?.at ?? null;
    }

    const lastAttemptMs = latest ? new Date(latest.startedAt).getTime() : NaN;
    const missed = checkMissed && (!latest || !(lastAttemptMs >= due.getTime() - BOUNDARY_TOLERANCE_MS));

    let state: BoardCrawlState;
    if (!latest) state = 'never';
    else if (missed) state = 'missed';
    else if (latest.status === 'running') state = 'running';
    else if (latest.status === 'failed') state = 'failing';
    else state = 'ok';

    return {
      boardType: type,
      state,
      lastAttemptAt: latest?.startedAt ?? null,
      lastSuccessAt: success ? (success.finishedAt ?? success.startedAt) : null,
      lastNewPosts: success ? success.newPostsCount : null,
      lastFailureAt: failure ? (failure.finishedAt ?? failure.startedAt) : null,
      lastFailureReason: failure?.error ?? null,
      failingSince,
      missed,
    };
  });

  return { dueAt: due.toISOString(), nextCrawlAt: nextCrawlAt(now).toISOString(), boards };
}
