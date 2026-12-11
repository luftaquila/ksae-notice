import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/auth';
import { getDb } from '@/lib/db';
import { getOrder } from '@/lib/payment/orders';
import { refundEligibility } from '@/lib/admin/payments';

// 취소 패널이 열릴 때 읽는다: 승인 후 지난 날, 그 뒤로 받은 알림 메일, 규정상 전액 환불 대상인지.
export async function GET(request: NextRequest) {
  if (!(await requireAdmin())) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }
  const orderId = request.nextUrl.searchParams.get('orderId')?.trim();
  if (!orderId) {
    return NextResponse.json({ error: 'Missing orderId' }, { status: 400 });
  }
  const order = getOrder(orderId);
  if (!order) {
    return NextResponse.json({ error: 'Order not found' }, { status: 404 });
  }
  return NextResponse.json(refundEligibility(getDb(), order));
}
