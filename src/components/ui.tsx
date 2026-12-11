'use client';

import type { ReactNode } from 'react';

// 대시보드와 관리자 화면이 같이 쓰는 작은 조각들. 색과 크기를 한 곳에서 정한다.

export const BUTTON_PRIMARY =
  'text-sm px-4 py-2 rounded-lg text-white bg-blue-600 hover:bg-blue-700 active:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';
export const BUTTON_GHOST =
  'text-xs px-3 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 text-gray-500 dark:text-gray-400 hover:border-blue-300 hover:text-blue-500 active:border-blue-300 active:text-blue-500 dark:hover:border-blue-500/50 dark:hover:text-blue-400 dark:active:border-blue-500/50 dark:active:text-blue-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';
export const BUTTON_DANGER =
  'text-xs px-3 py-1.5 rounded-lg border border-gray-200 dark:border-gray-700 text-gray-500 dark:text-gray-400 hover:border-red-300 hover:text-red-500 active:border-red-300 active:text-red-500 dark:hover:border-red-500/50 dark:hover:text-red-400 dark:active:border-red-500/50 dark:active:text-red-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:ring-offset-2 transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';
// 되돌릴 수 없는 조작의 두 번째 확인. BUTTON_DANGER 보다 한 단계 짙다.
export const BUTTON_DANGER_CONFIRM =
  'text-xs px-3 py-1.5 rounded-lg border border-red-300 dark:border-red-500/50 bg-red-50 dark:bg-red-500/10 text-red-700 dark:text-red-400 font-medium hover:bg-red-100 active:bg-red-100 dark:hover:bg-red-500/20 dark:active:bg-red-500/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:ring-offset-2 transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';
// 관리자 유저 표에서 토글의 채우는 면(알림 모두 켜기, 1년 부여). 거두는 면은 BUTTON_DANGER 로
// 조용하게 두고 이쪽만 색을 채운다 — 대부분의 행은 거두는 면이라, 상태가 다른 행만 색으로 보인다.
export const BUTTON_ENABLE =
  'text-xs px-3 py-1.5 rounded-lg border border-green-200 dark:border-green-500/30 bg-green-50 dark:bg-green-500/10 text-green-700 dark:text-green-400 hover:bg-green-100 hover:border-green-300 active:bg-green-100 active:border-green-300 dark:hover:bg-green-500/20 dark:hover:border-green-500/50 dark:active:bg-green-500/20 dark:active:border-green-500/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-500 focus-visible:ring-offset-2 transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';
export const BUTTON_GRANT =
  'text-xs px-3 py-1.5 rounded-lg border border-azure-200 dark:border-azure-500/30 bg-azure-50 dark:bg-azure-500/10 text-azure-700 dark:text-azure-300 hover:bg-azure-100 hover:border-azure-300 active:bg-azure-100 active:border-azure-300 dark:hover:bg-azure-500/20 dark:hover:border-azure-500/50 dark:active:bg-azure-500/20 dark:active:border-azure-500/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-azure-500 focus-visible:ring-offset-2 transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';
export const INPUT =
  'w-full px-3 py-2 border border-gray-300 dark:border-gray-700 rounded-lg text-sm bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-blue-500';

export type BadgeTone = 'gray' | 'blue' | 'green' | 'amber' | 'red';

const BADGE_TONE: Record<BadgeTone, string> = {
  gray: 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400',
  blue: 'bg-azure-50 text-azure-700 dark:bg-azure-500/15 dark:text-azure-300',
  green: 'bg-green-50 text-green-700 dark:bg-green-500/10 dark:text-green-400',
  amber: 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-400',
  red: 'bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-400',
};

export function Badge({ tone = 'gray', children, className = '' }: { tone?: BadgeTone; children: ReactNode; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap ${BADGE_TONE[tone]} ${className}`}>
      {children}
    </span>
  );
}

export function Spinner({ className = '' }: { className?: string }) {
  return (
    <svg className={`w-4 h-4 animate-spin text-gray-400 dark:text-gray-500 ${className}`} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 0 1 8-8v4a4 4 0 0 0-4 4H4z" />
    </svg>
  );
}

export function Skeleton({ className }: { className: string }) {
  return <div className={`animate-pulse rounded bg-gray-200 dark:bg-gray-800 ${className}`} />;
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div className={`bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-800 ${className}`}>
      {children}
    </div>
  );
}

// 표 헤더·셀. 관리자 화면의 표마다 같은 밀도로 찍힌다.
export const TH = 'pb-2 pr-4 text-left text-xs font-medium text-gray-500 dark:text-gray-400 whitespace-nowrap';
// 가운데 정렬 머리. `${TH} text-center` 로는 안 된다 — 생성된 CSS 에서 .text-left 가 .text-center
// 뒤에 나와 이긴다.
export const TH_CENTER = TH.replace('text-left', 'text-center');
export const TD = 'py-3 pr-4 align-top';
