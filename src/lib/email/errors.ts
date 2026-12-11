// 발송 실패 사유. email_logs.error 에는 Brevo 가 준 원문이 남는다 — 관리자 화면은 그 원문을
// 그대로 늘어놓지 않고 여기서 고정 코드와 짧은 이름으로 바꿔 보여 준다. 서버 로그에도 이 코드만
// 찍는다 (원문에 주소가 섞일 수 있다). DB 를 모르므로 관리자 화면(클라이언트)에서도 쓴다.

export type EmailErrorCode =
  | 'no_key'
  | 'no_sender'
  | 'invalid_address'
  | 'bad_request'
  | 'unauthorized'
  | 'credits'
  | 'rate_limited'
  | 'brevo_server'
  | 'network'
  | 'timeout'
  | 'daily_limit'
  | 'unknown';

const LABELS: Record<EmailErrorCode, string> = {
  no_key: 'API 키 없음',
  no_sender: '발신 주소 없음',
  invalid_address: '받는 주소 오류',
  bad_request: '요청 오류',
  unauthorized: 'API 키 거부',
  credits: '크레딧 부족',
  rate_limited: '요청 한도 초과',
  brevo_server: 'Brevo 서버 오류',
  network: '연결 실패',
  timeout: '시간 초과',
  daily_limit: '하루 한도',
  unknown: '기타 오류',
};

export function emailErrorCode(raw: string | null | undefined): EmailErrorCode {
  const text = raw ?? '';
  if (/BREVO_API_KEY is not set/.test(text)) return 'no_key';
  if (/SENDER_EMAIL is not set/.test(text)) return 'no_sender';
  if (/Daily per-user limit/.test(text)) return 'daily_limit';
  const status = /Brevo (?:account )?API error (\d{3})/.exec(text);
  if (status) {
    const code = Number(status[1]);
    if (code === 400) return /email|recipient|address/i.test(text) ? 'invalid_address' : 'bad_request';
    if (code === 401 || code === 403) return 'unauthorized';
    if (code === 402) return 'credits';
    if (code === 429) return 'rate_limited';
    if (code >= 500) return 'brevo_server';
    return 'bad_request';
  }
  if (/timeout|timed out|aborted/i.test(text)) return 'timeout';
  if (/fetch failed|ECONN|ENOTFOUND|EAI_AGAIN|socket/i.test(text)) return 'network';
  return 'unknown';
}

export function emailErrorLabel(code: EmailErrorCode): string {
  return LABELS[code];
}

// 화면에 붙일 한 줄 설명. Brevo 응답 JSON 이면 message(없으면 code)만, 아니면 원문을 줄여서.
// "Brevo API error 400:" 같은 머리는 떼어 낸다 — 이름표(label)가 이미 말한다.
export function emailErrorDetail(raw: string | null | undefined, max = 120): string {
  const text = (raw ?? '').trim().replace(/^Brevo (?:account )?API error \d{3}:?\s*/, '');
  if (!text) return '';
  if (text.startsWith('{')) {
    try {
      const parsed = JSON.parse(text) as { message?: unknown; code?: unknown };
      if (typeof parsed.message === 'string' && parsed.message.trim()) return clip(parsed.message.trim(), max);
      if (typeof parsed.code === 'string' && parsed.code.trim()) return clip(parsed.code.trim(), max);
      return '';
    } catch {
      // JSON 이 잘려 있으면 아래에서 원문을 줄여 쓴다.
    }
  }
  return clip(text, max);
}

export function describeEmailError(raw: string | null | undefined): { code: EmailErrorCode; label: string; detail: string } {
  const code = emailErrorCode(raw);
  // 하루 한도·설정 누락은 원문("Daily per-user limit reached: 2", "BREVO_API_KEY is not set")이
  // 이름표와 같은 말이라 덧붙이지 않는다.
  const silent = code === 'daily_limit' || code === 'no_key' || code === 'no_sender';
  return { code, label: LABELS[code], detail: silent ? '' : emailErrorDetail(raw) };
}

// DB 에 남기기 전에 주소처럼 생긴 것을 지운다. Brevo 오류 문구가 받는 주소를 되풀이할 수 있다.
export function scrubAddresses(text: string): string {
  return text.replace(/[^\s"'<>(),;:]+@[^\s"'<>(),;:]+\.[A-Za-z]{2,}/g, '<주소>');
}

function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}
