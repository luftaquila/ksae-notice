import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { listSendLog } from '@/lib/admin/emails';

// 발송 기록. 메일 한 통에 한 줄, 최근 것부터.
// ?user=이메일 일부 &userId= &status=sent|failed|skipped &type=live|backlog|renewal_reminder
// &from=YYYY-MM-DD &to=YYYY-MM-DD (KST 날짜) &offset= &limit=
export async function GET(request: NextRequest) {
  if (!(await requireAdmin())) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }
  const p = request.nextUrl.searchParams;
  const int = (key: string) => {
    const value = p.get(key);
    return value && /^\d+$/.test(value) ? Number(value) : undefined;
  };
  return NextResponse.json(listSendLog(getDb(), {
    user: p.get('user') ?? undefined,
    userId: int('userId'),
    status: p.get('status') ?? undefined,
    type: p.get('type') ?? undefined,
    from: p.get('from') ?? undefined,
    to: p.get('to') ?? undefined,
    offset: int('offset'),
    limit: int('limit'),
  }));
}
