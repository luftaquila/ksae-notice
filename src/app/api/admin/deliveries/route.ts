import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { postDeliveryCounts, queueView } from '@/lib/admin/emails';

// 최근 글마다 몇 명에게 갔는지, 그리고 지금 큐에서 기다리는 사람.
export async function GET() {
  if (!(await requireAdmin())) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }
  const db = getDb();
  return NextResponse.json({ posts: postDeliveryCounts(db), queue: queueView(db) });
}
