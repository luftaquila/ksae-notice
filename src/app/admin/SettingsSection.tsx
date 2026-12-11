'use client';

import { useState } from 'react';
import ToggleSwitch from '@/components/ToggleSwitch';
import { BUTTON_GHOST, BUTTON_PRIMARY, Card, INPUT } from '@/components/ui';
import { MIN_RENEWAL_OPEN_MONTH, parseRenewalOpenMonth } from '@/lib/subscription/period';
import { checkSetting } from '@/lib/settings/rules';
import type { Settings } from './types';

// 저장 실패. field 가 있으면 그 입력칸 밑에 띄운다.
export type SaveError = { message: string; field?: string };

// 숫자 입력칸. 잘못된 값은 저장 전에 칸 밑에 바로 알린다 (설정 API 와 같은 규칙).
const NUMERIC_FIELDS = ['maxSubscribers', 'subscriptionPrice', 'maxEmailsPerUserPerDay', 'brevoReserve'] as const;

// 판매자 정보 입력칸. 라벨과 설정 키를 한 곳에 묶어 둔다.
const BUSINESS_FIELDS: [keyof Settings, string][] = [
  ['bizName', '상호'],
  ['bizOwner', '대표자'],
  ['bizRegNo', '사업자등록번호'],
  ['bizMailOrderNo', '통신판매업신고번호'],
  ['bizAddress', '사업장 주소'],
  ['bizTel', '연락처'],
  ['bizEmail', '이메일'],
  ['bizHosting', '호스팅 제공자'],
];

// 1월은 고를 수 없다 (lib/subscription/period 의 MIN_RENEWAL_OPEN_MONTH 참고).
const MONTHS = Array.from({ length: 13 - MIN_RENEWAL_OPEN_MONTH }, (_, i) => i + MIN_RENEWAL_OPEN_MONTH);

function Field({ label, error, children }: { label: string; error?: string | null; children: React.ReactNode }) {
  return (
    <div>
      <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">{label}</label>
      {children}
      {error && <p role="alert" className="mt-1 text-xs text-red-600 dark:text-red-400 break-keep">{error}</p>}
    </div>
  );
}

