import { describe, it, expect } from 'vitest';
import { MIN_CARD_PRICE, checkSetting, findSettingError } from '@/lib/settings/rules';
import { MIN_CARD_AMOUNT } from '@/lib/payment/nicepay';

describe('setting rules', () => {
  it('uses the card minimum the payment gateway enforces', () => {
    expect(MIN_CARD_PRICE).toBe(MIN_CARD_AMOUNT);
  });

  it('accepts free (0) and card prices, rejects 1-999', () => {
    expect(checkSetting('subscriptionPrice', '0')).toBeNull();
    expect(checkSetting('subscriptionPrice', 1000)).toBeNull();
    expect(checkSetting('subscriptionPrice', '999')).toMatch(/1,000원/);
    expect(checkSetting('subscriptionPrice', '1')).toMatch(/1,000원/);
  });

  it('reports the first wrong field among the given keys only', () => {
    expect(findSettingError({ maxEmailsPerUserPerDay: 'x', subscriptionPrice: '5' }, ['subscriptionPrice'])?.field).toBe('subscriptionPrice');
    expect(findSettingError({ bizName: 'anything' })).toBeNull();
  });
});
