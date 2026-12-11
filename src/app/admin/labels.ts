// 관리자 화면에서 여러 탭이 같이 쓰는 이름표. 서버의 코드 값 → 화면 글자·배지 색.
import type { BadgeTone } from '@/components/ui';
import type { BoardCrawlState } from '@/lib/crawler/health';
import type { SeatSource } from '@/lib/admin/actions';

type Label = { label: string; tone: BadgeTone };

export const PAYMENT_STATUS: Record<string, Label> = {
  pending: { label: '진행 중', tone: 'amber' },
  paid: { label: '완료', tone: 'green' },
  failed: { label: '실패', tone: 'red' },
  cancelled: { label: '취소', tone: 'gray' },
  expired: { label: '미완료', tone: 'gray' },
};

export function paymentStatus(status: string): Label {
  return PAYMENT_STATUS[status] ?? { label: status, tone: 'gray' };
}

// payments.method: 무료 주문은 'free', 카드 결제는 나이스페이가 준 payMethod 그대로.
export function paymentMethod(method: string | null, amount: number): string {
  if (method === 'free' || amount === 0) return '무료';
  if (!method) return '-';
  if (method === 'card') return '카드';
  return method;
}

export const SEAT_SOURCE: Record<SeatSource, Label> = {
  paid: { label: '결제', tone: 'green' },
  free: { label: '무료 주문', tone: 'gray' },
  admin: { label: '관리자 부여', tone: 'amber' },
  other: { label: '기록 없음', tone: 'gray' },
};

export const EMAIL_TYPE: Record<string, string> = {
  notification: '새 글',
  notification_backlog: '다음 날',
  renewal_reminder: '갱신 안내',
};

export const EMAIL_STATUS: Record<string, Label> = {
  sent: { label: '발송', tone: 'green' },
  failed: { label: '실패', tone: 'red' },
  skipped: { label: '생략', tone: 'gray' },
};

export const ADMIN_ACTION: Record<string, string> = {
  grant_year: '1년 부여',
  revoke_period: '구독 해지',
  delete: '삭제',
};

export const CRAWL_STATE: Record<BoardCrawlState, Label> = {
  ok: { label: '정상', tone: 'green' },
  running: { label: '진행 중', tone: 'blue' },
  failing: { label: '실패', tone: 'red' },
  missed: { label: '누락', tone: 'amber' },
  never: { label: '기록 없음', tone: 'gray' },
};

export const RENEWAL_SKIP_CODE: Record<string, string> = {
  brevo_short: 'Brevo 잔량 부족',
  brevo_unavailable: 'Brevo 잔량 확인 실패',
};
