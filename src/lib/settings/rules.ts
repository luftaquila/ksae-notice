// 관리자 설정 중 숫자 값의 허용 범위. 설정 API(PUT)가 저장 전에 거르고, 설정 탭이 같은
// 규칙으로 입력칸 밑에 바로 알려 준다 — 그래서 DB·서버 모듈을 들이지 않는다.
//
// 예전에는 아무 문자열이나 저장됐다. "abc" 같은 값은 parseInt 가 NaN 을 내고 NaN 과의
// 비교는 언제나 거짓이라 하루 발송 상한이 사라졌고, 구독료 1~999 는 카드 승인이 거절되는
// 값이라 읽는 쪽(getSubscriptionPrice)이 말없이 1,000원으로 바꿔 썼다.

// 나이스페이 카드 최소 승인금액 (lib/payment/nicepay 의 MIN_CARD_AMOUNT 와 같은 값 — 테스트가 맞춰 본다).
// nicepay 모듈은 node:crypto 를 들여 화면 쪽에서 가져올 수 없다.
export const MIN_CARD_PRICE = 1000;

export type SettingError = { field: string; message: string };

const DIGITS = /^\d+$/;

function asText(value: unknown): string {
  return typeof value === 'number' || typeof value === 'string' ? String(value).trim() : '';
}

// 값이 맞으면 null, 아니면 화면에 그대로 띄울 문구.
export function checkSetting(key: string, value: unknown): string | null {
  const text = asText(value);
  switch (key) {
    case 'subscriptionPrice': {
      if (!DIGITS.test(text)) return '0 이상의 정수(원)로 입력하세요.';
      const price = Number(text);
      if (price > 0 && price < MIN_CARD_PRICE) {
        return `0원(무료) 또는 ${MIN_CARD_PRICE.toLocaleString('ko-KR')}원 이상만 됩니다. 카드는 ${MIN_CARD_PRICE.toLocaleString('ko-KR')}원 미만을 승인하지 않습니다.`;
      }
      return null;
    }
    case 'maxEmailsPerUserPerDay':
      return DIGITS.test(text) && Number(text) >= 1 ? null : '1 이상의 정수로 입력하세요.';
    case 'maxSubscribers':
      return DIGITS.test(text) ? null : '0 이상의 정수로 입력하세요.';
    case 'brevoReserve':
      return DIGITS.test(text) ? null : '0 이상의 정수로 입력하세요.';
    default:
      return null;
  }
}

// 들어온 키 중 첫 번째 잘못된 값. 하나라도 틀리면 아무것도 저장하지 않는다.
export function findSettingError(body: Record<string, unknown>, keys: readonly string[] = Object.keys(body)): SettingError | null {
  for (const key of keys) {
    if (!(key in body)) continue;
    const message = checkSetting(key, body[key]);
    if (message) return { field: key, message };
  }
  return null;
}

// 설정 API 가 거르는 키. brevoReserve 는 빈 값·음수를 기본값(30)으로 접어 저장하는 기존 규칙이
// 있어(parseBrevoReserve) 서버에서는 거절하지 않고, 화면에서만 미리 알린다.
export const VALIDATED_SETTING_KEYS = ['subscriptionPrice', 'maxEmailsPerUserPerDay', 'maxSubscribers'] as const;
