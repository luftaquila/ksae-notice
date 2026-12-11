import { eq, and, gte, isNull, lt } from 'drizzle-orm';
import { getDb } from '../db';
import { users, emailLogs, opsEvents } from '../db/schema';
import { sendEmail, getRemainingCredits } from '../email/brevo';
import { renewalReminder } from '../email/templates';
import { emailErrorCode, scrubAddresses } from '../email/errors';
import { RENEWAL_TYPE } from '../email/log-types';

// 그날 안내를 통째로 건너뛴 기록 (ops_events.kind). 관리자 갱신 시즌 패널이 읽는다.
export const RENEWAL_SKIPPED = 'renewal_skipped';
export type RenewalSkipCode = 'brevo_short' | 'brevo_unavailable';

const SITE_URL = process.env.SITE_URL || 'http://localhost:3000';

export async function checkAndSendRenewalReminders(): Promise<void> {
  const now = new Date();
  const month = now.getMonth() + 1; // 1-12
  if (month !== 12) return;

  const day = now.getDate();
  const year = now.getFullYear();

  // Window 1: Dec 1-7, Window 2: Dec 14-20
  let windowStart: number | null = null;
  if (day >= 1 && day <= 7) windowStart = 1;
  else if (day >= 14 && day <= 20) windowStart = 14;
  else return; // Not in a reminder window

  const db = getDb();

  // 올해로 끝나는 좌석을 가진 사람 전부. 알림 설정은 보지 않는다 — 갱신 안내는
  // 구독(좌석)에 대한 것이라, 카테고리를 꺼 두었거나 일시중지한 사람에게도 간다.
  const nextYearExpiry = `${year + 1}-01-01`;

  const seatHolders = db
    .select({
      userId: users.id,
      email: users.email,
      name: users.name,
    })
    .from(users)
    .where(and(
      gte(users.subscriptionExpiresAt, new Date().toISOString()),
      lt(users.subscriptionExpiresAt, nextYearExpiry),
      isNull(users.deletedAt),
    ))
    .all();

  // Filter to today's recipients first
  const todayRecipients = seatHolders.filter((user) => {
    const assignedDay = windowStart + (user.userId % 7);
    return day === assignedDay;
  });

  if (todayRecipients.length === 0) return;

  // Check Brevo remaining credits before sending
  let remaining: number;
  try {
    remaining = await getRemainingCredits();
  } catch (error) {
    console.error('[Renewal] Failed to check Brevo remaining credits:', error);
    recordSkip('brevo_unavailable', todayRecipients.length);
    return;
  }

  if (remaining < todayRecipients.length) {
    console.warn(`[Renewal] Brevo remaining credits (${remaining}) < recipients (${todayRecipients.length}), skipping all reminders`);
    recordSkip('brevo_short', todayRecipients.length);
    return;
  }

  const windowStartDate = `${year}-12-${String(windowStart).padStart(2, '0')}`;

  for (const user of todayRecipients) {

    const existingReminder = db
      .select({ id: emailLogs.id })
      .from(emailLogs)
      .where(and(
        eq(emailLogs.userId, user.userId),
        eq(emailLogs.type, RENEWAL_TYPE),
        gte(emailLogs.sentAt, windowStartDate),
      ))
      .get();

    if (existingReminder) continue;

    try {
      const htmlContent = renewalReminder(user.name || '', SITE_URL);

      await sendEmail({
        to: { email: user.email, name: user.name || undefined },
        subject: '[KSAE 공지봇] 구독 갱신 안내',
        htmlContent,
      });

      db.insert(emailLogs).values({
        userId: user.userId,
        type: RENEWAL_TYPE,
        status: 'sent',
      }).run();

      console.log(`[Renewal] Reminder sent to user ${user.userId}`);
    } catch (error) {
      const errMsg = scrubAddresses(error instanceof Error ? error.message : String(error));
      db.insert(emailLogs).values({
        userId: user.userId,
        type: RENEWAL_TYPE,
        status: 'failed',
        error: errMsg,
      }).run();
      console.error(`[Renewal] Failed to send to user ${user.userId}: ${emailErrorCode(errMsg)}`);
    }
  }
}

function recordSkip(code: RenewalSkipCode, recipients: number) {
  getDb().insert(opsEvents).values({ kind: RENEWAL_SKIPPED, code, count: recipients }).run();
}
