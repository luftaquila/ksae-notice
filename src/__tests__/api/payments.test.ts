import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { NextRequest } from 'next/server';
import {
  createTestDb,
  seedUser,
  seedAlertPreference,
  seedSetting,
  EXPIRED,
  UNEXPIRED,
  type MockSession,
  type TestDb,
} from '../helpers';
import { users, payments, settings } from '@/lib/db/schema';
import type { NicepayResult } from '@/lib/payment/nicepay';
import { endOfYear } from '@/lib/subscription/period';

let db: TestDb;
let mockSessionValue: MockSession = null;

// 나이스페이 호출만 갈아끼운다. 서명 계산은 실제 구현을 그대로 쓴다 — 테스트가
// 자기 서명을 검증하면 아무것도 지켜주지 못한다.
let approveResponse: NicepayResult = {};
let approveError: Error | null = null;
let cancelResponse: NicepayResult = {};
let cancelError: Error | null = null;
const approveCalls: [string, number][] = [];
const netCancelCalls: string[] = [];
const cancelCalls: { tid: string; reason: string; orderId: string }[] = [];

vi.mock('@/lib/db', () => ({
  getDb: () => db,
}));

vi.mock('@/lib/auth', () => ({
  auth: () => mockSessionValue,
  requireAdmin: () => (mockSessionValue?.user?.isAdmin ? mockSessionValue : null),
}));

vi.mock('@/lib/payment/nicepay', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/payment/nicepay')>();
  return {
    ...actual,
    approve: async (tid: string, amount: number) => {
      approveCalls.push([tid, amount]);
      if (approveError) throw approveError;
      return approveResponse;
    },
    netCancel: async (orderId: string) => {
      netCancelCalls.push(orderId);
      return { resultCode: '0000' };
    },
    cancelPayment: async (tid: string, reason: string, orderId: string) => {
      cancelCalls.push({ tid, reason, orderId });
      if (cancelError) throw cancelError;
      return cancelResponse;
    },
  };
});

const { authSignature } = await import('@/lib/payment/nicepay');
const { POST: createOrderRoute } = await import('@/app/api/payments/orders/route');
const { POST: returnRoute } = await import('@/app/api/payments/return/route');
const { POST: webhookRoute } = await import('@/app/api/payments/webhook/route');
const { GET: listRoute } = await import('@/app/api/payments/route');
const { GET: adminListRoute, POST: adminCancelRoute } = await import('@/app/api/admin/payments/route');
const { expireStaleOrders } = await import('@/lib/payment/orders');

function orderReq(headers: Record<string, string> = {}) {
  // 프록시 뒤 실제 요청과 같은 모양: 요청 URL 은 컨테이너 내부 주소다.
  return new NextRequest('http://0.0.0.0:3000/api/payments/orders', { method: 'POST', headers });
}

function returnReq(fields: Record<string, string>, headers: Record<string, string> = {}) {
  return new NextRequest('http://0.0.0.0:3000/api/payments/return', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', ...headers },
    body: new URLSearchParams(fields),
  });
}

