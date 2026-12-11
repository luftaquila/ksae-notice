import { sqliteTable, text, integer, uniqueIndex, index } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';

export const users = sqliteTable('users', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  googleId: text('google_id').notNull().unique(),
  email: text('email').notNull().unique(),
  name: text('name'),
  avatar: text('avatar'),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  deletedAt: text('deleted_at'),
  // The subscription period is an account-level fact: every path that sets it
  // covers all of the user's categories at once. NULL means no period at all.
  subscriptionExpiresAt: text('subscription_expires_at'),
  subscriptionRenewedAt: text('subscription_renewed_at'),
  // 알림 일시중지. 구독(기간)과 알림 설정은 다른 축이라, 잠시 안 받고 싶은 사람이
  // 카테고리 여덟 개를 끄고 나중에 하나씩 되살리는 대신 이 하나를 세운다. 좌석은 그대로다.
  alertsPausedAt: text('alerts_paused_at'),
  // 가입 시 받은 개인정보 동의. 이 흐름 이전에 만들어진 계정은 NULL 로 남는다.
  privacyConsentAt: text('privacy_consent_at'),
  privacyConsentVersion: text('privacy_consent_version'),
});

// 알림 설정: 사용자 × 카테고리 켬/끔. 테이블 이름이 subscriptions 인 것은 이 행이
// "구독" 이라 불리던 시절의 흔적이다 — 구독은 users.subscription_expires_at 하나고,
// 이 행은 그 구독이 어느 게시판의 글을 배달할지 정하는 설정일 뿐이다. 테이블 이름을
// 바꾸면 운영 DB 마이그레이션이 필요하므로 코드 쪽 이름만 바로잡았다.
export const alertPreferences = sqliteTable(
  'subscriptions',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id),
    category: text('category').notNull(),
    isActive: integer('is_active').notNull().default(1),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  },
  (table) => [
    uniqueIndex('subscriptions_user_category_idx').on(table.userId, table.category),
  ],
);

export const posts = sqliteTable(
  'posts',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    boardType: text('board_type').notNull(),
    postNumber: integer('post_number').notNull(),
    title: text('title').notNull(),
    category: text('category'),
    date: text('date').notNull(),
    isPinned: integer('is_pinned').notNull().default(0),
    url: text('url').notNull(),
    crawledAt: text('crawled_at').notNull().default(sql`(datetime('now'))`),
  },
  (table) => [
    uniqueIndex('posts_board_number_idx').on(table.boardType, table.postNumber),
    index('posts_date_idx').on(table.date),
  ],
);

export const emailLogs = sqliteTable('email_logs', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  userId: integer('user_id')
    .notNull()
    .references(() => users.id),
  postId: integer('post_id'),
  batchId: text('batch_id'),
  type: text('type').notNull(),
  status: text('status').notNull(),
  error: text('error'),
  sentAt: text('sent_at').notNull().default(sql`(datetime('now'))`),
}, (table) => [
  index('email_logs_status_sent_at_idx').on(table.status, table.sentAt),
  index('email_logs_user_id_idx').on(table.userId),
]);

// Brevo 잔량(여유분 제외)이 모자라 그날 못 보낸 새 글 알림. Brevo 의 다음 날(UTC, KST 09:00)부터
// 오래된 것부터 보낸다 (lib/email/sender 의 flushEmailQueue). 한 사람에게 쌓인 것은
// 한 통으로 합친다.
export const emailQueue = sqliteTable('email_queue', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  userId: integer('user_id')
    .notNull()
    .references(() => users.id),
  // 메일에 들어갈 글 목록(JSON). 수정 전 제목(previousTitle)은 posts 테이블에 남지 않아
  // 감지 시점의 것을 그대로 담는다.
  posts: text('posts').notNull(),
  queuedAt: text('queued_at').notNull().default(sql`(datetime('now'))`),
  // 보내다 실패한 횟수. 실패하면 행을 남겨 다음 회차에 다시 보내고, 몇 번 넘게 실패하면 버린다.
  attempts: integer('attempts').notNull().default(0),
}, (table) => [
  index('email_queue_user_id_idx').on(table.userId),
]);

