// 관리자 화면의 탭들이 같이 보는 자료 모양. 서버 응답(/api/admin/*)을 그대로 옮긴 것이다.
// 서버 모듈이 내보내는 모양은 import type 으로 가져온다 — 번들에는 들어가지 않는다.
import type { CrawlHealth } from '@/lib/crawler/health';
import type { RenewalSeason, RenewalStatus } from '@/lib/admin/renewal';
import type { SeatSource, AdminActionRecord } from '@/lib/admin/actions';
import type { PostDelivery, QueueEntry, SendLogRow, UserEmailSummary } from '@/lib/admin/emails';
import type { RefundEligibility, YearRevenue } from '@/lib/admin/payments';

export type { CrawlHealth, RenewalSeason, RenewalStatus, SeatSource, AdminActionRecord, PostDelivery, QueueEntry, SendLogRow, UserEmailSummary, RefundEligibility, YearRevenue };

export interface UserInfo {
  id: number;
  email: string;
  name: string | null;
  createdAt: string;
  deletedAt: string | null;
  subscriptionExpiresAt: string | null;
  alerts: { category: string; isActive: number }[];
  alertsPausedAt: string | null;
  emailsSent: number;
  emailsSkipped: number;
  emailsFailed: number;
  queued: boolean;
  seatSource: SeatSource | null;
  failing: boolean;
  renewal: RenewalStatus | null;
}

export type UserAction =
  | 'enable_alert'
  | 'disable_alert'
  | 'enable_all_alerts'
  | 'disable_all_alerts'
  | 'grant_year'
  | 'revoke_period'
  | 'delete';

export interface FailedEmail {
  id: number;
  userId: number;
  email: string;
  type: string;
  posts: number;
  error: string | null;
  errorLabel: string | null;
  sentAt: string;
}

export interface CrawlLog {
  id: number;
  boardType: string;
  startedAt: string;
  finishedAt: string | null;
  newPostsCount: number;
  status: string;
  error: string | null;
}

export interface AdminStats {
  totalUsers: number;
  deletedUsers: number;
  seats: number;
  recipients: number;
  // 좌석 중 수신인이 아닌 사람: 알림을 전부 꺼 둔 사람과 일시중지한 사람. 셋을 더하면 seats.
  seatsAlertsOff: number;
  seatsPaused: number;
  totalPosts: number;
  emails: {
    totalSent: number;
    totalFailed: number;
    totalSkipped: number;
    todaySent: number;
    todaySkipped: number;
    todayFailed: number;
    // Brevo 잔량이 모자라 다음 날 이후로 넘긴 메일 수 (큐에 든 사람 수)
    queued: number;
    recentFailed: FailedEmail[];
  };
  recentCrawls: CrawlLog[];
  crawlHealth: CrawlHealth;
  renewal: RenewalSeason;
}

// /api/admin/brevo. 읽는 중은 화면에서만 있는 상태다.
export type BrevoState =
  | { status: 'loading' }
  | { status: 'ok'; remaining: number }
  | { status: 'not_configured' }
  | { status: 'error'; reason?: string };

export interface Settings {
  maxSubscribers: string;
  unlimitedSubscribers: string;
  renewalOpenMonth: string;
  registrationOpen: string;
  maxEmailsPerUserPerDay: string;
  subscriptionPrice: string;
  brevoReserve: string;
  notifyPostUpdates: string;
  bizName: string;
  bizOwner: string;
  bizRegNo: string;
  bizMailOrderNo: string;
  bizAddress: string;
  bizTel: string;
  bizEmail: string;
  bizHosting: string;
}

export interface Payment {
  orderId: string;
  userId: number;
  userEmail: string;
  goodsName: string;
  targetYear: number;
  amount: number;
  status: string;
  method: string | null;
  tid: string | null;
  grantedFrom: string | null;
  grantedTo: string | null;
  failReason: string | null;
  cancelReason: string | null;
  createdAt: string;
  approvedAt: string | null;
  cancelledAt: string | null;
}

export interface PaymentsPage {
  payments: Payment[];
  total: number;
  counts: Record<string, number> & { all: number };
  revenue: YearRevenue[];
}

export interface UserDetail {
  user: { id: number; email: string; expiresAt: string | null; renewedAt: string | null; pausedAt: string | null; deletedAt: string | null };
  seatSource: SeatSource | null;
  payments: Pick<Payment, 'orderId' | 'targetYear' | 'amount' | 'status' | 'method' | 'createdAt' | 'approvedAt' | 'cancelledAt'>[];
  emails: UserEmailSummary;
  actions: AdminActionRecord[];
}
