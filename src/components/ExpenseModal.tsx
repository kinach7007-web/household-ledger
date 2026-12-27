import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Plus,
  Check,
  Copy,
  Trash2,
  Tag as TagIcon,
  AlertCircle,
  Camera,
  Loader2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  SlidersHorizontal,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { BankAccount, ExpenseItem, ExpenseTag, ExpenseType } from '../types/ledger';
import { CURATED_COLORS } from '../data/seedData';
import { formatKRW, formatNumber, getTodayISO } from '../utils/format';
import { extractExpensesFromPhoto } from '../utils/extractExpensesClient';

interface ExpenseModalProps {
  isOpen: boolean;
  editingExpense: ExpenseItem | null;
  accounts: BankAccount[];
  tags: ExpenseTag[];
  existingExpenses?: ExpenseItem[];
  defaultAccountId?: string;
  initialPhotoFiles?: File[] | null;
  onConsumeInitialPhotos?: () => void;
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
  fromPhoto?: boolean;
  lowConfidence?: boolean;
}

function makeDuplicateKey(date: string, amount: number, description: string): string {
  return `${date}|${amount}|${description.trim().toLowerCase().replace(/\s+/g, '')}`;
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
  existingExpenses = [],
  defaultAccountId,
  initialPhotoFiles = null,
  onConsumeInitialPhotos,
  onClose,
  onSave,
  onSaveBatch,
  onCreateInlineTag,
  onOpenNewAccount,
}: ExpenseModalProps) {
  const { user } = useAuth();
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

  // Photo auto-fill state
  const [scanningPhoto, setScanningPhoto] = useState(false);
  const [scanProgress, setScanProgress] = useState('');
  const [scanNotice, setScanNotice] = useState('');
  const [scanError, setScanError] = useState('');

  // Mobile-specific progressive disclosure state
  const [mobileDefaultsOpen, setMobileDefaultsOpen] = useState(false);
  const [expandedRowIds, setExpandedRowIds] = useState<Set<string>>(() => new Set());

  const popoverRef = useRef<HTMLDivElement | null>(null);
  const desktopPopoverRef = useRef<HTMLDivElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const batchScrollRef = useRef<HTMLDivElement | null>(null);
  const processedInitialPhotosRef = useRef<File[] | null>(null);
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
    setScanningPhoto(false);
    setScanProgress('');
    setScanNotice('');
    setScanError('');
    setMobileDefaultsOpen(false);
    setExpandedRowIds(new Set());
    processedInitialPhotosRef.current = null;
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
      const target = e.target as Node;
      const inMobile = popoverRef.current?.contains(target) ?? false;
      const inDesktop = desktopPopoverRef.current?.contains(target) ?? false;
      if (!inMobile && !inDesktop) {
        setTagPopover(null);
      }
    };
    document.addEventListener('mousedown', handleMouseDown);
    return () => document.removeEventListener('mousedown', handleMouseDown);
  }, [tagPopover]);

  // Lookup set for detecting potential duplicates against already-saved ledger items
  const existingExpenseKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const item of existingExpenses) {
      keys.add(makeDuplicateKey(item.date, item.amount, item.description));
    }
    return keys;
  }, [existingExpenses]);

  // Live batch analysis (must be declared before early return to obey Hooks rules)
  const batchSummary = useMemo(() => {
    let validCount = 0;
    let totalAmount = 0;
    const rowErrors = new Map<string, string>();
    const duplicateRowIds = new Set<string>();

    for (const row of batchRows) {
      if (isRowEmpty(row)) continue;
      const err = validateBatchRow(row);
      if (err) {
        rowErrors.set(row.rowId, err);
      } else {
        validCount += 1;
        totalAmount += parseAmount(row.amountInput);
        if (
          row.fromPhoto &&
          existingExpenseKeys.has(
            makeDuplicateKey(row.date, parseAmount(row.amountInput), row.description)
          )
        ) {
          duplicateRowIds.add(row.rowId);
        }
      }
    }

    return {
      validCount,
      invalidCount: rowErrors.size,
      totalAmount,
      rowErrors,
      duplicateRowIds,
    };
  }, [batchRows, existingExpenseKeys]);

  const processPhotoFiles = async (fileList: File[]) => {
    if (fileList.length === 0) return;

    if (!user) {
      setScanError('로그인이 필요합니다. 다시 로그인해 주세요.');
      return;
    }

    if (accounts.length === 0) {
      setMode('batch');
      setScanError('먼저 출금 통장을 1개 이상 등록한 뒤 사진을 올려 주세요.');
      return;
    }

    const files = fileList.slice(0, 5);
    const exceededLimit = fileList.length > 5;

    setMode('batch');
    setScanningPhoto(true);
    setScanError('');
    setScanNotice('');
    setBatchErrorBanner('');

    let idToken = '';
    try {
      idToken = await user.getIdToken();
    } catch {
      setScanningPhoto(false);
      setScanError('로그인 인증 정보를 확인하지 못했습니다. 다시 시도해 주세요.');
      return;
    }

    const collectedRows: BatchRow[] = [];
    let totalSkippedIncome = 0;
    let matchedAccId = '';
    let detectedLabel = '';
    let succeededPhotos = 0;
    const failures: string[] = [];

    for (let i = 0; i < files.length; i += 1) {
      setScanProgress(`사진 분석 중 (${i + 1}/${files.length}장)...`);
      try {
        const res = await extractExpensesFromPhoto({
          file: files[i],
          idToken,
          accounts,
          tags,
        });
        succeededPhotos += 1;
        totalSkippedIncome += res.skippedIncomeCount;

        const rowAccId =
          res.detectedAccount.matchedAccountId ||
          batchDefaultAccountId ||
          accounts[0]?.id ||
          '';

        if (!matchedAccId && res.detectedAccount.matchedAccountId) {
          matchedAccId = res.detectedAccount.matchedAccountId;
          const accObj = accounts.find((a) => a.id === matchedAccId);
          detectedLabel = accObj ? accObj.name : '';
        }

        for (const item of res.expenses) {
          rowSeq += 1;
          collectedRows.push({
            rowId: `row_${Date.now()}_${rowSeq}`,
            date: item.date,
            description: item.description,
            amountInput: item.amount.toLocaleString('ko-KR'),
            accountId: rowAccId,
            expenseType: item.expenseType,
            tagIds: item.suggestedTagIds,
            memo: item.memo,
            fromPhoto: true,
            lowConfidence: item.confidence !== 'high',
          });
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : '분석에 실패했습니다.';
        failures.push(files.length > 1 ? `${i + 1}번째 사진: ${msg}` : msg);
      }
    }

    if (matchedAccId) {
      setBatchDefaultAccountId(matchedAccId);
    }

    if (collectedRows.length > 0) {
      setBatchRows((prev) => {
        const existingFilled = prev.filter((row) => !isRowEmpty(row));
        return [...existingFilled, ...collectedRows];
      });
      setBatchAttemptedSubmit(false);
      window.setTimeout(() => {
        batchScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      }, 60);
    }

    if (succeededPhotos > 0) {
      const parts: string[] = [
        `${succeededPhotos}장 완료`,
        collectedRows.length > 0
          ? `지출 ${collectedRows.length}건`
          : '추출 내역 없음',
      ];
      if (totalSkippedIncome > 0) {
        parts.push(`입금 ${totalSkippedIncome}건 제외`);
      }
      if (detectedLabel) {
        parts.push(`'${detectedLabel}' 연결`);
      }
      if (exceededLimit) {
        parts.push('최대 5장');
      }
      setScanNotice(`${parts.join(' · ')} — 확인 후 저장하세요.`);
    }

    if (failures.length > 0) {
      setScanError(failures.join(' / '));
    }

    setScanningPhoto(false);
    setScanProgress('');
  };

  // Trigger scan immediately when opened via the mobile thumb-zone photo shortcut
  // (Must be declared before the early return to obey React Rules of Hooks.)
  useEffect(() => {
    if (!isOpen || editingExpense || !initialPhotoFiles || initialPhotoFiles.length === 0) {
      return;
    }
    if (processedInitialPhotosRef.current === initialPhotoFiles) {
      return;
    }
    processedInitialPhotosRef.current = initialPhotoFiles;
    const filesToScan = [...initialPhotoFiles];
    onConsumeInitialPhotos?.();
    void processPhotoFiles(filesToScan);
  });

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

  const handleOpenPhotoPicker = () => {
    if (scanningPhoto) return;
    setScanError('');
    photoInputRef.current?.click();
  };

  const toggleExpandedRow = (rowId: string) => {
    setExpandedRowIds((prev) => {
      const next = new Set(prev);
      if (next.has(rowId)) {
        next.delete(rowId);
      } else {
        next.add(rowId);
      }
      return next;
    });
  };

  const handlePhotoFilesChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = Array.from(e.target.files ?? []);
    e.target.value = '';
    await processPhotoFiles(fileList);
  };

  const handleRemoveDuplicatePhotoRows = () => {
    setBatchRows((prev) => {
      const filtered = prev.filter((row) => !batchSummary.duplicateRowIds.has(row.rowId));
      if (filtered.length > 0) return filtered;
      return [
        makeBatchRow({
          date: batchDefaultDate || getTodayISO(),
          accountId: batchDefaultAccountId || accounts[0]?.id || '',
          expenseType: batchDefaultType,
        }),
      ];
    });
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
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center pt-[env(safe-area-inset-top)] px-0 pb-0 sm:p-4 bg-[#1f160d]/55"
      role="dialog"
      aria-modal="true"
      aria-labelledby="expense-modal-title"
    >
      <div
        className={`bg-[#f0e5c8] border border-[#1f160d]/75 rounded-t-2xl sm:rounded-xl w-full max-h-[92dvh] flex flex-col overflow-hidden shadow-lg transition-[max-width] duration-150 ${
          mode === 'batch' && !editingExpense ? 'max-w-6xl' : 'max-w-lg'
        }`}
      >
        {/* Header with Single / Batch Tab Switch */}
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-[#1f160d]/75 flex items-center justify-between gap-3 sm:gap-4 shrink-0">
          <div className="flex items-center gap-3 sm:gap-4 min-w-0">
            <h2
              id="expense-modal-title"
              className="text-base font-semibold text-[#1f160d] whitespace-nowrap"
            >
              {editingExpense ? '지출 내역 수정' : '새 지출 기록'}
            </h2>

            {!editingExpense && (
              <div
                role="tablist"
                aria-label="입력 방식 선택"
                className="inline-flex items-center p-1 bg-[#dfd0a8] rounded-lg"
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
                      ? 'bg-[#d99f26] text-[#1f160d] font-semibold border border-[#1f160d] shadow-[1px_1px_0_0_#1f160d]'
                      : 'text-[#4b3b27] hover:text-[#1f160d]'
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
                      ? 'bg-[#d99f26] text-[#1f160d] font-semibold border border-[#1f160d] shadow-[1px_1px_0_0_#1f160d]'
                      : 'text-[#4b3b27] hover:text-[#1f160d]'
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
            className="min-w-[40px] min-h-[40px] -mr-2 flex items-center justify-center text-[#5c4932] hover:text-[#1f160d] rounded-lg transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Hidden Multi-Image Input for Receipt / Bank Screenshot Auto-Fill */}
        <input
          ref={photoInputRef}
          type="file"
          accept="image/*"
          multiple
          onChange={(e) => void handlePhotoFilesChange(e)}
          className="hidden"
        />

        {/* SINGLE ENTRY FORM */}
        {mode === 'single' || editingExpense ? (
          <form onSubmit={handleSingleSubmit} className="p-4 sm:p-6 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:pb-6 space-y-5 overflow-y-auto">
            {!editingExpense && (
              <button
                type="button"
                onClick={handleOpenPhotoPicker}
                disabled={scanningPhoto}
                className="w-full px-3.5 py-2.5 bg-[#c8d8bd] hover:bg-[#b8cba9] border border-[#2d5e34] rounded-lg flex items-center justify-between gap-3 text-left transition-colors disabled:opacity-60"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Camera className="w-4 h-4 text-[#7a5009] shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[#4a2f04]">
                      은행·카드 캡처 사진으로 자동 입력
                    </div>
                    <div className="text-xs text-[#18381d] truncate">
                      입금(+) 제외 · 지출(-)과 예상 태그 일괄 채우기
                    </div>
                  </div>
                </div>
                <span className="text-xs font-semibold text-[#7a5009] whitespace-nowrap shrink-0">
                  사진 선택
                </span>
              </button>
            )}

            {error && (
              <div className="px-3.5 py-2.5 text-xs font-medium text-[#7a240c] bg-[#e2bfb1] border border-[#b83c18] rounded-lg">
                {error}
              </div>
            )}

            {/* Amount */}
            <div>
              <label htmlFor="exp-amount" className="block text-xs font-medium text-[#382b1d] mb-1.5">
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
                  className="w-full pl-4 pr-10 py-2.5 text-xl font-mono font-semibold tabular-nums text-[#1f160d] bg-[#f0e5c8] border border-[#1f160d] rounded-lg focus:border-[#1f160d] focus:outline-none"
                />
                <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-sm font-medium text-[#5c4932]">
                  원
                </span>
              </div>
              <div className="flex items-center gap-1.5 mt-2">
                {QUICK_AMOUNTS.map((preset) => (
                  <button
                    key={preset.value}
                    type="button"
                    onClick={() => handleQuickAddAmount(preset.value)}
                    className="px-2.5 py-1 text-xs font-mono tabular-nums font-medium text-[#4b3b27] bg-[#dfd0a8] hover:bg-[#c2ae7d] rounded-md transition-colors whitespace-nowrap"
                  >
                    {preset.label}
                  </button>
                ))}
                {amountInput && (
                  <button
                    type="button"
                    onClick={() => setAmountInput('')}
                    className="ml-auto text-xs text-[#5c4932] hover:text-[#633f06] whitespace-nowrap"
                  >
                    초기화
                  </button>
                )}
              </div>
            </div>

            {/* Date + Expense Type */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="exp-date" className="block text-xs font-medium text-[#382b1d] mb-1.5">
                  지출 날짜
                </label>
                <input
                  id="exp-date"
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  required
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums text-[#1f160d] bg-[#f0e5c8] border border-[#1f160d] rounded-lg focus:border-[#1f160d] focus:outline-none"
                />
              </div>

              <div>
                <span className="block text-xs font-medium text-[#382b1d] mb-1.5">지출 성격</span>
                <div className="grid grid-cols-2 gap-1 p-1 bg-[#dfd0a8] rounded-lg">
                  <button
                    type="button"
                    onClick={() => setExpenseType('variable')}
                    className={`py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      expenseType === 'variable'
                        ? 'bg-[#d99f26] text-[#1f160d] font-semibold border border-[#1f160d] shadow-[1px_1px_0_0_#1f160d]'
                        : 'text-[#4b3b27] hover:text-[#1f160d]'
                    }`}
                  >
                    변동 지출
                  </button>
                  <button
                    type="button"
                    onClick={() => setExpenseType('fixed')}
                    className={`py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      expenseType === 'fixed'
                        ? 'bg-[#d99f26] text-[#1f160d] font-semibold border border-[#1f160d] shadow-[1px_1px_0_0_#1f160d]'
                        : 'text-[#4b3b27] hover:text-[#1f160d]'
                    }`}
                  >
                    고정 지출
                  </button>
                </div>
              </div>
            </div>

            {/* Description */}
            <div>
              <label htmlFor="exp-desc" className="block text-xs font-medium text-[#382b1d] mb-1.5">
                지출 내용 / 사용처
              </label>
              <input
                id="exp-desc"
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="예: 사무실 월세, 원자재 발주, 거래처 점심 식사"
                maxLength={80}
                className="w-full px-3.5 py-2 text-sm text-[#1f160d] bg-[#f0e5c8] border border-[#1f160d] rounded-lg focus:border-[#1f160d] focus:outline-none"
              />
            </div>

            {/* Account selector */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="exp-account" className="text-xs font-medium text-[#382b1d]">
                  출금 통장
                </label>
                <button
                  type="button"
                  onClick={onOpenNewAccount}
                  className="text-xs font-medium text-[#7a5009] hover:text-[#633f06]"
                >
                  + 새 통장 추가
                </button>
              </div>
              {accounts.length === 0 ? (
                <div className="p-3 text-xs text-[#4b3b27] bg-[#f5ecd4] border border-[#1f160d]/75 rounded-lg flex items-center justify-between">
                  <span>먼저 출금 통장을 등록해 주세요.</span>
                  <button
                    type="button"
                    onClick={onOpenNewAccount}
                    className="px-2.5 py-1 text-xs font-medium text-[#f7edd6] bg-[#2d5e34] rounded-md"
                  >
                    통장 추가
                  </button>
                </div>
              ) : (
                <select
                  id="exp-account"
                  value={accountId}
                  onChange={(e) => setAccountId(e.target.value)}
                  className="w-full px-3 py-2 text-sm text-[#1f160d] bg-[#f0e5c8] border border-[#1f160d] rounded-lg focus:border-[#1f160d] focus:outline-none"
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
                <span className="text-xs font-medium text-[#382b1d]">태그 분류 (복수 선택 가능)</span>
                <span className="text-xs text-[#5c4932]">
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
                          ? 'bg-[#2d5e34] text-[#f7edd6] border-[#1f160d]'
                          : 'bg-[#f0e5c8] text-[#382b1d] border-[#1f160d]/75 hover:border-[#1f160d]'
                      }`}
                    >
                      {active ? (
                        <Check className="w-3 h-3 text-[#f7edd6]" />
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
                  className="flex-1 px-3 py-1.5 text-xs text-[#1f160d] bg-[#f5ecd4] border border-[#1f160d]/75 rounded-md focus:bg-[#faf4e3] focus:border-[#1f160d] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleAddInlineTag}
                  disabled={!newTagName.trim()}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-[#382b1d] bg-[#dfd0a8] hover:bg-[#c2ae7d] disabled:opacity-40 rounded-md transition-colors whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>태그 추가</span>
                </button>
              </div>
            </div>

            {/* Memo */}
            <div>
              <label htmlFor="exp-memo" className="block text-xs font-medium text-[#382b1d] mb-1.5">
                메모 (선택)
              </label>
              <input
                id="exp-memo"
                type="text"
                value={memo}
                onChange={(e) => setMemo(e.target.value)}
                placeholder="세금계산서 여부, 거래처 담당자, 프로젝트명 등"
                maxLength={120}
                className="w-full px-3.5 py-2 text-sm text-[#1f160d] bg-[#f0e5c8] border border-[#1f160d] rounded-lg focus:border-[#1f160d] focus:outline-none"
              />
            </div>

            {/* Footer Buttons */}
            <div className="pt-2 flex items-center justify-end gap-2 border-t border-[#1f160d]/75">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-sm font-medium text-[#4b3b27] hover:text-[#1f160d] rounded-lg transition-colors whitespace-nowrap"
              >
                취소
              </button>
              <button
                type="submit"
                className="px-5 py-2 text-sm font-medium text-[#f7edd6] bg-[#2d5e34] hover:bg-[#234a28] rounded-lg transition-colors whitespace-nowrap"
              >
                {editingExpense ? '수정 저장' : '지출 저장'}
              </button>
            </div>
          </form>
        ) : (
          /* BATCH ENTRY FORM */
          <form onSubmit={handleBatchSubmit} className="relative flex flex-col min-h-0 flex-1">
            {/* Photo Auto-Fill Action Bar */}
            <div className="px-4 sm:px-6 py-2.5 sm:py-3 bg-[#f0e5c8] border-b border-[#1f160d]/75 flex items-center justify-between gap-2.5 shrink-0">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[#1f160d] flex items-center gap-1.5">
                  <Camera className="w-3.5 h-3.5 text-[#7a5009] shrink-0" />
                  <span className="truncate">사진으로 자동 입력</span>
                </div>
                <p className="hidden sm:block text-xs text-[#5c4932] mt-0.5">
                  은행·카드 거래내역 캡처를 올리면 입금은 제외하고 지출·예상 태그만 채워집니다. (사진 미저장)
                </p>
              </div>
              <button
                type="button"
                onClick={handleOpenPhotoPicker}
                disabled={scanningPhoto || accounts.length === 0}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 min-h-[40px] sm:min-h-0 py-2 text-xs font-medium text-[#f7edd6] bg-[#2d5e34] hover:bg-[#234a28] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                {scanningPhoto ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>{scanProgress || '분석 중...'}</span>
                  </>
                ) : (
                  <>
                    <Camera className="w-3.5 h-3.5" />
                    <span className="sm:hidden">사진 선택</span>
                    <span className="hidden sm:inline">사진 선택 (최대 5장)</span>
                  </>
                )}
              </button>
            </div>

            {/* Mobile Collapsible Defaults Toggle */}
            <div className="sm:hidden px-4 py-2 bg-[#f5ecd4] border-b border-[#1f160d]/75 flex items-center justify-between gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setMobileDefaultsOpen((prev) => !prev)}
                className="flex-1 min-w-0 flex items-center justify-between gap-2 text-left py-0.5"
              >
                <span className="flex items-center gap-1.5 text-xs text-[#4b3b27] min-w-0 truncate">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-[#5c4932] shrink-0" />
                  <span className="font-semibold text-[#382b1d] shrink-0">기본값</span>
                  <span aria-hidden="true" className="text-[#725e43]">
                    ·
                  </span>
                  <span className="truncate font-mono tabular-nums">
                    {batchDefaultDate.slice(5).replace('-', '/')}
                  </span>
                  <span aria-hidden="true" className="text-[#725e43]">
                    ·
                  </span>
                  <span className="truncate">
                    {accounts.find((a) => a.id === batchDefaultAccountId)?.name ?? '통장 없음'}
                  </span>
                  <span aria-hidden="true" className="text-[#725e43]">
                    ·
                  </span>
                  <span className="shrink-0">
                    {batchDefaultType === 'fixed' ? '고정' : '변동'}
                  </span>
                </span>
                {mobileDefaultsOpen ? (
                  <ChevronUp className="w-4 h-4 text-[#5c4932] shrink-0" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-[#5c4932] shrink-0" />
                )}
              </button>
            </div>

            {/* Common Defaults Bar (Always visible on sm+, collapsible on mobile) */}
            <div
              className={`${
                mobileDefaultsOpen ? 'flex' : 'hidden sm:flex'
              } px-4 sm:px-6 py-3 bg-[#f5ecd4] border-b border-[#1f160d]/75 flex-wrap items-center justify-between gap-2.5 sm:gap-3 shrink-0`}
            >
              <div className="flex flex-wrap items-center gap-2.5 sm:gap-3 w-full sm:w-auto">
                <span className="hidden sm:inline text-xs font-semibold text-[#382b1d] whitespace-nowrap">
                  공통 기본값
                </span>

                <div className="flex items-center gap-2 w-full sm:w-auto justify-between sm:justify-start">
                  <label htmlFor="batch-default-date" className="text-xs text-[#5c4932] whitespace-nowrap">
                    기본 날짜
                  </label>
                  <input
                    id="batch-default-date"
                    type="date"
                    value={batchDefaultDate}
                    onChange={(e) => handleChangeBatchDefaultDate(e.target.value)}
                    className="px-2.5 py-1.5 text-xs font-mono tabular-nums text-[#1f160d] bg-[#f0e5c8] border border-[#1f160d]/75 rounded-md focus:border-[#1f160d] focus:outline-none"
                  />
                </div>

                <div className="flex items-center gap-2 w-full sm:w-auto justify-between sm:justify-start">
                  <label htmlFor="batch-default-acc" className="text-xs text-[#5c4932] whitespace-nowrap">
                    기본 통장
                  </label>
                  <select
                    id="batch-default-acc"
                    value={batchDefaultAccountId}
                    onChange={(e) => setBatchDefaultAccountId(e.target.value)}
                    className="px-2.5 py-1.5 text-xs text-[#1f160d] bg-[#f0e5c8] border border-[#1f160d]/75 rounded-md focus:border-[#1f160d] focus:outline-none max-w-[200px]"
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

                <div className="flex items-center justify-between sm:justify-start gap-2 w-full sm:w-auto">
                  <div className="inline-flex items-center p-0.5 bg-[#d6c598] rounded-md">
                    <button
                      type="button"
                      onClick={() => setBatchDefaultType('variable')}
                      className={`px-2.5 py-1.5 sm:py-1 text-xs font-medium rounded-sm transition-colors whitespace-nowrap ${
                        batchDefaultType === 'variable'
                          ? 'bg-[#d99f26] text-[#1f160d] font-semibold border border-[#1f160d] shadow-[1px_1px_0_0_#1f160d]'
                          : 'text-[#4b3b27] hover:text-[#1f160d]'
                      }`}
                    >
                      변동 지출
                    </button>
                    <button
                      type="button"
                      onClick={() => setBatchDefaultType('fixed')}
                      className={`px-2.5 py-1.5 sm:py-1 text-xs font-medium rounded-sm transition-colors whitespace-nowrap ${
                        batchDefaultType === 'fixed'
                          ? 'bg-[#d99f26] text-[#1f160d] font-semibold border border-[#1f160d] shadow-[1px_1px_0_0_#1f160d]'
                          : 'text-[#4b3b27] hover:text-[#1f160d]'
                      }`}
                    >
                      고정 지출
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={handleApplyDefaultsToAllRows}
                    className="px-3 py-1.5 text-xs font-medium text-[#382b1d] bg-[#f0e5c8] hover:bg-[#d6c598] border border-[#1f160d]/75 rounded-md transition-colors whitespace-nowrap"
                  >
                    전체 적용
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={onOpenNewAccount}
                className="text-xs font-medium text-[#7a5009] hover:text-[#633f06] whitespace-nowrap"
              >
                + 새 통장 추가
              </button>
            </div>

            {/* Photo Scan Result / Error Banners */}
            {scanNotice && (
              <div className="mx-3.5 sm:mx-6 mt-2.5 sm:mt-3 px-3 sm:px-3.5 py-2 text-xs text-[#18381d] bg-[#c8d8bd] border border-[#2d5e34] rounded-lg flex flex-wrap items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <CheckCircle2 className="w-4 h-4 text-[#214a27] shrink-0" />
                  <span className="leading-snug">{scanNotice}</span>
                </div>
                {batchSummary.duplicateRowIds.size > 0 && (
                  <button
                    type="button"
                    onClick={handleRemoveDuplicatePhotoRows}
                    className="px-2.5 py-1.5 text-xs font-semibold text-[#1f160d] bg-[#d99f26] hover:bg-[#c28d1e] border border-[#1f160d] rounded-md whitespace-nowrap shrink-0"
                  >
                    중복 {batchSummary.duplicateRowIds.size}건 제외
                  </button>
                )}
              </div>
            )}

            {scanError && (
              <div className="mx-3.5 sm:mx-6 mt-2.5 sm:mt-3 px-3 sm:px-3.5 py-2.5 text-xs font-medium text-[#7a240c] bg-[#e2bfb1] border border-[#b83c18] rounded-lg flex items-start gap-2 shrink-0">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span className="leading-relaxed">{scanError}</span>
              </div>
            )}

            {/* Validation Error Banner */}
            {batchErrorBanner && (
              <div className="mx-3.5 sm:mx-6 mt-2.5 sm:mt-4 px-3 sm:px-3.5 py-2.5 text-xs font-medium text-[#7a240c] bg-[#e2bfb1] border border-[#b83c18] rounded-lg flex items-center gap-2 shrink-0">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{batchErrorBanner}</span>
              </div>
            )}

            {/* Centered Photo Scanning Progress Overlay */}
            {scanningPhoto && (
              <div className="absolute inset-0 z-20 bg-[#f0e5c8]/95 backdrop-blur-xs flex flex-col items-center justify-center p-6 text-center">
                <div className="w-12 h-12 rounded-2xl bg-[#c8d8bd] border border-[#2d5e34] flex items-center justify-center mb-3">
                  <Loader2 className="w-6 h-6 text-[#7a5009] animate-spin" />
                </div>
                <p className="text-sm font-semibold text-[#1f160d]">
                  {scanProgress || '거래내역 사진을 분석하는 중...'}
                </p>
                <p className="text-xs text-[#5c4932] mt-1">
                  입금(+)과 잔액은 제외하고 지출 내역만 추려내고 있습니다.
                </p>
              </div>
            )}

            {/* Spreadsheet Table Area (Desktop) / Compact Card List (Mobile) */}
            <div ref={batchScrollRef} className="flex-1 overflow-auto px-3.5 sm:px-6 py-3 sm:py-4">
              {accounts.length === 0 ? (
                <div className="p-8 text-center border border-[#1f160d]/75 rounded-lg bg-[#f5ecd4]">
                  <p className="text-sm font-medium text-[#1f160d]">
                    먼저 출금 통장을 1개 이상 등록해 주세요.
                  </p>
                  <button
                    type="button"
                    onClick={onOpenNewAccount}
                    className="mt-3 px-4 py-2 text-xs font-medium text-[#f7edd6] bg-[#2d5e34] hover:bg-[#234a28] rounded-lg"
                  >
                    통장 추가하기
                  </button>
                </div>
              ) : (
                <>
                  {/* Compact Mobile Card Inputs */}
                  <div className="md:hidden space-y-2.5">
                    {batchRows.map((row, idx) => {
                      const rowErr = batchAttemptedSubmit
                        ? batchSummary.rowErrors.get(row.rowId)
                        : undefined;
                      const tagNames = row.tagIds
                        .map((tid) => tagMap.get(tid)?.name)
                        .filter(Boolean);
                      const isDuplicate = batchSummary.duplicateRowIds.has(row.rowId);
                      const accName =
                        accounts.find((a) => a.id === row.accountId)?.name ?? '통장 미지정';
                      const hasAccountError = Boolean(rowErr && !row.accountId);
                      const isExpanded = expandedRowIds.has(row.rowId) || hasAccountError;

                      return (
                        <div
                          key={row.rowId}
                          className={`border rounded-xl p-3 space-y-2 ${
                            rowErr
                              ? 'bg-[#e2bfb1] border-[#b83c18]'
                              : isDuplicate
                              ? 'bg-[#e7d192] border-[#1f160d]'
                              : 'bg-[#f0e5c8] border-[#1f160d]/75'
                          }`}
                        >
                          {/* Top Row: index + quiet status + touch-friendly actions */}
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs min-w-0">
                              <span className="font-mono font-semibold tabular-nums text-[#5c4932]">
                                {idx + 1}
                              </span>
                              {isDuplicate && (
                                <span className="font-semibold text-[#4a2f04]">
                                  중복 의심
                                </span>
                              )}
                              {row.lowConfidence && !isDuplicate && (
                                <span className="font-medium text-[#7a5009]">
                                  금액·상호 확인
                                </span>
                              )}
                            </div>
                            <div className="inline-flex items-center gap-0.5 -mr-1.5 -my-1">
                              <button
                                type="button"
                                onClick={() => handleDuplicateBatchRow(row)}
                                aria-label={`${idx + 1}행 복제`}
                                className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center text-[#5c4932] hover:text-[#1f160d] rounded-lg"
                              >
                                <Copy className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteBatchRow(row.rowId)}
                                aria-label={`${idx + 1}행 삭제`}
                                className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center text-[#5c4932] hover:text-[#7a240c] rounded-lg"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>

                          {/* Primary Row: Description + Amount side-by-side */}
                          <div className="grid grid-cols-[minmax(0,1fr)_126px] gap-2">
                            <input
                              type="text"
                              aria-label={`${idx + 1}행 사용처`}
                              value={row.description}
                              onChange={(e) =>
                                updateBatchRow(row.rowId, 'description', e.target.value)
                              }
                              placeholder="사용처"
                              maxLength={80}
                              className={`w-full min-h-[42px] px-2.5 py-2 text-sm font-medium text-[#1f160d] bg-[#f0e5c8] border rounded-lg focus:border-[#1f160d] focus:outline-none ${
                                rowErr && !row.description.trim()
                                  ? 'border-[#1f160d]'
                                  : 'border-[#1f160d]/75'
                              }`}
                            />
                            <div className="relative">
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
                                className={`w-full min-h-[42px] pl-2 pr-7 py-2 text-sm text-right font-mono font-semibold tabular-nums text-[#1f160d] bg-[#f0e5c8] border rounded-lg focus:border-[#1f160d] focus:outline-none ${
                                  rowErr && parseAmount(row.amountInput) <= 0
                                    ? 'border-[#1f160d]'
                                    : 'border-[#1f160d]/75'
                                }`}
                              />
                              <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-[#5c4932]">
                                원
                              </span>
                            </div>
                          </div>

                          {/* Secondary Row: Date + Tag Bottom-Sheet Trigger */}
                          <div className="grid grid-cols-[136px_minmax(0,1fr)] gap-2">
                            <input
                              type="date"
                              aria-label={`${idx + 1}행 날짜`}
                              value={row.date}
                              onChange={(e) =>
                                updateBatchRow(row.rowId, 'date', e.target.value)
                              }
                              className="w-full min-h-[40px] px-2 py-1.5 text-xs font-mono tabular-nums text-[#1f160d] bg-[#f5ecd4] border border-[#1f160d]/75 rounded-lg focus:bg-[#faf4e3] focus:border-[#1f160d] focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={(e) => handleOpenRowTagPopover(row.rowId, e)}
                              className={`w-full min-h-[40px] px-2.5 py-1.5 text-xs text-left border rounded-lg flex items-center justify-between gap-1.5 transition-colors ${
                                tagPopover?.rowId === row.rowId
                                  ? 'border-yellow-400 bg-[#c8d8bd] text-[#1f160d]'
                                  : tagNames.length > 0
                                  ? 'border-[#1f160d] bg-[#f0e5c8] text-[#1f160d] font-medium'
                                  : 'border-[#1f160d]/75 bg-[#f5ecd4] text-[#5c4932]'
                              }`}
                            >
                              <span className="truncate">
                                {tagNames.length > 0 ? tagNames.join(' · ') : '태그 선택'}
                              </span>
                              <TagIcon className="w-3.5 h-3.5 text-[#5c4932] shrink-0" />
                            </button>
                          </div>

                          {/* Progressive Disclosure Footer */}
                          <button
                            type="button"
                            onClick={() => toggleExpandedRow(row.rowId)}
                            className="w-full pt-1 flex items-center justify-between gap-2 text-xs text-[#5c4932] hover:text-[#1f160d]"
                          >
                            <span className="truncate">
                              {accName}
                              <span aria-hidden="true" className="mx-1.5 text-[#725e43]">
                                ·
                              </span>
                              {row.expenseType === 'fixed' ? '고정' : '변동'}
                              {row.memo.trim() && (
                                <>
                                  <span aria-hidden="true" className="mx-1.5 text-[#725e43]">
                                    ·
                                  </span>
                                  <span>{row.memo.trim()}</span>
                                </>
                              )}
                            </span>
                            <span className="inline-flex items-center gap-0.5 text-xs font-medium text-[#7a5009] shrink-0 whitespace-nowrap">
                              <span>{isExpanded ? '접기' : '상세'}</span>
                              {isExpanded ? (
                                <ChevronUp className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5" />
                              )}
                            </span>
                          </button>

                          {isExpanded && (
                            <div className="pt-2 border-t border-[#1f160d]/25 space-y-2">
                              <div className="grid grid-cols-2 gap-2">
                                <select
                                  aria-label={`${idx + 1}행 출금 통장`}
                                  value={row.accountId}
                                  onChange={(e) =>
                                    updateBatchRow(row.rowId, 'accountId', e.target.value)
                                  }
                                  className="w-full min-h-[40px] px-2.5 py-1.5 text-xs text-[#1f160d] bg-[#f0e5c8] border border-[#1f160d]/75 rounded-lg focus:border-[#1f160d] focus:outline-none"
                                >
                                  {accounts.map((acc) => (
                                    <option key={acc.id} value={acc.id}>
                                      {acc.name}
                                    </option>
                                  ))}
                                </select>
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
                                  className="w-full min-h-[40px] px-2.5 py-1.5 text-xs text-[#382b1d] bg-[#f0e5c8] border border-[#1f160d]/75 rounded-lg focus:border-[#1f160d] focus:outline-none"
                                >
                                  <option value="variable">변동 지출</option>
                                  <option value="fixed">고정 지출</option>
                                </select>
                              </div>
                              <input
                                type="text"
                                aria-label={`${idx + 1}행 메모`}
                                value={row.memo}
                                onChange={(e) =>
                                  updateBatchRow(row.rowId, 'memo', e.target.value)
                                }
                                placeholder="메모 (선택)"
                                maxLength={120}
                                className="w-full min-h-[40px] px-3 py-1.5 text-xs text-[#382b1d] bg-[#f5ecd4] border border-[#1f160d]/75 rounded-lg focus:bg-[#faf4e3] focus:border-[#1f160d] focus:outline-none"
                              />
                            </div>
                          )}

                          {rowErr && (
                            <p className="text-xs font-medium text-[#7a240c]">
                              {idx + 1}번 오류: {rowErr}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* Desktop Spreadsheet Table */}
                  <div className="hidden md:block border border-[#1f160d]/75 rounded-lg overflow-x-auto">
                    <table className="w-full text-left border-collapse min-w-[920px]">
                      <thead>
                        <tr className="bg-[#f5ecd4] border-b border-[#1f160d]/75 text-xs font-medium text-[#5c4932]">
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
                      <tbody className="divide-y divide-[#1f160d]/20">
                        {batchRows.map((row, idx) => {
                          const rowErr = batchAttemptedSubmit
                            ? batchSummary.rowErrors.get(row.rowId)
                            : undefined;
                          const tagNames = row.tagIds
                            .map((tid) => tagMap.get(tid)?.name)
                            .filter(Boolean);

                          const isDuplicate = batchSummary.duplicateRowIds.has(row.rowId);

                          return (
                            <React.Fragment key={row.rowId}>
                              <tr
                                className={
                                  rowErr
                                    ? 'bg-[#e2bfb1]'
                                    : isDuplicate
                                    ? 'bg-[#e7d192] hover:bg-[#dcc278]'
                                    : 'hover:bg-[#e8d9b5]'
                                }
                              >
                                <td className="py-2 pl-3 pr-2 text-center font-mono text-xs tabular-nums text-[#5c4932]">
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
                                    className="w-full px-2 py-1.5 text-xs font-mono tabular-nums text-[#1f160d] bg-[#f0e5c8] border border-[#1f160d]/75 rounded-md focus:border-[#1f160d] focus:outline-none"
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
                                    className={`w-full px-2.5 py-1.5 text-xs text-[#1f160d] bg-[#f0e5c8] border rounded-md focus:border-[#1f160d] focus:outline-none ${
                                      rowErr && !row.description.trim()
                                        ? 'border-[#1f160d]'
                                        : 'border-[#1f160d]/75'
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
                                    className={`w-full px-2.5 py-1.5 text-xs text-right font-mono font-semibold tabular-nums text-[#1f160d] bg-[#f0e5c8] border rounded-md focus:border-[#1f160d] focus:outline-none ${
                                      rowErr && parseAmount(row.amountInput) <= 0
                                        ? 'border-[#1f160d]'
                                        : 'border-[#1f160d]/75'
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
                                    className="w-full px-2 py-1.5 text-xs text-[#1f160d] bg-[#f0e5c8] border border-[#1f160d]/75 rounded-md focus:border-[#1f160d] focus:outline-none"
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
                                    className="w-full px-2 py-1.5 text-xs text-[#382b1d] bg-[#f0e5c8] border border-[#1f160d]/75 rounded-md focus:border-[#1f160d] focus:outline-none"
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
                                        ? 'border-yellow-400 bg-[#c8d8bd] text-[#1f160d]'
                                        : 'border-[#1f160d]/75 bg-[#f0e5c8] hover:border-[#1f160d] text-[#382b1d]'
                                    }`}
                                  >
                                    <span className="truncate">
                                      {tagNames.length > 0 ? (
                                        tagNames.join(' · ')
                                      ) : (
                                        <span className="text-[#5c4932]">태그 선택</span>
                                      )}
                                    </span>
                                    <TagIcon className="w-3 h-3 text-[#5c4932] shrink-0" />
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
                                    className="w-full px-2 py-1.5 text-xs text-[#382b1d] bg-[#f0e5c8] border border-[#1f160d]/75 rounded-md focus:border-[#1f160d] focus:outline-none"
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
                                      className="p-1.5 text-[#5c4932] hover:text-[#1f160d] rounded-md transition-colors"
                                    >
                                      <Copy className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteBatchRow(row.rowId)}
                                      title="행 삭제"
                                      aria-label={`${idx + 1}행 삭제`}
                                      className="p-1.5 text-[#5c4932] hover:text-[#7a240c] rounded-md transition-colors"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </td>
                              </tr>

                              {(isDuplicate || row.lowConfidence) && !rowErr && (
                                <tr className="bg-[#e7d192]">
                                  <td colSpan={9} className="py-1 pl-11 pr-4 text-xs text-[#4a2f04]">
                                    {isDuplicate
                                      ? `${idx + 1}번 행 안내: 같은 날짜·금액·사용처가 이미 장부에 있습니다. 중복이면 우측 휴지통으로 제외해 주세요.`
                                      : `${idx + 1}번 행 안내: 사진에서 일부 글자가 흐려 금액·상호를 한 번 더 확인해 주세요.`}
                                  </td>
                                </tr>
                              )}

                              {rowErr && (
                                <tr className="bg-[#e2bfb1]">
                                  <td colSpan={9} className="py-1.5 pl-11 pr-4 text-xs text-[#7a240c]">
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
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#382b1d] bg-[#dfd0a8] hover:bg-[#c2ae7d] rounded-md transition-colors whitespace-nowrap"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>행 추가</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleAddBatchRows(5)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-[#4b3b27] bg-[#f0e5c8] hover:bg-[#e8d9b5] border border-[#1f160d]/75 rounded-md transition-colors whitespace-nowrap"
                      >
                        <span>+ 5행 추가</span>
                      </button>
                    </div>
                    <p className="text-xs text-[#5c4932]">
                      비어 있는 행은 저장 시 자동으로 제외되며, 행 추가 시 공통 기본값의 날짜·통장·구분이 적용됩니다.
                    </p>
                  </div>
                </>
              )}
            </div>

            {/* Sticky Batch Summary & Submit Footer */}
            <div className="px-4 sm:px-6 py-3.5 sm:py-4 pb-[calc(0.875rem+env(safe-area-inset-bottom))] sm:pb-4 bg-[#f5ecd4] border-t border-[#1f160d]/75 flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-3 sm:gap-4 shrink-0">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
                <span className="text-[#4b3b27]">
                  유효 입력{' '}
                  <strong className="font-mono tabular-nums text-[#1f160d]">
                    {batchSummary.validCount}건
                  </strong>
                </span>
                {batchSummary.invalidCount > 0 && (
                  <>
                    <span aria-hidden="true" className="text-[#725e43]">
                      ·
                    </span>
                    <span className="text-[#962f12] font-medium">
                      미완성{' '}
                      <span className="font-mono tabular-nums">
                        {batchSummary.invalidCount}건
                      </span>
                    </span>
                  </>
                )}
                <span aria-hidden="true" className="text-[#725e43]">
                  ·
                </span>
                <span className="text-[#4b3b27]">
                  총 합계{' '}
                  <strong className="text-sm sm:text-base font-mono font-semibold tabular-nums text-[#1f160d] ml-1">
                    {formatKRW(batchSummary.totalAmount)}
                  </strong>
                </span>
              </div>

              <div className="flex items-center justify-end gap-2 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-sm font-medium text-[#4b3b27] hover:text-[#1f160d] rounded-lg transition-colors whitespace-nowrap"
                >
                  취소
                </button>
                <button
                  type="submit"
                  disabled={accounts.length === 0}
                  className="flex-1 sm:flex-initial px-5 py-2.5 sm:py-2 text-sm font-medium text-[#f7edd6] bg-[#2d5e34] hover:bg-[#234a28] disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap"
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

      {/* Tag Multi-Select: Bottom Sheet on mobile, anchored Popover on desktop */}
      {tagPopover && activePopoverRow && (
        <>
          <div
            className="sm:hidden fixed inset-0 z-55 bg-[#1f160d]/55"
            onClick={() => setTagPopover(null)}
            aria-hidden="true"
          />
          <div
            ref={popoverRef}
            className="sm:hidden fixed inset-x-0 bottom-0 z-60 bg-[#f0e5c8] border-t-2 border-[#1f160d] rounded-t-2xl shadow-[0_-4px_0_0_#1f160d] px-4 pt-2 pb-[calc(1rem+env(safe-area-inset-bottom))] space-y-3"
          >
            <div className="w-10 h-1 bg-[#967e4f] rounded-full mx-auto" aria-hidden="true" />
            <div className="flex items-center justify-between">
              <div className="min-w-0">
                <span className="text-sm font-semibold text-[#1f160d]">
                  태그 선택 ({activePopoverRow.tagIds.length}개)
                </span>
                {activePopoverRow.description && (
                  <p className="text-xs text-[#5c4932] truncate mt-0.5">
                    {activePopoverRow.description}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setTagPopover(null)}
                aria-label="닫기"
                className="min-w-[40px] min-h-[40px] -mr-2 flex items-center justify-center text-[#5c4932] hover:text-[#1f160d] rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex flex-wrap gap-2 max-h-[38vh] overflow-y-auto py-0.5">
              {tags.map((tag) => {
                const active = activePopoverRow.tagIds.includes(tag.id);
                return (
                  <button
                    key={tag.id}
                    type="button"
                    onClick={() => handleToggleRowTag(activePopoverRow.rowId, tag.id)}
                    className={`inline-flex items-center gap-1.5 min-h-[40px] px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[#2d5e34] text-[#f7edd6] border-[#1f160d]'
                        : 'bg-[#f0e5c8] text-[#382b1d] border-[#1f160d]/75 active:bg-[#c2ae7d]'
                    }`}
                  >
                    {active ? (
                      <Check className="w-3.5 h-3.5 text-[#f7edd6]" />
                    ) : (
                      <span
                        className="w-2.5 h-2.5 rounded-xs shrink-0"
                        style={{ backgroundColor: tag.color }}
                        aria-hidden="true"
                      />
                    )}
                    <span>{tag.name}</span>
                  </button>
                );
              })}
            </div>

            <div className="pt-2 border-t border-[#1f160d]/25 flex gap-2">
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
                className="flex-1 min-w-0 min-h-[42px] px-3 py-2 text-xs text-[#1f160d] bg-[#f5ecd4] border border-[#1f160d]/75 rounded-lg focus:bg-[#faf4e3] focus:border-[#1f160d] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => handleAddInlineTagForRow(activePopoverRow.rowId)}
                disabled={!popoverNewTagName.trim()}
                className="min-h-[42px] px-4 py-2 text-xs font-medium text-[#382b1d] bg-[#dfd0a8] hover:bg-[#c2ae7d] disabled:opacity-40 rounded-lg whitespace-nowrap"
              >
                추가
              </button>
            </div>

            <button
              type="button"
              onClick={() => setTagPopover(null)}
              className="w-full min-h-[46px] py-2.5 text-sm font-semibold text-[#f7edd6] bg-[#2d5e34] hover:bg-[#234a28] rounded-xl transition-colors"
            >
              선택 완료
            </button>
          </div>

          <div
            ref={desktopPopoverRef}
            style={{ top: tagPopover.top, left: tagPopover.left }}
            className="hidden sm:block fixed z-60 w-[280px] bg-[#f0e5c8] border-2 border-[#1f160d] rounded-xl shadow-[6px_6px_0_0_#1f160d] p-3 space-y-2.5"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#2c2116]">
                태그 선택 ({activePopoverRow.tagIds.length}개)
              </span>
              <button
                type="button"
                onClick={() => setTagPopover(null)}
                className="text-xs text-[#5c4932] hover:text-[#1f160d]"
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
                        ? 'bg-[#2d5e34] text-[#f7edd6] border-[#1f160d]'
                        : 'bg-[#f0e5c8] text-[#382b1d] border-[#1f160d]/75 hover:border-[#1f160d]'
                    }`}
                  >
                    {active ? (
                      <Check className="w-3 h-3 text-[#f7edd6]" />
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

            <div className="pt-2 border-t border-[#1f160d]/25 flex gap-1.5">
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
                className="flex-1 min-w-0 px-2.5 py-1 text-xs text-[#1f160d] bg-[#f5ecd4] border border-[#1f160d]/75 rounded-md focus:bg-[#faf4e3] focus:border-[#1f160d] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => handleAddInlineTagForRow(activePopoverRow.rowId)}
                disabled={!popoverNewTagName.trim()}
                className="px-2.5 py-1 text-xs font-medium text-[#382b1d] bg-[#dfd0a8] hover:bg-[#c2ae7d] disabled:opacity-40 rounded-md whitespace-nowrap"
              >
                추가
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
