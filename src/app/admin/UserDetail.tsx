'use client';

import { useEffect, useState } from 'react';
import { formatCalendarDate, formatLocalDateTime } from '@/lib/format';
import { Badge, Spinner } from '@/components/ui';
import { ADMIN_ACTION, EMAIL_STATUS, EMAIL_TYPE, SEAT_SOURCE, paymentMethod, paymentStatus } from './labels';
import { won } from './parts';
import type { UserDetail } from './types';

// 유저 한 사람의 상세. 유저 표의 그 행 밑(좁은 화면은 그 카드 안)에 펼쳐진다.
// version 이 바뀌면(그 사람에게 조작을 한 뒤) 다시 읽는다.
export default function UserDetailPanel({ userId, version }: { userId: number; version: number }) {
  const [detail, setDetail] = useState<UserDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/admin/users/${userId}`)
      .then(async (res) => {
        const data = await res.json().catch(() => null);
        if (cancelled) return;
        if (!res.ok || !data) setError('상세를 불러오지 못했습니다.');
        else {
          setDetail(data);
          setError(null);
        }
      })
      .catch(() => {
        if (!cancelled) setError('상세를 불러오지 못했습니다.');
      });
    return () => {
      cancelled = true;
    };
  }, [userId, version]);

  if (error) return <p className="text-xs text-red-600 dark:text-red-400">{error}</p>;
  if (!detail) return <div className="py-2"><Spinner /></div>;

  const { emails, payments, actions } = detail;
  const source = detail.seatSource ? SEAT_SOURCE[detail.seatSource] : null;
  const expiry = detail.user.expiresAt ? formatCalendarDate(detail.user.expiresAt) : null;

  return (
    <div className="grid gap-4 text-sm md:grid-cols-2 min-w-0">
      <section className="min-w-0">
        <h3 className="text-xs font-medium text-gray-500 dark:text-gray-400 mb-1.5">구독 · 메일</h3>
        <dl className="grid grid-cols-[5.5rem_1fr] gap-x-3 gap-y-1 text-xs tabular-nums">
          <dt className="text-gray-500 dark:text-gray-400">만료일</dt>
          <dd className="text-gray-900 dark:text-gray-100">
            {expiry ?? '-'}
            {source && <Badge tone={source.tone} className="ml-1.5">{source.label}</Badge>}
          </dd>
          <dt className="text-gray-500 dark:text-gray-400">마지막 발송</dt>
          <dd className="text-gray-900 dark:text-gray-100">{emails.lastSentAt ? formatLocalDateTime(emails.lastSentAt) : '-'}</dd>
          <dt className="text-gray-500 dark:text-gray-400">메일</dt>
          <dd className="text-gray-900 dark:text-gray-100">
            발송 {emails.sent} · 생략 {emails.skipped} · <span className={emails.failed > 0 ? 'text-red-600 dark:text-red-400' : ''}>실패 {emails.failed}</span>
            {emails.lastFailedAt && <span className="text-gray-500 dark:text-gray-400"> (마지막 {formatLocalDateTime(emails.lastFailedAt)})</span>}
          </dd>
          <dt className="text-gray-500 dark:text-gray-400">주소</dt>
          <dd>
            {emails.failing
              ? <Badge tone="red">{emails.failingStreak}통 연속 실패 · 주소 확인 필요</Badge>
              : <span className="text-gray-900 dark:text-gray-100">{emails.failingStreak > 0 ? `최근 ${emails.failingStreak}통 실패` : '이상 없음'}</span>}
          </dd>
          <dt className="text-gray-500 dark:text-gray-400">대기열</dt>
          <dd className="text-gray-900 dark:text-gray-100">
            {emails.queue
              ? <>글 {emails.queue.posts}건 · 시도 {emails.queue.attempts}회 · {formatLocalDateTime(emails.queue.since)}부터</>
              : '없음'}
          </dd>
        </dl>
      </section>

      <section className="min-w-0">
        <h3 className="text-xs font-medium text-gray-500 dark:text-gray-400 mb-1.5">결제</h3>
        {payments.length === 0 ? (
          <p className="text-xs text-gray-400 dark:text-gray-500">없음</p>
        ) : (
          <ul className="space-y-1 text-xs tabular-nums">
            {payments.map((p) => {
              const status = paymentStatus(p.status);
              return (
                <li key={p.orderId} className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="text-gray-900 dark:text-gray-100">{p.targetYear}년 · {won(p.amount)}{(p.method || p.amount === 0) && ` · ${paymentMethod(p.method, p.amount)}`}</span>
                  <Badge tone={status.tone}>{status.label}</Badge>
                  <span className="text-gray-500 dark:text-gray-400">
                    {formatLocalDateTime(p.approvedAt || p.createdAt)}
                    {p.cancelledAt && <> · 취소 {formatLocalDateTime(p.cancelledAt)}</>}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="min-w-0">
        <h3 className="text-xs font-medium text-gray-500 dark:text-gray-400 mb-1.5">관리자 기간 조작</h3>
        {actions.length === 0 ? (
          <p className="text-xs text-gray-400 dark:text-gray-500">없음</p>
        ) : (
          <ul className="space-y-1 text-xs tabular-nums">
            {actions.map((a) => (
              <li key={a.id} className="flex flex-wrap gap-x-2 gap-y-0.5">
                <span className="text-gray-500 dark:text-gray-400">{formatLocalDateTime(a.createdAt)}</span>
                <span className="font-medium text-gray-900 dark:text-gray-100">{ADMIN_ACTION[a.action] ?? a.action}</span>
                <span className="text-gray-700 dark:text-gray-300">
                  {a.beforeExpiresAt ? formatCalendarDate(a.beforeExpiresAt) : '없음'} → {a.afterExpiresAt ? formatCalendarDate(a.afterExpiresAt) : '없음'}
                </span>
                <span className="font-mono text-gray-500 dark:text-gray-400 break-all">{a.adminEmail ?? '-'}</span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="min-w-0">
        <h3 className="text-xs font-medium text-gray-500 dark:text-gray-400 mb-1.5">최근 메일</h3>
        {emails.recent.length === 0 ? (
          <p className="text-xs text-gray-400 dark:text-gray-500">없음</p>
        ) : (
          <ul className="space-y-1 text-xs tabular-nums">
            {emails.recent.map((m) => {
              const status = EMAIL_STATUS[m.status] ?? { label: m.status, tone: 'gray' as const };
              return (
                <li key={m.id} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                  <span className="text-gray-500 dark:text-gray-400">{formatLocalDateTime(m.sentAt)}</span>
                  <span className="text-gray-700 dark:text-gray-300">{EMAIL_TYPE[m.type] ?? m.type}{m.posts > 0 && ` · 글 ${m.posts}건`}</span>
                  <Badge tone={status.tone}>{status.label}</Badge>
                  {m.errorLabel && <span className="text-red-600 dark:text-red-400 break-words">{m.errorLabel}{m.errorDetail && ` — ${m.errorDetail}`}</span>}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
