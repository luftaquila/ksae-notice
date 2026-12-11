import { eq, desc, asc, and, or, sql, inArray, isNull } from 'drizzle-orm';
import { getDb } from '@/lib/db';
import { posts } from '@/lib/db/schema';
import { BOARDS, type BoardType } from '@/lib/constants';

// 공지 밖의 게시판은 라벨('규정', '경기결과', '양식')이 그대로 필터 값이다.
const BOARD_TYPE_BY_LABEL = new Map<string, BoardType>(
  BOARDS.filter((b) => b.type !== 'notice').map((b) => [b.label, b.type]),
);

// 고정글 우선 정렬에서 게시판 사이 순서는 BOARDS 순서다 (공지 → 규정 → 경기결과 → 양식).
const BOARD_ORDER = sql`CASE ${posts.boardType} ${sql.join(
  BOARDS.map((b, i) => sql`WHEN ${b.type} THEN ${i}`),
  sql` `,
)} ELSE ${BOARDS.length} END`;

function escapeLike(s: string): string {
  return s.replace(/!/g, '!!').replace(/%/g, '!%').replace(/_/g, '!_');
}

export interface PostQuery {
  board?: string | null;
  category?: string | null;
  categories?: string | null;
  pinned?: string | null;
  pinnedFirst: boolean;
  page: number;
  limit: number;
  search?: string | null;
}

export function listPosts(q: PostQuery) {
  const db = getDb();

  const conditions = [];

  if (q.categories) {
    const cats = q.categories.split(',').filter(Boolean);
    const boardTypes = cats.flatMap((c) => {
      const type = BOARD_TYPE_BY_LABEL.get(c);
      return type ? [type] : [];
    });
    const noticeCats = cats.filter((c) => !BOARD_TYPE_BY_LABEL.has(c));

    const orConds = [];
    if (noticeCats.length > 0) {
      const has공통 = noticeCats.includes('공통');
      const catCondition = has공통
        ? or(inArray(posts.category, noticeCats), isNull(posts.category))
        : inArray(posts.category, noticeCats);
      orConds.push(and(eq(posts.boardType, 'notice'), catCondition));
    }
    if (boardTypes.length > 0) {
      orConds.push(inArray(posts.boardType, boardTypes));
    }
    if (orConds.length === 1) {
      conditions.push(orConds[0]!);
    } else if (orConds.length > 1) {
      conditions.push(or(...orConds)!);
    }
  } else {
    if (q.board) conditions.push(eq(posts.boardType, q.board));
    if (q.category) conditions.push(eq(posts.category, q.category));
  }

  if (q.pinned === 'true') conditions.push(eq(posts.isPinned, 1));
  if (q.pinned === 'false') conditions.push(eq(posts.isPinned, 0));
  if (q.search) conditions.push(sql`${posts.title} LIKE ${'%' + escapeLike(q.search) + '%'} ESCAPE '!'`);

  const where = conditions.length > 0 ? and(...conditions) : undefined;

  // pinnedFirst: pinned DESC → board order (BOARDS) → date DESC
  const order = q.pinnedFirst
    ? [desc(posts.isPinned), asc(BOARD_ORDER), desc(posts.date), desc(posts.postNumber)]
    : [desc(posts.date), desc(posts.postNumber)];

  const items = db
    .select()
    .from(posts)
    .where(where)
    .orderBy(...order)
    .limit(q.limit)
    .offset((q.page - 1) * q.limit)
    .all();
  const countResult = db
    .select({ count: sql<number>`count(*)` })
    .from(posts)
    .where(where)
    .get();

  const total = countResult?.count || 0;
  return {
    posts: items,
    total,
    page: q.page,
    totalPages: Math.ceil(total / q.limit),
  };
}
