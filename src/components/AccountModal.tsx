import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { AccountPurpose, BankAccount } from '../types/ledger';
import { ACCOUNT_PURPOSES, BANK_PRESETS, CURATED_COLORS } from '../data/seedData';
import { formatNumber } from '../utils/format';

interface AccountModalProps {
  isOpen: boolean;
  editingAccount: BankAccount | null;
  onClose: () => void;
  onSave: (payload: Omit<BankAccount, 'id' | 'createdAt'>, editingId?: string) => void;
}

export function AccountModal({
  isOpen,
  editingAccount,
  onClose,
  onSave,
}: AccountModalProps) {
  const [name, setName] = useState('');
  const [bankName, setBankName] = useState('기업은행');
  const [lastFour, setLastFour] = useState('');
  const [purpose, setPurpose] = useState<AccountPurpose>('사업용');
  const [monthlyLimitInput, setMonthlyLimitInput] = useState('');
  const [color, setColor] = useState(CURATED_COLORS[1].hex);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    if (editingAccount) {
      setName(editingAccount.name);
      setBankName(editingAccount.bankName);
      setLastFour(editingAccount.lastFour ?? '');
      setPurpose(editingAccount.purpose);
      setMonthlyLimitInput(
        editingAccount.monthlyLimit ? formatNumber(editingAccount.monthlyLimit) : ''
      );
      setColor(editingAccount.color);
    } else {
      setName('');
      setBankName('기업은행');
      setLastFour('');
      setPurpose('사업용');
      setMonthlyLimitInput('');
      setColor(CURATED_COLORS[1].hex);
    }
    setError('');
  }, [isOpen, editingAccount]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleLimitChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const digits = e.target.value.replace(/[^0-9]/g, '');
    setMonthlyLimitInput(digits ? Number(digits).toLocaleString('ko-KR') : '');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('통장 별칭을 입력해 주세요.');
      return;
    }
    if (!bankName.trim()) {
      setError('은행 또는 카드사명을 입력해 주세요.');
      return;
    }
    const parsedLimit = Number(monthlyLimitInput.replace(/[^0-9]/g, ''));

    onSave(
      {
        name: name.trim(),
        bankName: bankName.trim(),
        lastFour: lastFour.replace(/[^0-9]/g, '').slice(0, 4) || undefined,
        purpose,
        monthlyLimit: parsedLimit > 0 ? parsedLimit : undefined,
        color,
      },
      editingAccount?.id
    );
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center pt-[env(safe-area-inset-top)] px-0 pb-0 sm:p-4 bg-[#1f160d]/55"
      role="dialog"
      aria-modal="true"
      aria-labelledby="account-modal-title"
    >
      <div className="bg-[#f0e5c8] border border-[#1f160d]/75 rounded-t-2xl sm:rounded-xl w-full max-w-md max-h-[92dvh] flex flex-col overflow-hidden shadow-lg">
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-[#1f160d]/75 flex items-center justify-between shrink-0">
          <h2 id="account-modal-title" className="text-base font-semibold text-[#1f160d]">
            {editingAccount ? '통장 정보 수정' : '새 통장 추가'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="닫기"
            className="p-1.5 text-[#5c4932] hover:text-[#1f160d] rounded-md"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 sm:p-6 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-6 space-y-5 overflow-y-auto">
          {error && (
            <div className="px-3.5 py-2.5 text-xs font-medium text-[#7a240c] bg-[#e2bfb1] border border-[#b83c18] rounded-lg">
              {error}
            </div>
          )}

          <div>
            <label htmlFor="acc-name" className="block text-xs font-medium text-[#382b1d] mb-1.5">
              통장 별칭
            </label>
            <input
              id="acc-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="예: 사업자 주거래 통장, 개인 생활비 통장"
              maxLength={40}
              autoFocus
              className="w-full px-3.5 py-2 text-sm text-[#1f160d] bg-[#f0e5c8] border border-[#1f160d] rounded-lg focus:border-[#1f160d] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="acc-bank" className="block text-xs font-medium text-[#382b1d] mb-1.5">
              은행 / 카드사
            </label>
            <input
              id="acc-bank"
              type="text"
              value={bankName}
              onChange={(e) => setBankName(e.target.value)}
              placeholder="은행명 직접 입력 또는 아래에서 선택"
              maxLength={24}
              className="w-full px-3.5 py-2 text-sm text-[#1f160d] bg-[#f0e5c8] border border-[#1f160d] rounded-lg focus:border-[#1f160d] focus:outline-none mb-2"
            />
            <div className="flex flex-wrap gap-1.5">
              {BANK_PRESETS.map((bank) => (
                <button
                  key={bank}
                  type="button"
                  onClick={() => setBankName(bank)}
                  className={`px-2 py-1 text-xs rounded-md border transition-colors whitespace-nowrap ${
                    bankName === bank
                      ? 'bg-[#2d5e34] text-[#f7edd6] border-[#1f160d]'
                      : 'bg-[#f5ecd4] text-[#4b3b27] border-[#1f160d]/75 hover:border-[#1f160d]'
                  }`}
                >
                  {bank}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="acc-last4" className="block text-xs font-medium text-[#382b1d] mb-1.5">
                계좌 끝 4자리 (선택)
              </label>
              <input
                id="acc-last4"
                type="text"
                inputMode="numeric"
                value={lastFour}
                onChange={(e) => setLastFour(e.target.value.replace(/[^0-9]/g, '').slice(0, 4))}
                placeholder="4821"
                maxLength={4}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums text-[#1f160d] bg-[#f0e5c8] border border-[#1f160d] rounded-lg focus:border-[#1f160d] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="acc-purpose" className="block text-xs font-medium text-[#382b1d] mb-1.5">
                통장 용도
              </label>
              <select
                id="acc-purpose"
                value={purpose}
                onChange={(e) => setPurpose(e.target.value as AccountPurpose)}
                className="w-full px-3 py-2 text-sm text-[#1f160d] bg-[#f0e5c8] border border-[#1f160d] rounded-lg focus:border-[#1f160d] focus:outline-none"
              >
                {ACCOUNT_PURPOSES.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="acc-limit" className="block text-xs font-medium text-[#382b1d] mb-1.5">
              월 지출 관리 한도 (선택)
            </label>
            <div className="relative">
              <input
                id="acc-limit"
                type="text"
                inputMode="numeric"
                value={monthlyLimitInput}
                onChange={handleLimitChange}
                placeholder="예: 3,000,000"
                className="w-full pl-3.5 pr-10 py-2 text-sm font-mono tabular-nums text-[#1f160d] bg-[#f0e5c8] border border-[#1f160d] rounded-lg focus:border-[#1f160d] focus:outline-none"
              />
              <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs text-[#5c4932]">
                원
              </span>
            </div>
            <p className="mt-1 text-xs text-[#5c4932]">
              설정하면 이번 달 출금 누적액의 한도 소진율을 표시합니다.
            </p>
          </div>

          <div>
            <span className="block text-xs font-medium text-[#382b1d] mb-2">구분 색상</span>
            <div className="flex items-center gap-2">
              {CURATED_COLORS.map((swatch) => (
                <button
                  key={swatch.id}
                  type="button"
                  onClick={() => setColor(swatch.hex)}
                  aria-label={swatch.label}
                  className={`w-7 h-7 rounded-md flex items-center justify-center transition-transform ${
                    color === swatch.hex ? 'ring-2 ring-offset-2 ring-offset-[#f0e5c8] ring-[#1f160d] scale-105' : ''
                  }`}
                  style={{ backgroundColor: swatch.hex }}
                />
              ))}
            </div>
          </div>

          <div className="pt-2 flex items-center justify-end gap-2 border-t border-[#1f160d]/75">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-[#4b3b27] hover:text-[#1f160d] rounded-lg whitespace-nowrap"
            >
              취소
            </button>
            <button
              type="submit"
              className="px-5 py-2 text-sm font-medium text-[#f7edd6] bg-[#2d5e34] hover:bg-[#234a28] rounded-lg whitespace-nowrap"
            >
              {editingAccount ? '수정 저장' : '통장 추가'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
