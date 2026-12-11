'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { BOARDS, CATEGORY_COLORS, NOTICE_CATEGORIES, POSTS_PER_PAGE as PER_PAGE, getBoardCode, getPostLabel } from '@/lib/constants';
import CategoryFilter from './CategoryFilter';

export interface Post {
  id: number;
  boardType: string;
  postNumber: number;
  title: string;
  category: string | null;
  date: string;
  isPinned: number;
  url: string;
}

// 필터 값은 라벨 그대로다 (/api/posts 의 categories 파라미터). 공지 카테고리 다음에
// 나머지 게시판이 BOARDS 순서로 온다.
const ALL_CATEGORIES = [
  ...Object.values(NOTICE_CATEGORIES),
  ...BOARDS.filter((b) => b.type !== 'notice').map((b) => b.label),
].map((label) => ({ id: label, label }));

function getMobileUrl(post: Post): string {
  return `https://www.ksae.org/jajak/mobile/bbs/view.php?number=${post.postNumber}&page=1&code=${getBoardCode(post.boardType)}`;
}

// 등록일은 YYYY-MM-DD 로만 보인다.
function formatPostDate(date: string): string {
  return date.slice(0, 10);
}

function useIsMobile() {
  const [isMobile, setIsMobile] = useState(false);
  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth < 640);
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);
  return isMobile;
}

const PAGE_BUTTON =
  'px-2 py-1.5 rounded text-gray-700 dark:text-gray-200 hover:text-blue-600 dark:hover:text-blue-400 active:text-blue-600 dark:active:text-blue-400 disabled:text-gray-300 dark:disabled:text-gray-600 disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 transition cursor-pointer';

