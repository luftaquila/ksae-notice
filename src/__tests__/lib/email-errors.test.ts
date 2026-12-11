import { describe, it, expect } from 'vitest';
import { describeEmailError, emailErrorCode, scrubAddresses } from '@/lib/email/errors';

describe('email error descriptions', () => {
  it('turns Brevo errors into a short label and the message, not the raw JSON', () => {
    expect(describeEmailError('Brevo API error 400: {"code":"invalid_parameter","message":"email is not valid in to"}'))
      .toEqual({ code: 'invalid_address', label: '받는 주소 오류', detail: 'email is not valid in to' });
    expect(describeEmailError('Brevo API error 429: {"code":"too_many_requests"}'))
      .toEqual({ code: 'rate_limited', label: '요청 한도 초과', detail: 'too_many_requests' });
    expect(describeEmailError('Brevo API error 502: ')).toMatchObject({ code: 'brevo_server', detail: '' });
  });

  it('names configuration and network failures', () => {
    expect(emailErrorCode('BREVO_API_KEY is not set')).toBe('no_key');
    expect(emailErrorCode('SENDER_EMAIL is not set')).toBe('no_sender');
    expect(emailErrorCode('fetch failed')).toBe('network');
    expect(emailErrorCode('Brevo account API error 401: {}')).toBe('unauthorized');
    expect(emailErrorCode('something else')).toBe('unknown');
  });

  it('scrubs addresses before an error is stored', () => {
    expect(scrubAddresses('Invalid recipient kim.minjun+x@example.co.kr in to')).toBe('Invalid recipient <주소> in to');
  });
});

it('adds no detail when the label already says it', () => {
  expect(describeEmailError('Daily per-user limit reached: 2')).toEqual({ code: 'daily_limit', label: '하루 한도', detail: '' });
  expect(describeEmailError('BREVO_API_KEY is not set').detail).toBe('');
});
