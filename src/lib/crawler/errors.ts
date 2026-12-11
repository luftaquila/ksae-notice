// 크롤 실패 사유 코드와 그 이름. DB 를 모르므로 관리자 화면(클라이언트)에서도 쓴다.

// 실패 사유 코드 (crawl_logs.error). 원문(URL·스택)은 콘솔에만 남는다.
export type CrawlErrorCode = `http_${number}` | 'timeout' | 'network' | 'tls' | 'stale' | 'error';

// cleanupStaleCrawlLogs 가 10분 넘게 끝나지 않은 행을 접을 때 쓴다 — 프로세스가 크롤 도중
// 재시작됐거나 응답이 오지 않아 멈춘 경우.
export const STALE_CRAWL_ERROR: CrawlErrorCode = 'stale';

// fetchPage 가 던지는 "Failed to fetch <url>: <status>" 와, Node fetch(undici)가 연결 단계에서
// 던지는 TypeError('fetch failed') 의 cause.code 를 코드로 접는다.
export function crawlErrorCode(error: unknown): CrawlErrorCode {
  const message = error instanceof Error ? error.message : String(error);
  const http = /^Failed to fetch \S+: (\d{3})$/.exec(message);
  if (http) return `http_${Number(http[1])}`;

  const cause = error instanceof Error ? (error.cause as { code?: unknown } | undefined) : undefined;
  const code = typeof cause?.code === 'string' ? cause.code : '';
  if (/TIMEOUT|ETIMEDOUT/.test(code) || /timeout/i.test(message)) return 'timeout';
  if (/^ERR_(SSL|TLS)|^EPROTO$|CERT/.test(code)) return 'tls';
  if (code || message === 'fetch failed') return 'network';
  return 'error';
}

export function crawlErrorLabel(code: string | null): string {
  if (!code) return '';
  const http = /^http_(\d{3})$/.exec(code);
  if (http) return `HTTP ${http[1]}`;
  switch (code) {
    case 'timeout': return '응답 시간 초과';
    case 'network': return '연결 실패';
    case 'tls': return 'TLS 오류';
    case 'stale': return '10분 넘게 끝나지 않음';
    default: return '처리 오류';
  }
}
