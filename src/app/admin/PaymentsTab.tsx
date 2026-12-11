'use client';

import { Fragment, useCallback, useEffect, useState, type ReactNode } from 'react';
import { formatLocalDateTime } from '@/lib/format';
import { Badge, BUTTON_DANGER, BUTTON_GHOST, Card, INPUT, Spinner, TH } from '@/components/ui';
import { paymentMethod, paymentStatus } from './labels';
import { CardHead, FilterChip, won } from './parts';
import type { Payment, PaymentsPage, RefundEligibility, YearRevenue } from './types';

// 결제 내역. 서버에서 검색·필터·페이지를 나눠 받는다 — 예전에는 최근 200건만 받아 와서
// 그 밖의 주문은 찾을 수 없었다. md 이상은 표, md 미만은 주문마다 카드 하나.
// 취소는 prompt() 대신 그 자리에서 사유를 받고, 환불 규정에 맞는지 함께 보여 준다.

type Filter = 'all' | 'paid' | 'pending' | 'failed' | 'cancelled' | 'expired';
// 칩의 합은 전체와 같다 — 미완료(expired, 결제창을 열고 끝내지 않은 주문)도 칩이 있다.
const FILTERS: { id: Filter; label: string }[] = [
  { id: 'all', label: '전체' },
  { id: 'paid', label: '완료' },
  { id: 'pending', label: '진행 중' },
  { id: 'failed', label: '실패' },
  { id: 'cancelled', label: '취소' },
  { id: 'expired', label: '미완료' },
];

const PAGE_SIZE = 100;
const TD = 'py-3 pr-4 align-top';

type CancelResult = { error?: string; notice?: string };

