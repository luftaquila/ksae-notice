// 검색엔진에 알리는 정식 주소. 메타데이터, robots.txt, sitemap 이 같이 쓴다.
export const SITE_URL = (process.env.SITE_URL || 'https://ksae-notice.luftaquila.io').replace(/\/+$/, '');
