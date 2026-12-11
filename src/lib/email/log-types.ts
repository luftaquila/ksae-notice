// email_logs.type 값. 발송 코드와 관리자 발송 기록이 같은 값을 본다.
export const LIVE_TYPE = 'notification';
export const BACKLOG_TYPE = 'notification_backlog';
export const RENEWAL_TYPE = 'renewal_reminder';

// 관리자 화면의 필터 이름 → type 값.
export const EMAIL_TYPE_FILTERS = {
  live: LIVE_TYPE,
  backlog: BACKLOG_TYPE,
  renewal_reminder: RENEWAL_TYPE,
} as const;
export type EmailTypeFilter = keyof typeof EMAIL_TYPE_FILTERS;
