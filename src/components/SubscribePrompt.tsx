'use client';

import { useEffect, useState } from 'react';
import { signIn, useSession } from 'next-auth/react';
import { subscriptionState } from '@/lib/subscription/status';
import { BUTTON_PRIMARY } from './ui';

// 목록 위 한 줄. 로그인하지 않은 사람과, 로그인했지만 구독하지 않은 사람에게만 보인다.
// 구독을 받지 않을 때(신규 접수 닫힘, 정원 다 참)는 눌러도 살 수 없으니 보이지 않는다.
// 가격은 /api/policy, 구독 여부는 /api/alerts 에서 읽는다 — 대시보드와 같은 값이다.
interface Props {
  // 신규 구독을 받는지. 메인이 이미 읽은 /api/stats 에서 온다. 아직 모르면 null.
  accepting: boolean | null;
}

export default function SubscribePrompt({ accepting }: Props) {
  const { status } = useSession();
  const [price, setPrice] = useState<{ price: number; free: boolean } | null>(null);
  // null = 아직 모름(로그인한 경우에만 읽는다)
  const [subscribed, setSubscribed] = useState<boolean | null>(null);

  useEffect(() => {
    fetch('/api/policy')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && typeof data.price === 'number') setPrice({ price: data.price, free: !!data.free });
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (status !== 'authenticated') return;
    fetch('/api/alerts')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!data) return;
        const state = subscriptionState({ deletedAt: null, subscriptionExpiresAt: data.expiresAt ?? null });
        setSubscribed(state.holdsSeat);
      })
      .catch(() => {});
  }, [status]);

  if (accepting !== true || !price || status === 'loading') return null;
  if (status === 'authenticated' && subscribed !== false) return null;

  const label = `구독하기 · ${price.free ? '무료' : `연 ${price.price.toLocaleString('ko-KR')}원`}`;

  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <p className="text-sm text-gray-700 dark:text-gray-300">대학생 자작자동차대회 공지를 메일로 받아보세요.</p>
      {status === 'authenticated' ? (
        <a href="/dashboard" className={BUTTON_PRIMARY}>
          {label}
        </a>
      ) : (
        <button type="button" onClick={() => signIn('google', { redirectTo: '/dashboard' })} className={BUTTON_PRIMARY}>
          {label}
        </button>
      )}
    </div>
  );
}