export const crawlLogs = sqliteTable('crawl_logs', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  boardType: text('board_type').notNull(),
  startedAt: text('started_at').notNull(),
  finishedAt: text('finished_at'),
  newPostsCount: integer('new_posts_count').notNull().default(0),
  status: text('status').notNull(),
  // 실패 사유 코드 (lib/crawler/health 의 crawlErrorCode). 성공한 행은 NULL.
  error: text('error'),
}, (table) => [
  index('crawl_logs_status_started_at_idx').on(table.status, table.startedAt),
  index('crawl_logs_board_started_at_idx').on(table.boardType, table.startedAt),
]);

export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});

// 결제 주문 원장. 금액은 서버만 계산하고, 지급·회수는 status 조건부 UPDATE의
// changes 로 한 번만 통과시킨다 — returnUrl 과 웹훅이 같은 승인 건을 동시에
// 들고 들어와도 기간이 두 번 늘어나지 않는다 (lib/payment/orders.ts).
export const payments = sqliteTable(
  'payments',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    orderId: text('order_id').notNull().unique(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id),
    // 탈퇴는 soft delete 라 users 행은 남지만, 영수증은 결제 시점의 주소로 읽혀야 한다.
    userEmail: text('user_email').notNull(),
    // 주문 시점에 안내한 연도. 실제로 늘어난 기간은 grantedTo 가 사실이다.
    targetYear: integer('target_year').notNull(),
    amount: integer('amount').notNull(),
    goodsName: text('goods_name').notNull(),
    status: text('status').notNull().default('pending'),
    method: text('method'),
    tid: text('tid'),
    // 지급 직전/직후 만료일. 취소할 때 정확히 되돌리기 위한 값이다.
    grantedFrom: text('granted_from'),
    grantedTo: text('granted_to'),
    failReason: text('fail_reason'),
    cancelReason: text('cancel_reason'),
    approvedAt: text('approved_at'),
    cancelledAt: text('cancelled_at'),
    // 대사와 장애 분석용 원문.
    rawAuth: text('raw_auth'),
    rawApprove: text('raw_approve'),
    rawCancel: text('raw_cancel'),
    createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
    updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
  },
  (table) => [
    index('payments_user_created_idx').on(table.userId, table.createdAt),
    index('payments_status_created_idx').on(table.status, table.createdAt),
  ],
);

// 관리자가 카드 결제 없이 구독 기간을 바꾼 기록 (1년 부여, 구독 해지). 결제 원장(payments)에
// 남지 않는 기간 변경이라 따로 적는다 — 무상 좌석과 유료 좌석을 가르는 근거이기도 하다.
export const adminActions = sqliteTable('admin_actions', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  action: text('action').notNull(),
  userId: integer('user_id')
    .notNull()
    .references(() => users.id),
  adminEmail: text('admin_email'),
  beforeExpiresAt: text('before_expires_at'),
  afterExpiresAt: text('after_expires_at'),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
}, (table) => [
  index('admin_actions_user_id_idx').on(table.userId),
]);

// 사람이 아니라 시스템이 내린 운영 판단 중 화면에 보여야 하는 것. 지금은 Brevo 잔량이 모자라
// 그날의 갱신 안내를 통째로 건너뛴 날(kind='renewal_skipped')만 적는다. 콘솔에만 남기면
// 관리자 화면에서 알 길이 없다.
export const opsEvents = sqliteTable('ops_events', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  kind: text('kind').notNull(),
  code: text('code').notNull(),
  count: integer('count').notNull().default(0),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
}, (table) => [
  index('ops_events_kind_created_at_idx').on(table.kind, table.createdAt),
]);
