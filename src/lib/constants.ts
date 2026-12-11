// 크롤링하는 게시판. 순서가 곧 목록 정렬 순서다 (고정글 우선 정렬에서 게시판 사이 순서).
// 공지만 게시판 안에 카테고리가 있고, 나머지는 게시판 자체가 구독 단위다 —
// 구독 카테고리 ID 가 게시판 type 과 같다.
export const BOARDS = [
  { type: 'notice', code: 'J_notice', label: '공지' },
  { type: 'rule', code: 'J_rule', label: '규정' },
  { type: 'result', code: 'J_result', label: '경기결과' },
  { type: 'form', code: 'J_form', label: '양식' },
] as const;

export type BoardType = (typeof BOARDS)[number]['type'];

function findBoard(boardType: string) {
  return BOARDS.find((b) => b.type === boardType);
}

// KSAE 게시판 URL 의 code= 값. DB 의 board_type 은 크롤러가 BOARDS 에서 쓴 값이라
// 못 찾는 일은 없지만, 타입은 string 이므로 첫 게시판으로 접는다.
export function getBoardCode(boardType: string): string {
  return findBoard(boardType)?.code ?? BOARDS[0].code;
}

export function getBoardLabel(boardType: string): string {
  return findBoard(boardType)?.label ?? boardType;
}

// 게시글 한 건이 화면·메일에서 달고 나오는 분류 라벨. 공지는 게시판 안의
// 카테고리를, 다른 게시판은 게시판 이름을 쓴다. CATEGORY_COLORS 의 키와 같다.
export function getPostLabel(boardType: string, category: string | null): string {
  if (boardType === 'notice') return category || '공통';
  return getBoardLabel(boardType);
}

// 고지 내용을 고치면 날짜를 올린다. 기존 동의와 구분되는 유일한 표식이다.
export const PRIVACY_CONSENT_VERSION = '2026-08-19';

export const NOTICE_CATEGORIES: Record<string, string> = {
  Z: '공통',
  A: 'Baja',
  B: 'Formula',
  C: 'EV',
  D: '자율주행',
};

// Reverse mapping: category label -> code
export const NOTICE_CATEGORY_CODES: Record<string, string> = Object.fromEntries(
  Object.entries(NOTICE_CATEGORIES).map(([code, label]) => [label, code]),
);

// 알림 카테고리. 구독(결제된 기간)이 어느 게시판의 글을 배달할지 고르는 설정의
// 단위다 — 켜고 끄는 데 돈이 들지 않고, 구독 상태와 곱해지지 않는다.
export const ALERT_CATEGORIES = [
  { id: 'notice_Z', label: '공지 - 공통' },
  { id: 'notice_A', label: '공지 - Baja' },
  { id: 'notice_B', label: '공지 - Formula' },
  { id: 'notice_C', label: '공지 - EV' },
  { id: 'notice_D', label: '공지 - 자율주행' },
  { id: 'rule', label: '규정' },
  { id: 'result', label: '경기결과' },
  { id: 'form', label: '양식' },
] as const;

// 분류 칩·필터 색. 분류마다 색을 달리하지 않는다 — 모든 분류가 같은 무채색이고, 선택된 필터만
// 강조색(남색, globals.css 의 blue-*)으로 칠한다. 메일 템플릿도 같은 값을 쓴다.
// 키는 화면 라벨이다 (getPostLabel·getCategoryLabel 이 돌려주는 값).
interface CategoryStyle {
  chip: string;
  chipHover: string;
  filterActive: string;
  filterInactive: string;
  email: { bg: string; text: string };
}

const CATEGORY_STYLE: CategoryStyle = {
  chip: 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300',
  chipHover: 'bg-gray-100 text-gray-700 hover:bg-gray-200 active:bg-gray-200 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700 dark:active:bg-gray-700',
  filterActive: 'bg-blue-600 text-white',
  filterInactive: 'bg-gray-100 text-gray-600 hover:bg-gray-200 active:bg-gray-200 dark:bg-gray-800 dark:text-gray-400 dark:hover:bg-gray-700 dark:active:bg-gray-700',
  // 메일 클라이언트는 CSS 변수를 못 읽어 값을 직접 쓴다. 메일의 글 상자가 #fafafa 라 칩 바탕은
  // 한 단계 짙은 gray-200 이고, 글자는 gray-700 이다.
  email: { bg: '#e5e5e5', text: '#404040' },
};

export const CATEGORY_COLORS: Record<string, CategoryStyle> = Object.fromEntries(
  [...Object.values(NOTICE_CATEGORIES), ...BOARDS.filter((b) => b.type !== 'notice').map((b) => b.label)]
    .map((label) => [label, CATEGORY_STYLE]),
);

// 구독 카테고리 ID → 화면 라벨 (CATEGORY_COLORS 의 키). notice_X 는 공지 카테고리,
// 나머지는 게시판 type 그대로다.
export function getCategoryLabel(alertId: string): string {
  if (alertId.startsWith('notice_')) {
    const code = alertId.slice('notice_'.length);
    return NOTICE_CATEGORIES[code] || alertId;
  }
  return getBoardLabel(alertId);
}

// 회원 탈퇴 확인 문구. 서버가 이 값을 요구하고 화면이 이 값을 안내한다.
export const ACCOUNT_DELETE_CONFIRMATION = '회원탈퇴';
