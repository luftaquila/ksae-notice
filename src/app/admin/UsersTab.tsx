'use client';

import { Fragment, useMemo, useState, type ReactNode } from 'react';
import { ALERT_CATEGORIES, CATEGORY_COLORS, getCategoryLabel } from '@/lib/constants';
import { formatCalendarDate } from '@/lib/format';
import { alertSummary, subscriptionState, type SubscriptionStateKey } from '@/lib/subscription/status';
import { endOfYear, renewalTargetYear } from '@/lib/subscription/period';
import { Badge, BUTTON_DANGER, BUTTON_DANGER_CONFIRM, BUTTON_ENABLE, BUTTON_GHOST, BUTTON_GRANT, Card, INPUT, Spinner, TH, TH_CENTER, type BadgeTone } from '@/components/ui';
import { SEAT_SOURCE } from './labels';
import { FilterChip } from './parts';
import UserDetailPanel from './UserDetail';
import type { RenewalStatus, UserAction, UserInfo } from './types';

// 유저 표. 모든 정보와 조작이 한 행에 보인다 — 접지 않는다.
//
// lg 이상은 진짜 <table> 이다: 열이 표 전체에서 정렬되고(행마다 그리드를 따로 두면 행끼리
// 어긋난다), 좁은 열은 w-[1%] 로 내용 폭만 차지하고, 남는 폭은 알림 열이 가져간다. 구독 열은
// 배지 하나, 날짜는 "가입 / 구독" 열에 두 줄(가입일, 구독 만료일 또는 탈퇴일)로 모은다.
// lg 미만은 유저마다 카드 하나로 쌓는다 — 같은 정보를 세 줄에 나눠 담고 아무것도 숨기지 않는다.

const STATE_TONE: Record<SubscriptionStateKey, BadgeTone> = {
  active: 'blue',
  none: 'amber',
  expired: 'gray',
  withdrawn: 'gray',
};

// 필터는 모델 그대로 두 축이다. 구독 축의 칩은 합이 전체와 같고(탈퇴 포함), 알림 축의 칩은
// 선택된 구독 안에서 센다 — 이용 중을 고르면 켜짐·꺼짐·일시중지가 개요 카드의 수와 같다.
type Filter = 'all' | SubscriptionStateKey;
type AlertFilter = 'all' | 'on' | 'off' | 'paused';
// 갱신 시즌(개요의 갱신 패널과 같은 판정, 서버가 user.renewal 로 준다).
export type RenewalFilter = 'all' | RenewalStatus;
type Sort = 'expiry' | 'joined' | 'name';

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: '전체' },
  { id: 'active', label: '이용 중' },
  { id: 'none', label: '구독 없음' },
  { id: 'expired', label: '만료' },
  { id: 'withdrawn', label: '탈퇴' },
];

const ALERT_FILTERS: { id: AlertFilter; label: string }[] = [
  { id: 'all', label: '전체' },
  { id: 'on', label: '켜짐' },
  { id: 'off', label: '꺼짐' },
  { id: 'paused', label: '일시중지' },
];

const RENEWAL_FILTERS: { id: RenewalFilter; label: string }[] = [
  { id: 'all', label: '전체' },
  { id: 'pending', label: '미갱신' },
  { id: 'renewed', label: '갱신' },
  { id: 'new', label: '내년 신규' },
];

// 확인을 한 번 더 받는 조작. 1년 부여·구독 해지는 결제 원장에 남지 않는 기간 변경이고, 삭제는 되돌릴 수 없다.
type Confirmable = 'grant_year' | 'revoke_period' | 'delete';

function alertKey(summary: { key: string }): Exclude<AlertFilter, 'all'> {
  if (summary.key === 'paused') return 'paused';
  if (summary.key === 'off') return 'off';
  return 'on';
}

const SORTS: { id: Sort; label: string }[] = [
  { id: 'expiry', label: '만료 임박순' },
  { id: 'joined', label: '최근 가입순' },
  { id: 'name', label: '이름순' },
];

const TD = 'py-3 pr-4 align-middle';