export default function PaymentsTab({
  onCancel,
  onPendingCount,
}: {
  onCancel: (orderId: string, reason: string) => Promise<CancelResult>;
  // 탭 머리의 진행 중 건수
  onPendingCount: (count: number) => void;
}) {
  const [query, setQuery] = useState('');
  const [appliedQuery, setAppliedQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [page, setPage] = useState<PaymentsPage | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [cancelling, setCancelling] = useState<string | null>(null);
  const [reason, setReason] = useState('관리자 취소');
  const [busy, setBusy] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [rowMessage, setRowMessage] = useState<{ orderId: string; text: string; tone: 'error' | 'notice' } | null>(null);
  const [eligibility, setEligibility] = useState<{ orderId: string; value: RefundEligibility | null } | null>(null);

  const fetchPage = useCallback(async (q: string, status: Filter, offset: number): Promise<PaymentsPage | null> => {
    const params = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(offset) });
    if (q) params.set('q', q);
    if (status !== 'all') params.set('status', status);
    try {
      const res = await fetch(`/api/admin/payments?${params}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error);
      return data as PaymentsPage;
    } catch {
      return null;
    }
  }, []);

  // 첫 페이지를 다시 읽는다 (검색·필터를 바꿨거나 취소한 뒤).
  const reload = useCallback(async (q: string, status: Filter) => {
    const data = await fetchPage(q, status, 0);
    if (!data) {
      setLoadError('결제 내역을 불러오지 못했습니다.');
      return;
    }
    setLoadError(null);
    setPage(data);
    // 탭 머리의 숫자는 전체 기준이다 — 검색 중에는 counts 가 검색 결과의 것이라 건드리지 않는다.
    if (!q) onPendingCount(data.counts.pending ?? 0);
  }, [fetchPage, onPendingCount]);

  useEffect(() => {
    // 비동기로 읽어 온 값을 넣을 뿐, 렌더 중에 상태를 바꾸지 않는다.
    void reload(appliedQuery, filter);
  }, [reload, appliedQuery, filter]);

  const loadMore = async () => {
    if (!page) return;
    setLoadingMore(true);
    const data = await fetchPage(appliedQuery, filter, page.payments.length);
    setLoadingMore(false);
    if (!data) {
      setLoadError('결제 내역을 더 불러오지 못했습니다.');
      return;
    }
    setPage({ ...data, payments: [...page.payments, ...data.payments] });
  };

  const payments = page?.payments ?? [];
  const total = page?.total ?? 0;

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(text);
      setTimeout(() => setCopied((c) => (c === text ? null : c)), 1500);
    } catch {
      // 클립보드가 막힌 환경이면 번호는 그대로 읽을 수 있다.
    }
  };

  const openCancel = (p: Payment) => {
    setCancelling(p.orderId);
    setReason('관리자 취소');
    setRowMessage(null);
    setEligibility({ orderId: p.orderId, value: null });
    fetch(`/api/admin/payments/refund-check?orderId=${encodeURIComponent(p.orderId)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((value: RefundEligibility | null) => {
        setEligibility((cur) => (cur?.orderId === p.orderId ? { orderId: p.orderId, value } : cur));
      })
      .catch(() => {});
  };

  // 닫기는 폼과 함께 그 행의 메시지도 지운다 — 실패 문구가 폼이 사라진 뒤에도 남아 있었다.
  const closeCancel = () => {
    setCancelling(null);
    setRowMessage(null);
    setEligibility(null);
  };

  const confirmCancel = async (orderId: string) => {
    const text = reason.trim();
    if (!text) return;
    setBusy(orderId);
    setRowMessage(null);
    const result = await onCancel(orderId, text.slice(0, 100));
    setBusy(null);
    if (result.error) setRowMessage({ orderId, text: result.error, tone: 'error' });
    else {
      setCancelling(null);
      setEligibility(null);
      if (result.notice) setRowMessage({ orderId, text: result.notice, tone: 'notice' });
      await reload(appliedQuery, filter);
    }
  };

  const reasonOf = (p: Payment): ReactNode =>
    p.status === 'failed' && p.failReason ? (
      <span className="text-xs text-red-500 dark:text-red-400">{p.failReason}</span>
    ) : p.status === 'cancelled' && p.cancelReason ? (
      <span className="text-xs text-gray-400 dark:text-gray-500">{p.cancelReason}</span>
    ) : null;

  // 일시: 결제(승인) 시각, 취소된 주문은 그 아래 취소 시각까지.
  const when = (p: Payment): ReactNode => (
    <>
      <div>{formatLocalDateTime(p.approvedAt || p.createdAt)}</div>
      {p.cancelledAt && <div className="text-gray-400 dark:text-gray-500">취소 {formatLocalDateTime(p.cancelledAt)}</div>}
    </>
  );

  const copyable = (text: string, title: string, className = '') => (
    <button
      type="button"
      onClick={() => copy(text)}
      title={`${title} — 클릭하면 복사`}
      className={`font-mono text-[11px] text-gray-400 dark:text-gray-500 hover:text-gray-700 dark:hover:text-gray-200 cursor-pointer break-all text-left ${className}`}
    >
      {copied === text ? '복사됨' : text}
    </button>
  );

  // 0원 주문은 돌려줄 돈이 없다. 버튼과 확인 문구에서 "전액 취소" 를 쓰지 않는다.
  const cancelLabel = (p: Payment) => (p.amount > 0 ? '결제 취소' : '주문 취소');

  const cancelForm = (p: Payment): ReactNode => {
    const open = cancelling === p.orderId;
    const message = rowMessage?.orderId === p.orderId ? rowMessage : null;
    if (!open && !message) return null;
    return (
      <CancelPanel
        open={open}
        free={p.amount === 0}
        eligibility={eligibility?.orderId === p.orderId ? eligibility.value : null}
        reason={reason}
        onReason={setReason}
        busy={busy === p.orderId}
        message={message}
        onConfirm={() => confirmCancel(p.orderId)}
        onClose={closeCancel}
        onDismiss={() => setRowMessage(null)}
      />
    );
  };

  const search = (e: React.FormEvent) => {
    e.preventDefault();
    setAppliedQuery(query.trim());
  };

  return (
    <div className="space-y-4">
      {page && <RevenueCard revenue={page.revenue} />}

      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">결제 내역</h2>
            <p className="mt-0.5 text-xs text-gray-500 dark:text-gray-400 tabular-nums">
              {page ? <>{total.toLocaleString('ko-KR')}건 중 {payments.length.toLocaleString('ko-KR')}건 표시</> : '불러오는 중'}
              {appliedQuery && <> · &ldquo;{appliedQuery}&rdquo; 검색</>}
            </p>
          </div>
          <form onSubmit={search} className="flex gap-2">
            <input
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                if (!e.target.value) setAppliedQuery('');
              }}
              placeholder="이메일·주문번호"
              className={`${INPUT} sm:w-64`}
            />
            <button type="submit" className={`${BUTTON_GHOST} shrink-0 whitespace-nowrap`}>검색</button>
          </form>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {FILTERS.map((f) => (
            <FilterChip key={f.id} active={filter === f.id} label={f.label} count={page?.counts[f.id] ?? undefined} onClick={() => setFilter(f.id)} />
          ))}
        </div>
      </div>

      {loadError && <p className="text-xs text-red-600 dark:text-red-400">{loadError}</p>}

      {page && payments.length === 0 && (
        <Card className="py-10 text-center text-sm text-gray-400 dark:text-gray-500">
          {appliedQuery ? '검색 결과가 없습니다.' : '결제 내역이 없습니다.'}
        </Card>
      )}

      {/* md 이상: 표 */}
      {payments.length > 0 && (
        <Card className="hidden md:block overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-200 dark:border-gray-800">
                <th className={`${TH} pl-4 pt-3 w-[1%]`}>구매자</th>
                <th className={`${TH} pt-3 w-[1%]`}>연도</th>
                <th className={`${TH} pt-3 w-[1%] text-right`}>금액</th>
                <th className={`${TH} pt-3 w-[1%]`}>수단</th>
                <th className={`${TH} pt-3`}>상태</th>
                <th className={`${TH} pt-3 w-[1%]`}>일시</th>
                <th className={`${TH} pt-3 w-[1%]`}>주문번호 / TID</th>
                <th className={`${TH} pt-3 pr-4 w-[1%]`} />
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
              {payments.map((p) => {
                const status = paymentStatus(p.status);
                const muted = p.status === 'paid' || p.status === 'pending' ? '' : 'text-gray-400 dark:text-gray-500';
                const open = cancelling === p.orderId || rowMessage?.orderId === p.orderId;
                return (
                  <Fragment key={p.orderId}>
                    <tr className={open ? 'bg-gray-50 dark:bg-gray-800/40' : ''}>
                      <td className={`${TD} pl-4 whitespace-nowrap`}>
                        <div className={`font-mono text-xs truncate max-w-[16rem] ${muted}`} title={p.userEmail}>{p.userEmail}</div>
                      </td>
                      <td className={`${TD} whitespace-nowrap tabular-nums ${muted}`} title={p.goodsName}>{p.targetYear}년</td>
                      <td className={`${TD} whitespace-nowrap text-right tabular-nums ${muted || 'font-medium text-gray-900 dark:text-gray-100'}`}>
                        {won(p.amount)}
                      </td>
                      <td className={`${TD} whitespace-nowrap text-xs ${muted || 'text-gray-600 dark:text-gray-300'}`}>{paymentMethod(p.method, p.amount)}</td>
                      <td className={TD}>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <Badge tone={status.tone}>{status.label}</Badge>
                          {reasonOf(p)}
                        </div>
                      </td>
                      <td className={`${TD} whitespace-nowrap text-xs text-gray-500 dark:text-gray-400 tabular-nums`}>{when(p)}</td>
                      <td className={`${TD} whitespace-nowrap`}>
                        <div>{copyable(p.orderId, '주문번호', 'whitespace-nowrap')}</div>
                        {p.tid && <div>{copyable(p.tid, 'TID', 'whitespace-nowrap')}</div>}
                      </td>
                      <td className={`${TD} pr-4 whitespace-nowrap text-right`}>
                        {/* 폼이 열려도 버튼 자리는 남긴다 — 빼면 행 높이가 버튼만큼 줄어든다. */}
                        {p.status === 'paid' && (
                          <button
                            onClick={() => openCancel(p)}
                            disabled={busy !== null}
                            className={`${BUTTON_DANGER} ${cancelling === p.orderId ? 'invisible' : ''}`}
                          >
                            {cancelLabel(p)}
                          </button>
                        )}
                      </td>
                    </tr>
                    {open && (
                      <tr className="bg-gray-50 dark:bg-gray-800/40">
                        <td colSpan={8} className="px-4 py-3">{cancelForm(p)}</td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </Card>
      )}

      {/* md 미만: 주문마다 카드 */}
      {payments.length > 0 && (
        <div className="md:hidden space-y-3">
          {payments.map((p) => {
            const status = paymentStatus(p.status);
            const muted = p.status === 'paid' || p.status === 'pending' ? '' : 'text-gray-400 dark:text-gray-500';
            return (
              <Card key={p.orderId} className="p-4 space-y-2 min-w-0">
                <div className="flex items-start justify-between gap-3">
                  <div className={`min-w-0 font-mono text-xs break-all ${muted || 'text-gray-900 dark:text-gray-100'}`}>{p.userEmail}</div>
                  <Badge tone={status.tone} className="shrink-0">{status.label}</Badge>
                </div>
                <div className={`text-sm tabular-nums ${muted}`}>
                  <span className={muted || 'font-medium text-gray-900 dark:text-gray-100'}>{won(p.amount)}</span>
                  <span className="text-gray-400 dark:text-gray-500">{(p.method || p.amount === 0) && ` · ${paymentMethod(p.method, p.amount)}`}{' · '}{p.targetYear}년</span>
                </div>
                <div className="text-xs text-gray-500 dark:text-gray-400 tabular-nums">{when(p)}</div>
                {reasonOf(p) && <div>{reasonOf(p)}</div>}
                <div>{copyable(p.orderId, '주문번호')}</div>
                {p.tid && <div>{copyable(p.tid, 'TID')}</div>}
                {p.status === 'paid' && cancelling !== p.orderId && (
                  <button onClick={() => openCancel(p)} disabled={busy !== null} className={BUTTON_DANGER}>{cancelLabel(p)}</button>
                )}
                {cancelForm(p)}
              </Card>
            );
          })}
        </div>
      )}

      {page && payments.length < total && (
        <div className="flex justify-center">
          <button onClick={loadMore} disabled={loadingMore} className={BUTTON_GHOST}>
            {loadingMore ? '불러오는 중...' : `더 보기 (${(total - payments.length).toLocaleString('ko-KR')}건 남음)`}
          </button>
        </div>
      )}
    </div>
  );
}

// 구독 연도별 매출. 결제일이 아니라 "어느 해의 구독인가" 로 묶는다.
function RevenueCard({ revenue }: { revenue: YearRevenue[] }) {
  return (
    <Card className="p-4 sm:p-6">
      <CardHead title="연도별 매출" meta="구독 연도 기준 · 카드 결제" />
      {revenue.length === 0 ? (
        <p className="py-2 text-sm text-gray-400 dark:text-gray-500">승인된 결제가 없습니다.</p>
      ) : (
        <>
        {/* md 미만: 연도마다 두 줄 */}
        <ul className="md:hidden divide-y divide-gray-100 dark:divide-gray-800 text-sm tabular-nums">
          {revenue.map((y) => (
            <li key={y.targetYear} className="py-2">
              <div className="flex justify-between gap-3">
                <span className="font-medium text-gray-900 dark:text-gray-100">{y.targetYear}</span>
                <span className="font-semibold text-gray-900 dark:text-gray-100">{won(y.net)}</span>
              </div>
              <div className="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                결제 {won(y.paidAmount)}({y.paidCount}건)
                {y.refundedCount > 0 && <> · 환불 {won(y.refundedAmount)}({y.refundedCount}건)</>}
                {' '}· 갱신 {y.renewals}건 · 무료 {y.freeCount}건
              </div>
            </li>
          ))}
        </ul>
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-sm tabular-nums">
            <thead>
              <tr className="border-b border-gray-200 dark:border-gray-800">
                <th className={TH}>연도</th>
                <th className={`${TH} text-right`}>결제</th>
                <th className={`${TH} text-right`}>환불</th>
                <th className={`${TH} text-right`}>순매출</th>
                <th className={`${TH} text-right`}>갱신</th>
                <th className={`${TH} pr-0 text-right`}>무료</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
              {revenue.map((y) => (
                <tr key={y.targetYear}>
                  <td className="py-2 pr-4 font-medium text-gray-900 dark:text-gray-100">{y.targetYear}</td>
                  <td className="py-2 pr-4 text-right whitespace-nowrap">{won(y.paidAmount)} <span className="text-xs text-gray-400 dark:text-gray-500">{y.paidCount}건</span></td>
                  <td className="py-2 pr-4 text-right whitespace-nowrap">{y.refundedCount > 0 ? <>{won(y.refundedAmount)} <span className="text-xs text-gray-400 dark:text-gray-500">{y.refundedCount}건</span></> : '-'}</td>
                  <td className="py-2 pr-4 text-right whitespace-nowrap font-semibold text-gray-900 dark:text-gray-100">{won(y.net)}</td>
                  <td className="py-2 pr-4 text-right">{y.renewals}건</td>
                  <td className="py-2 text-right">{y.freeCount}건</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </>
      )}
    </Card>
  );
}

// 취소 패널. 표에서는 그 행 바로 아래 한 줄이다 — 환불 규정 판단과 문구는 왼쪽, 사유 입력과 버튼
// 둘은 오른쪽(취소 버튼이 있던 자리 밑). 좁은 화면(카드)에서는 한 줄씩 쌓인다.
export function CancelPanel({
  open,
  free,
  eligibility,
  reason,
  onReason,
  busy,
  message,
  onConfirm,
  onClose,
  onDismiss,
}: {
  open: boolean;
  free: boolean;
  eligibility: RefundEligibility | null;
  reason: string;
  onReason: (value: string) => void;
  busy: boolean;
  message: { text: string; tone: 'error' | 'notice' } | null;
  onConfirm: () => void;
  onClose: () => void;
  onDismiss: () => void;
}) {
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-end">
      {open && (
        <div className="text-xs sm:mr-auto tabular-nums">
          {free ? (
            <span className="text-gray-600 dark:text-gray-300">0원 주문 — 돌려줄 금액 없이 이 주문으로 준 기간만 거둡니다.</span>
          ) : eligibility === null ? (
            <span className="inline-flex items-center gap-1.5 text-gray-500 dark:text-gray-400"><Spinner className="w-3 h-3" />환불 규정 확인 중</span>
          ) : (
            <RefundVerdict e={eligibility} />
          )}
        </div>
      )}
      {message && (
        <p className={`text-xs sm:mr-auto ${message.tone === 'error' ? 'text-red-600 dark:text-red-400' : 'text-amber-600 dark:text-amber-400'}`}>
          {message.text}
        </p>
      )}
      {open ? (
        <>
          <input
            value={reason}
            onChange={(e) => onReason(e.target.value)}
            maxLength={100}
            placeholder="취소 사유"
            className={`${INPUT} sm:w-56`}
            autoFocus
          />
          <div className="flex items-center gap-2">
            <button
              onClick={onConfirm}
              disabled={busy || !reason.trim()}
              className={`${BUTTON_DANGER} border-red-300 text-red-600 dark:border-red-500/50 dark:text-red-400`}
            >
              {busy ? '취소 중...' : free ? '주문 취소 확정' : '전액 취소 확정'}
            </button>
            <button onClick={onClose} disabled={busy} className={BUTTON_GHOST}>닫기</button>
          </div>
        </>
      ) : (
        <button onClick={onDismiss} className={BUTTON_GHOST}>닫기</button>
      )}
    </div>
  );
}

// 규정: 결제 후 7일 이내이고, 그 사이 알림 메일을 한 통도 받지 않은 경우 전액 환불.
function RefundVerdict({ e }: { e: RefundEligibility }) {
  const facts = `승인 후 ${e.daysSinceApproval ?? '-'}일 · 그 뒤 알림 메일 ${e.mailsSince}통`;
  if (e.eligible) {
    return <span className="text-green-700 dark:text-green-400">{facts} — 규정상 전액 환불 대상</span>;
  }
  const why = !e.withinWindow ? '7일 지남' : '메일 받음';
  return <span className="text-amber-600 dark:text-amber-400">{facts} — 규정상 환불 대상 아님 ({why})</span>;
}
