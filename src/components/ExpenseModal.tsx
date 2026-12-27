import React, { useEffect, useMemo, useRef, useState } from 'react';
import { X, Plus, Check, Copy, Trash2, Tag as TagIcon, AlertCircle } from 'lucide-react';
import { BankAccount, ExpenseItem, ExpenseTag, ExpenseType } from '../types/ledger';
import { CURATED_COLORS } from '../data/seedData';
import { formatKRW, formatNumber, getTodayISO } from '../utils/format';

interface ExpenseModalProps {
  isOpen: boolean;
  editingExpense: ExpenseItem | null;
  accounts: BankAccount[];
  tags: ExpenseTag[];
  defaultAccountId?: string;
  onClose: () => void;
  onSave: (payload: Omit<ExpenseItem, 'id' | 'createdAt'>, editingId?: string) => void;
  onSaveBatch: (payloads: Omit<ExpenseItem, 'id' | 'createdAt'>[]) => void;
  onCreateInlineTag: (name: string, color: string) => Promise<ExpenseTag> | ExpenseTag;
  onOpenNewAccount: () => void;
}

type ModalMode = 'single' | 'batch';

interface BatchRow {
  rowId: string;
  date: string;
  description: string;
  amountInput: string;
  accountId: string;
  expenseType: ExpenseType;
  tagIds: string[];
  memo: string;
}

interface TagPopoverState {
  rowId: string;
  top: number;
  left: number;
}

const QUICK_AMOUNTS = [
  { label: '+1만', value: 10000 },
  { label: '+5만', value: 50000 },
  { label: '+10만', value: 100000 },
  { label: '+50만', value: 500000 },
];

function parseAmount(raw: string): number {
  const numeric = Number(raw.replace(/[^0-9]/g, ''));
  return Number.isFinite(numeric) ? numeric : 0;
}

function formatAmountDigits(raw: string): string {
  const digits = raw.replace(/[^0-9]/g, '');
  if (!digits) return '';
  const num = Number(digits);
  if (!Number.isFinite(num)) return '';
  return num.toLocaleString('ko-KR');
}

let rowSeq = 0;
function makeBatchRow(defaults: {
  date: string;
  accountId: string;
  expenseType: ExpenseType;
  tagIds?: string[];
  memo?: string;
}): BatchRow {
  rowSeq += 1;
  return {
    rowId: `row_${Date.now()}_${rowSeq}`,
    date: defaults.date,
    description: '',
    amountInput: '',
    accountId: defaults.accountId,
    expenseType: defaults.expenseType,
    tagIds: defaults.tagIds ? [...defaults.tagIds] : [],
    memo: defaults.memo ?? '',
  };
}

function isRowEmpty(row: BatchRow): boolean {
  return (
    row.description.trim() === '' &&
    parseAmount(row.amountInput) === 0 &&
    row.memo.trim() === '' &&
    row.tagIds.length === 0
  );
}

function validateBatchRow(row: BatchRow): string | null {
  if (isRowEmpty(row)) return null;
  const amount = parseAmount(row.amountInput);
  if (!row.date) return '날짜를 입력해 주세요.';
  if (!row.description.trim()) return '사용처(지출 내용)를 입력해 주세요.';
  if (amount <= 0) return '금액을 1원 이상 입력해 주세요.';
  if (!row.accountId) return '출금 통장을 선택해 주세요.';
  return null;
}

