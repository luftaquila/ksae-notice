import type { Metadata } from 'next';
import HomeClient from './HomeClient';
import { POSTS_PER_PAGE } from '@/lib/constants';
import { listPosts } from '@/lib/posts/list';
import { SITE_URL } from '@/lib/site';

// 첫 쪽 글 목록을 요청마다 DB 에서 읽어 HTML 에 담는다.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  alternates: { canonical: '/' },
};

const WEBSITE_LD = JSON.stringify({
  '@context': 'https://schema.org',
  '@type': 'WebSite',
  name: 'KSAE 공지봇',
  url: `${SITE_URL}/`,
});

export default function Home() {
  const first = listPosts({ pinnedFirst: true, page: 1, limit: POSTS_PER_PAGE });
  const posts = first.posts.map(({ id, boardType, postNumber, title, category, date, isPinned, url }) => ({
    id,
    boardType,
    postNumber,
    title,
    category,
    date,
    isPinned,
    url,
  }));

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: WEBSITE_LD }} />
      <HomeClient initialPosts={{ posts, totalPages: first.totalPages }} />
    </>
  );
}
