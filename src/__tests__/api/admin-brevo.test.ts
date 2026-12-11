import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { MockSession } from '../helpers';

let mockAdminSession: MockSession = null;
let creditsError: Error | null = null;

vi.mock('@/lib/auth', () => ({
  requireAdmin: () => mockAdminSession,
}));

vi.mock('@/lib/email/brevo', () => ({
  getRemainingCredits: vi.fn(async () => {
    if (creditsError) throw creditsError;
    return 280;
  }),
}));

const { GET } = await import('@/app/api/admin/brevo/route');

describe('GET /api/admin/brevo', () => {
  const savedKey = process.env.BREVO_API_KEY;

  beforeEach(() => {
    mockAdminSession = { user: { id: 1, isAdmin: true } };
    creditsError = null;
    process.env.BREVO_API_KEY = 'test-key';
  });

  afterEach(() => {
    if (savedKey === undefined) delete process.env.BREVO_API_KEY;
    else process.env.BREVO_API_KEY = savedKey;
  });

  it('returns 403 when not admin', async () => {
    mockAdminSession = null;
    expect((await GET()).status).toBe(403);
  });

  it('returns the remaining credits', async () => {
    expect(await (await GET()).json()).toEqual({ status: 'ok', remaining: 280 });
  });

  it('says when the key is not configured', async () => {
    delete process.env.BREVO_API_KEY;
    expect(await (await GET()).json()).toEqual({ status: 'not_configured', remaining: null });
  });

  it('says when Brevo returns an error, without the raw body', async () => {
    creditsError = new Error('Brevo account API error 401: {"message":"Key not found","code":"unauthorized"}');
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const data = await (await GET()).json();
    spy.mockRestore();
    expect(data).toEqual({ status: 'error', remaining: null, reason: 'API 키 거부' });
  });
});
