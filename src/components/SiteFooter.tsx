'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { ftcBusinessUrl } from '@/lib/ftc';

// 하단정보. 법이 요구하는 만큼만 싣는다.
//
// - 사업자 정보는 초기 화면(/)과 구독을 파는 화면(/dashboard)에만 둔다. 전자상거래법 시행규칙
//   제7조제1항은 초기 화면에, 법 제13조제1항은 청약을 받으려는 표시·광고에 신원정보를 요구한다.
//   나머지 화면은 링크 한 줄이다. 판매자 정보 전체는 /policy 에 있다.
// - 이용약관은 연결 화면으로 대신할 수 있다(시행규칙 제7조제1항 단서).
// - 휴대전화 화면에서는 대표자 성명과 사업자등록번호를 펼쳐야 보이게 접는다(시행규칙 제7조제3항).
//   나머지 항목과 공정위 사업자정보 공개페이지 연결(제7조제2항)은 접지 않는다.
//
// 값은 관리자 설정에 있으므로 정적으로 박지 않고 /api/policy 에서 읽는다.
interface Business {
  bizName: string;
  bizOwner: string;
  bizRegNo: string;
  bizMailOrderNo: string;
  bizAddress: string;
  bizTel: string;
  bizEmail: string;
  bizHosting: string;
}

const LINKS = [
  { href: '/policy', label: '이용약관' },
  { href: '/policy#privacy', label: '개인정보처리방침' },
  { href: '/policy#refund', label: '취소·환불규정' },
];

// 사업자 정보를 싣는 화면.
const BUSINESS_PATHS = new Set(['/', '/dashboard']);

const LINK = 'hover:text-gray-600 dark:hover:text-gray-300 transition';

export default function SiteFooter() {
  const pathname = usePathname();
  const showBusiness = BUSINESS_PATHS.has(pathname);
  const [business, setBusiness] = useState<Business | null>(null);
  // 휴대전화 화면에서 접어 둔 대표자·사업자등록번호를 펼쳤는지
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!showBusiness || business) return;
    fetch('/api/policy')
      .then((res) => res.json())
      .then((data) => setBusiness(data.business))
      .catch(() => {});
  }, [showBusiness, business]);

  const or = (value?: string) => value || '미등록';
  const ftcUrl = business ? ftcBusinessUrl(business.bizRegNo) : null;
  // 휴대전화 화면에서 접히는 항목. sm 이상에서는 늘 보인다.
  const folded = open ? '' : 'hidden sm:inline';

  return (
    <footer className="border-t border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 py-2.5">
      <div className="max-w-6xl mx-auto px-4 text-[11px] leading-relaxed text-gray-400 dark:text-gray-500">
        <div className="flex flex-wrap gap-x-3 gap-y-0.5">
          {LINKS.map((link) => (
            <a key={link.href} href={link.href} className={LINK}>
              {link.label}
            </a>
          ))}
        </div>

        {showBusiness && business && (
          <div className="mt-0.5 flex flex-wrap gap-x-2 gap-y-0.5">
            <span>{or(business.bizName)}</span>
            <span className={folded}>대표 {or(business.bizOwner)}</span>
            <span className={folded}>사업자등록번호 {or(business.bizRegNo)}</span>
            {!open && (
              <button
                type="button"
                onClick={() => setOpen(true)}
                aria-expanded={false}
                className={`sm:hidden cursor-pointer underline underline-offset-2 ${LINK}`}
              >
                대표·사업자등록번호
              </button>
            )}
            {ftcUrl && (
              <a href={ftcUrl} target="_blank" rel="noopener noreferrer" className={`underline underline-offset-2 ${LINK}`}>
                사업자정보 확인
              </a>
            )}
            <span>통신판매업 {or(business.bizMailOrderNo)}</span>
            <span>{or(business.bizAddress)}</span>
            <span>{or(business.bizTel)}</span>
            {business.bizEmail ? (
              <a href={`mailto:${business.bizEmail}`} className={LINK}>{business.bizEmail}</a>
            ) : (
              <span>이메일 미등록</span>
            )}
            <span>호스팅 {or(business.bizHosting)}</span>
          </div>
        )}
      </div>
    </footer>
  );
}