// refreshToken 이 바뀌면 같은 조건으로 목록을 다시 읽는다 — 크롤이 끝났다는 신호를 받은
// 페이지가 올려 준다. 페이지 번호·필터는 그대로다. initial 은 서버가 그린 첫 쪽이다 —
// 크롤러가 JS 없이도 글 목록을 읽게 하고, 첫 로드에 '불러오는 중' 을 띄우지 않는다.
export default function PostTable({
  refreshToken = 0,
  initial,
}: {
  refreshToken?: number;
  initial?: { posts: Post[]; totalPages: number };
}) {
  const [posts, setPosts] = useState<Post[]>(initial?.posts ?? []);
  const [loading, setLoading] = useState(!initial);
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const debounceRef = useRef<ReturnType<typeof setTimeout>>(null);
  const [page, setPage] = useState(1);
  const [pinnedFirst, setPinnedFirst] = useState(true);

  useEffect(() => {
    const savedPinned = localStorage.getItem('pinnedFirst');
    if (savedPinned !== null) setPinnedFirst(savedPinned === 'true');
  }, []);
  const [totalPages, setTotalPages] = useState(initial?.totalPages ?? 1);
  const isMobile = useIsMobile();

  const isInitialLoad = useRef(!initial);

  const fetchPosts = useCallback(async () => {
    if (isInitialLoad.current) setLoading(true);
    const params = new URLSearchParams();

    if (selectedCategories.length > 0) {
      params.set('categories', selectedCategories.join(','));
    }

    if (search) params.set('search', search);
    if (!pinnedFirst) params.set('pinnedFirst', 'false');
    params.set('page', String(page));
    params.set('limit', String(PER_PAGE));

    try {
      const res = await fetch(`/api/posts?${params}`);
      const data = await res.json();
      setPosts(data.posts);
      setTotalPages(data.totalPages);
    } catch {
      console.error('Failed to fetch posts');
    } finally {
      setLoading(false);
      isInitialLoad.current = false;
    }
  }, [selectedCategories, search, page, pinnedFirst]);

  useEffect(() => {
    fetchPosts();
  }, [fetchPosts, refreshToken]);

  useEffect(() => {
    setPage(1);
  }, [selectedCategories, search, pinnedFirst]);

  const handleSearchInput = (value: string) => {
    setSearchInput(value);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => setSearch(value), 150);
  };

  return (
    <div>
      <div className="sticky top-14 z-10 bg-gray-50 dark:bg-gray-950 pt-4 pb-4 -mx-4 px-4">
      {/* Category filter */}
      <div className="mb-3">
        <CategoryFilter
          categories={ALL_CATEGORIES}
          selected={selectedCategories}
          onChange={setSelectedCategories}
        />
      </div>

      {/* Search + pinned toggle */}
      <div className="flex gap-2">
        <input
          type="text"
          value={searchInput}
          onChange={(e) => handleSearchInput(e.target.value)}
          placeholder="제목 검색"
          className="flex-1 px-3 py-1.5 text-sm border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-900 dark:text-gray-100 dark:placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
        <button
          onClick={() => {
            const next = !pinnedFirst;
            setPinnedFirst(next);
            localStorage.setItem('pinnedFirst', String(next));
          }}
          className={`shrink-0 flex items-center gap-1.5 px-3 py-1.5 text-sm rounded-lg border transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 ${
            pinnedFirst
              ? 'bg-blue-50 text-blue-600 border-blue-200 hover:bg-blue-100 active:bg-blue-100 dark:bg-blue-500/10 dark:text-blue-400 dark:border-blue-500/30 dark:hover:bg-blue-500/20 dark:active:bg-blue-500/20'
              : 'bg-gray-50 text-gray-500 border-gray-200 hover:bg-gray-100 active:bg-gray-100 dark:bg-gray-800 dark:text-gray-400 dark:border-gray-700 dark:hover:bg-gray-700 dark:active:bg-gray-700'
          }`}
          title={pinnedFirst ? '고정 공지 우선 정렬 (클릭하면 시간순)' : '시간순 정렬 (클릭하면 고정 공지 우선)'}
        >
          <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 6h16M7 12h10M10 18h4" />
          </svg>
          <span className="text-base leading-none">{pinnedFirst ? '\u{1F4CC}' : '\u{1F552}'}</span>
        </button>
      </div>
      </div>

      {/* Post list */}
      <div className="bg-white dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-800 overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-gray-400 dark:text-gray-500">불러오는 중...</div>
        ) : posts.length === 0 ? (
          <div className="p-8 text-center text-gray-400 dark:text-gray-500">게시글이 없습니다.</div>
        ) : (
          <table className="w-full">
            <thead>
              <tr className="bg-gray-50 dark:bg-gray-800 text-left text-sm text-gray-500 dark:text-gray-400">
                <th className="hidden sm:table-cell pl-4 pr-2 py-3 whitespace-nowrap text-center w-[1%]">분류</th>
                <th className="pl-4 pr-4 sm:pl-2 sm:pr-2 py-3">제목</th>
                <th className="px-4 py-3 w-[1%] whitespace-nowrap hidden sm:table-cell">등록일</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
              {posts.map((post) => {
                const chipLabel = getPostLabel(post.boardType, post.category);
                const chipColor = CATEGORY_COLORS[chipLabel]?.chip || 'bg-gray-100 text-gray-700';
                return (
                  <tr
                    key={`${post.boardType}-${post.postNumber}`}
                    onClick={(e) => {
                      if ((e.target as HTMLElement).closest('a')) return;
                      window.open(isMobile ? getMobileUrl(post) : post.url, '_blank', 'noopener,noreferrer');
                    }}
                    className="group hover:bg-gray-50 dark:hover:bg-gray-800 active:bg-gray-50 dark:active:bg-gray-800 transition cursor-pointer"
                  >
                    <td className="hidden sm:table-cell pl-4 pr-2 py-3 whitespace-nowrap text-center">
                      <span className={`inline-block text-xs px-1.5 py-0.5 rounded whitespace-nowrap ${chipColor}`}>
                        {chipLabel}
                      </span>
                    </td>
                    <td className="pl-4 pr-4 sm:pl-2 sm:pr-2 py-3">
                      <a
                        href={isMobile ? getMobileUrl(post) : post.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-sm text-gray-900 dark:text-gray-100 hover:text-blue-600 dark:hover:text-blue-400 group-hover:text-blue-600 dark:group-hover:text-blue-400 active:text-blue-600 dark:active:text-blue-400 group-active:text-blue-600 dark:group-active:text-blue-400 transition"
                      >
                        {post.isPinned ? <span className="mr-1">📌</span> : null}
                        {(() => { const d = new Date(post.date); const now = new Date(); return (now.getTime() - d.getTime()) < 3 * 86400000 ? <span className="mr-1">💡</span> : null; })()}
                        {post.title}
                      </a>
                      <div className="mt-1 flex items-center gap-2 sm:hidden">
                        <span className={`inline-block text-xs px-1.5 py-0.5 rounded whitespace-nowrap ${chipColor}`}>
                          {chipLabel}
                        </span>
                        <span className="text-xs text-gray-500 dark:text-gray-400 whitespace-nowrap">{formatPostDate(post.date)}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-sm text-gray-500 dark:text-gray-400 whitespace-nowrap hidden sm:table-cell">{formatPostDate(post.date)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* 쪽 이동: ‹ 이전 · 1 / 87 · 다음 › */}
      <nav aria-label="쪽 이동" className="flex items-center justify-center gap-1 mt-4 text-sm">
        <button
          onClick={() => setPage(Math.max(1, page - 1))}
          disabled={page === 1}
          className={PAGE_BUTTON}
        >
          ‹ 이전
        </button>
        <span className="text-gray-300 dark:text-gray-600" aria-hidden="true">·</span>
        <span className="px-2 text-gray-600 dark:text-gray-300" aria-current="page">
          {page} / {Math.max(1, totalPages)}
        </span>
        <span className="text-gray-300 dark:text-gray-600" aria-hidden="true">·</span>
        <button
          onClick={() => setPage(Math.min(totalPages, page + 1))}
          disabled={page >= totalPages}
          className={PAGE_BUTTON}
        >
          다음 ›
        </button>
      </nav>
    </div>
  );
}