// 설정 탭. 운영 값과 판매자 정보, 그리고 테스트 메일.
export default function SettingsSection({
  settings,
  onSave,
  onTestEmail,
}: {
  settings: Settings;
  onSave: (next: Settings) => Promise<SaveError | null>;
  onTestEmail: () => Promise<string>;
}) {
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<string | null>(null);
  const runTest = async () => {
    setTesting(true);
    setTestResult(null);
    setTestResult(await onTestEmail());
    setTesting(false);
  };

  // 저장된 값(props)과 편집 중인 값을 따로 둔다. 다르면 저장 버튼이 켜지고, 같으면 꺼진다.
  // 이 탭은 설정이 다 읽힌 뒤에만 마운트되고, 저장하면 부모가 같은 값을 다시 읽어 오므로
  // props 를 다시 draft 로 옮길 일이 없다.
  const [draft, setDraft] = useState<Settings>(settings);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<SaveError | null>(null);

  const dirty = JSON.stringify(draft) !== JSON.stringify(settings);
  const unlimited = draft.unlimitedSubscribers === 'true';
  const set = <K extends keyof Settings>(key: K, value: Settings[K]) => {
    setDraft((d) => ({ ...d, [key]: value }));
    setSaved(false);
    setError(null);
  };

  // 입력하는 대로 보이는 칸별 오류. 정원 칸은 무제한이면 잠겨 있어 보지 않는다.
  const fieldErrors: Partial<Record<string, string>> = {};
  for (const key of NUMERIC_FIELDS) {
    if (key === 'maxSubscribers' && unlimited) continue;
    const message = checkSetting(key, draft[key]);
    if (message) fieldErrors[key] = message;
  }
  if (error?.field && !fieldErrors[error.field]) fieldErrors[error.field] = error.message;
  const invalid = NUMERIC_FIELDS.some((key) => fieldErrors[key]);

  const save = async () => {
    setSaving(true);
    setError(null);
    const result = await onSave(draft);
    setSaving(false);
    if (result) setError(result);
    else setSaved(true);
  };

  return (
    <div className="space-y-6">
      <Card className="p-4 sm:p-6">
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">운영</h2>
          <div className="flex items-center gap-2">
            {testResult && <span className="text-xs text-gray-500 dark:text-gray-400">{testResult}</span>}
            <button onClick={runTest} disabled={testing} className={BUTTON_GHOST}>
              {testing ? '발송 중...' : '테스트 메일'}
            </button>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          <Field label="최대 구독자 수" error={fieldErrors.maxSubscribers}>
            <div className="flex items-center gap-3">
              <input
                type="number"
                min={0}
                value={draft.maxSubscribers}
                onChange={(e) => set('maxSubscribers', e.target.value)}
                disabled={unlimited}
                className={`${INPUT} min-w-0 disabled:opacity-50`}
              />
              {/* 입력칸 옆에서 스위치가 눌려 찌그러지지 않게. */}
              <div className="flex shrink-0">
                <ToggleSwitch
                  checked={unlimited}
                  onChange={() => set('unlimitedSubscribers', unlimited ? 'false' : 'true')}
                />
              </div>
              <span className="text-sm text-gray-600 dark:text-gray-400 whitespace-nowrap">무제한</span>
            </div>
          </Field>
          <Field label="연간 구독료 (원)" error={fieldErrors.subscriptionPrice}>
            <input type="number" min={0} step={100} inputMode="numeric" aria-invalid={!!fieldErrors.subscriptionPrice} value={draft.subscriptionPrice} onChange={(e) => set('subscriptionPrice', e.target.value)} className={INPUT} />
          </Field>
          <Field label="유저별 일일 최대 발송" error={fieldErrors.maxEmailsPerUserPerDay}>
            <input type="number" min={1} inputMode="numeric" aria-invalid={!!fieldErrors.maxEmailsPerUserPerDay} value={draft.maxEmailsPerUserPerDay} onChange={(e) => set('maxEmailsPerUserPerDay', e.target.value)} className={INPUT} />
          </Field>
          <Field label="신규 구독 접수">
            <div className="flex items-center gap-3 h-[38px]">
              <ToggleSwitch
                checked={draft.registrationOpen === 'true'}
                onChange={() => set('registrationOpen', draft.registrationOpen === 'true' ? 'false' : 'true')}
              />
              <span className="text-sm text-gray-600 dark:text-gray-400">{draft.registrationOpen === 'true' ? '접수 중' : '중단됨'}</span>
            </div>
          </Field>
          <Field label="내년 구독 시작">
            {/* 서버와 같은 해석으로 보여 준다 — 범위 밖 값이면 서버가 쓰는 12월이 선택돼 보인다. */}
            <select
              value={String(parseRenewalOpenMonth(draft.renewalOpenMonth))}
              onChange={(e) => set('renewalOpenMonth', e.target.value)}
              className={INPUT}
            >
              {MONTHS.map((m) => (
                <option key={m} value={String(m)}>{m}월</option>
              ))}
            </select>
          </Field>
          <Field label="Brevo 여유분" error={fieldErrors.brevoReserve}>
            <input type="number" min={0} inputMode="numeric" aria-invalid={!!fieldErrors.brevoReserve} value={draft.brevoReserve} onChange={(e) => set('brevoReserve', e.target.value)} className={INPUT} />
          </Field>
          <Field label="게시글 수정 알림">
            <div className="flex items-center gap-3 h-[38px]">
              <ToggleSwitch
                checked={draft.notifyPostUpdates !== 'false'}
                onChange={() => set('notifyPostUpdates', draft.notifyPostUpdates === 'false' ? 'true' : 'false')}
              />
              <span className="text-sm text-gray-600 dark:text-gray-400">{draft.notifyPostUpdates === 'false' ? '꺼짐' : '켜짐'}</span>
            </div>
          </Field>
        </div>
      </Card>

      <Card className="p-4 sm:p-6">
        <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">
          판매자 정보 <span className="ml-1 text-xs font-normal text-gray-400 dark:text-gray-500">전자상거래 고지 · /policy 에 그대로 표시, 비워두면 &quot;미등록&quot;</span>
        </h2>
        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {BUSINESS_FIELDS.map(([key, label]) => (
            <div key={key} className={key === 'bizAddress' ? 'lg:col-span-2' : ''}>
              <Field label={label}>
                <input type="text" maxLength={200} value={draft[key]} onChange={(e) => set(key, e.target.value)} className={INPUT} />
              </Field>
            </div>
          ))}
        </div>
      </Card>

      <div className="flex items-center gap-3">
        <button onClick={save} disabled={!dirty || saving || invalid} className={BUTTON_PRIMARY}>
          {saving ? '저장 중...' : '설정 저장'}
        </button>
        {invalid && <span className="text-xs text-red-600 dark:text-red-400">잘못된 값을 고쳐야 저장됩니다.</span>}
        {!invalid && dirty && !saving && !error && <span className="text-xs text-amber-600 dark:text-amber-400">저장되지 않은 변경이 있습니다.</span>}
        {saved && !dirty && <span className="text-xs text-green-600 dark:text-green-400">저장됨</span>}
        {error && !error.field && <span className="text-xs text-red-600 dark:text-red-400">{error.message}</span>}
      </div>
    </div>
  );
}
