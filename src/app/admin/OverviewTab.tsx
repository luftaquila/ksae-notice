'use client';

import { CATEGORY_COLORS, getBoardLabel } from '@/lib/constants';
import { formatLocalDateTime, formatRelativeTime } from '@/lib/format';
import { parseBrevoReserve } from '@/lib/email/limits';
import { crawlErrorLabel } from '@/lib/crawler/errors';
import { Badge, Card, TD, TH, type BadgeTone } from '@/components/ui';
import { CRAWL_STATE, EMAIL_TYPE, RENEWAL_SKIP_CODE } from './labels';
import { CardHead, EmptyNote, EmptyRow, Folded, shortDateTime } from './parts';
import type { AdminStats, BrevoState, RenewalStatus, Settings } from './types';

// 개요: 위에서부터 신호 카드 넷 → 게시판별 크롤링 → 갱신 시즌 → (접힌) 최근 크롤링 → (접힌) 최근
// 발송 실패. 설정은 따로 탭이 있다. 신호는 숫자만이다 — 설명 문장은 붙이지 않는다.

const CRAWL_STATUS: Record<string, { label: string; tone: BadgeTone }> = {
  completed: { label: '완료', tone: 'gray' },
  running: { label: '진행 중', tone: 'blue' },
  failed: { label: '실패', tone: 'red' },
};

// 신호 카드의 제목. 메일 카드는 이 제목을 표의 머리 행에 얹으므로 둘이 같은 글꼴을 쓴다 — 그 아래
// 행 이름(발송·생략·실패)보다 한 단계 크고 굵어야 제목과 행이 구분된다.
const SIGNAL_TITLE = 'text-sm font-semibold text-gray-700 dark:text-gray-300';

function Signal({
  label,
  value,
  sub,
  tone = 'default',
  children,
}: {
  label?: string;
  value?: React.ReactNode;
  sub?: React.ReactNode;
  tone?: 'default' | 'warn' | 'bad';
  children?: React.ReactNode;
}) {
  const border = tone === 'bad'
    ? 'border-red-300 dark:border-red-500/40'
    : tone === 'warn'
      ? 'border-amber-300 dark:border-amber-500/40'
      : 'border-gray-200 dark:border-gray-800';
  const valueColor = tone === 'bad'
    ? 'text-red-600 dark:text-red-400'
    : tone === 'warn'
      ? 'text-amber-600 dark:text-amber-400'
      : 'text-gray-900 dark:text-gray-100';
  return (
    <div className={`bg-white dark:bg-gray-900 rounded-lg border p-4 ${border}`}>
      {label && <div className={SIGNAL_TITLE}>{label}</div>}
      {value !== undefined && <div className={`mt-1 text-2xl font-bold tabular-nums ${valueColor}`}>{value}</div>}
      {sub && <div className="mt-1 text-xs text-gray-500 dark:text-gray-400 tabular-nums">{sub}</div>}
      {children}
    </div>
  );
}

