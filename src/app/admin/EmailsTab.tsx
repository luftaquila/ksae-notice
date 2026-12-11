'use client';

import { useCallback, useEffect, useState } from 'react';
import { getBoardLabel } from '@/lib/constants';
import { formatLocalDateTime } from '@/lib/format';
import { Badge, BUTTON_GHOST, Card, INPUT, TH } from '@/components/ui';
import { EMAIL_STATUS, EMAIL_TYPE } from './labels';
import { CardHead, EmptyNote } from './parts';
import type { PostDelivery, QueueEntry, SendLogRow } from './types';

// 발송 탭: 지금 큐에서 기다리는 사람, 최근 글마다 몇 명에게 갔는지, 그리고 메일 한 통에 한 줄인
// 발송 기록(필터·더 보기). 셋 다 좁은 화면에서는 줄마다 쌓아 옆으로 넘치지 않게 한다.

type LogFilters = { user: string; status: string; type: string; from: string; to: string };
const EMPTY_FILTERS: LogFilters = { user: '', status: '', type: '', from: '', to: '' };
const PAGE_SIZE = 50;

export default function EmailsTab() {
  const [deliveries, setDeliveries] = useState<{ posts: PostDelivery[]; queue: QueueEntry[] } | null>(null);
  const [draft, setDraft] = useState<LogFilters>(EMPTY_FILTERS);
  const [filters, setFilters] = useState<LogFilters>(EMPTY_FILTERS);
  const [log, setLog] = useState<{ rows: SendLogRow[]; total: number } | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchLog = useCallback(async (f: LogFilters, offset: number) => {
    const params = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(offset) });
    for (const [key, value] of Object.entries(f)) if (value) params.set(key, value);
    try {
      const res = await fetch(`/api/admin/emails?${params}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error);
      return data as { rows: SendLogRow[]; total: number };
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/admin/deliveries')
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
      .then((data) => { if (!cancelled) setDeliveries(data); })
      .catch(() => { if (!cancelled) setError('발송 현황을 불러오지 못했습니다.'); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchLog(filters, 0).then((data) => {
      if (cancelled) return;
      if (data) setLog(data);
      else setError('발송 기록을 불러오지 못했습니다.');
    });
    return () => { cancelled = true; };
  }, [fetchLog, filters]);

  const loadMore = async () => {
    if (!log) return;
    setLoadingMore(true);
    const data = await fetchLog(filters, log.rows.length);
    setLoadingMore(false);
    if (data) setLog({ total: data.total, rows: [...log.rows, ...data.rows] });
  };

  const apply = (e: React.FormEvent) => {
    e.preventDefault();
    setFilters({ ...draft, user: draft.user.trim() });
  };
  const reset = () => {
    setDraft(EMPTY_FILTERS);
    setFilters(EMPTY_FILTERS);
  };
  const set = (key: keyof LogFilters, value: string) => setDraft((d) => ({ ...d, [key]: value }));
  const filtered = Object.values(filters).some(Boolean);

  return (
    <div className="space-y-6">
      {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}

      <Card className="p-4 sm:p-6">
        <CardHead title="대기열" meta={deliveries ? <>{deliveries.queue.length}명</> : undefined} />
        {!deliveries ? null : deliveries.queue.length === 0 ? (
          <EmptyNote>기다리는 메일 없음</EmptyNote>
        ) : (
          <ul className="divide-y divide-gray-100 dark:divide-gray-800">
            {deliveries.queue.map((q) => (
              <li key={q.userId} className="py-2.5 flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between min-w-0">
                <span className="font-mono text-xs break-all text-gray-700 dark:text-gray-300">{q.email ?? `#${q.userId}`}</span>
                <span className="text-xs text-gray-500 dark:text-gray-400 tabular-nums">
                  글 {q.posts}건 · {q.attempts > 0 ? <span className="text-red-600 dark:text-red-400">실패 {q.attempts}회</span> : '시도 전'} · {formatLocalDateTime(q.since)}부터
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card className="p-4 sm:p-6">
        <CardHead title="글별 도달" meta="최근 알림 30건 · 명" />
        {!deliveries ? null : deliveries.posts.length === 0 ? (
          <EmptyNote>알림을 보낸 글이 없습니다.</EmptyNote>
        ) : (
          <ul className="divide-y divide-gray-100 dark:divide-gray-800">
            {deliveries.posts.map((p) => (
              <li key={p.postId} className="py-2.5 flex flex-col gap-1 sm:flex-row sm:items-baseline sm:gap-4 min-w-0">
                <div className="min-w-0 flex-1">
                  <span className="mr-1.5 text-xs text-gray-500 dark:text-gray-400">{p.boardType === 'notice' && p.category ? p.category : getBoardLabel(p.boardType)}</span>
                  <span className="text-sm text-gray-900 dark:text-gray-100 break-words">{p.title}</span>
                </div>
                <div className="shrink-0 flex flex-wrap gap-x-3 text-xs tabular-nums text-gray-500 dark:text-gray-400">
                  <span>발송 <b className="text-gray-900 dark:text-gray-100">{p.sent}</b></span>
                  <span className={p.failed > 0 ? 'text-red-600 dark:text-red-400' : ''}>실패 {p.failed}</span>
                  <span>생략 {p.skipped}</span>
                  <span className={p.queued > 0 ? 'text-azure-700 dark:text-azure-300' : ''}>대기 {p.queued}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card className="p-4 sm:p-6">
        <CardHead title="발송 기록" meta={log ? <>{log.total.toLocaleString('ko-KR')}통 중 {log.rows.length.toLocaleString('ko-KR')}통 표시</> : undefined} />
        <form onSubmit={apply} className="mb-3 grid grid-cols-2 gap-2 md:grid-cols-[1fr_7rem_8rem_9.5rem_9.5rem_auto]">
          <input type="search" value={draft.user} onChange={(e) => set('user', e.target.value)} placeholder="이메일" className={`${INPUT} col-span-2 md:col-span-1`} />
          <select value={draft.status} onChange={(e) => set('status', e.target.value)} className={INPUT} aria-label="상태">
            <option value="">상태 전체</option>
            <option value="sent">발송</option>
            <option value="failed">실패</option>
            <option value="skipped">생략</option>
          </select>
          <select value={draft.type} onChange={(e) => set('type', e.target.value)} className={INPUT} aria-label="종류">
            <option value="">종류 전체</option>
            <option value="live">새 글</option>
            <option value="backlog">다음 날</option>
            <option value="renewal_reminder">갱신 안내</option>
          </select>
          <input type="date" value={draft.from} onChange={(e) => set('from', e.target.value)} className={INPUT} aria-label="시작일" />
          <input type="date" value={draft.to} onChange={(e) => set('to', e.target.value)} className={INPUT} aria-label="종료일" />
          <div className="col-span-2 md:col-span-1 flex gap-2">
            <button type="submit" className={BUTTON_GHOST}>조회</button>
            {filtered && <button type="button" onClick={reset} className={BUTTON_GHOST}>초기화</button>}
          </div>
        </form>

        {!log ? null : log.rows.length === 0 ? (
          <EmptyNote>{filtered ? '조건에 맞는 메일이 없습니다.' : '발송 기록 없음'}</EmptyNote>
        ) : (
          <>
            {/* md 이상: 표 */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-gray-200 dark:border-gray-800">
                    <th className={`${TH} w-[1%]`}>시각</th>
                    <th className={TH}>받는 사람</th>
                    <th className={`${TH} w-[1%]`}>종류</th>
                    <th className={`${TH} w-[1%] text-right`}>글</th>
                    <th className={`${TH} pr-0`}>결과</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                  {log.rows.map((m) => {
                    const status = EMAIL_STATUS[m.status] ?? { label: m.status, tone: 'gray' as const };
                    return (
                      <tr key={m.id}>
                        <td className="py-2 pr-4 whitespace-nowrap text-xs text-gray-500 dark:text-gray-400 tabular-nums">{formatLocalDateTime(m.sentAt)}</td>
                        <td className="py-2 pr-4 font-mono text-xs break-all text-gray-700 dark:text-gray-300">{m.email ?? `#${m.userId}`}</td>
                        <td className="py-2 pr-4 whitespace-nowrap text-xs text-gray-600 dark:text-gray-300">{EMAIL_TYPE[m.type] ?? m.type}</td>
                        <td className="py-2 pr-4 text-right text-xs tabular-nums">{m.posts || '-'}</td>
                        <td className="py-2 text-xs">
                          <Badge tone={status.tone}>{status.label}</Badge>
                          {m.errorLabel && <span className="ml-1.5 text-red-600 dark:text-red-400 break-words">{m.errorLabel}{m.errorDetail && ` — ${m.errorDetail}`}</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* md 미만: 줄마다 */}
            <ul className="md:hidden divide-y divide-gray-100 dark:divide-gray-800">
              {log.rows.map((m) => {
                const status = EMAIL_STATUS[m.status] ?? { label: m.status, tone: 'gray' as const };
                return (
                  <li key={m.id} className="py-2.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-gray-500 dark:text-gray-400 tabular-nums">
                      <span>{formatLocalDateTime(m.sentAt)}</span>
                      <span>{EMAIL_TYPE[m.type] ?? m.type}{m.posts > 0 && ` · 글 ${m.posts}건`}</span>
                      <Badge tone={status.tone}>{status.label}</Badge>
                    </div>
                    <div className="mt-1 font-mono text-xs break-all text-gray-700 dark:text-gray-300">{m.email ?? `#${m.userId}`}</div>
                    {m.errorLabel && <p className="mt-1 text-xs text-red-600 dark:text-red-400 break-words">{m.errorLabel}{m.errorDetail && ` — ${m.errorDetail}`}</p>}
                  </li>
                );
              })}
            </ul>

            {log.rows.length < log.total && (
              <div className="mt-3 flex justify-center">
                <button onClick={loadMore} disabled={loadingMore} className={BUTTON_GHOST}>
                  {loadingMore ? '불러오는 중...' : `더 보기 (${(log.total - log.rows.length).toLocaleString('ko-KR')}통 남음)`}
                </button>
              </div>
            )}
          </>
        )}
      </Card>
    </div>
  );
}
