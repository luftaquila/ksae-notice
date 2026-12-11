// 네이버 IndexNow 의 key 파일. 사이트 루트의 <key>.txt 가 key 를 그대로 돌려주면 소유자로 본다.
// 이미지가 public/ 을 싣지 않아서(standalone) 라우트로 둔다.
export const dynamic = 'force-static';

export function GET() {
  return new Response('933ad0b2ab2180cd50e437053e221737', { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}
