import { NextRequest, NextResponse } from 'next/server';
import { listPosts } from '@/lib/posts/list';

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;

  return NextResponse.json(
    listPosts({
      board: searchParams.get('board'),
      category: searchParams.get('category'),
      categories: searchParams.get('categories'),
      pinned: searchParams.get('pinned'),
      pinnedFirst: searchParams.get('pinnedFirst') !== 'false',
      page: Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1),
      limit: Math.max(1, Math.min(parseInt(searchParams.get('limit') || '20', 10) || 20, 100)),
      search: searchParams.get('search'),
    }),
  );
}