// 메일 카드의 표. 행이 발송·생략·실패, 열이 오늘·전체다 — 전체 누적은 다섯 자리까지 커지므로
// 모바일 두 칸 그리드에서도 숫자가 들어가도록 열을 둘만 두고, 카드 제목을 머리 행에 얹어 옆
// 카드들과 키를 맞춘다. 실패를 빨갛게 칠하는 것은 오늘 칸뿐이다. 전체 실패는 누적이라 한 번
// 생기면 다시 0 이 되지 않는다.
function EmailCounts({ emails }: { emails: AdminStats['emails'] | undefined }) {
  const rows = [
    { label: '발송', today: emails?.todaySent ?? 0, total: emails?.totalSent ?? 0, alarm: false },
    { label: '생략', today: emails?.todaySkipped ?? 0, total: emails?.totalSkipped ?? 0, alarm: false },
    { label: '실패', today: emails?.todayFailed ?? 0, total: emails?.totalFailed ?? 0, alarm: true },
  ];
  return (
    <table className="w-full tabular-nums">
      <thead>
        <tr className="align-baseline">
          <th scope="col" className={`pb-1 text-left whitespace-nowrap ${SIGNAL_TITLE}`}>메일</th>
          <th scope="col" className="w-[1%] pb-1 pl-3 text-right text-[11px] font-normal text-gray-400 dark:text-gray-500 whitespace-nowrap">오늘</th>
          <th scope="col" className="w-[1%] pb-1 pl-3 text-right text-[11px] font-normal text-gray-400 dark:text-gray-500 whitespace-nowrap">전체</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.label} className="align-baseline">
            <th scope="row" className="py-0.5 text-left text-xs font-normal text-gray-500 dark:text-gray-400 whitespace-nowrap">{r.label}</th>
            <td className={`py-0.5 pl-3 text-right text-base font-semibold whitespace-nowrap ${r.alarm && r.today > 0 ? 'text-red-600 dark:text-red-400' : 'text-gray-900 dark:text-gray-100'}`}>
              {r.today.toLocaleString('ko-KR')}
            </td>
            <td className="py-0.5 pl-3 text-right text-sm text-gray-500 dark:text-gray-400 whitespace-nowrap">{r.total.toLocaleString('ko-KR')}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// Brevo 잔량 카드. 읽는 중·키 없음·오류·값을 서로 다르게 보인다.
function brevoSignal(brevo: BrevoState, short: boolean, queued: number) {
  const sub = <>대기 {queued}</>;
  switch (brevo.status) {
    case 'loading':
      return { value: <span className="text-gray-400 dark:text-gray-500">…</span>, sub: <>읽는 중 · {sub}</>, tone: 'default' as const };
    case 'not_configured':
      return { value: '-', sub: <>API 키 없음 · {sub}</>, tone: 'warn' as const };
    case 'error':
      return { value: '-', sub: <>{brevo.reason || '오류'} · {sub}</>, tone: 'bad' as const };
    case 'ok':
      return { value: brevo.remaining.toLocaleString('ko-KR'), sub, tone: short ? 'warn' as const : 'default' as const };
  }
}

export default function OverviewTab({
  stats,
  brevo,
  settings,
  onShowRenewal,
}: {
  stats: AdminStats | null;
  brevo: BrevoState;
  settings: Settings;
  // 갱신 패널의 숫자를 누르면 유저 탭을 그 갱신 상태로 걸러 연다.
  onShowRenewal: (status: RenewalStatus) => void;
}) {
  const emails = stats?.emails;
  const seats = stats?.seats ?? 0;
  const recipients = stats?.recipients ?? 0;
  const failedToday = emails?.todayFailed ?? 0;
  const unlimited = settings.unlimitedSubscribers === 'true';
  const maxSubscribers = unlimited ? 0 : parseInt(settings.maxSubscribers, 10) || 0;

  // 여유분을 뺀 잔량이 수신인 전원에게 한 번 보낼 분량이 안 되면 숫자를 경고색으로 —
  // 그 상태에서 새 글이 뜨면 일부가 다음 날로 밀린다 (lib/email/sender).
  const brevoShort = brevo.status === 'ok' && recipients > 0
    && brevo.remaining - parseBrevoReserve(settings.brevoReserve) < recipients;
  const brevoCard = brevoSignal(brevo, brevoShort, emails?.queued ?? 0);

  // 크롤링 카드: 게시판 넷 중 실패·누락이 있으면 그 수, 없으면 마지막 성공이 얼마 전인지.
  const health = stats?.crawlHealth;
  const failing = health?.boards.filter((b) => b.state === 'failing').length ?? 0;
  const missed = health?.boards.filter((b) => b.state === 'missed').length ?? 0;
  const lastSuccess = health?.boards
    .map((b) => b.lastSuccessAt)
    .filter((t): t is string => !!t)
    .sort()
    .at(-1) ?? null;
  const crawlValue = failing > 0
    ? `실패 ${failing}`
    : missed > 0
      ? `누락 ${missed}`
      : lastSuccess ? formatRelativeTime(lastSuccess) : '-';
  const crawlTone = failing > 0 ? 'bad' : missed > 0 ? 'warn' : 'default';

  const latest = stats?.recentCrawls?.[0] ?? null;
  const renewal = stats?.renewal;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Signal tone={failedToday > 0 ? 'bad' : 'default'}>
          <EmailCounts emails={emails} />
        </Signal>

        <Signal
          label="구독자"
          value={<>{seats} <span className="text-base font-medium text-gray-400 dark:text-gray-500">/ {unlimited ? '무제한' : maxSubscribers || '-'}</span></>}
          tone={maxSubscribers > 0 && seats >= maxSubscribers ? 'warn' : 'default'}
          sub={
            // 좌석과 수신인의 차이만 한 줄로. 0 인 항목은 적지 않는다.
            <>
              수신인 {recipients}
              {(stats?.seatsAlertsOff ?? 0) > 0 && <> · 알림 꺼짐 {stats?.seatsAlertsOff}</>}
              {(stats?.seatsPaused ?? 0) > 0 && <> · 일시중지 {stats?.seatsPaused}</>}
            </>
          }
        >
          {/* 정원이 없으면 채울 막대도 없다. */}
          {!unlimited && (
            <div className="mt-3 h-1.5 rounded-full bg-gray-100 dark:bg-gray-800 overflow-hidden">
              <div
                className="h-full rounded-full bg-blue-500 dark:bg-blue-400 transition-all"
                style={{ width: `${maxSubscribers > 0 ? Math.min(100, (seats / maxSubscribers) * 100) : 0}%` }}
              />
            </div>
          )}
        </Signal>

        <Signal label="Brevo 잔량" value={brevoCard.value} tone={brevoCard.tone} sub={brevoCard.sub} />

        <Signal
          label="크롤링"
          value={crawlValue}
          tone={crawlTone}
          sub={health ? <>다음 {shortDateTime(health.nextCrawlAt)}</> : undefined}
        />
      </div>

      <CrawlHealthCard health={health} />

      {renewal && <RenewalCard renewal={renewal} onShow={onShowRenewal} />}

      <Folded
        title="최근 크롤링"
        meta={latest && latest.status === 'failed' ? <Badge tone="red">실패</Badge> : undefined}
      >
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-200 dark:border-gray-800">
                <th className={`${TH} w-[1%]`}>게시판</th>
                <th className={`${TH} w-[1%]`}>상태</th>
                <th className={TH}>시작</th>
                <th className={`${TH} w-[1%] text-right`}>소요</th>
                <th className={`${TH} w-[1%] pr-0 text-right`}>신규</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
              {stats?.recentCrawls.map((crawl) => {
                const status = CRAWL_STATUS[crawl.status] ?? { label: crawl.status, tone: 'gray' as BadgeTone };
                const boardLabel = getBoardLabel(crawl.boardType);
                const chip = crawl.boardType === 'notice'
                  ? 'bg-azure-100 text-azure-700 dark:bg-azure-500/20 dark:text-azure-400'
                  : CATEGORY_COLORS[boardLabel]?.chip || 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400';
                return (
                  <tr key={crawl.id} className={crawl.status === 'failed' ? 'bg-red-50/50 dark:bg-red-500/5' : ''}>
                    <td className={`${TD} whitespace-nowrap`}>
                      <span className={`inline-block px-1.5 py-0.5 rounded text-xs ${chip}`}>{boardLabel}</span>
                    </td>
                    <td className={`${TD} whitespace-nowrap`}>
                      <Badge tone={status.tone}>{status.label}</Badge>
                      {crawl.error && <span className="ml-1.5 text-xs text-red-600 dark:text-red-400">{crawlErrorLabel(crawl.error)}</span>}
                    </td>
                    <td className={`${TD} whitespace-nowrap text-gray-500 dark:text-gray-400 tabular-nums`}>{formatLocalDateTime(crawl.startedAt)}</td>
                    <td className={`${TD} whitespace-nowrap text-right text-gray-500 dark:text-gray-400 tabular-nums`}>
                      {crawl.finishedAt
                        ? `${Math.round((new Date(crawl.finishedAt).getTime() - new Date(crawl.startedAt).getTime()) / 1000)}s`
                        : '-'}
                    </td>
                    <td className={`${TD} pr-0 whitespace-nowrap text-right tabular-nums`}>{crawl.newPostsCount}</td>
                  </tr>
                );
              })}
              {(!stats?.recentCrawls || stats.recentCrawls.length === 0) && <EmptyRow colSpan={5}>크롤링 기록 없음</EmptyRow>}
            </tbody>
          </table>
        </div>
      </Folded>

      <Folded
        title="최근 발송 실패"
        meta={<span className="tabular-nums">누적 {emails?.totalFailed ?? 0}통</span>}
      >
        {/* 표 대신 줄마다 쌓는다 — 주소와 오류 문구가 길어도 390px 에서 옆으로 넘치지 않는다. */}
        {(!emails?.recentFailed || emails.recentFailed.length === 0) ? (
          <EmptyNote>실패 기록 없음</EmptyNote>
        ) : (
          <ul className="divide-y divide-gray-100 dark:divide-gray-800">
            {emails.recentFailed.map((log) => (
              <li key={log.id} className="py-3 min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-gray-500 dark:text-gray-400 tabular-nums">
                  <span>{formatLocalDateTime(log.sentAt)}</span>
                  <span>{EMAIL_TYPE[log.type] ?? log.type}{log.posts > 0 && ` · 글 ${log.posts}건`}</span>
                  {log.errorLabel && <Badge tone="red">{log.errorLabel}</Badge>}
                </div>
                <div className="mt-1 font-mono text-xs break-all text-gray-700 dark:text-gray-300">{log.email}</div>
                {log.error && <p className="mt-1 text-xs text-red-600 dark:text-red-400 break-words">{log.error}</p>}
              </li>
            ))}
          </ul>
        )}
      </Folded>
    </div>
  );
}

