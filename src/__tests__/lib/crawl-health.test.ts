import { describe, it, expect, beforeEach } from 'vitest';
import { createTestDb, seedCrawlLog, type TestDb } from '../helpers';
import { crawlErrorCode, crawlErrorLabel, getCrawlHealth } from '@/lib/crawler/health';

// KST 벽시계로 적고 UTC ISO 로 바꾼다.
const kst = (iso: string) => new Date(`${iso}+09:00`);
const at = (iso: string) => kst(iso).toISOString();

let db: TestDb;

beforeEach(() => {
  db = createTestDb();
});

function board(health: ReturnType<typeof getCrawlHealth>, type: string) {
  return health.boards.find((b) => b.boardType === type)!;
}

describe('crawlErrorCode', () => {
  it('keeps the HTTP status of a failed page fetch', () => {
    expect(crawlErrorCode(new Error('Failed to fetch https://www.ksae.org/x?code=J_notice: 503'))).toBe('http_503');
  });

  it('folds connection errors from fetch by their cause code', () => {
    const timeout = new TypeError('fetch failed', { cause: Object.assign(new Error('x'), { code: 'UND_ERR_CONNECT_TIMEOUT' }) });
    const refused = new TypeError('fetch failed', { cause: Object.assign(new Error('x'), { code: 'ECONNREFUSED' }) });
    const tls = new TypeError('fetch failed', { cause: Object.assign(new Error('x'), { code: 'ERR_SSL_WRONG_VERSION_NUMBER' }) });
    expect(crawlErrorCode(timeout)).toBe('timeout');
    expect(crawlErrorCode(refused)).toBe('network');
    expect(crawlErrorCode(tls)).toBe('tls');
    expect(crawlErrorCode(new Error('boom'))).toBe('error');
  });

  it('labels codes for the admin screen', () => {
    expect(crawlErrorLabel('http_503')).toBe('HTTP 503');
    expect(crawlErrorLabel('stale')).toBe('10분 넘게 끝나지 않음');
    expect(crawlErrorLabel(null)).toBe('');
  });
});

describe('getCrawlHealth', () => {
  it('reports each board on its own, not the newest row of any board', () => {
    const now = kst('2026-12-11T10:01:00');
    seedCrawlLog(db, { boardType: 'notice', startedAt: at('2026-12-11T10:00:01'), finishedAt: at('2026-12-11T10:00:02'), status: 'completed', newPostsCount: 2 });
    seedCrawlLog(db, { boardType: 'rule', startedAt: at('2026-12-11T09:55:01'), finishedAt: at('2026-12-11T09:55:02'), status: 'completed' });
    seedCrawlLog(db, { boardType: 'rule', startedAt: at('2026-12-11T10:00:02'), finishedAt: at('2026-12-11T10:00:03'), status: 'failed', error: 'http_503' });

    const health = getCrawlHealth(db, now);

    expect(health.nextCrawlAt).toBe(at('2026-12-11T10:05:00'));
    expect(board(health, 'notice')).toMatchObject({ state: 'ok', lastNewPosts: 2, lastFailureAt: null, missed: false });
    expect(board(health, 'rule')).toMatchObject({
      state: 'failing',
      lastSuccessAt: at('2026-12-11T09:55:02'),
      lastFailureAt: at('2026-12-11T10:00:03'),
      lastFailureReason: 'http_503',
      failingSince: at('2026-12-11T10:00:02'),
    });
    // 아직 한 번도 돌지 않은 게시판은 경계 직후 유예 시간 안이면 놓친 것으로 보지 않는다.
    expect(board(health, 'form')).toMatchObject({ state: 'never', missed: false });
  });

  it('flags a board whose due crawl never started once the grace time has passed', () => {
    seedCrawlLog(db, { boardType: 'notice', startedAt: at('2026-12-11T09:55:01'), finishedAt: at('2026-12-11T09:55:02'), status: 'completed' });
    seedCrawlLog(db, { boardType: 'result', startedAt: at('2026-12-11T10:00:01'), finishedAt: at('2026-12-11T10:00:02'), status: 'completed' });

    expect(board(getCrawlHealth(db, kst('2026-12-11T10:02:00')), 'notice').missed).toBe(false);

    const late = getCrawlHealth(db, kst('2026-12-11T10:04:00'));
    expect(board(late, 'notice')).toMatchObject({ state: 'missed', missed: true });
    expect(board(late, 'result')).toMatchObject({ state: 'ok', missed: false });
  });

  it('expects the last run of the window (18:55) overnight', () => {
    seedCrawlLog(db, { boardType: 'notice', startedAt: at('2026-12-10T18:55:01'), finishedAt: at('2026-12-10T18:55:02'), status: 'completed' });
    seedCrawlLog(db, { boardType: 'rule', startedAt: at('2026-12-10T18:50:01'), finishedAt: at('2026-12-10T18:50:02'), status: 'completed' });

    const health = getCrawlHealth(db, kst('2026-12-11T06:30:00'));

    expect(health.nextCrawlAt).toBe(at('2026-12-11T07:00:00'));
    expect(board(health, 'notice').missed).toBe(false);
    expect(board(health, 'rule').missed).toBe(true);
  });

  it('clears the failing state once a crawl succeeds again', () => {
    seedCrawlLog(db, { boardType: 'notice', startedAt: at('2026-12-11T09:55:01'), status: 'failed', error: 'timeout' });
    seedCrawlLog(db, { boardType: 'notice', startedAt: at('2026-12-11T10:00:01'), status: 'completed' });

    const notice = board(getCrawlHealth(db, kst('2026-12-11T10:01:00')), 'notice');
    expect(notice).toMatchObject({ state: 'ok', lastFailureReason: 'timeout', failingSince: null });
  });
});
