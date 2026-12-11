// 공정거래위원회 사업자정보 공개페이지. 초기 화면에 연결해야 한다(전자상거래법 시행규칙 제7조제2항).
// 화면 양쪽(서버·브라우저)에서 쓰므로 DB 를 부르는 모듈과 떼어 둔다.
// 사업자등록번호가 10자리가 아니면 null.
export function ftcBusinessUrl(regNo: string): string | null {
  const digits = regNo.replace(/\D/g, '');
  return digits.length === 10 ? `https://www.ftc.go.kr/bizCommPop.do?wrkr_no=${digits}` : null;
}