// 게시판별 크롤 상태. 표 하나로 넷을 나란히 — 하나만 실패해도 그 줄이 빨갛다.
function CrawlHealthCard({ health }: { health: AdminStats['crawlHealth'] | undefined }) {
  if (!health) return null;
  return (
    <Card className="p-4 sm:p-6">
      <CardHead title="게시판별 크롤링" meta={<>다음 크롤 {shortDateTime(health.nextCrawlAt)}</>} />
      <ul className="divide-y divide-gray-100 dark:divide-gray-800">
        {health.boards.map((b) => {
          const state = CRAWL_STATE[b.state];
          return (
            <li key={b.boardType} className="py-2.5 grid grid-cols-[4.5rem_1fr] sm:grid-cols-[6rem_5rem_1fr_1fr] gap-x-3 gap-y-1 items-baseline text-sm">
              <span className="font-medium text-gray-900 dark:text-gray-100">{getBoardLabel(b.boardType)}</span>
              <span><Badge tone={state.tone}>{state.label}</Badge></span>
              <span className="col-start-2 sm:col-start-auto text-xs text-gray-500 dark:text-gray-400 tabular-nums">
                성공 {b.lastSuccessAt ? <span title={formatLocalDateTime(b.lastSuccessAt)}>{formatRelativeTime(b.lastSuccessAt)}</span> : '-'}
                {b.lastNewPosts !== null && b.lastNewPosts > 0 && <> · 신규 {b.lastNewPosts}</>}
                {b.missed && <span className="text-amber-600 dark:text-amber-400"> · {shortDateTime(health.dueAt)} 크롤 없음</span>}
              </span>
              <span className={`col-start-2 sm:col-start-auto text-xs tabular-nums ${b.state === 'failing' ? 'text-red-600 dark:text-red-400' : 'text-gray-500 dark:text-gray-400'}`}>
                {b.lastFailureAt
                  ? <>실패 {shortDateTime(b.lastFailureAt)} · {crawlErrorLabel(b.lastFailureReason) || '사유 없음'}{b.failingSince && b.failingSince !== b.lastAttemptAt && <> · {shortDateTime(b.failingSince)}부터</>}</>
                  : '실패 없음'}
              </span>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

// 갱신 시즌. 올해 끝나는 좌석 중 갱신한 사람·안 한 사람, 12월 안내의 창별 결과, 건너뛴 날.
function RenewalCard({ renewal, onShow }: { renewal: AdminStats['renewal']; onShow: (status: RenewalStatus) => void }) {
  const figures: { status: RenewalStatus; label: string; value: number }[] = [
    { status: 'pending', label: '미갱신', value: renewal.pending },
    { status: 'renewed', label: '갱신', value: renewal.renewed },
    { status: 'new', label: `${renewal.year + 1}년 신규`, value: renewal.newForNextYear },
  ];
  return (
    <Card className="p-4 sm:p-6">
      <CardHead title={`${renewal.year} → ${renewal.year + 1} 갱신`} meta={<>{renewal.year}-12-31 만료 좌석 기준</>} />
      <div className="grid grid-cols-3 gap-3">
        {figures.map((f) => (
          <button
            key={f.status}
            onClick={() => onShow(f.status)}
            className="text-left rounded-lg border border-gray-200 dark:border-gray-800 px-3 py-2 hover:border-gray-400 dark:hover:border-gray-600 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            title="유저 탭에서 보기"
          >
            <div className="text-xs text-gray-500 dark:text-gray-400">{f.label}</div>
            <div className={`text-xl font-bold tabular-nums ${f.status === 'pending' && f.value > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-gray-900 dark:text-gray-100'}`}>{f.value}</div>
          </button>
        ))}
      </div>

      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <div>
          <div className="text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">갱신 안내 메일</div>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-200 dark:border-gray-800">
                <th className={`${TH} pt-1`}>창</th>
                <th className={`${TH} pt-1 text-right`}>발송</th>
                <th className={`${TH} pt-1 pr-0 text-right`}>실패</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
              {renewal.windows.map((w) => (
                <tr key={w.label}>
                  <td className="py-2 pr-4 text-gray-700 dark:text-gray-300 tabular-nums">{w.label} <span className="text-xs text-gray-400 dark:text-gray-500">{w.from.slice(5)}~{w.to.slice(5)}</span></td>
                  <td className="py-2 pr-4 text-right tabular-nums">{w.sent}</td>
                  <td className={`py-2 text-right tabular-nums ${w.failed > 0 ? 'text-red-600 dark:text-red-400' : ''}`}>{w.failed}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div>
          <div className="text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">안내를 건너뛴 날</div>
          {renewal.skippedDays.length === 0 ? (
            <p className="py-2 text-sm text-gray-400 dark:text-gray-500">없음</p>
          ) : (
            <ul className="divide-y divide-gray-100 dark:divide-gray-800 text-sm">
              {renewal.skippedDays.map((d) => (
                <li key={d.at} className="py-2 flex flex-wrap justify-between gap-x-3 tabular-nums">
                  <span className="text-gray-700 dark:text-gray-300">{formatLocalDateTime(d.at).slice(0, 10)}</span>
                  <span className="text-amber-600 dark:text-amber-400">{RENEWAL_SKIP_CODE[d.code] ?? d.code} · {d.recipients}명</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Card>
  );
}