function FilterRow<T extends string>({
  label,
  items,
  counts,
  value,
  onChange,
}: {
  label: string;
  items: { id: T; label: string }[];
  counts: Record<T, number>;
  value: T;
  onChange: (id: T) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="w-8 text-xs text-gray-400 dark:text-gray-500">{label}</span>
      {items.map((f) => (
        <FilterChip key={f.id} active={value === f.id} label={f.label} count={counts[f.id]} onClick={() => onChange(f.id)} />
      ))}
    </div>
  );
}

function Avatar({ name, email, muted }: { name: string | null; email: string; muted: boolean }) {
  const initial = Array.from(name || email)[0] ?? '?';
  return (
    <span
      className={`w-8 h-8 shrink-0 rounded-full text-xs font-semibold flex items-center justify-center ${
        muted
          ? 'bg-gray-100 text-gray-400 dark:bg-gray-800 dark:text-gray-600'
          : 'bg-azure-100 text-azure-700 dark:bg-azure-500/20 dark:text-azure-300'
      }`}
      aria-hidden="true"
    >
      {initial}
    </span>
  );
}

export default function UsersTab({
  users,
  maxSubscribers,
  renewalOpenMonth,
  adminEmail,
  renewalFilter,
  onRenewalFilter,
  onPatch,
}: {
  users: UserInfo[];
  // null = 정원 없음
  maxSubscribers: number | null;
  renewalOpenMonth: number;
  adminEmail: string | null;
  // 개요의 갱신 패널에서 바꿀 수 있도록 부모가 쥔다.
  renewalFilter: RenewalFilter;
  onRenewalFilter: (value: RenewalFilter) => void;
  onPatch: (userId: number, action: UserAction, category?: string) => Promise<string | null>;
}) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [alertFilter, setAlertFilter] = useState<AlertFilter>('all');
  const [sort, setSort] = useState<Sort>('expiry');
  // 진행 중인 조작 하나. `${userId}:${action}:${category}` 로 어느 칩·버튼인지 가린다.
  const [busy, setBusy] = useState<string | null>(null);
  const [rowError, setRowError] = useState<{ userId: number; message: string } | null>(null);
  const [confirming, setConfirming] = useState<{ userId: number; action: Confirmable } | null>(null);
  // 펼친 상세 하나와, 그 사람에게 조작한 횟수(바뀌면 상세를 다시 읽는다).
  const [openDetail, setOpenDetail] = useState<number | null>(null);
  const [detailVersion, setDetailVersion] = useState(0);

  const rows = useMemo(() => users.map((user) => {
    const state = subscriptionState({ deletedAt: user.deletedAt, subscriptionExpiresAt: user.subscriptionExpiresAt });
    const activeCount = user.alerts.filter((a) => a.isActive).length;
    const summary = alertSummary({ activeCount, total: ALERT_CATEGORIES.length, paused: !!user.alertsPausedAt });
    return { user, state, activeCount, summary };
  }), [users]);

  const seats = rows.filter((r) => r.state.holdsSeat).length;
  const recipients = rows.filter((r) => r.state.holdsSeat && r.summary.delivering).length;

  // 검색어에 걸린 행. 칩의 숫자는 이 위에서 센다 — 누르면 몇 명이 남는지가 곧 그 숫자다.
  const searched = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => (r.user.name || '').toLowerCase().includes(q) || r.user.email.toLowerCase().includes(q));
  }, [rows, query]);

  const counts = useMemo(() => {
    const c: Record<Filter, number> = { all: searched.length, active: 0, none: 0, expired: 0, withdrawn: 0 };
    for (const r of searched) c[r.state.key] += 1;
    return c;
  }, [searched]);

  const bySubscription = useMemo(
    () => (filter === 'all' ? searched : searched.filter((r) => r.state.key === filter)),
    [searched, filter],
  );

  const renewalCounts = useMemo(() => {
    const c: Record<RenewalFilter, number> = { all: bySubscription.length, pending: 0, renewed: 0, new: 0 };
    for (const r of bySubscription) if (r.user.renewal) c[r.user.renewal] += 1;
    return c;
  }, [bySubscription]);

  const byRenewal = useMemo(
    () => (renewalFilter === 'all' ? bySubscription : bySubscription.filter((r) => r.user.renewal === renewalFilter)),
    [bySubscription, renewalFilter],
  );

  const alertCounts = useMemo(() => {
    const c: Record<AlertFilter, number> = { all: byRenewal.length, on: 0, off: 0, paused: 0 };
    for (const r of byRenewal) c[alertKey(r.summary)] += 1;
    return c;
  }, [byRenewal]);

  const visible = useMemo(() => {
    const list = alertFilter === 'all' ? [...byRenewal] : byRenewal.filter((r) => alertKey(r.summary) === alertFilter);
    list.sort((a, b) => {
      if (sort === 'name') return (a.user.name || a.user.email).localeCompare(b.user.name || b.user.email, 'ko');
      if (sort === 'joined') return b.user.createdAt.localeCompare(a.user.createdAt);
      // 만료 임박순: 기간 있는 사람이 먼저, 가까운 날짜부터. 기간 없는 사람은 뒤에.
      const ae = a.user.subscriptionExpiresAt;
      const be = b.user.subscriptionExpiresAt;
      if (ae && be) return ae.localeCompare(be);
      if (ae) return -1;
      if (be) return 1;
      return b.user.createdAt.localeCompare(a.user.createdAt);
    });
    return list;
  }, [byRenewal, alertFilter, sort]);

  const act = async (userId: number, action: UserAction, category?: string) => {
    setBusy(`${userId}:${action}:${category ?? ''}`);
    setRowError(null);
    const message = await onPatch(userId, action, category);
    if (message) setRowError({ userId, message });
    setBusy(null);
    if (!message && confirming?.userId === userId) setConfirming(null);
    if (openDetail === userId) setDetailVersion((v) => v + 1);
  };

  // 확인 문구. 1년 부여는 서버와 같은 규칙(lib/subscription/period)으로 새 만료일을 미리 보여 준다.
  const confirmText = (user: UserInfo, action: Confirmable): string => {
    const current = user.subscriptionExpiresAt ? formatCalendarDate(user.subscriptionExpiresAt) : '없음';
    if (action === 'grant_year') {
      const next = formatCalendarDate(endOfYear(renewalTargetYear(new Date(), user.subscriptionExpiresAt, renewalOpenMonth)));
      return `만료일 ${current} → ${next}. 결제 없이 부여합니다.`;
    }
    if (action === 'revoke_period') return `만료일 ${current} → 없음. 결제는 취소되지 않습니다.`;
    return '탈퇴 처리하고 구독을 해지합니다.';
  };
  const CONFIRM_LABEL: Record<Confirmable, string> = { grant_year: '부여 확정', revoke_period: '해지 확정', delete: '삭제 확정' };

  const isBusy = (userId: number, action: UserAction, category?: string) =>
    busy === `${userId}:${action}:${category ?? ''}`;

  // 칩이 곧 켬/끔 버튼이다. 여덟 칩은 모든 행에서 같은 자리에 선다 — 요약을 칩 앞에 달면 그 행만
  // 칩이 밀려 열이 어긋난다. 모두 꺼짐은 회색 칩 여덟 개와 초록 "알림 모두 켜기" 버튼이 말하고,
  // 칩으로 드러나지 않는 일시중지만 칩 뒤에 글자로 붙인다.
  const chips = (user: UserInfo, paused: boolean): ReactNode => (
    <>
      {ALERT_CATEGORIES.map((cat) => {
        const on = user.alerts.find((a) => a.category === cat.id)?.isActive === 1;
        const name = getCategoryLabel(cat.id);
        const pending = isBusy(user.id, on ? 'disable_alert' : 'enable_alert', cat.id);
        return (
          <button
            key={cat.id}
            onClick={() => act(user.id, on ? 'disable_alert' : 'enable_alert', cat.id)}
            disabled={busy !== null}
            title={on ? '끄기' : '켜기'}
            className={`inline-flex items-center min-h-9 px-2.5 text-xs lg:min-h-0 lg:px-1.5 lg:py-0.5 lg:text-[11px] rounded transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 disabled:cursor-wait ${pending ? 'animate-pulse' : ''} ${
              on
                ? (CATEGORY_COLORS[name]?.chipHover || 'bg-blue-100 text-blue-700 hover:bg-blue-200')
                : 'bg-gray-100 text-gray-400 hover:bg-gray-200 active:bg-gray-200 dark:bg-gray-800 dark:text-gray-500 dark:hover:bg-gray-700 dark:active:bg-gray-700'
            }`}
          >
            {name}
          </button>
        );
      })}
      {paused && <span className="ml-1 text-[11px] font-medium text-amber-600 dark:text-amber-400 whitespace-nowrap">일시중지</span>}
    </>
  );

  // 구독 버튼은 좌석이 있는지로 고른다. 만료된 기간은 좌석이 아니므로 해지가 아니라 부여를 띄운다.
  // 두 면은 폭을 맞춘다 — 글자 수가 달라 면이 바뀌면 옆의 삭제 버튼이 행마다 밀린다.
  const actions = (user: UserInfo, holdsSeat: boolean, isAdmin: boolean): ReactNode => {
    if (confirming?.userId === user.id) {
      const action = confirming.action;
      return (
        <>
          <span className={`text-xs whitespace-normal ${action === 'grant_year' ? 'text-azure-700 dark:text-azure-300' : 'text-red-600 dark:text-red-400'}`}>{confirmText(user, action)}</span>
          <button onClick={() => act(user.id, action)} disabled={busy !== null} className={action === 'grant_year' ? BUTTON_GRANT : BUTTON_DANGER_CONFIRM}>
            {isBusy(user.id, action) ? '처리 중...' : CONFIRM_LABEL[action]}
          </button>
          <button onClick={() => setConfirming(null)} disabled={busy !== null} className={BUTTON_GHOST}>취소</button>
        </>
      );
    }
    return (
      <>
        {user.alerts.some((a) => a.isActive) ? (
          <button onClick={() => act(user.id, 'disable_all_alerts')} disabled={busy !== null} className={BUTTON_DANGER}>
            {isBusy(user.id, 'disable_all_alerts') ? '처리 중...' : '알림 모두 끄기'}
          </button>
        ) : (
          <button onClick={() => act(user.id, 'enable_all_alerts')} disabled={busy !== null} className={BUTTON_ENABLE}>
            {isBusy(user.id, 'enable_all_alerts') ? '처리 중...' : '알림 모두 켜기'}
          </button>
        )}
        {holdsSeat ? (
          <button onClick={() => setConfirming({ userId: user.id, action: 'revoke_period' })} disabled={busy !== null} className={`${BUTTON_DANGER} min-w-[4.75rem]`}>
            구독 해지
          </button>
        ) : (
          <button onClick={() => setConfirming({ userId: user.id, action: 'grant_year' })} disabled={busy !== null} className={`${BUTTON_GRANT} min-w-[4.75rem]`}>
            1년 부여
          </button>
        )}
        {isAdmin ? (
          <span className="text-xs text-gray-400 dark:text-gray-500 px-1" title="관리자 본인은 삭제할 수 없습니다">본인</span>
        ) : (
          <button onClick={() => setConfirming({ userId: user.id, action: 'delete' })} disabled={busy !== null} className={BUTTON_DANGER}>삭제</button>
        )}
      </>
    );
  };

  const detailButton = (user: UserInfo) => (
    <button
      onClick={() => setOpenDetail((id) => (id === user.id ? null : user.id))}
      aria-expanded={openDetail === user.id}
      className={BUTTON_GHOST}
    >
      {openDetail === user.id ? '상세 닫기' : '상세'}
    </button>
  );

  // 상태 배지 옆에 붙는 표시: 좌석 출처(결제가 아닐 때), 주소 연속 실패, 큐 대기.
  const marks = (user: UserInfo, holdsSeat: boolean): ReactNode => (
    <>
      {holdsSeat && user.seatSource && user.seatSource !== 'paid' && (
        <Badge tone={SEAT_SOURCE[user.seatSource].tone}>{SEAT_SOURCE[user.seatSource].label}</Badge>
      )}
      {user.failing && <Badge tone="red">주소 실패</Badge>}
      {user.queued && <Badge tone="blue">대기</Badge>}
    </>
  );

  // 가입일 다음 줄의 날짜: 구독 만료일, 탈퇴했으면 괄호 친 탈퇴일 — 열 머리가 "가입 / 구독" 이라
  // 맨 날짜는 구독 만료일로 읽히고, 괄호는 그 자리의 다른 날짜(탈퇴 배지가 옆에 있다)다.
  const subscriptionDate = (user: UserInfo, withdrawn: boolean) =>
    withdrawn && user.deletedAt
      ? `(${formatCalendarDate(user.deletedAt)})`
      : user.subscriptionExpiresAt
        ? formatCalendarDate(user.subscriptionExpiresAt)
        : null;

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-baseline gap-3">
          <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">유저</h2>
          <span className="text-sm text-gray-500 dark:text-gray-400 tabular-nums">
            구독자 <b className="text-gray-900 dark:text-gray-100">{seats}</b> / {maxSubscribers === null ? '무제한' : maxSubscribers || '-'} · 수신인 <b className="text-gray-900 dark:text-gray-100">{recipients}</b>
          </span>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="이름·이메일 검색"
            className={`${INPUT} sm:w-64`}
          />
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} className={`${INPUT} sm:w-36`}>
            {SORTS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
        </div>
      </div>

      <div className="space-y-2">
        <FilterRow label="구독" items={FILTERS} counts={counts} value={filter} onChange={setFilter} />
        <FilterRow label="갱신" items={RENEWAL_FILTERS} counts={renewalCounts} value={renewalFilter} onChange={onRenewalFilter} />
        <FilterRow label="알림" items={ALERT_FILTERS} counts={alertCounts} value={alertFilter} onChange={setAlertFilter} />
      </div>

      {visible.length === 0 && (
        <Card className="py-10 text-center text-sm text-gray-400 dark:text-gray-500">
          {query ? '검색 결과가 없습니다.' : '해당하는 유저가 없습니다.'}
        </Card>
      )}

      {/* lg 이상: 표 */}
      {visible.length > 0 && (
        <Card className="hidden lg:block">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-200 dark:border-gray-800">
                <th className={`${TH} pl-4 pt-3 w-[1%]`}>유저</th>
                <th className={`${TH_CENTER} pt-3 w-[1%]`}>구독</th>
                <th className={`${TH} pt-3`}>알림</th>
                <th className={`${TH} pt-3 w-[1%] text-right`}>발송 / 생략 / 실패</th>
                <th className={`${TH_CENTER} pt-3 w-[1%]`}>가입 / 구독</th>
                <th className={`${TH} pt-3 pr-4 w-[1%]`}>관리</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
              {visible.map(({ user, state, summary }) => {
                const withdrawn = state.key === 'withdrawn';
                const isAdmin = user.email === adminEmail;
                const muted = withdrawn ? 'text-gray-400 dark:text-gray-600' : '';
                const rowBusy = busy?.startsWith(`${user.id}:`) ?? false;
                const date = subscriptionDate(user, withdrawn);
                const detailOpen = openDetail === user.id;
                return (
                  <Fragment key={user.id}>
                  <tr className={`${rowBusy ? 'opacity-70' : ''} ${detailOpen ? 'bg-gray-50 dark:bg-gray-800/40' : ''} transition-opacity`}>
                    <td className={`${TD} pl-4 whitespace-nowrap`}>
                      <div className="flex items-center gap-3">
                        <Avatar name={user.name} email={user.email} muted={withdrawn} />
                        <div className="min-w-0 max-w-[16rem]">
                          <div className={`font-medium truncate ${muted || 'text-gray-900 dark:text-gray-100'}`}>
                            {user.name || <span className="text-gray-400 dark:text-gray-500">이름 없음</span>}
                            {isAdmin && <Badge tone="blue" className="ml-1.5">관리자</Badge>}
                          </div>
                          <div className={`text-xs font-mono truncate ${muted || 'text-gray-500 dark:text-gray-400'}`} title={user.email}>{user.email}</div>
                        </div>
                      </div>
                    </td>
                    <td className={`${TD} whitespace-nowrap text-center`}>
                      <div className="flex flex-col items-center gap-1">
                        <Badge tone={STATE_TONE[state.key]}>{state.label}</Badge>
                        {marks(user, state.holdsSeat)}
                      </div>
                    </td>
                    <td className={TD}>
                      {withdrawn ? (
                        <span className="text-xs text-gray-400 dark:text-gray-600">-</span>
                      ) : (
                        <div className="flex flex-wrap items-center gap-1">{chips(user, summary.key === 'paused')}</div>
                      )}
                    </td>
                    <td className={`${TD} whitespace-nowrap text-right tabular-nums ${muted}`}>
                      {user.emailsSent}
                      <span className="text-gray-400 dark:text-gray-500">{' / '}{user.emailsSkipped}{' / '}</span>
                      <span className={user.emailsFailed > 0 ? 'text-red-600 dark:text-red-400' : 'text-gray-400 dark:text-gray-500'}>{user.emailsFailed}</span>
                    </td>
                    <td className={`${TD} whitespace-nowrap text-center text-xs tabular-nums ${muted || 'text-gray-500 dark:text-gray-400'}`}>
                      <div>{formatCalendarDate(user.createdAt)}</div>
                      {date && <div className="mt-0.5">{date}</div>}
                    </td>
                    <td className={`${TD} pr-4 whitespace-nowrap`}>
                      <div className={`flex items-center gap-1.5 ${confirming?.userId === user.id ? 'max-w-[22rem] flex-wrap' : ''}`}>
                        {!withdrawn && actions(user, state.holdsSeat, isAdmin)}
                        {detailButton(user)}
                        {rowBusy && <Spinner />}
                      </div>
                      {rowError?.userId === user.id && (
                        <p className="mt-1.5 text-xs text-red-600 dark:text-red-400 whitespace-normal max-w-[16rem]">{rowError.message}</p>
                      )}
                    </td>
                  </tr>
                  {detailOpen && (
                    <tr className="bg-gray-50 dark:bg-gray-800/40">
                      <td colSpan={6} className="px-4 py-3"><UserDetailPanel userId={user.id} version={detailVersion} /></td>
                    </tr>
                  )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </Card>
      )}

      {/* lg 미만: 유저마다 카드 */}
      {visible.length > 0 && (
        <div className="lg:hidden space-y-3">
          {visible.map(({ user, state, summary }) => {
            const withdrawn = state.key === 'withdrawn';
            const isAdmin = user.email === adminEmail;
            const muted = withdrawn ? 'text-gray-400 dark:text-gray-600' : '';
            const rowBusy = busy?.startsWith(`${user.id}:`) ?? false;
            const date = subscriptionDate(user, withdrawn);
            return (
              <Card key={user.id} className={`p-4 space-y-3 ${rowBusy ? 'opacity-70' : ''} transition-opacity`}>
                <div className="flex items-start gap-3">
                  <Avatar name={user.name} email={user.email} muted={withdrawn} />
                  <div className="min-w-0 flex-1">
                    <div className={`text-sm font-medium truncate ${muted || 'text-gray-900 dark:text-gray-100'}`}>
                      {user.name || <span className="text-gray-400 dark:text-gray-500">이름 없음</span>}
                      {isAdmin && <Badge tone="blue" className="ml-1.5">관리자</Badge>}
                    </div>
                    <div className={`text-xs font-mono break-all ${muted || 'text-gray-500 dark:text-gray-400'}`}>{user.email}</div>
                  </div>
                  <div className="shrink-0 flex flex-col items-end gap-1">
                    <Badge tone={STATE_TONE[state.key]}>{state.label}</Badge>
                    {marks(user, state.holdsSeat)}
                  </div>
                </div>

                {!withdrawn && (
                  <div className="flex flex-wrap items-center gap-1.5">{chips(user, summary.key === 'paused')}</div>
                )}

                <div className={`text-xs tabular-nums ${muted || 'text-gray-500 dark:text-gray-400'}`}>
                  가입 {formatCalendarDate(user.createdAt)}
                  {date && <> · 구독 {date}</>}
                  {' '}· 발송 {user.emailsSent} · 생략 {user.emailsSkipped}
                  {user.emailsFailed > 0 && <span className="text-red-600 dark:text-red-400"> · 실패 {user.emailsFailed}</span>}
                </div>

                <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-gray-100 dark:border-gray-800">
                  {!withdrawn && actions(user, state.holdsSeat, isAdmin)}
                  {detailButton(user)}
                  {rowBusy && <Spinner />}
                </div>
                {rowError?.userId === user.id && (
                  <p className="text-xs text-red-600 dark:text-red-400">{rowError.message}</p>
                )}
                {openDetail === user.id && (
                  <div className="pt-2 border-t border-gray-100 dark:border-gray-800">
                    <UserDetailPanel userId={user.id} version={detailVersion} />
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
