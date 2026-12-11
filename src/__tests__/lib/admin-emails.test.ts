import { describe, it, expect, beforeEach } from 'vitest';
import { createTestDb, seedEmailLog, seedPost, seedUser, type TestDb } from '../helpers';
import { emailQueue } from '@/lib/db/schema';
import {
  FAILING_STREAK, failingStreaks, kstDayStartUtc, listSendLog, postDeliveryCounts, queueView, userEmailSummary,
} from '@/lib/admin/emails';
import { MAX_QUEUE_ATTEMPTS } from '@/lib/email/sender';

let db: TestDb;

beforeEach(() => {
  db = createTestDb();
});

describe('listSendLog', () => {
  it('shows one line per mail and filters by user, status, type and KST date', () => {
    const a = seedUser(db, { email: 'kim@test.com', googleId: 'ga' });
    const b = seedUser(db, { email: 'lee@test.com', googleId: 'gb' });
    // a 에게 글 두 건이 한 통으로 (2026-12-10 10:00 KST)
    seedEmailLog(db, a, { batchId: 'b1', postId: 1, sentAt: '2026-12-10 01:00:00' });
    seedEmailLog(db, a, { batchId: 'b1', postId: 2, sentAt: '2026-12-10 01:00:00' });
    // b 는 같은 batch 에서 실패 (Brevo 원문 JSON)
    const raw = 'Brevo API error 400: {"code":"invalid_parameter","message":"email is not valid in to"}';
    seedEmailLog(db, b, { batchId: 'b1', postId: 1, status: 'failed', error: raw, sentAt: '2026-12-10 01:00:00' });
    seedEmailLog(db, b, { batchId: 'b1', postId: 2, status: 'failed', error: raw, sentAt: '2026-12-10 01:00:00' });
    // 다음 날 0시 30분 KST = 12-10 15:30 UTC → KST 로는 12-11
    seedEmailLog(db, a, { batchId: 'b2', postId: 3, type: 'notification_backlog', sentAt: '2026-12-10 15:30:00' });
    seedEmailLog(db, a, { type: 'renewal_reminder', sentAt: '2026-12-11 00:00:00' });

    const all = listSendLog(db, {});
    expect(all.total).toBe(4);
    const failed = all.rows.find((r) => r.status === 'failed')!;
    expect(failed).toMatchObject({ userId: b, email: 'lee@test.com', posts: 2, errorLabel: '받는 주소 오류', errorDetail: 'email is not valid in to' });

    expect(listSendLog(db, { user: 'kim' }).total).toBe(3);
    expect(listSendLog(db, { userId: b }).total).toBe(1);
    expect(listSendLog(db, { status: 'failed' }).total).toBe(1);
    expect(listSendLog(db, { type: 'backlog' }).rows.map((r) => r.posts)).toEqual([1]);
    expect(listSendLog(db, { type: 'renewal_reminder' }).total).toBe(1);
    expect(listSendLog(db, { type: 'live' }).total).toBe(2);
    expect(listSendLog(db, { from: '2026-12-11', to: '2026-12-11' }).total).toBe(2);
    expect(listSendLog(db, { to: '2026-12-10' }).total).toBe(2);
    expect(listSendLog(db, { limit: 1, offset: 1 }).rows).toHaveLength(1);
  });

  it('converts a KST calendar day to its UTC start', () => {
    expect(kstDayStartUtc('2026-12-11')).toBe('2026-12-10 15:00:00');
  });
});

describe('postDeliveryCounts', () => {
  it('counts per post who got it, who is still failing, who was skipped and who waits', () => {
    const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((n) => seedUser(db, { email: `${n}@test.com`, googleId: n }));
    const post = seedPost(db, { postNumber: 1 });
    seedPost(db, { postNumber: 2 }); // 알림이 없는 글은 빠진다
    seedEmailLog(db, a, { postId: post, batchId: 'b1' });
    // b 는 실패했다가 다음 시도에 받았다 → 받은 사람
    seedEmailLog(db, b, { postId: post, batchId: 'b1', status: 'failed' });
    seedEmailLog(db, b, { postId: post, batchId: 'b2' });
    seedEmailLog(db, c, { postId: post, batchId: 'b1', status: 'failed' });
    seedEmailLog(db, d, { postId: post, batchId: 'b1', status: 'skipped' });
    db.insert(emailQueue).values({ userId: c, posts: JSON.stringify([{ id: post }]), attempts: 1 }).run();

    expect(postDeliveryCounts(db)).toEqual([
      expect.objectContaining({ postId: post, sent: 2, failed: 1, skipped: 1, queued: 1 }),
    ]);
  });
});

describe('queueView', () => {
  it('lists who waits, since when, with how many posts and attempts', () => {
    const a = seedUser(db, { email: 'a@test.com', googleId: 'ga' });
    db.insert(emailQueue).values([
      { userId: a, posts: JSON.stringify([{ id: 1 }, { id: 2 }]), queuedAt: '2026-12-10 03:00:00', attempts: 0 },
      { userId: a, posts: JSON.stringify([{ id: 2 }, { id: 3 }]), queuedAt: '2026-12-11 01:00:00', attempts: 2 },
      { userId: a, posts: 'not json', queuedAt: '2026-12-11 02:00:00' },
    ]).run();
    expect(queueView(db)).toEqual([{ userId: a, email: 'a@test.com', rows: 3, posts: 3, attempts: 2, since: '2026-12-10 03:00:00' }]);
  });
});

describe('failing addresses', () => {
  it('flags an address only after FAILING_STREAK failed mails in a row with nothing received since', () => {
    expect(FAILING_STREAK).toBe(MAX_QUEUE_ATTEMPTS);
    const a = seedUser(db);
    seedEmailLog(db, a, { batchId: 'f0', status: 'failed', sentAt: '2026-12-01 00:00:00' });
    seedEmailLog(db, a, { batchId: 's1', sentAt: '2026-12-02 00:00:00' });
    for (let i = 1; i <= 3; i++) {
      // 한 통에 글 두 건 → 실패 행 둘이 한 통
      seedEmailLog(db, a, { batchId: `f${i}`, postId: 1, status: 'failed', sentAt: `2026-12-0${2 + i} 00:00:00` });
      seedEmailLog(db, a, { batchId: `f${i}`, postId: 2, status: 'failed', sentAt: `2026-12-0${2 + i} 00:00:00` });
    }
    expect(failingStreaks(db).get(a)).toBe(3);

    const summary = userEmailSummary(db, a);
    expect(summary).toMatchObject({ sent: 1, failed: 4, failingStreak: 3, failing: true, lastSentAt: '2026-12-02 00:00:00' });

    seedEmailLog(db, a, { batchId: 's2', sentAt: '2026-12-09 00:00:00' });
    expect(failingStreaks(db).get(a)).toBeUndefined();
    expect(userEmailSummary(db, a).failing).toBe(false);
  });
});