function webhookReq(payload: Record<string, unknown>) {
  return new NextRequest('http://localhost/api/payments/webhook', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

function adminCancelReq(body: Record<string, unknown>) {
  return new NextRequest('http://localhost/api/admin/payments', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function orderOf(orderId: string) {
  return db.select().from(payments).where(eq(payments.orderId, orderId)).get()!;
}

function periodOf(userId: number) {
  return db.select().from(users).where(eq(users.id, userId)).get()!.subscriptionExpiresAt;
}

function returnFields(order: { orderId: string; amount: number }, overrides: Record<string, string> = {}) {
  const amount = String(order.amount);
  const authToken = 'authtoken';
  return {
    authResultCode: '0000',
    authResultMsg: '인증 성공',
    tid: 'tid-1',
    clientId: 'R2_testclient',
    orderId: order.orderId,
    amount,
    authToken,
    signature: authSignature(authToken, amount),
    ...overrides,
  };
}

function approved(amount: number): NicepayResult {
  return {
    resultCode: '0000',
    resultMsg: '정상 처리되었습니다',
    status: 'paid',
    tid: 'tid-1',
    amount,
    payMethod: 'card',
    ediDate: '2026-08-19T12:00:00.000+0900',
  };
}

// 올해로 끝나는 기간. 갱신은 기본 12월에만 열리므로 이 기간을 가진 계정은 12월로 시계를
// 돌린 뒤에만 주문할 수 있다 (renewalOpenMonth 로 앞당길 수 있다).
const THIS_YEAR = endOfYear(new Date().getFullYear());

// Date 만 고정한다. 타이머까지 가짜로 바꾸면 await 가 멈춘다.
function setClock(iso: string) {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(iso));
}
function inDecember() {
  setClock(`${new Date().getFullYear()}-12-15T12:00:00+09:00`);
}

// 구독료를 0원으로 돌린다 — 무료 구독 설정.
function free() {
  db.update(settings).set({ value: '0' }).where(eq(settings.key, 'subscriptionPrice')).run();
}

// 결제 한 건을 승인까지 태운다.
async function buyOnce(userId: number, email = 'a@test.com') {
  mockSessionValue = { user: { id: userId, email } };
  const order = await (await createOrderRoute(orderReq())).json();
  approveResponse = approved(order.amount);
  await returnRoute(returnReq(returnFields(order)));
  return order as { orderId: string; amount: number; targetYear: number };
}

beforeEach(() => {
  db = createTestDb();
  mockSessionValue = null;
  approveResponse = {};
  approveError = null;
  cancelResponse = { resultCode: '0000' };
  cancelError = null;
  approveCalls.length = 0;
  netCancelCalls.length = 0;
  cancelCalls.length = 0;

  seedSetting(db, 'registrationOpen', 'true');
  seedSetting(db, 'maxSubscribers', '50');
  seedSetting(db, 'subscriptionPrice', '1000');

  vi.stubEnv('NICEPAY_CLIENT_ID', 'R2_testclient');
  vi.stubEnv('NICEPAY_SECRET_KEY', 'testsecret');
  vi.stubEnv('SITE_URL', 'https://ksae-notice.test');

  // 기본 시계는 갱신 창 밖(9월)이다. 창 안에서는 구독이 없던 사람도 내년을 사므로, 실제
  // 시계에 맡기면 12월에 돌린 테스트만 "올해" 기대가 깨진다. 창이 필요한 테스트는
  // inDecember()/setClock() 로 다시 돌린다.
  setClock(`${new Date().getFullYear()}-09-08T12:00:00+09:00`);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe('POST /api/payments/orders', () => {
  it('returns 401 when not authenticated', async () => {
    expect((await createOrderRoute(orderReq())).status).toBe(401);
  });

  it('returns 503 when the gateway keys are missing', async () => {
    vi.stubEnv('NICEPAY_SECRET_KEY', '');
    const userId = seedUser(db, { googleId: 'g1', email: 'a@test.com' });
    mockSessionValue = { user: { id: userId, email: 'a@test.com' } };

    expect((await createOrderRoute(orderReq())).status).toBe(503);
  });

  // 금액은 서버 설정에서만 나온다. 요청 본문에는 금액을 넣을 자리가 없다.
  it('prices the order from settings and never from the client', async () => {
    db.update(settings).set({ value: '3000' }).where(eq(settings.key, 'subscriptionPrice')).run();
    const userId = seedUser(db, { googleId: 'g1', email: 'a@test.com', subscriptionExpiresAt: null });
    mockSessionValue = { user: { id: userId, email: 'a@test.com' } };

    const body = await (await createOrderRoute(orderReq())).json();

    expect(body.amount).toBe(3000);
    expect(body.method).toBe('cardAndEasyPay');
    expect(body.returnUrl).toBe('https://ksae-notice.test/api/payments/return');
    expect(orderOf(body.orderId).status).toBe('pending');
  });

  // 카드 최소 승인금액 밑의 설정값은 저장돼 있어도 쓰지 않는다.
  it('ignores a price below the card minimum', async () => {
    db.update(settings).set({ value: '500' }).where(eq(settings.key, 'subscriptionPrice')).run();
    const userId = seedUser(db, { googleId: 'g1', email: 'a@test.com', subscriptionExpiresAt: null });
    mockSessionValue = { user: { id: userId, email: 'a@test.com' } };

    expect((await (await createOrderRoute(orderReq())).json()).amount).toBe(1000);
  });

  // 0 은 최소금액 미만이지만 잘못 적힌 값이 아니라 "무료" 다.
  it('keeps a price of 0 as free instead of falling back to the default', async () => {
    free();
    const userId = seedUser(db, { googleId: 'g1', email: 'a@test.com', subscriptionExpiresAt: null });
    mockSessionValue = { user: { id: userId, email: 'a@test.com' } };

    const body = await (await createOrderRoute(orderReq())).json();
    expect(body.amount).toBe(0);
    expect(body.free).toBe(true);
  });

  // 창이 열린 뒤에는 구독이 없거나 만료된 사람도 이미 구독 중인 사람과 같은 해(내년)를 산다.
  it('sells next year to a newcomer and a lapsed account once the window is open', async () => {
    seedSetting(db, 'renewalOpenMonth', '11');
    setClock(`${new Date().getFullYear()}-11-06T12:00:00+09:00`);
    const nextYear = new Date().getFullYear() + 1;

    const newcomer = seedUser(db, { googleId: 'g1', email: 'a@test.com', subscriptionExpiresAt: null });
    const order = await buyOnce(newcomer);
    expect(order.targetYear).toBe(nextYear);
    expect(periodOf(newcomer)).toBe(endOfYear(nextYear));

    const lapsed = seedUser(db, { googleId: 'g2', email: 'b@test.com', subscriptionExpiresAt: EXPIRED });
    await buyOnce(lapsed, 'b@test.com');
    expect(periodOf(lapsed)).toBe(endOfYear(nextYear));

    // 내년까지 덮였으니 더 살 것이 없다.
    mockSessionValue = { user: { id: newcomer, email: 'a@test.com' } };
    expect((await createOrderRoute(orderReq())).status).toBe(403);
  });

  it('quotes this year for a lapsed account and, in December, next year for one ending this year', async () => {
    const lapsed = seedUser(db, { googleId: 'g1', email: 'a@test.com', subscriptionExpiresAt: EXPIRED });
    mockSessionValue = { user: { id: lapsed, email: 'a@test.com' } };
    expect((await (await createOrderRoute(orderReq())).json()).targetYear).toBe(new Date().getFullYear());

    inDecember();
    const ending = seedUser(db, { googleId: 'g2', email: 'b@test.com', subscriptionExpiresAt: THIS_YEAR });
    mockSessionValue = { user: { id: ending, email: 'b@test.com' } };
    expect((await (await createOrderRoute(orderReq())).json()).targetYear).toBe(new Date().getFullYear() + 1);
  });

  // 9월에 내년을 파는 일은 없다. 대시보드가 버튼을 내려도 라우트를 직접 부를 수
  // 있으니 서버가 따로 막아야 한다.
  it('refuses to sell next year before December', async () => {
    setClock(`${new Date().getFullYear()}-09-08T12:00:00+09:00`);
    const userId = seedUser(db, { googleId: 'g1', email: 'a@test.com', subscriptionExpiresAt: THIS_YEAR });
    mockSessionValue = { user: { id: userId, email: 'a@test.com' } };

    const res = await createOrderRoute(orderReq());
    expect(res.status).toBe(403);
    expect((await res.json()).error).toContain('12월');
    expect(db.select().from(payments).all()).toHaveLength(0);
  });

  it('sells next year from the configured month on', async () => {
    seedSetting(db, 'renewalOpenMonth', '11');
    const userId = seedUser(db, { googleId: 'g1', email: 'a@test.com', subscriptionExpiresAt: THIS_YEAR });
    mockSessionValue = { user: { id: userId, email: 'a@test.com' } };

    setClock(`${new Date().getFullYear()}-10-31T12:00:00+09:00`);
    const early = await createOrderRoute(orderReq());
    expect(early.status).toBe(403);
    expect((await early.json()).error).toContain('11월');

    setClock(`${new Date().getFullYear()}-11-01T09:00:00+09:00`);
    const res = await createOrderRoute(orderReq());
    expect(res.status).toBe(200);
    expect((await res.json()).targetYear).toBe(new Date().getFullYear() + 1);
  });

  it('refuses an account already paid through next year, even in December', async () => {
    inDecember();
    const userId = seedUser(db, { googleId: 'g1', email: 'a@test.com', subscriptionExpiresAt: UNEXPIRED });
    mockSessionValue = { user: { id: userId, email: 'a@test.com' } };

    const res = await createOrderRoute(orderReq());
    expect(res.status).toBe(403);
    // 창 안에서 "갱신은 N월부터" 라고 하면 틀린 말이다.
    expect((await res.json()).error).toBe('이미 내년까지 구독되어 있습니다.');
    expect(db.select().from(payments).all()).toHaveLength(0);
  });

  // 결제창이 떠 있는 사이 관리자가 갱신 시작 월을 늦춰도, 안내한 해보다 짧게 주지 않는다.
  it('grants at least the year quoted on the order when the window moves mid-payment', async () => {
    seedSetting(db, 'renewalOpenMonth', '11');
    setClock(`${new Date().getFullYear()}-11-10T12:00:00+09:00`);
    const nextYear = new Date().getFullYear() + 1;
    const userId = seedUser(db, { googleId: 'g1', email: 'a@test.com', subscriptionExpiresAt: null });
    mockSessionValue = { user: { id: userId, email: 'a@test.com' } };

    const order = await (await createOrderRoute(orderReq())).json();
    expect(order.targetYear).toBe(nextYear);

    db.update(settings).set({ value: '12' }).where(eq(settings.key, 'renewalOpenMonth')).run();
    approveResponse = approved(order.amount);
    await returnRoute(returnReq(returnFields(order)));

    expect(periodOf(userId)).toBe(endOfYear(nextYear));
  });

  it('blocks a new payer when every subscriber slot is taken', async () => {
    db.update(settings).set({ value: '1' }).where(eq(settings.key, 'maxSubscribers')).run();
    const taker = seedUser(db, { googleId: 'g1', email: 'a@test.com' });
    seedAlertPreference(db, taker, 'notice_Z');
    const newcomer = seedUser(db, { googleId: 'g2', email: 'b@test.com', subscriptionExpiresAt: null });
    mockSessionValue = { user: { id: newcomer, email: 'b@test.com' } };

    const res = await createOrderRoute(orderReq());
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe('최대 구독자 수에 도달했습니다.');
  });

  it('takes a new payer past the stored limit when the limit is switched off', async () => {
    db.update(settings).set({ value: '1' }).where(eq(settings.key, 'maxSubscribers')).run();
    seedSetting(db, 'unlimitedSubscribers', 'true');
    seedUser(db, { googleId: 'g1', email: 'a@test.com' });
    const newcomer = seedUser(db, { googleId: 'g2', email: 'b@test.com', subscriptionExpiresAt: null });
    mockSessionValue = { user: { id: newcomer, email: 'b@test.com' } };

    expect((await createOrderRoute(orderReq())).status).toBe(200);
  });

  it('still honours a closed registration when the limit is switched off', async () => {
    seedSetting(db, 'unlimitedSubscribers', 'true');
    db.update(settings).set({ value: 'false' }).where(eq(settings.key, 'registrationOpen')).run();
    const userId = seedUser(db, { googleId: 'g1', email: 'a@test.com', subscriptionExpiresAt: null });
    mockSessionValue = { user: { id: userId, email: 'a@test.com' } };

    const res = await createOrderRoute(orderReq());
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe('현재 신규 구독이 중단되었습니다.');
  });

  it('lets a paid-up subscriber renew even when the limit is reached', async () => {
    inDecember();
    db.update(settings).set({ value: '1' }).where(eq(settings.key, 'maxSubscribers')).run();
    const userId = seedUser(db, { googleId: 'g1', email: 'a@test.com', subscriptionExpiresAt: THIS_YEAR });
    seedAlertPreference(db, userId, 'notice_Z');
    mockSessionValue = { user: { id: userId, email: 'a@test.com' } };

    expect((await createOrderRoute(orderReq())).status).toBe(200);
  });

  it('gives the real reason when registration is closed rather than the limit', async () => {
    db.update(settings).set({ value: 'false' }).where(eq(settings.key, 'registrationOpen')).run();
    const userId = seedUser(db, { googleId: 'g1', email: 'a@test.com', subscriptionExpiresAt: null });
    mockSessionValue = { user: { id: userId, email: 'a@test.com' } };

    const res = await createOrderRoute(orderReq());
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe('현재 신규 구독이 중단되었습니다.');
  });
});

describe('무료 구독 (구독료 0원)', () => {
  beforeEach(free);

  it('grants the period on the spot without opening the payment window', async () => {
    const userId = seedUser(db, { googleId: 'g1', email: 'a@test.com', subscriptionExpiresAt: null });
    mockSessionValue = { user: { id: userId, email: 'a@test.com' } };

    const body = await (await createOrderRoute(orderReq())).json();

    expect(body.free).toBe(true);
    expect(body.expiresAt).toBe(endOfYear(new Date().getFullYear()));
    // 승인 API 는 부르지 않는다. 결제창을 열 재료도 내려보내지 않는다.
    expect(approveCalls).toHaveLength(0);
    expect(body.clientId).toBeUndefined();
    expect(body.returnUrl).toBeUndefined();

    const order = orderOf(body.orderId);
    expect(order.status).toBe('paid');
    expect(order.amount).toBe(0);
    expect(order.tid).toBeNull();
    expect(order.method).toBe('free');
    expect(order.grantedTo).toBe(endOfYear(new Date().getFullYear()));
    expect(periodOf(userId)).toBe(endOfYear(new Date().getFullYear()));
  });

  // 게이트웨이 키는 결제할 때만 필요하다.
  it('works with no gateway keys configured', async () => {
    vi.stubEnv('NICEPAY_SECRET_KEY', '');
    const userId = seedUser(db, { googleId: 'g1', email: 'a@test.com', subscriptionExpiresAt: null });
    mockSessionValue = { user: { id: userId, email: 'a@test.com' } };

    const res = await createOrderRoute(orderReq());
    expect(res.status).toBe(200);
    expect((await res.json()).free).toBe(true);
  });

  // 공짜라고 한 해를 두 번 주지 않는다 — 기간 규칙은 유료와 같다.
  it('does not stack a second year on a repeat request', async () => {
    const userId = seedUser(db, { googleId: 'g1', email: 'a@test.com', subscriptionExpiresAt: null });
    mockSessionValue = { user: { id: userId, email: 'a@test.com' } };

    await createOrderRoute(orderReq());
    const second = await createOrderRoute(orderReq());

    expect(second.status).toBe(403);
    expect(periodOf(userId)).toBe(endOfYear(new Date().getFullYear()));
    expect(db.select().from(payments).all()).toHaveLength(1);
  });

  // 정원과 접수 중단은 발송 한도의 문제라 돈과 무관하게 그대로 걸린다.
  it('still respects the subscriber limit and a closed registration', async () => {
    db.update(settings).set({ value: '1' }).where(eq(settings.key, 'maxSubscribers')).run();
    const taker = seedUser(db, { googleId: 'g1', email: 'a@test.com' });
    seedAlertPreference(db, taker, 'notice_Z');
    const newcomer = seedUser(db, { googleId: 'g2', email: 'b@test.com', subscriptionExpiresAt: null });
    mockSessionValue = { user: { id: newcomer, email: 'b@test.com' } };

    expect((await createOrderRoute(orderReq())).status).toBe(403);

    db.update(settings).set({ value: '50' }).where(eq(settings.key, 'maxSubscribers')).run();
    db.update(settings).set({ value: 'false' }).where(eq(settings.key, 'registrationOpen')).run();
    expect((await createOrderRoute(orderReq())).status).toBe(403);
    expect(db.select().from(payments).all()).toHaveLength(0);
  });

  // 되돌릴 승인이 없으니 게이트웨이를 부르지 않는다. 부르면 거래키가 없어 실패한다.
  it('cancels without calling the gateway and rolls the period back', async () => {
    const userId = seedUser(db, { googleId: 'g1', email: 'a@test.com', subscriptionExpiresAt: null });
    mockSessionValue = { user: { id: userId, email: 'a@test.com' } };
    const { orderId } = await (await createOrderRoute(orderReq())).json();

    mockSessionValue = { user: { id: userId, email: 'a@test.com', isAdmin: true } };
    const res = await adminCancelRoute(adminCancelReq({ orderId, reason: '무료 구독 회수' }));

    expect(res.status).toBe(200);
    expect(cancelCalls).toHaveLength(0);
    expect(orderOf(orderId).status).toBe('cancelled');
    expect(periodOf(userId)).toBeNull();
  });
});

describe('POST /api/payments/return', () => {
  it('approves, extends the period, and redirects with 303', async () => {
    const userId = seedUser(db, { googleId: 'g1', email: 'a@test.com', subscriptionExpiresAt: null });
    mockSessionValue = { user: { id: userId, email: 'a@test.com' } };
    const order = await (await createOrderRoute(orderReq())).json();
    approveResponse = approved(order.amount);

    const res = await returnRoute(returnReq(returnFields(order)));

    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toContain(`/payments/result?result=paid&order=${order.orderId}`);
    expect(approveCalls).toEqual([['tid-1', 1000]]);
    expect(periodOf(userId)).toBe(`${new Date().getFullYear()}-12-31T23:59:59.000Z`);

    const stored = orderOf(order.orderId);
    expect(stored.status).toBe('paid');
    expect(stored.grantedFrom).toBeNull();
    expect(stored.grantedTo).toBe(periodOf(userId));
  });

  it('never calls the approval API when the amount was tampered with', async () => {
    const userId = seedUser(db, { googleId: 'g1', email: 'a@test.com', subscriptionExpiresAt: null });
    mockSessionValue = { user: { id: userId, email: 'a@test.com' } };
    const order = await (await createOrderRoute(orderReq())).json();

    const res = await returnRoute(returnReq(returnFields(order, { amount: '100' })));

    expect(res.headers.get('location')).toContain('result=failed');
    expect(approveCalls).toEqual([]);
    expect(periodOf(userId)).toBeNull();
    expect(orderOf(order.orderId).status).toBe('failed');
  });

  it('never calls the approval API on a bad signature', async () => {
    const userId = seedUser(db, { googleId: 'g1', email: 'a@test.com', subscriptionExpiresAt: null });
    mockSessionValue = { user: { id: userId, email: 'a@test.com' } };
    const order = await (await createOrderRoute(orderReq())).json();

    await returnRoute(returnReq(returnFields(order, { signature: '0'.repeat(64) })));

    expect(approveCalls).toEqual([]);
    expect(orderOf(order.orderId).failReason).toBe('결제 인증 서명 검증에 실패했습니다');
  });

  it('records the gateway message when the buyer cancels at the window', async () => {
    const userId = seedUser(db, { googleId: 'g1', email: 'a@test.com', subscriptionExpiresAt: null });
    mockSessionValue = { user: { id: userId, email: 'a@test.com' } };
    const order = await (await createOrderRoute(orderReq())).json();

    await returnRoute(returnReq(returnFields(order, {
      authResultCode: '1001',
      authResultMsg: '사용자가 취소하였습니다',
    })));

    expect(approveCalls).toEqual([]);
    expect(orderOf(order.orderId).failReason).toBe('사용자가 취소하였습니다');
  });

  it('reports an unknown order as invalid without touching anything', async () => {
    const res = await returnRoute(returnReq({ orderId: 'nope', authResultCode: '0000' }));

    expect(res.headers.get('location')).toContain('result=invalid');
    expect(approveCalls).toEqual([]);
  });

  // 승인 성립 여부를 알 수 없는 상태에서는 망취소가 유일한 안전한 수습이다.
  it('net cancels when the approval call never answers', async () => {
    const userId = seedUser(db, { googleId: 'g1', email: 'a@test.com', subscriptionExpiresAt: null });
    mockSessionValue = { user: { id: userId, email: 'a@test.com' } };
    const order = await (await createOrderRoute(orderReq())).json();
    approveError = new Error('read timeout');

    await returnRoute(returnReq(returnFields(order)));

    expect(netCancelCalls).toEqual([order.orderId]);
    expect(periodOf(userId)).toBeNull();
    expect(orderOf(order.orderId).status).toBe('failed');
  });

  it('does not extend the period when the approval is rejected', async () => {
    const userId = seedUser(db, { googleId: 'g1', email: 'a@test.com', subscriptionExpiresAt: null });
    mockSessionValue = { user: { id: userId, email: 'a@test.com' } };
    const order = await (await createOrderRoute(orderReq())).json();
    approveResponse = { resultCode: '3041', resultMsg: '금액 오류', status: 'failed' };

    await returnRoute(returnReq(returnFields(order)));

    expect(periodOf(userId)).toBeNull();
    expect(orderOf(order.orderId).failReason).toBe('금액 오류');
  });

  it('refuses to grant when the approval response signature does not verify', async () => {
    const userId = seedUser(db, { googleId: 'g1', email: 'a@test.com', subscriptionExpiresAt: null });
    mockSessionValue = { user: { id: userId, email: 'a@test.com' } };
    const order = await (await createOrderRoute(orderReq())).json();
    approveResponse = { ...approved(order.amount), signature: '0'.repeat(64) };

    await returnRoute(returnReq(returnFields(order)));

    expect(periodOf(userId)).toBeNull();
    expect(orderOf(order.orderId).status).toBe('failed');
  });

  // 한 번의 결제는 정확히 한 해를 산다 — 두 번 들어와도 두 해가 되지 않는다.
  it('grants only once when the return is replayed', async () => {
    const userId = seedUser(db, { googleId: 'g1', email: 'a@test.com', subscriptionExpiresAt: null });
    mockSessionValue = { user: { id: userId, email: 'a@test.com' } };
    const order = await (await createOrderRoute(orderReq())).json();
    approveResponse = approved(order.amount);

    await returnRoute(returnReq(returnFields(order)));
    const afterFirst = periodOf(userId);
    await returnRoute(returnReq(returnFields(order)));

    expect(periodOf(userId)).toBe(afterFirst);
  });
});

describe('the public origin behind the proxy', () => {
  // request.url 은 컨테이너 내부 주소(0.0.0.0:3000)다. 여기서 만든 주소는 둘 다
  // 브라우저가 따라가야 하므로, 내부 주소가 새면 결제 후 화면이 열리지 않는다.
  it('builds the returnUrl and the result redirect from SITE_URL', async () => {
    const userId = seedUser(db, { googleId: 'g1', email: 'a@test.com', subscriptionExpiresAt: null });
    mockSessionValue = { user: { id: userId, email: 'a@test.com' } };
    const order = await (await createOrderRoute(orderReq())).json();
    approveResponse = approved(order.amount);

    expect(order.returnUrl).toBe('https://ksae-notice.test/api/payments/return');

    const res = await returnRoute(returnReq(returnFields(order)));
    expect(res.headers.get('location')).toBe(
      `https://ksae-notice.test/payments/result?result=paid&order=${order.orderId}`,
    );
  });

  it('falls back to the forwarded host when SITE_URL is unset', async () => {
    vi.stubEnv('SITE_URL', '');
    const userId = seedUser(db, { googleId: 'g1', email: 'a@test.com', subscriptionExpiresAt: null });
    mockSessionValue = { user: { id: userId, email: 'a@test.com' } };
    const proxied = { 'x-forwarded-host': 'ksae-notice.luftaquila.io', 'x-forwarded-proto': 'https' };

    const order = await (await createOrderRoute(orderReq(proxied))).json();
    expect(order.returnUrl).toBe('https://ksae-notice.luftaquila.io/api/payments/return');

    approveResponse = approved(order.amount);
    const res = await returnRoute(returnReq(returnFields(order), proxied));
    expect(res.headers.get('location')).toContain('https://ksae-notice.luftaquila.io/payments/result?');
  });

  it('never leaks the container address into a redirect', async () => {
    vi.stubEnv('SITE_URL', '');
    const res = await returnRoute(
      returnReq({ orderId: 'nope' }, { host: 'ksae-notice.luftaquila.io' }),
    );
    expect(res.headers.get('location')).not.toContain('0.0.0.0');
    expect(res.headers.get('location')).toContain('https://ksae-notice.luftaquila.io/');
  });
});

describe('POST /api/payments/webhook', () => {
  it('answers with the literal OK body NicePay checks for', async () => {
    const userId = seedUser(db, { googleId: 'g1', email: 'a@test.com', subscriptionExpiresAt: null });
    mockSessionValue = { user: { id: userId, email: 'a@test.com' } };
    const order = await (await createOrderRoute(orderReq())).json();

    const res = await webhookRoute(webhookReq({
      orderId: order.orderId,
      tid: 'tid-1',
      amount: order.amount,
      status: 'paid',
    }));

    expect(res.status).toBe(200);
    expect(await res.text()).toBe('OK');
  });

  // 브라우저가 returnUrl 을 완주하지 못한 승인을 건져 올리는 경로.
  it('settles an order the browser never came back from', async () => {
    const userId = seedUser(db, { googleId: 'g1', email: 'a@test.com', subscriptionExpiresAt: null });
    mockSessionValue = { user: { id: userId, email: 'a@test.com' } };
    const order = await (await createOrderRoute(orderReq())).json();

    await webhookRoute(webhookReq({
      orderId: order.orderId,
      tid: 'tid-1',
      amount: order.amount,
      status: 'paid',
    }));

    expect(orderOf(order.orderId).status).toBe('paid');
    expect(periodOf(userId)).toBe(`${new Date().getFullYear()}-12-31T23:59:59.000Z`);
  });

  it('does not grant a second year after the return already settled', async () => {
    const userId = seedUser(db, { googleId: 'g1', email: 'a@test.com', subscriptionExpiresAt: null });
    const order = await buyOnce(userId);
    const afterReturn = periodOf(userId);

    await webhookRoute(webhookReq({
      orderId: order.orderId,
      tid: 'tid-1',
      amount: order.amount,
      status: 'paid',
    }));

    expect(periodOf(userId)).toBe(afterReturn);
  });

  it('ignores a webhook whose amount does not match the order', async () => {
    const userId = seedUser(db, { googleId: 'g1', email: 'a@test.com', subscriptionExpiresAt: null });
    mockSessionValue = { user: { id: userId, email: 'a@test.com' } };
    const order = await (await createOrderRoute(orderReq())).json();

    await webhookRoute(webhookReq({ orderId: order.orderId, tid: 'tid-1', amount: 100, status: 'paid' }));

    expect(orderOf(order.orderId).status).toBe('pending');
    expect(periodOf(userId)).toBeNull();
  });

  it('ignores a webhook carrying a wrong signature', async () => {
    const userId = seedUser(db, { googleId: 'g1', email: 'a@test.com', subscriptionExpiresAt: null });
    mockSessionValue = { user: { id: userId, email: 'a@test.com' } };
    const order = await (await createOrderRoute(orderReq())).json();

    await webhookRoute(webhookReq({
      orderId: order.orderId,
      tid: 'tid-1',
      amount: order.amount,
      ediDate: '2026-08-19T12:00:00.000+0900',
      status: 'paid',
      signature: '0'.repeat(64),
    }));

    expect(orderOf(order.orderId).status).toBe('pending');
  });

  // 나이스페이 관리자 화면에서 직접 취소한 건이 이 경로로 들어온다.
  it('rolls the period back when the gateway reports a cancellation', async () => {
    const userId = seedUser(db, { googleId: 'g1', email: 'a@test.com', subscriptionExpiresAt: null });
    const order = await buyOnce(userId);

    const hook = { orderId: order.orderId, tid: 'tid-1', amount: order.amount, status: 'cancelled' };
    await webhookRoute(webhookReq(hook));
    await webhookRoute(webhookReq(hook));

    expect(periodOf(userId)).toBeNull();
    expect(orderOf(order.orderId).status).toBe('cancelled');
  });
});

// 결제창을 열었다 닫기만 해도 주문 행은 pending 으로 남는다. 그대로 두면
// "pending 으로 오래 남은 건 = 지급 누락"이라는 운영 신호가 버려진 주문에 묻힌다.
describe('abandoned order cleanup', () => {
  // createdAt 은 SQLite `datetime('now')` 형식으로 들어온다. ISO 문자열을 쓰면
  // 실제 데이터와 형식이 달라 비교가 뒤집히므로, 같은 형식으로 맞춰 준다.
  function ageOrder(orderId: string, minutes: number) {
    const stamp = new Date(Date.now() - minutes * 60_000)
      .toISOString()
      .replace('T', ' ')
      .slice(0, 19);
    db.update(payments)
      .set({ createdAt: stamp })
      .where(eq(payments.orderId, orderId))
      .run();
  }

  async function openOrder(userId: number) {
    mockSessionValue = { user: { id: userId, email: 'a@test.com' } };
    return (await (await createOrderRoute(orderReq())).json()) as { orderId: string; amount: number };
  }

  it('expires only the orders past the window, and counts each one once', async () => {
    const userId = seedUser(db, { googleId: 'g1', email: 'a@test.com', subscriptionExpiresAt: null });
    const stale = await openOrder(userId);
    const fresh = await openOrder(userId);
    ageOrder(stale.orderId, 61);

    expect(expireStaleOrders()).toBe(1);
    expect(orderOf(stale.orderId).status).toBe('expired');
    expect(orderOf(fresh.orderId).status).toBe('pending');
    expect(expireStaleOrders()).toBe(0);
  });

  it('never touches a settled order', async () => {
    const userId = seedUser(db, { googleId: 'g1', email: 'a@test.com', subscriptionExpiresAt: null });
    const order = await buyOnce(userId);
    ageOrder(order.orderId, 500);

    expect(expireStaleOrders()).toBe(0);
    expect(orderOf(order.orderId).status).toBe('paid');
  });

  // 만료를 승인 게이트로 만들면 청구는 됐는데 기간이 늘지 않은 주문이 생긴다.
  it('still settles an order that expired before the buyer finished', async () => {
    const userId = seedUser(db, { googleId: 'g1', email: 'a@test.com', subscriptionExpiresAt: null });
    const order = await openOrder(userId);
    ageOrder(order.orderId, 61);
    expireStaleOrders();
    expect(orderOf(order.orderId).status).toBe('expired');

    approveResponse = approved(order.amount);
    await returnRoute(returnReq(returnFields(order)));

    expect(orderOf(order.orderId).status).toBe('paid');
    expect(periodOf(userId)).toBe(`${new Date().getFullYear()}-12-31T23:59:59.000Z`);
  });

  it('still records a failure against an expired order', async () => {
    const userId = seedUser(db, { googleId: 'g1', email: 'a@test.com', subscriptionExpiresAt: null });
    const order = await openOrder(userId);
    ageOrder(order.orderId, 61);
    expireStaleOrders();

    await returnRoute(returnReq(returnFields(order, {
      authResultCode: '1001',
      authResultMsg: '사용자가 취소하였습니다',
    })));

    const stored = orderOf(order.orderId);
    expect(stored.status).toBe('failed');
    expect(stored.failReason).toBe('사용자가 취소하였습니다');
  });

  it('grants only once even after expiry', async () => {
    const userId = seedUser(db, { googleId: 'g1', email: 'a@test.com', subscriptionExpiresAt: null });
    const order = await openOrder(userId);
    ageOrder(order.orderId, 61);
    expireStaleOrders();
    approveResponse = approved(order.amount);

    await returnRoute(returnReq(returnFields(order)));
    const afterFirst = periodOf(userId);
    await returnRoute(returnReq(returnFields(order)));

    expect(periodOf(userId)).toBe(afterFirst);
  });
});

describe('GET /api/payments', () => {
  it('returns 401 when not authenticated', async () => {
    expect((await listRoute()).status).toBe(401);
  });

  it('hides the transaction key and raw payloads from the buyer', async () => {
    const userId = seedUser(db, { googleId: 'g1', email: 'a@test.com', subscriptionExpiresAt: null });
    await buyOnce(userId);

    const body = await (await listRoute()).json();

    expect(body.payments.length).toBe(1);
    expect(body.payments[0].status).toBe('paid');
    expect(body.payments[0].tid).toBeUndefined();
    expect(JSON.stringify(body)).not.toContain('rawApprove');
  });

  it('does not show one buyer another buyer\'s orders', async () => {
    const mine = seedUser(db, { googleId: 'g1', email: 'a@test.com', subscriptionExpiresAt: null });
    const theirs = seedUser(db, { googleId: 'g2', email: 'b@test.com', subscriptionExpiresAt: null });
    await buyOnce(theirs, 'b@test.com');

    mockSessionValue = { user: { id: mine, email: 'a@test.com' } };
    expect((await (await listRoute()).json()).payments).toEqual([]);
  });
});

describe('admin payments', () => {
  it('refuses a non-admin', async () => {
    const userId = seedUser(db, { googleId: 'g1', email: 'a@test.com' });
    mockSessionValue = { user: { id: userId, email: 'a@test.com', isAdmin: false } };

    expect((await adminListRoute(new NextRequest('http://localhost/api/admin/payments'))).status).toBe(403);
    expect((await adminCancelRoute(adminCancelReq({ orderId: 'x' }))).status).toBe(403);
  });

  it('cancels at the gateway first and only then rolls the period back', async () => {
    const userId = seedUser(db, { googleId: 'g1', email: 'a@test.com', subscriptionExpiresAt: null });
    const order = await buyOnce(userId);
    expect(periodOf(userId)).not.toBeNull();

    mockSessionValue = { user: { id: userId, email: 'a@test.com', isAdmin: true } };
    const res = await adminCancelRoute(adminCancelReq({ orderId: order.orderId, reason: '테스트 취소' }));

    expect(res.status).toBe(200);
    expect((await res.json()).rolledBack).toBe(true);
    expect(cancelCalls).toEqual([{ tid: 'tid-1', reason: '테스트 취소', orderId: order.orderId }]);
    expect(periodOf(userId)).toBeNull();
    expect(orderOf(order.orderId).status).toBe('cancelled');
  });

  it('restores the previous expiry rather than clearing it outright', async () => {
    const userId = seedUser(db, { googleId: 'g1', email: 'a@test.com', subscriptionExpiresAt: EXPIRED });
    const order = await buyOnce(userId);

    mockSessionValue = { user: { id: userId, email: 'a@test.com', isAdmin: true } };
    await adminCancelRoute(adminCancelReq({ orderId: order.orderId }));

    expect(periodOf(userId)).toBe(EXPIRED);
  });

  // 되돌리면 나중 결제까지 무효로 만들어 버리므로 손대지 않는다.
  it('leaves the period alone when a later payment already moved it', async () => {
    // 첫 결제는 갱신 창 전(기본 시계 9월, 올해), 두 번째 결제(내년)는 창이 열린 12월에.
    // 창 안에서는 구독이 없던 사람도 첫 결제로 내년까지 받으므로 두 결제를 창 앞뒤로 나눈다.
    const userId = seedUser(db, { googleId: 'g1', email: 'a@test.com', subscriptionExpiresAt: null });
    const first = await buyOnce(userId);
    inDecember();
    const second = await buyOnce(userId);
    const afterSecond = periodOf(userId);

    mockSessionValue = { user: { id: userId, email: 'a@test.com', isAdmin: true } };
    const res = await adminCancelRoute(adminCancelReq({ orderId: first.orderId }));

    expect((await res.json()).rolledBack).toBe(false);
    expect(periodOf(userId)).toBe(afterSecond);
    expect(orderOf(first.orderId).status).toBe('cancelled');
    expect(orderOf(second.orderId).status).toBe('paid');
  });

  it('keeps the period when the gateway refuses the cancellation', async () => {
    const userId = seedUser(db, { googleId: 'g1', email: 'a@test.com', subscriptionExpiresAt: null });
    const order = await buyOnce(userId);
    const granted = periodOf(userId);
    cancelResponse = { resultCode: '2001', resultMsg: '취소 기간이 지났습니다' };

    mockSessionValue = { user: { id: userId, email: 'a@test.com', isAdmin: true } };
    const res = await adminCancelRoute(adminCancelReq({ orderId: order.orderId }));

    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('취소 기간이 지났습니다');
    expect(periodOf(userId)).toBe(granted);
    expect(orderOf(order.orderId).status).toBe('paid');
  });

  it('refuses to cancel an order that was never paid', async () => {
    const userId = seedUser(db, { googleId: 'g1', email: 'a@test.com', subscriptionExpiresAt: null });
    mockSessionValue = { user: { id: userId, email: 'a@test.com' } };
    const order = await (await createOrderRoute(orderReq())).json();

    mockSessionValue = { user: { id: userId, email: 'a@test.com', isAdmin: true } };
    const res = await adminCancelRoute(adminCancelReq({ orderId: order.orderId }));

    expect(res.status).toBe(400);
    expect(cancelCalls).toEqual([]);
  });
});
