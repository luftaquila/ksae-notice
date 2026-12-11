import { CATEGORY_COLORS, getPostLabel } from '../constants';

interface PostInfo {
  id: number;
  title: string;
  category: string | null;
  date: string;
  boardType: string;
  previousTitle?: string;
}

// 메일 클라이언트는 CSS 변수를 못 읽어 색을 직접 쓴다. 값은 globals.css 와 같다 — 남색 #0d2f75 은
// KSAE 게시판의 강조색, 나머지는 무채색 회색이고, 주황은 '수정됨' 상태에만 쓴다.
function getBaseStyle() {
  return `
    body { font-family: -apple-system, BlinkMacSystemFont, 'Apple SD Gothic Neo', 'Segoe UI', 'Malgun Gothic', sans-serif; margin: 0; padding: 0; background: #f5f5f5; }
    .container { max-width: 600px; margin: 0 auto; background: #ffffff; }
    .header { background: #0d2f75; color: #ffffff; padding: 24px; text-align: center; }
    .header h1 { margin: 0; font-size: 20px; }
    .content { padding: 24px; }
    .post-item { display: block; border-left: 4px solid #0d2f75; padding: 12px 16px; margin-bottom: 12px; background: #fafafa; text-decoration: none; color: inherit; }
    .post-item:hover { background: #f5f5f5; }
    .post-item .category { display: inline-block; font-size: 12px; padding: 2px 8px; border-radius: 4px; margin-bottom: 4px; }
    .post-item .title { font-size: 15px; color: #171717; font-weight: 600; }
    .post-item .date { font-size: 12px; color: #737373; margin-top: 4px; }
    .footer { padding: 16px 24px; text-align: center; font-size: 12px; color: #737373; border-top: 1px solid #e5e5e5; }
    .btn { display: inline-block; padding: 10px 24px; background: #0d2f75; color: #ffffff !important; text-decoration: none; border-radius: 6px; font-weight: 600; }
  `;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const DEFAULT_EMAIL_COLORS = { bg: '#e5e5e5', text: '#404040' };

export function newPostNotification(postsByCategory: PostInfo[], siteUrl: string): string {
  const hasNew = postsByCategory.some((p) => !p.previousTitle);
  const hasUpdated = postsByCategory.some((p) => p.previousTitle);

  const postsHtml = postsByCategory
    .map((post) => {
      const categoryLabel = getPostLabel(post.boardType, post.category);
      const colors = CATEGORY_COLORS[categoryLabel]?.email || DEFAULT_EMAIL_COLORS;
      const postUrl = `${siteUrl}/go/${post.id}`;
      const isUpdated = !!post.previousTitle;
      const borderColor = isUpdated ? '#d97706' : '#0d2f75';
      return `
        <a href="${escapeHtml(postUrl)}" class="post-item" style="border-left-color: ${borderColor};">
          <span class="category" style="background: ${colors.bg}; color: ${colors.text};">${escapeHtml(categoryLabel)}</span>${isUpdated ? ' <span style="font-size: 12px; color: #b45309; font-weight: 600;">수정됨</span>' : ''}
          <div class="title">${escapeHtml(post.title)}</div>${isUpdated ? `\n          <div style="font-size: 12px; color: #737373; margin-top: 2px; text-decoration: line-through;">${escapeHtml(post.previousTitle!)}</div>` : ''}
          <div class="date">${escapeHtml(post.date)}</div>
        </a>
      `;
    })
    .join('');

  return `<!DOCTYPE html>
<html>
<head><style>${getBaseStyle()}</style></head>
<body>
  <div class="container">
    <div class="header">
      <h1>KSAE 공지봇 - ${hasNew && hasUpdated ? '게시글 알림' : hasUpdated ? '게시글 수정 알림' : '새 게시글 알림'}</h1>
    </div>
    <div class="content">
      <p style="color: #404040;">${hasNew && hasUpdated ? '알림을 켠 카테고리에 새 게시글이 등록되고, 기존 게시글이 수정되었습니다.' : hasUpdated ? '알림을 켠 카테고리의 게시글이 수정되었습니다.' : '알림을 켠 카테고리에 새 게시글이 등록되었습니다.'}</p>
      ${postsHtml}
      <p style="text-align: center; margin-top: 24px;">
        <a href="${siteUrl}/dashboard" class="btn" style="color: #ffffff;">알림 설정 관리</a>
      </p>
    </div>
  </div>
</body>
</html>`;
}

export function renewalReminder(userName: string, siteUrl: string): string {
  return `<!DOCTYPE html>
<html>
<head><style>${getBaseStyle()}</style></head>
<body>
  <div class="container">
    <div class="header">
      <h1>KSAE 공지봇 구독 갱신 안내</h1>
    </div>
    <div class="content">
      <p style="color: #404040;">안녕하세요${userName ? `, ${escapeHtml(userName)}` : ''}님.</p>
      <p style="color: #404040;">현재 구독 중인 KSAE 공지봇 서비스가 <strong>12월 31일</strong>에 만료됩니다.</p>
      <p style="color: #404040;">계속 알림을 받으시려면 아래 버튼을 눌러 다음 해 구독료를 결제해 주세요.</p>
      <p style="text-align: center; margin-top: 24px;">
        <a href="${siteUrl}/dashboard" class="btn">구독 갱신하기</a>
      </p>
      <p style="color: #737373; font-size: 13px; margin-top: 16px;">갱신하지 않으면 12월 31일 이후 알림이 중단됩니다.</p>
    </div>
  </div>
</body>
</html>`;
}
