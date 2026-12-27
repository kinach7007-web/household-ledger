import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { ExpenseTag } from '../types/ledger';
import { TAG_COLORS } from '../data/seedData';
import { formatNumber } from '../utils/format';

interface TagModalProps {
  isOpen: boolean;
  editingTag: ExpenseTag | null;
  existingNames: string[];
  onClose: () => void;
  onSave: (payload: Omit<ExpenseTag, 'id'>, editingId?: string) => void;
}

export function TagModal({
  isOpen,
  editingTag,
  existingNames,
  onClose,
  onSave,
}: TagModalProps) {
  const [name, setName] = useState('');
  const [color, setColor] = useState(TAG_COLORS[0].hex);
  const [targetInput, setTargetInput] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    if (editingTag) {
      setName(editingTag.name);
      setColor(editingTag.color);
      setTargetInput(editingTag.monthlyTarget ? formatNumber(editingTag.monthlyTarget) : '');
    } else {
      setName('');
      setColor(TAG_COLORS[existingNames.length % TAG_COLORS.length].hex);
      setTargetInput('');
    }
    setError('');
  }, [isOpen, editingTag, existingNames.length]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleTargetChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const digits = e.target.value.replace(/[^0-9]/g, '');
    setTargetInput(digits ? Number(digits).toLocaleString('ko-KR') : '');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError('태그 이름을 입력해 주세요.');
      return;
    }
    const isDuplicate = existingNames.some(
      (n) => n === trimmed && n !== editingTag?.name
    );
    if (isDuplicate) {
      setError('이미 같은 이름의 태그가 존재합니다.');
      return;
    }
    const parsedTarget = Number(targetInput.replace(/[^0-9]/g, ''));

    onSave(
      {
        name: trimmed,
        color,
        monthlyTarget: parsedTarget > 0 ? parsedTarget : undefined,
      },
      editingTag?.id
    );
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center pt-[env(safe-area-inset-top)] px-0 pb-0 sm:p-4 bg-[#1f160d]/55"
      role="dialog"
      aria-modal="true"
      aria-labelledby="tag-modal-title"
    >
      <div className="bg-[#f0e5c8] border border-[#1f160d]/75 rounded-t-2xl sm:rounded-xl w-full max-w-md max-h-[92dvh] flex flex-col overflow-hidden shadow-lg">
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-[#1f160d]/75 flex items-center justify-between shrink-0">
          <h2 id="tag-modal-title" className="text-base font-semibold text-[#1f160d]">
            {editingTag ? '태그 수정' : '새 태그 만들기'}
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
            <label htmlFor="tag-name" className="block text-xs font-medium text-[#382b1d] mb-1.5">
              태그 이름
            </label>
            <input
              id="tag-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="예: 외주비, 접대비, 창고보관료"
              maxLength={24}
              autoFocus
              className="w-full px-3.5 py-2 text-sm text-[#1f160d] bg-[#f0e5c8] border border-[#1f160d] rounded-lg focus:border-[#1f160d] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="tag-target" className="block text-xs font-medium text-[#382b1d] mb-1.5">
              월 목표 지출 한도 (선택)
            </label>
            <div className="relative">
              <input
                id="tag-target"
                type="text"
                inputMode="numeric"
                value={targetInput}
                onChange={handleTargetChange}
                placeholder="예: 500,000"
                className="w-full pl-3.5 pr-10 py-2 text-sm font-mono tabular-nums text-[#1f160d] bg-[#f0e5c8] border border-[#1f160d] rounded-lg focus:border-[#1f160d] focus:outline-none"
              />
              <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs text-[#5c4932]">
                원
              </span>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-medium text-[#382b1d]">차트 구분 색상</span>
              <span className="inline-flex items-center gap-1.5 text-xs font-mono text-[#5c4932]">
                <span
                  className="w-3 h-3 rounded-xs border border-[#1f160d]/60 shrink-0"
                  style={{ backgroundColor: color }}
                  aria-hidden="true"
                />
                <span>{color.toUpperCase()}</span>
              </span>
            </div>
            <div className="grid grid-cols-6 sm:grid-cols-8 gap-2">
              {TAG_COLORS.map((swatch) => {
                const isSelected = color.toLowerCase() === swatch.hex.toLowerCase();
                return (
                  <button
                    key={swatch.id}
                    type="button"
                    onClick={() => setColor(swatch.hex)}
                    title={swatch.label}
                    aria-label={swatch.label}
                    aria-pressed={isSelected}
                    className={`w-full aspect-square max-w-[34px] mx-auto rounded-md border border-[#1f160d]/25 transition-transform ${
                      isSelected
                        ? 'ring-2 ring-offset-2 ring-offset-[#f0e5c8] ring-[#1f160d] scale-105 border-[#1f160d]'
                        : 'hover:scale-105'
                    }`}
                    style={{ backgroundColor: swatch.hex }}
                  />
                );
              })}
            </div>
            <div className="mt-2.5 flex items-center justify-between gap-2">
              <span className="text-xs text-[#5c4932]">원하는 색이 없으면 직접 선택</span>
              <label className="relative inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#382b1d] bg-[#f5ecd4] hover:bg-[#e8d9b5] border border-[#1f160d]/75 rounded-md cursor-pointer whitespace-nowrap">
                <span
                  className="w-3.5 h-3.5 rounded-xs border border-[#1f160d]/60 shrink-0"
                  style={{ backgroundColor: color }}
                  aria-hidden="true"
                />
                <span>직접 선택</span>
                <input
                  type="color"
                  value={/^#[0-9a-fA-F]{6}$/.test(color) ? color : TAG_COLORS[0].hex}
                  onChange={(e) => setColor(e.target.value.toUpperCase())}
                  aria-label="차트 구분 색상 직접 선택"
                  className="sr-only"
                />
              </label>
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
              {editingTag ? '수정 저장' : '태그 추가'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
