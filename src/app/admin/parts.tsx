'use client';

import type { ReactNode } from 'react';
import { Card } from '@/components/ui';
import { formatLocalDateTime } from '@/lib/format';

// 관리자 탭들이 같이 쓰는 조각. 색·크기는 원래 각 탭에 있던 것을 그대로 옮겼다.

// 필터 칩. 숫자는 그 칩을 누르면 남는 건수다.
export function FilterChip({ active, label, count, onClick }: { active: boolean; label: string; count?: number; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      aria-pressed={active}
      className={`text-xs px-2.5 py-1 rounded-full border transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
        active
          ? 'bg-gray-900 text-white border-gray-900 dark:bg-gray-100 dark:text-gray-900 dark:border-gray-100'
          : 'bg-white text-gray-600 border-gray-200 hover:border-gray-400 dark:bg-gray-900 dark:text-gray-400 dark:border-gray-700 dark:hover:border-gray-500'
      }`}
    >
      {label}
      {count !== undefined && <> <span className={`tabular-nums ${active ? 'opacity-70' : 'text-gray-400 dark:text-gray-500'}`}>{count}</span></>}
    </button>
  );
}

// 접힌 카드. 제목 줄을 누르면 펼쳐진다 — 로그는 필요할 때만 본다.
export function Folded({ title, meta, children }: { title: string; meta?: ReactNode; children: ReactNode }) {
  return (
    <Card>
      <details className="group">
        <summary className="flex items-center justify-between gap-3 px-4 sm:px-6 py-4 cursor-pointer select-none list-none [&::-webkit-details-marker]:hidden">
          <span className="text-base font-semibold text-gray-900 dark:text-gray-100">{title}</span>
          <span className="flex items-center gap-3 text-xs text-gray-500 dark:text-gray-400">
            {meta}
            <svg className="w-4 h-4 text-gray-400 transition-transform group-open:rotate-180" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <polyline points="6 9 12 15 18 9" />
            </svg>
          </span>
        </summary>
        <div className="px-4 sm:px-6 pb-6">{children}</div>
      </details>
    </Card>
  );
}

// 카드 머리: 제목과 오른쪽 부가 정보.
export function CardHead({ title, meta }: { title: string; meta?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 mb-3">
      <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">{title}</h2>
      {meta && <div className="text-xs text-gray-500 dark:text-gray-400 tabular-nums">{meta}</div>}
    </div>
  );
}

export function EmptyRow({ colSpan, children }: { colSpan: number; children: ReactNode }) {
  return <tr><td colSpan={colSpan} className="py-6 text-center text-sm text-gray-400 dark:text-gray-500">{children}</td></tr>;
}

export function EmptyNote({ children }: { children: ReactNode }) {
  return <p className="py-6 text-center text-sm text-gray-400 dark:text-gray-500">{children}</p>;
}

// 오늘이면 시각만, 아니면 날짜까지.
export function shortDateTime(value: string, now = new Date()): string {
  const full = formatLocalDateTime(value);
  const pad = (n: number) => String(n).padStart(2, '0');
  const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  return full.startsWith(today) ? full.slice(11) : full;
}

export function won(amount: number): string {
  return `${amount.toLocaleString('ko-KR')}원`;
}
