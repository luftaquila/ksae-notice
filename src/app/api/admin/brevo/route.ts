import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/auth';
import { getRemainingCredits } from '@/lib/email/brevo';
import { emailErrorCode, emailErrorLabel } from '@/lib/email/errors';

// 개요의 Brevo 잔량 카드. 예전에는 무엇이 잘못돼도 remaining: null 이라 화면이 '...' 에 멈춰
// 읽는 중인지, 키가 없는지, Brevo 가 오류를 냈는지 알 수 없었다.
//   ok             — remaining 에 잔량
//   not_configured — BREVO_API_KEY 가 없다 (발송도 안 된다)
//   error          — Brevo 가 오류를 냈다. reason 에 짧은 이름 (원문은 싣지 않는다)
export async function GET() {
  if (!(await requireAdmin())) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  if (!process.env.BREVO_API_KEY) {
    return NextResponse.json({ status: 'not_configured', remaining: null });
  }

  try {
    const remaining = await getRemainingCredits();
    return NextResponse.json({ status: 'ok', remaining });
  } catch (error) {
    const code = emailErrorCode(error instanceof Error ? error.message : String(error));
    console.error(`[Admin] Brevo credits check failed: ${code}`);
    return NextResponse.json({ status: 'error', remaining: null, reason: emailErrorLabel(code) });
  }
}