export function ExpenseModal({
  isOpen,
  editingExpense,
  accounts,
  tags,
  defaultAccountId,
  onClose,
  onSave,
  onSaveBatch,
  onCreateInlineTag,
  onOpenNewAccount,
}: ExpenseModalProps) {
  const [mode, setMode] = useState<ModalMode>('single');

  // Single-entry state
  const [date, setDate] = useState(getTodayISO());
  const [amountInput, setAmountInput] = useState('');
  const [description, setDescription] = useState('');
  const [accountId, setAccountId] = useState('');
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>([]);
  const [expenseType, setExpenseType] = useState<ExpenseType>('variable');
  const [memo, setMemo] = useState('');
  const [newTagName, setNewTagName] = useState('');
  const [error, setError] = useState('');

  // Batch-entry state
  const [batchDefaultDate, setBatchDefaultDate] = useState(getTodayISO());
  const [batchDefaultAccountId, setBatchDefaultAccountId] = useState('');
  const [batchDefaultType, setBatchDefaultType] = useState<ExpenseType>('variable');
  const [batchRows, setBatchRows] = useState<BatchRow[]>([]);
  const [batchAttemptedSubmit, setBatchAttemptedSubmit] = useState(false);
  const [batchErrorBanner, setBatchErrorBanner] = useState('');
  const [tagPopover, setTagPopover] = useState<TagPopoverState | null>(null);
  const [popoverNewTagName, setPopoverNewTagName] = useState('');

  const popoverRef = useRef<HTMLDivElement | null>(null);
  const tagMap = useMemo(() => new Map(tags.map((t) => [t.id, t])), [tags]);

  // Reset form states when modal opens
  useEffect(() => {
    if (!isOpen) return;
    const initialAccount = defaultAccountId || accounts[0]?.id || '';
    const today = getTodayISO();

    if (editingExpense) {
      setMode('single');
      setDate(editingExpense.date);
      setAmountInput(formatNumber(editingExpense.amount));
      setDescription(editingExpense.description);
      setAccountId(editingExpense.accountId);
      setSelectedTagIds(editingExpense.tagIds);
      setExpenseType(editingExpense.expenseType);
      setMemo(editingExpense.memo ?? '');
    } else {
      setMode('single');
      setDate(today);
      setAmountInput('');
      setDescription('');
      setAccountId(initialAccount);
      setSelectedTagIds([]);
      setExpenseType('variable');
      setMemo('');

      setBatchDefaultDate(today);
      setBatchDefaultAccountId(initialAccount);
      setBatchDefaultType('variable');
      setBatchRows(
        Array.from({ length: 5 }, () =>
          makeBatchRow({
            date: today,
            accountId: initialAccount,
            expenseType: 'variable',
          })
        )
      );
      setBatchAttemptedSubmit(false);
      setBatchErrorBanner('');
    }
    setNewTagName('');
    setError('');
    setTagPopover(null);
    setPopoverNewTagName('');
  }, [isOpen, editingExpense, defaultAccountId]);

  // Keep newly added account selected if user opens AccountModal from here
  useEffect(() => {
    if (!isOpen || accounts.length === 0) return;
    if (!accountId) {
      setAccountId(defaultAccountId || accounts[0].id);
    }
    if (!batchDefaultAccountId) {
      const fallback = defaultAccountId || accounts[0].id;
      setBatchDefaultAccountId(fallback);
      setBatchRows((prev) =>
        prev.map((row) => (row.accountId ? row : { ...row, accountId: fallback }))
      );
    }
  }, [isOpen, accounts, accountId, batchDefaultAccountId, defaultAccountId]);

  // Escape key closes popover first, then modal
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (tagPopover) {
          setTagPopover(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, tagPopover, onClose]);

  // Close tag popover on outside click
  useEffect(() => {
    if (!tagPopover) return;
    const handleMouseDown = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setTagPopover(null);
      }
    };
    document.addEventListener('mousedown', handleMouseDown);
    return () => document.removeEventListener('mousedown', handleMouseDown);
  }, [tagPopover]);

  // Live batch analysis (must be declared before early return to obey Hooks rules)
  const batchSummary = useMemo(() => {
    let validCount = 0;
    let totalAmount = 0;
    const rowErrors = new Map<string, string>();

    for (const row of batchRows) {
      if (isRowEmpty(row)) continue;
      const err = validateBatchRow(row);
      if (err) {
        rowErrors.set(row.rowId, err);
      } else {
        validCount += 1;
        totalAmount += parseAmount(row.amountInput);
      }
    }

    return {
      validCount,
      invalidCount: rowErrors.size,
      totalAmount,
      rowErrors,
    };
  }, [batchRows]);

  if (!isOpen) return null;

  // --- Single entry handlers ---
  const handleAmountChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setAmountInput(formatAmountDigits(e.target.value));
  };

  const handleQuickAddAmount = (delta: number) => {
    const next = parseAmount(amountInput) + delta;
    setAmountInput(next.toLocaleString('ko-KR'));
  };

  const toggleTag = (tagId: string) => {
    setSelectedTagIds((prev) =>
      prev.includes(tagId) ? prev.filter((id) => id !== tagId) : [...prev, tagId]
    );
  };

  const handleAddInlineTag = async () => {
    const trimmed = newTagName.trim();
    if (!trimmed) return;
    const existing = tags.find((t) => t.name === trimmed);
    if (existing) {
      if (!selectedTagIds.includes(existing.id)) {
        setSelectedTagIds((prev) => [...prev, existing.id]);
      }
      setNewTagName('');
      return;
    }
    const color = CURATED_COLORS[tags.length % CURATED_COLORS.length].hex;
    try {
      const created = await onCreateInlineTag(trimmed, color);
      setSelectedTagIds((prev) => (prev.includes(created.id) ? prev : [...prev, created.id]));
      setNewTagName('');
    } catch {
      setError('태그를 추가하는 중 오류가 발생했습니다.');
    }
  };

  const handleSingleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const numericAmount = parseAmount(amountInput);
    if (numericAmount <= 0) {
      setError('지출 금액을 1원 이상 입력해 주세요.');
      return;
    }
    if (!description.trim()) {
      setError('지출 내용을 입력해 주세요.');
      return;
    }
    if (!accountId) {
      setError('출금 통장을 선택해 주세요.');
      return;
    }

    onSave(
      {
        date,
        amount: numericAmount,
        description: description.trim(),
        accountId,
        tagIds: selectedTagIds,
        expenseType,
        memo: memo.trim() || undefined,
      },
      editingExpense?.id
    );
    onClose();
  };

  // --- Batch entry handlers ---
  const updateBatchRow = <K extends keyof BatchRow>(
    rowId: string,
    field: K,
    value: BatchRow[K]
  ) => {
    setBatchRows((prev) =>
      prev.map((row) => (row.rowId === rowId ? { ...row, [field]: value } : row))
    );
    if (batchErrorBanner) setBatchErrorBanner('');
  };

  const handleChangeBatchDefaultDate = (nextDate: string) => {
    setBatchDefaultDate(nextDate);
    if (!nextDate) return;
    setBatchRows((prev) =>
      prev.map((row) => (isRowEmpty(row) ? { ...row, date: nextDate } : row))
    );
  };

  const handleAddBatchRows = (count: number) => {
    setBatchRows((prev) => {
      const baseDate = batchDefaultDate || getTodayISO();
      const baseAccount = batchDefaultAccountId || accounts[0]?.id || '';
      const baseType = batchDefaultType;
      const added = Array.from({ length: count }, () =>
        makeBatchRow({
          date: baseDate,
          accountId: baseAccount,
          expenseType: baseType,
        })
      );
      return [...prev, ...added];
    });
  };

  const handleDuplicateBatchRow = (sourceRow: BatchRow) => {
    setBatchRows((prev) => {
      const idx = prev.findIndex((r) => r.rowId === sourceRow.rowId);
      const clone = makeBatchRow({
        date: sourceRow.date,
        accountId: sourceRow.accountId,
        expenseType: sourceRow.expenseType,
        tagIds: sourceRow.tagIds,
        memo: sourceRow.memo,
      });
      if (idx === -1) return [...prev, clone];
      const next = [...prev];
      next.splice(idx + 1, 0, clone);
      return next;
    });
  };

  const handleDeleteBatchRow = (rowId: string) => {
    if (tagPopover?.rowId === rowId) {
      setTagPopover(null);
    }
    setBatchRows((prev) => {
      if (prev.length <= 1) {
        return [
          makeBatchRow({
            date: batchDefaultDate || getTodayISO(),
            accountId: batchDefaultAccountId || accounts[0]?.id || '',
            expenseType: batchDefaultType,
          }),
        ];
      }
      return prev.filter((r) => r.rowId !== rowId);
    });
  };

  const handleApplyDefaultsToAllRows = () => {
    setBatchRows((prev) =>
      prev.map((row) => ({
        ...row,
        date: batchDefaultDate || row.date,
        accountId: batchDefaultAccountId || row.accountId,
        expenseType: batchDefaultType,
      }))
    );
  };

  const handleOpenRowTagPopover = (
    rowId: string,
    e: React.MouseEvent<HTMLButtonElement>
  ) => {
    if (tagPopover?.rowId === rowId) {
      setTagPopover(null);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const popoverWidth = 280;
    const popoverEstimatedHeight = 250;
    const left = Math.min(
      Math.max(12, rect.left),
      window.innerWidth - popoverWidth - 12
    );
    const spaceBelow = window.innerHeight - rect.bottom;
    const top =
      spaceBelow < popoverEstimatedHeight && rect.top > popoverEstimatedHeight
        ? rect.top - popoverEstimatedHeight - 6
        : rect.bottom + 6;
    setPopoverNewTagName('');
    setTagPopover({ rowId, top, left });
  };

  const handleToggleRowTag = (rowId: string, tagId: string) => {
    setBatchRows((prev) =>
      prev.map((row) => {
        if (row.rowId !== rowId) return row;
        const exists = row.tagIds.includes(tagId);
        return {
          ...row,
          tagIds: exists
            ? row.tagIds.filter((id) => id !== tagId)
            : [...row.tagIds, tagId],
        };
      })
    );
  };

  const handleAddInlineTagForRow = async (rowId: string) => {
    const trimmed = popoverNewTagName.trim();
    if (!trimmed) return;
    const existing = tags.find((t) => t.name === trimmed);
    if (existing) {
      setBatchRows((prev) =>
        prev.map((row) =>
          row.rowId === rowId && !row.tagIds.includes(existing.id)
            ? { ...row, tagIds: [...row.tagIds, existing.id] }
            : row
        )
      );
      setPopoverNewTagName('');
      return;
    }
    const color = CURATED_COLORS[tags.length % CURATED_COLORS.length].hex;
    try {
      const created = await onCreateInlineTag(trimmed, color);
      setBatchRows((prev) =>
        prev.map((row) =>
          row.rowId === rowId && !row.tagIds.includes(created.id)
            ? { ...row, tagIds: [...row.tagIds, created.id] }
            : row
        )
      );
      setPopoverNewTagName('');
    } catch {
      setBatchErrorBanner('태그를 추가하는 중 오류가 발생했습니다.');
    }
  };

  const handleBatchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setBatchAttemptedSubmit(true);

    const nonEmptyRows = batchRows.filter((row) => !isRowEmpty(row));
    if (nonEmptyRows.length === 0) {
      setBatchErrorBanner('저장할 지출 내역을 1건 이상 입력해 주세요.');
      return;
    }

    if (batchSummary.invalidCount > 0) {
      setBatchErrorBanner(
        `미완성 항목이 ${batchSummary.invalidCount}건 있습니다. 빨간색으로 표시된 행의 누락 항목을 확인해 주세요.`
      );
      return;
    }

    const payloads: Omit<ExpenseItem, 'id' | 'createdAt'>[] = nonEmptyRows.map((row) => ({
      date: row.date,
      amount: parseAmount(row.amountInput),
      description: row.description.trim(),
      accountId: row.accountId,
      tagIds: row.tagIds,
      expenseType: row.expenseType,
      memo: row.memo.trim() || undefined,
    }));

    onSaveBatch(payloads);
    onClose();
  };

  const activePopoverRow = tagPopover
    ? batchRows.find((r) => r.rowId === tagPopover.rowId) ?? null
    : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/40"
      role="dialog"
      aria-modal="true"
      aria-labelledby="expense-modal-title"
    >
      <div
        className={`bg-white border border-slate-200 rounded-xl w-full max-h-[92vh] flex flex-col overflow-hidden shadow-lg transition-[max-width] duration-150 ${
          mode === 'batch' && !editingExpense ? 'max-w-6xl' : 'max-w-lg'
        }`}
      >
        {/* Header with Single / Batch Tab Switch */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-4 min-w-0">
            <h2
              id="expense-modal-title"
              className="text-base font-semibold text-slate-900 whitespace-nowrap"
            >
              {editingExpense ? '지출 내역 수정' : '새 지출 기록'}
            </h2>

            {!editingExpense && (
              <div
                role="tablist"
                aria-label="입력 방식 선택"
                className="inline-flex items-center p-1 bg-slate-100 rounded-lg"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'single'}
                  onClick={() => {
                    setMode('single');
                    setTagPopover(null);
                  }}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    mode === 'single'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  단건 입력
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'batch'}
                  onClick={() => setMode('batch')}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    mode === 'batch'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  일괄 입력
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="닫기"
            className="p-1.5 text-slate-400 hover:text-slate-900 rounded-md transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* SINGLE ENTRY FORM */}
        {mode === 'single' || editingExpense ? (
          <form onSubmit={handleSingleSubmit} className="p-6 space-y-5 overflow-y-auto">
            {error && (
              <div className="px-3.5 py-2.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg">
                {error}
              </div>
            )}

            {/* Amount */}
            <div>
              <label htmlFor="exp-amount" className="block text-xs font-medium text-slate-700 mb-1.5">
                지출 금액
              </label>
              <div className="relative">
                <input
                  id="exp-amount"
                  type="text"
                  inputMode="numeric"
                  value={amountInput}
                  onChange={handleAmountChange}
                  placeholder="0"
                  autoFocus
                  className="w-full pl-4 pr-10 py-2.5 text-xl font-mono font-semibold tabular-nums text-slate-900 bg-white border border-slate-300 rounded-lg focus:border-blue-600 focus:outline-none"
                />
                <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-sm font-medium text-slate-500">
                  원
                </span>
              </div>
              <div className="flex items-center gap-1.5 mt-2">
                {QUICK_AMOUNTS.map((preset) => (
                  <button
                    key={preset.value}
                    type="button"
                    onClick={() => handleQuickAddAmount(preset.value)}
                    className="px-2.5 py-1 text-xs font-mono tabular-nums font-medium text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap"
                  >
                    {preset.label}
                  </button>
                ))}
                {amountInput && (
                  <button
                    type="button"
                    onClick={() => setAmountInput('')}
                    className="ml-auto text-xs text-slate-400 hover:text-slate-700 whitespace-nowrap"
                  >
                    초기화
                  </button>
                )}
              </div>
            </div>

            {/* Date + Expense Type */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="exp-date" className="block text-xs font-medium text-slate-700 mb-1.5">
                  지출 날짜
                </label>
                <input
                  id="exp-date"
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  required
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums text-slate-900 bg-white border border-slate-300 rounded-lg focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div>
                <span className="block text-xs font-medium text-slate-700 mb-1.5">지출 성격</span>
                <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setExpenseType('variable')}
                    className={`py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      expenseType === 'variable'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    변동 지출
                  </button>
                  <button
                    type="button"
                    onClick={() => setExpenseType('fixed')}
                    className={`py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      expenseType === 'fixed'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    고정 지출
                  </button>
                </div>
              </div>
            </div>

            {/* Description */}
            <div>
              <label htmlFor="exp-desc" className="block text-xs font-medium text-slate-700 mb-1.5">
                지출 내용 / 사용처
              </label>
              <input
                id="exp-desc"
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="예: 사무실 월세, 원자재 발주, 거래처 점심 식사"
                maxLength={80}
                className="w-full px-3.5 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:border-blue-600 focus:outline-none"
              />
            </div>

            {/* Account selector */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="exp-account" className="text-xs font-medium text-slate-700">
                  출금 통장
                </label>
                <button
                  type="button"
                  onClick={onOpenNewAccount}
                  className="text-xs font-medium text-blue-600 hover:text-blue-700"
                >
                  + 새 통장 추가
                </button>
              </div>
              {accounts.length === 0 ? (
                <div className="p-3 text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg flex items-center justify-between">
                  <span>먼저 출금 통장을 등록해 주세요.</span>
                  <button
                    type="button"
                    onClick={onOpenNewAccount}
                    className="px-2.5 py-1 text-xs font-medium text-white bg-slate-900 rounded-md"
                  >
                    통장 추가
                  </button>
                </div>
              ) : (
                <select
                  id="exp-account"
                  value={accountId}
                  onChange={(e) => setAccountId(e.target.value)}
                  className="w-full px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:border-blue-600 focus:outline-none"
                >
                  {accounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name} ({acc.bankName}
                      {acc.lastFour ? ` · ${acc.lastFour}` : ''})
                    </option>
                  ))}
                </select>
              )}
            </div>

            {/* Multi-Tag Picker + Quick Tag Creator */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-xs font-medium text-slate-700">태그 분류 (복수 선택 가능)</span>
                <span className="text-xs text-slate-500">
                  {selectedTagIds.length}개 선택됨
                </span>
              </div>

              <div className="flex flex-wrap gap-1.5 mb-2.5">
                {tags.map((tag) => {
                  const active = selectedTagIds.includes(tag.id);
                  return (
                    <button
                      key={tag.id}
                      type="button"
                      onClick={() => toggleTag(tag.id)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-700 border-slate-200 hover:border-slate-400'
                      }`}
                    >
                      {active ? (
                        <Check className="w-3 h-3 text-white" />
                      ) : (
                        <span
                          className="w-2 h-2 rounded-xs shrink-0"
                          style={{ backgroundColor: tag.color }}
                          aria-hidden="true"
                        />
                      )}
                      <span>{tag.name}</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={newTagName}
                  onChange={(e) => setNewTagName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddInlineTag();
                    }
                  }}
                  placeholder="새 태그 즉시 추가 (예: 외주비, 출장비)"
                  maxLength={24}
                  className="flex-1 px-3 py-1.5 text-xs text-slate-900 bg-slate-50 border border-slate-200 rounded-md focus:bg-white focus:border-blue-600 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleAddInlineTag}
                  disabled={!newTagName.trim()}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-40 rounded-md transition-colors whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>태그 추가</span>
                </button>
              </div>
            </div>

            {/* Memo */}
            <div>
              <label htmlFor="exp-memo" className="block text-xs font-medium text-slate-700 mb-1.5">
                메모 (선택)
              </label>
              <input
                id="exp-memo"
                type="text"
                value={memo}
                onChange={(e) => setMemo(e.target.value)}
                placeholder="세금계산서 여부, 거래처 담당자, 프로젝트명 등"
                maxLength={120}
                className="w-full px-3.5 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg focus:border-blue-600 focus:outline-none"
              />
            </div>

            {/* Footer Buttons */}
            <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-200">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-sm font-medium text-slate-600 hover:text-slate-900 rounded-lg transition-colors whitespace-nowrap"
              >
                취소
              </button>
              <button
                type="submit"
                className="px-5 py-2 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
              >
                {editingExpense ? '수정 저장' : '지출 저장'}
              </button>
            </div>
          </form>
        ) : (
          /* BATCH ENTRY FORM */
          <form onSubmit={handleBatchSubmit} className="flex flex-col min-h-0 flex-1">
            {/* Common Defaults Bar */}
            <div className="px-6 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 shrink-0">
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-xs font-semibold text-slate-700 whitespace-nowrap">
                  공통 기본값
                </span>

                <div className="flex items-center gap-2">
                  <label htmlFor="batch-default-date" className="text-xs text-slate-500 whitespace-nowrap">
                    기본 날짜
                  </label>
                  <input
                    id="batch-default-date"
                    type="date"
                    value={batchDefaultDate}
                    onChange={(e) => handleChangeBatchDefaultDate(e.target.value)}
                    className="px-2.5 py-1.5 text-xs font-mono tabular-nums text-slate-900 bg-white border border-slate-200 rounded-md focus:border-blue-600 focus:outline-none"
                  />
                </div>

                <div className="flex items-center gap-2">
                  <label htmlFor="batch-default-acc" className="text-xs text-slate-500 whitespace-nowrap">
                    기본 통장
                  </label>
                  <select
                    id="batch-default-acc"
                    value={batchDefaultAccountId}
                    onChange={(e) => setBatchDefaultAccountId(e.target.value)}
                    className="px-2.5 py-1.5 text-xs text-slate-900 bg-white border border-slate-200 rounded-md focus:border-blue-600 focus:outline-none"
                  >
                    {accounts.length === 0 ? (
                      <option value="">등록된 통장 없음</option>
                    ) : (
                      accounts.map((acc) => (
                        <option key={acc.id} value={acc.id}>
                          {acc.name} ({acc.bankName})
                        </option>
                      ))
                    )}
                  </select>
                </div>

                <div className="inline-flex items-center p-0.5 bg-slate-200/70 rounded-md">
                  <button
                    type="button"
                    onClick={() => setBatchDefaultType('variable')}
                    className={`px-2.5 py-1 text-xs font-medium rounded-sm transition-colors whitespace-nowrap ${
                      batchDefaultType === 'variable'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    변동 지출
                  </button>
                  <button
                    type="button"
                    onClick={() => setBatchDefaultType('fixed')}
                    className={`px-2.5 py-1 text-xs font-medium rounded-sm transition-colors whitespace-nowrap ${
                      batchDefaultType === 'fixed'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    고정 지출
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleApplyDefaultsToAllRows}
                  className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded-md transition-colors whitespace-nowrap"
                >
                  전체 행에 적용
                </button>
              </div>

              <button
                type="button"
                onClick={onOpenNewAccount}
                className="text-xs font-medium text-blue-600 hover:text-blue-700 whitespace-nowrap"
              >
                + 새 통장 추가
              </button>
            </div>

            {/* Validation Error Banner */}
            {batchErrorBanner && (
              <div className="mx-6 mt-4 px-3.5 py-2.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg flex items-center gap-2 shrink-0">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{batchErrorBanner}</span>
              </div>
            )}

            {/* Spreadsheet Table Area */}
            <div className="flex-1 overflow-auto px-6 py-4">
              {accounts.length === 0 ? (
                <div className="p-8 text-center border border-slate-200 rounded-lg bg-slate-50">
                  <p className="text-sm font-medium text-slate-900">
                    먼저 출금 통장을 1개 이상 등록해 주세요.
                  </p>
                  <button
                    type="button"
                    onClick={onOpenNewAccount}
                    className="mt-3 px-4 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-lg"
                  >
                    통장 추가하기
                  </button>
                </div>
              ) : (
                <>
                  <div className="border border-slate-200 rounded-lg overflow-x-auto">
                    <table className="w-full text-left border-collapse min-w-[920px]">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                          <th className="py-2.5 pl-3 pr-2 w-9 text-center">#</th>
                          <th className="py-2.5 px-2 w-[138px]">날짜</th>
                          <th className="py-2.5 px-2 min-w-[180px]">사용처 / 지출 내용</th>
                          <th className="py-2.5 px-2 w-[144px] text-right">금액 (원)</th>
                          <th className="py-2.5 px-2 w-[156px]">출금 통장</th>
                          <th className="py-2.5 px-2 w-[88px]">구분</th>
                          <th className="py-2.5 px-2 w-[160px]">태그</th>
                          <th className="py-2.5 px-2 w-[136px]">메모</th>
                          <th className="py-2.5 pl-2 pr-3 w-[68px] text-right">행</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {batchRows.map((row, idx) => {
                          const rowErr = batchAttemptedSubmit
                            ? batchSummary.rowErrors.get(row.rowId)
                            : undefined;
                          const tagNames = row.tagIds
                            .map((tid) => tagMap.get(tid)?.name)
                            .filter(Boolean);

                          return (
                            <React.Fragment key={row.rowId}>
                              <tr
                                className={
                                  rowErr ? 'bg-red-50/50' : 'hover:bg-slate-50/60'
                                }
                              >
                                <td className="py-2 pl-3 pr-2 text-center font-mono text-xs tabular-nums text-slate-400">
                                  {idx + 1}
                                </td>

                                {/* Date */}
                                <td className="py-2 px-1.5">
                                  <input
                                    type="date"
                                    aria-label={`${idx + 1}행 날짜`}
                                    value={row.date}
                                    onChange={(e) =>
                                      updateBatchRow(row.rowId, 'date', e.target.value)
                                    }
                                    className="w-full px-2 py-1.5 text-xs font-mono tabular-nums text-slate-900 bg-white border border-slate-200 rounded-md focus:border-blue-600 focus:outline-none"
                                  />
                                </td>

                                {/* Description */}
                                <td className="py-2 px-1.5">
                                  <input
                                    type="text"
                                    aria-label={`${idx + 1}행 사용처`}
                                    value={row.description}
                                    onChange={(e) =>
                                      updateBatchRow(row.rowId, 'description', e.target.value)
                                    }
                                    placeholder="사용처 입력"
                                    maxLength={80}
                                    className={`w-full px-2.5 py-1.5 text-xs text-slate-900 bg-white border rounded-md focus:border-blue-600 focus:outline-none ${
                                      rowErr && !row.description.trim()
                                        ? 'border-red-400'
                                        : 'border-slate-200'
                                    }`}
                                  />
                                </td>

                                {/* Amount */}
                                <td className="py-2 px-1.5">
                                  <input
                                    type="text"
                                    inputMode="numeric"
                                    aria-label={`${idx + 1}행 금액`}
                                    value={row.amountInput}
                                    onChange={(e) =>
                                      updateBatchRow(
                                        row.rowId,
                                        'amountInput',
                                        formatAmountDigits(e.target.value)
                                      )
                                    }
                                    placeholder="0"
                                    className={`w-full px-2.5 py-1.5 text-xs text-right font-mono font-semibold tabular-nums text-slate-900 bg-white border rounded-md focus:border-blue-600 focus:outline-none ${
                                      rowErr && parseAmount(row.amountInput) <= 0
                                        ? 'border-red-400'
                                        : 'border-slate-200'
                                    }`}
                                  />
                                </td>

                                {/* Account */}
                                <td className="py-2 px-1.5">
                                  <select
                                    aria-label={`${idx + 1}행 출금 통장`}
                                    value={row.accountId}
                                    onChange={(e) =>
                                      updateBatchRow(row.rowId, 'accountId', e.target.value)
                                    }
                                    className="w-full px-2 py-1.5 text-xs text-slate-900 bg-white border border-slate-200 rounded-md focus:border-blue-600 focus:outline-none"
                                  >
                                    {accounts.map((acc) => (
                                      <option key={acc.id} value={acc.id}>
                                        {acc.name}
                                      </option>
                                    ))}
                                  </select>
                                </td>

                                {/* Fixed / Variable */}
                                <td className="py-2 px-1.5">
                                  <select
                                    aria-label={`${idx + 1}행 지출 구분`}
                                    value={row.expenseType}
                                    onChange={(e) =>
                                      updateBatchRow(
                                        row.rowId,
                                        'expenseType',
                                        e.target.value as ExpenseType
                                      )
                                    }
                                    className="w-full px-2 py-1.5 text-xs text-slate-700 bg-white border border-slate-200 rounded-md focus:border-blue-600 focus:outline-none"
                                  >
                                    <option value="variable">변동</option>
                                    <option value="fixed">고정</option>
                                  </select>
                                </td>

                                {/* Tags Picker Trigger */}
                                <td className="py-2 px-1.5">
                                  <button
                                    type="button"
                                    onClick={(e) => handleOpenRowTagPopover(row.rowId, e)}
                                    className={`w-full px-2.5 py-1.5 text-xs text-left border rounded-md flex items-center justify-between gap-1.5 transition-colors ${
                                      tagPopover?.rowId === row.rowId
                                        ? 'border-blue-600 bg-blue-50/40 text-slate-900'
                                        : 'border-slate-200 bg-white hover:border-slate-400 text-slate-700'
                                    }`}
                                  >
                                    <span className="truncate">
                                      {tagNames.length > 0 ? (
                                        tagNames.join(' · ')
                                      ) : (
                                        <span className="text-slate-400">태그 선택</span>
                                      )}
                                    </span>
                                    <TagIcon className="w-3 h-3 text-slate-400 shrink-0" />
                                  </button>
                                </td>

                                {/* Memo */}
                                <td className="py-2 px-1.5">
                                  <input
                                    type="text"
                                    aria-label={`${idx + 1}행 메모`}
                                    value={row.memo}
                                    onChange={(e) =>
                                      updateBatchRow(row.rowId, 'memo', e.target.value)
                                    }
                                    placeholder="메모"
                                    maxLength={120}
                                    className="w-full px-2 py-1.5 text-xs text-slate-700 bg-white border border-slate-200 rounded-md focus:border-blue-600 focus:outline-none"
                                  />
                                </td>

                                {/* Row Duplicate / Delete */}
                                <td className="py-2 pl-1 pr-3 text-right whitespace-nowrap">
                                  <div className="inline-flex items-center gap-0.5">
                                    <button
                                      type="button"
                                      onClick={() => handleDuplicateBatchRow(row)}
                                      title="날짜·통장·태그 그대로 아래에 행 복제"
                                      aria-label={`${idx + 1}행 복제`}
                                      className="p-1.5 text-slate-400 hover:text-slate-900 rounded-md transition-colors"
                                    >
                                      <Copy className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteBatchRow(row.rowId)}
                                      title="행 삭제"
                                      aria-label={`${idx + 1}행 삭제`}
                                      className="p-1.5 text-slate-400 hover:text-red-600 rounded-md transition-colors"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </td>
                              </tr>

                              {rowErr && (
                                <tr className="bg-red-50/70">
                                  <td colSpan={9} className="py-1.5 pl-11 pr-4 text-xs text-red-700">
                                    {idx + 1}번 행 오류: {rowErr}
                                  </td>
                                </tr>
                              )}
                            </React.Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Row Add Controls */}
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleAddBatchRows(1)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>행 추가</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleAddBatchRows(5)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-600 bg-white hover:bg-slate-50 border border-slate-200 rounded-md transition-colors whitespace-nowrap"
                      >
                        <span>+ 5행 추가</span>
                      </button>
                    </div>
                    <p className="text-xs text-slate-400">
                      비어 있는 행은 저장 시 자동으로 제외되며, 행 추가 시 공통 기본값의 날짜·통장·구분이 적용됩니다.
                    </p>
                  </div>
                </>
              )}
            </div>

            {/* Sticky Batch Summary & Submit Footer */}
            <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-4 shrink-0">
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <span className="text-slate-600">
                  유효 입력{' '}
                  <strong className="font-mono tabular-nums text-slate-900">
                    {batchSummary.validCount}건
                  </strong>
                </span>
                {batchSummary.invalidCount > 0 && (
                  <>
                    <span aria-hidden="true" className="text-slate-300">
                      ·
                    </span>
                    <span className="text-red-600 font-medium">
                      미완성{' '}
                      <span className="font-mono tabular-nums">
                        {batchSummary.invalidCount}건
                      </span>
                    </span>
                  </>
                )}
                <span aria-hidden="true" className="text-slate-300">
                  ·
                </span>
                <span className="text-slate-600">
                  총 합계{' '}
                  <strong className="text-base font-mono font-semibold tabular-nums text-slate-900 ml-1">
                    {formatKRW(batchSummary.totalAmount)}
                  </strong>
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-sm font-medium text-slate-600 hover:text-slate-900 rounded-lg transition-colors whitespace-nowrap"
                >
                  취소
                </button>
                <button
                  type="submit"
                  disabled={accounts.length === 0}
                  className="px-5 py-2 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap"
                >
                  {batchSummary.validCount > 0
                    ? `${batchSummary.validCount}건 일괄 저장`
                    : '일괄 저장'}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>

      {/* Fixed-position Tag Multi-Select Popover for Batch Rows */}
      {tagPopover && activePopoverRow && (
        <div
          ref={popoverRef}
          style={{ top: tagPopover.top, left: tagPopover.left }}
          className="fixed z-60 w-[280px] bg-white border border-slate-200 rounded-xl shadow-xl p-3 space-y-2.5"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-800">
              태그 선택 ({activePopoverRow.tagIds.length}개)
            </span>
            <button
              type="button"
              onClick={() => setTagPopover(null)}
              className="text-xs text-slate-400 hover:text-slate-800"
            >
              완료
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto">
            {tags.map((tag) => {
              const active = activePopoverRow.tagIds.includes(tag.id);
              return (
                <button
                  key={tag.id}
                  type="button"
                  onClick={() => handleToggleRowTag(activePopoverRow.rowId, tag.id)}
                  className={`inline-flex items-center gap-1.5 px-2 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-200 hover:border-slate-400'
                  }`}
                >
                  {active ? (
                    <Check className="w-3 h-3 text-white" />
                  ) : (
                    <span
                      className="w-2 h-2 rounded-xs shrink-0"
                      style={{ backgroundColor: tag.color }}
                      aria-hidden="true"
                    />
                  )}
                  <span>{tag.name}</span>
                </button>
              );
            })}
          </div>

          <div className="pt-2 border-t border-slate-100 flex gap-1.5">
            <input
              type="text"
              value={popoverNewTagName}
              onChange={(e) => setPopoverNewTagName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddInlineTagForRow(activePopoverRow.rowId);
                }
              }}
              placeholder="새 태그 바로 추가"
              maxLength={24}
              className="flex-1 min-w-0 px-2.5 py-1 text-xs text-slate-900 bg-slate-50 border border-slate-200 rounded-md focus:bg-white focus:border-blue-600 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => handleAddInlineTagForRow(activePopoverRow.rowId)}
              disabled={!popoverNewTagName.trim()}
              className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-40 rounded-md whitespace-nowrap"
            >
              추가
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
