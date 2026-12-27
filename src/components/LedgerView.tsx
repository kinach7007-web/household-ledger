import React, { useMemo, useState } from 'react';
import { Search, Download, Pencil, Trash2, Plus, X, SlidersHorizontal } from 'lucide-react';
import { BankAccount, ExpenseItem, ExpenseTag, LedgerFilter } from '../types/ledger';
import {
  exportExpensesToCSV,
  formatKRW,
  formatMonthLabel,
  formatShortDate,
  formatWeekday,
} from '../utils/format';

interface LedgerViewProps {
  selectedMonth: string;
  monthExpenses: ExpenseItem[];
  accounts: BankAccount[];
  tags: ExpenseTag[];
  filter: LedgerFilter;
  onChangeFilter: (next: LedgerFilter) => void;
  onOpenNewExpense: () => void;
  onEditExpense: (expense: ExpenseItem) => void;
  onDeleteExpense: (id: string) => void;
}

export function LedgerView({
  selectedMonth,
  monthExpenses,
  accounts,
  tags,
  filter,
  onChangeFilter,
  onOpenNewExpense,
  onEditExpense,
  onDeleteExpense,
}: LedgerViewProps) {
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  const accountMap = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);
  const tagMap = useMemo(() => new Map(tags.map((t) => [t.id, t])), [tags]);

  const filteredExpenses = useMemo(() => {
    const query = filter.search.trim().toLowerCase();

    const list = monthExpenses.filter((item) => {
      if (filter.accountId !== 'all' && item.accountId !== filter.accountId) {
        return false;
      }
      if (filter.tagId !== 'all' && !item.tagIds.includes(filter.tagId)) {
        return false;
      }
      if (filter.expenseType !== 'all' && item.expenseType !== filter.expenseType) {
        return false;
      }
      if (query) {
        const acc = accountMap.get(item.accountId);
        const tagNames = item.tagIds.map((id) => tagMap.get(id)?.name ?? '').join(' ');
        const haystack = `${item.description} ${item.memo ?? ''} ${acc?.name ?? ''} ${acc?.bankName ?? ''} ${tagNames}`.toLowerCase();
        if (!haystack.includes(query)) return false;
      }
      return true;
    });

    return list.sort((a, b) => {
      switch (filter.sortBy) {
        case 'date_asc':
          return a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt);
        case 'amount_desc':
          return b.amount - a.amount || b.date.localeCompare(a.date);
        case 'amount_asc':
          return a.amount - b.amount || b.date.localeCompare(a.date);
        case 'date_desc':
        default:
          return b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt);
      }
    });
  }, [monthExpenses, filter, accountMap, tagMap]);

  const filteredTotal = useMemo(
    () => filteredExpenses.reduce((sum, item) => sum + item.amount, 0),
    [filteredExpenses]
  );

  const activeDropdownFilterCount =
    (filter.accountId !== 'all' ? 1 : 0) +
    (filter.tagId !== 'all' ? 1 : 0) +
    (filter.expenseType !== 'all' ? 1 : 0) +
    (filter.sortBy !== 'date_desc' ? 1 : 0);

  const hasActiveFilter =
    filter.search.trim() !== '' ||
    filter.accountId !== 'all' ||
    filter.tagId !== 'all' ||
    filter.expenseType !== 'all';

  const isDateSorted = filter.sortBy === 'date_desc' || filter.sortBy === 'date_asc';

  const mobileDateGroups = useMemo(() => {
    if (!isDateSorted) return [];
    const groups: { date: string; total: number; items: ExpenseItem[] }[] = [];
    for (const item of filteredExpenses) {
      const last = groups[groups.length - 1];
      if (last && last.date === item.date) {
        last.items.push(item);
        last.total += item.amount;
      } else {
        groups.push({ date: item.date, total: item.amount, items: [item] });
      }
    }
    return groups;
  }, [filteredExpenses, isDateSorted]);

  const resetFilters = () => {
    onChangeFilter({
      ...filter,
      search: '',
      accountId: 'all',
      tagId: 'all',
      expenseType: 'all',
    });
  };

  const handleExportCSV = () => {
    const suffix = selectedMonth === 'all' ? 'all' : selectedMonth;
    exportExpensesToCSV(filteredExpenses, accounts, tags, `지출장부_${suffix}`);
  };

  return (
    <div className="space-y-4">
      {/* Filter Toolbar */}
      <section className="bg-[#f0e5c8] border-2 border-[#1f160d] rounded-xl shadow-[4px_4px_0_0_#1f160d] p-3 sm:p-4 space-y-2.5 sm:space-y-3">
        <div className="flex items-center gap-2 md:flex-wrap md:gap-3">
          {/* Search Input */}
          <div className="relative flex-1 min-w-0 md:min-w-[220px]">
            <Search className="w-4 h-4 text-[#5c4932] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={filter.search}
              onChange={(e) => onChangeFilter({ ...filter, search: e.target.value })}
              placeholder="태그, 통장, 메모 검색"
              className="w-full min-h-[42px] md:min-h-0 pl-9 pr-8 py-2 text-sm text-[#1f160d] bg-[#f5ecd4] border border-[#1f160d]/75 rounded-lg focus:bg-[#faf4e3] focus:border-[#1f160d] focus:outline-none"
            />
            {filter.search && (
              <button
                type="button"
                onClick={() => onChangeFilter({ ...filter, search: '' })}
                aria-label="검색어 지우기"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 min-w-[32px] min-h-[32px] flex items-center justify-center text-[#5c4932] hover:text-[#633f06]"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Mobile Filter Toggle Button */}
          <button
            type="button"
            onClick={() => setMobileFiltersOpen((prev) => !prev)}
            aria-expanded={mobileFiltersOpen}
            className={`md:hidden inline-flex items-center justify-center gap-1.5 min-h-[42px] px-3 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
              mobileFiltersOpen || activeDropdownFilterCount > 0
                ? 'bg-[#2d5e34] text-[#f7edd6] border-[#1f160d]'
                : 'bg-[#f0e5c8] text-[#382b1d] border-[#1f160d]/75'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>
              필터{activeDropdownFilterCount > 0 ? ` (${activeDropdownFilterCount})` : ''}
            </span>
          </button>

          {/* Desktop Always-Visible Selectors */}
          <div className="hidden md:flex md:items-center gap-3">
            <select
              aria-label="통장 필터"
              value={filter.accountId}
              onChange={(e) => onChangeFilter({ ...filter, accountId: e.target.value })}
              className="px-3 py-2 text-sm text-[#382b1d] bg-[#f0e5c8] border border-[#1f160d]/75 rounded-lg focus:border-[#1f160d] focus:outline-none"
            >
              <option value="all">모든 통장</option>
              {accounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.name}
                </option>
              ))}
            </select>

            <select
              aria-label="태그 필터"
              value={filter.tagId}
              onChange={(e) => onChangeFilter({ ...filter, tagId: e.target.value })}
              className="px-3 py-2 text-sm text-[#382b1d] bg-[#f0e5c8] border border-[#1f160d]/75 rounded-lg focus:border-[#1f160d] focus:outline-none"
            >
              <option value="all">모든 태그</option>
              {tags.map((tag) => (
                <option key={tag.id} value={tag.id}>
                  {tag.name}
                </option>
              ))}
            </select>

            <select
              aria-label="정렬 기준"
              value={filter.sortBy}
              onChange={(e) =>
                onChangeFilter({
                  ...filter,
                  sortBy: e.target.value as LedgerFilter['sortBy'],
                })
              }
              className="px-3 py-2 text-sm text-[#382b1d] bg-[#f0e5c8] border border-[#1f160d]/75 rounded-lg focus:border-[#1f160d] focus:outline-none"
            >
              <option value="date_desc">최신순</option>
              <option value="date_asc">오래된순</option>
              <option value="amount_desc">금액 높은순</option>
              <option value="amount_asc">금액 낮은순</option>
            </select>
          </div>
        </div>

        {/* Mobile Expandable Filter Panel */}
        {mobileFiltersOpen && (
          <div className="md:hidden pt-2.5 border-t border-[#1f160d]/25 space-y-2.5">
            <div className="grid grid-cols-2 gap-2">
              <select
                aria-label="통장 필터"
                value={filter.accountId}
                onChange={(e) => onChangeFilter({ ...filter, accountId: e.target.value })}
                className="w-full min-h-[42px] px-3 py-2 text-sm text-[#382b1d] bg-[#f0e5c8] border border-[#1f160d]/75 rounded-lg focus:border-[#1f160d] focus:outline-none"
              >
                <option value="all">모든 통장</option>
                {accounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name}
                  </option>
                ))}
              </select>

              <select
                aria-label="태그 필터"
                value={filter.tagId}
                onChange={(e) => onChangeFilter({ ...filter, tagId: e.target.value })}
                className="w-full min-h-[42px] px-3 py-2 text-sm text-[#382b1d] bg-[#f0e5c8] border border-[#1f160d]/75 rounded-lg focus:border-[#1f160d] focus:outline-none"
              >
                <option value="all">모든 태그</option>
                {tags.map((tag) => (
                  <option key={tag.id} value={tag.id}>
                    {tag.name}
                  </option>
                ))}
              </select>

              <select
                aria-label="정렬 기준"
                value={filter.sortBy}
                onChange={(e) =>
                  onChangeFilter({
                    ...filter,
                    sortBy: e.target.value as LedgerFilter['sortBy'],
                  })
                }
                className="col-span-2 w-full min-h-[42px] px-3 py-2 text-sm text-[#382b1d] bg-[#f0e5c8] border border-[#1f160d]/75 rounded-lg focus:border-[#1f160d] focus:outline-none"
              >
                <option value="date_desc">최신순 (날짜별 묶음)</option>
                <option value="date_asc">오래된순 (날짜별 묶음)</option>
                <option value="amount_desc">금액 높은순</option>
                <option value="amount_asc">금액 낮은순</option>
              </select>
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex items-center p-1 bg-[#dfd0a8] rounded-lg">
                {(
                  [
                    { id: 'all', label: '전체' },
                    { id: 'fixed', label: '고정' },
                    { id: 'variable', label: '변동' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onChangeFilter({ ...filter, expenseType: opt.id })}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      filter.expenseType === opt.id
                        ? 'bg-[#d99f26] text-[#1f160d] font-semibold border border-[#1f160d] shadow-[1px_1px_0_0_#1f160d]'
                        : 'text-[#4b3b27] hover:text-[#1f160d]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={handleExportCSV}
                disabled={filteredExpenses.length === 0}
                className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-medium text-[#382b1d] bg-[#f0e5c8] hover:bg-[#e8d9b5] border border-[#1f160d]/75 disabled:opacity-40 rounded-lg whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5 text-[#5c4932]" />
                <span>CSV</span>
              </button>
            </div>
          </div>
        )}

        {/* Mobile Compact Summary Strip */}
        <div className="md:hidden flex items-center justify-between gap-2 pt-1 text-xs text-[#4b3b27]">
          <div className="flex items-center gap-1.5 whitespace-nowrap">
            <span className="font-mono tabular-nums font-medium">{filteredExpenses.length}건</span>
            <span aria-hidden="true" className="text-[#725e43]">
              ·
            </span>
            <span>합계</span>
            <span className="text-sm font-mono font-semibold tabular-nums text-[#1f160d]">
              {formatKRW(filteredTotal)}
            </span>
          </div>
          {hasActiveFilter && (
            <button
              type="button"
              onClick={resetFilters}
              className="text-xs font-medium text-[#7a5009] hover:text-[#633f06] whitespace-nowrap"
            >
              초기화
            </button>
          )}
        </div>

        {/* Desktop Second row: Expense Type Segmented Control + Summary + CSV Export */}
        <div className="hidden md:flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#1f160d]/25">
          <div className="flex flex-wrap items-center gap-3">
            <div className="inline-flex items-center p-1 bg-[#dfd0a8] rounded-lg">
              {(
                [
                  { id: 'all', label: '전체' },
                  { id: 'fixed', label: '고정 지출' },
                  { id: 'variable', label: '변동 지출' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChangeFilter({ ...filter, expenseType: opt.id })}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    filter.expenseType === opt.id
                      ? 'bg-[#d99f26] text-[#1f160d] font-semibold border border-[#1f160d] shadow-[1px_1px_0_0_#1f160d]'
                      : 'text-[#4b3b27] hover:text-[#1f160d]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {hasActiveFilter && (
              <button
                type="button"
                onClick={resetFilters}
                className="text-xs font-medium text-[#7a5009] hover:text-[#633f06] whitespace-nowrap"
              >
                필터 초기화
              </button>
            )}
          </div>

          <div className="flex items-center justify-end gap-4">
            <div className="text-xs text-[#4b3b27] flex items-center gap-2 whitespace-nowrap">
              <span className="font-mono tabular-nums">{filteredExpenses.length}건</span>
              <span aria-hidden="true" className="text-[#725e43]">
                ·
              </span>
              <span>합계</span>
              <span className="text-sm font-mono font-semibold tabular-nums text-[#1f160d]">
                {formatKRW(filteredTotal)}
              </span>
            </div>

            <button
              type="button"
              onClick={handleExportCSV}
              disabled={filteredExpenses.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#382b1d] bg-[#f0e5c8] hover:bg-[#e8d9b5] border border-[#1f160d]/75 disabled:opacity-40 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5 text-[#5c4932]" />
              <span>CSV 내보내기</span>
            </button>
          </div>
        </div>
      </section>

      {/* High-Density Ledger Table */}
      <section className="bg-[#f0e5c8] border-2 border-[#1f160d] rounded-xl shadow-[4px_4px_0_0_#1f160d] overflow-hidden">
        {filteredExpenses.length === 0 ? (
          <div className="p-12 text-center">
            <h3 className="text-sm font-semibold text-[#1f160d]">
              {hasActiveFilter
                ? '조건에 맞는 지출 내역이 없습니다'
                : `${formatMonthLabel(selectedMonth)}에 기록된 지출이 없습니다`}
            </h3>
            <p className="mt-1.5 text-xs text-[#5c4932]">
              {hasActiveFilter
                ? '검색어나 통장·태그 필터를 변경해 보세요.'
                : '지출을 기록하면 이곳에 날짜순으로 정리됩니다.'}
            </p>
            <div className="mt-5 flex items-center justify-center gap-2">
              {hasActiveFilter ? (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="px-4 py-2 text-xs font-medium text-[#382b1d] bg-[#dfd0a8] hover:bg-[#c2ae7d] rounded-lg whitespace-nowrap"
                >
                  필터 초기화
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onOpenNewExpense}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-[#f7edd6] bg-[#2d5e34] hover:bg-[#234a28] rounded-lg whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>지출 기록하기</span>
                </button>
              )}
            </div>
          </div>
        ) : (
          <>
            {/* Mobile Date-Grouped Card List (Bank-App Style) */}
            <div className="md:hidden">
              {isDateSorted
                ? mobileDateGroups.map((group, groupIdx) => (
                    <div key={group.date}>
                      <div
                        className={`px-4 py-2 bg-[#dfd0a8] flex items-center justify-between gap-2 text-xs ${
                          groupIdx > 0 ? 'border-t border-[#1f160d]/75' : ''
                        } border-b border-[#1f160d]/25`}
                      >
                        <span className="font-mono font-semibold tabular-nums text-[#4b3b27]">
                          {selectedMonth === 'all' ? group.date : formatShortDate(group.date)} (
                          {formatWeekday(group.date)})
                        </span>
                        <span className="font-mono font-semibold tabular-nums text-[#1f160d]">
                          {formatKRW(group.total)}
                        </span>
                      </div>

                      <div className="divide-y divide-[#1f160d]/20">
                        {group.items.map((item) => {
                          const acc = accountMap.get(item.accountId);
                          const itemTags = item.tagIds
                            .map((tid) => tagMap.get(tid))
                            .filter((t): t is ExpenseTag => Boolean(t));
                          const displayLabel =
                            itemTags.length > 0
                              ? itemTags.map((t) => t.name).join(' · ')
                              : item.description;
                          const isConfirming = confirmDeleteId === item.id;

                          return (
                            <div key={item.id} className="px-4 py-3 space-y-1">
                              <div className="flex items-start justify-between gap-3">
                                <button
                                  type="button"
                                  onClick={() => onEditExpense(item)}
                                  className="flex-1 min-w-0 text-left space-y-1"
                                >
                                  <div className="flex items-center gap-1.5 text-sm font-semibold text-[#1f160d] min-w-0">
                                    {itemTags[0] && (
                                      <span
                                        className="w-2.5 h-2.5 rounded-xs shrink-0"
                                        style={{ backgroundColor: itemTags[0].color }}
                                        aria-hidden="true"
                                      />
                                    )}
                                    <span className="truncate">{displayLabel}</span>
                                  </div>
                                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-[#5c4932]">
                                    <span className="font-medium text-[#4b3b27]">
                                      {acc ? acc.name : '미지정'}
                                    </span>
                                    <span aria-hidden="true" className="text-[#725e43]">
                                      ·
                                    </span>
                                    <span>{item.expenseType === 'fixed' ? '고정' : '변동'}</span>
                                  </div>
                                  {item.memo && (
                                    <p className="text-xs text-[#5c4932] truncate">{item.memo}</p>
                                  )}
                                </button>

                                <div className="flex flex-col items-end gap-1 shrink-0">
                                  <span className="text-sm font-mono font-semibold tabular-nums text-[#1f160d] whitespace-nowrap">
                                    {formatKRW(item.amount)}
                                  </span>
                                  {isConfirming ? (
                                    <div className="inline-flex items-center gap-1.5 pt-0.5">
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteId(null)}
                                        className="px-2 py-1 text-xs font-medium text-[#5c4932]"
                                      >
                                        취소
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          onDeleteExpense(item.id);
                                          setConfirmDeleteId(null);
                                        }}
                                        className="px-2.5 py-1 text-xs font-medium text-[#f7edd6] bg-[#b83c18] rounded-md"
                                      >
                                        삭제
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteId(item.id)}
                                      aria-label={`${displayLabel} 삭제`}
                                      className="min-w-[36px] min-h-[36px] -mr-2 inline-flex items-center justify-center text-[#725e43] hover:text-[#7a240c] transition-colors"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))
                : (
                    <div className="divide-y divide-[#1f160d]/20">
                      {filteredExpenses.map((item) => {
                        const acc = accountMap.get(item.accountId);
                        const itemTags = item.tagIds
                          .map((tid) => tagMap.get(tid))
                          .filter((t): t is ExpenseTag => Boolean(t));
                        const displayLabel =
                          itemTags.length > 0
                            ? itemTags.map((t) => t.name).join(' · ')
                            : item.description;
                        const isConfirming = confirmDeleteId === item.id;

                        return (
                          <div key={item.id} className="px-4 py-3 space-y-1">
                            <div className="flex items-start justify-between gap-3">
                              <button
                                type="button"
                                onClick={() => onEditExpense(item)}
                                className="flex-1 min-w-0 text-left space-y-1"
                              >
                                <div className="flex items-center gap-1.5 text-sm font-semibold text-[#1f160d] min-w-0">
                                  {itemTags[0] && (
                                    <span
                                      className="w-2.5 h-2.5 rounded-xs shrink-0"
                                      style={{ backgroundColor: itemTags[0].color }}
                                      aria-hidden="true"
                                    />
                                  )}
                                  <span className="truncate">{displayLabel}</span>
                                </div>
                                <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-[#5c4932]">
                                  <span className="font-mono tabular-nums">
                                    {selectedMonth === 'all'
                                      ? item.date
                                      : formatShortDate(item.date)}
                                  </span>
                                  <span aria-hidden="true" className="text-[#725e43]">
                                    ·
                                  </span>
                                  <span className="font-medium text-[#4b3b27]">
                                    {acc ? acc.name : '미지정'}
                                  </span>
                                  <span aria-hidden="true" className="text-[#725e43]">
                                    ·
                                  </span>
                                  <span>{item.expenseType === 'fixed' ? '고정' : '변동'}</span>
                                </div>
                                {item.memo && (
                                  <p className="text-xs text-[#5c4932] truncate">{item.memo}</p>
                                )}
                              </button>

                              <div className="flex flex-col items-end gap-1 shrink-0">
                                <span className="text-sm font-mono font-semibold tabular-nums text-[#1f160d] whitespace-nowrap">
                                  {formatKRW(item.amount)}
                                </span>
                                {isConfirming ? (
                                  <div className="inline-flex items-center gap-1.5 pt-0.5">
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteId(null)}
                                      className="px-2 py-1 text-xs font-medium text-[#5c4932]"
                                    >
                                      취소
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        onDeleteExpense(item.id);
                                        setConfirmDeleteId(null);
                                      }}
                                      className="px-2.5 py-1 text-xs font-medium text-[#f7edd6] bg-[#b83c18] rounded-md"
                                    >
                                      삭제
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(item.id)}
                                    aria-label={`${displayLabel} 삭제`}
                                    className="min-w-[36px] min-h-[36px] -mr-2 inline-flex items-center justify-center text-[#725e43] hover:text-[#7a240c] transition-colors"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#1f160d]/75 bg-[#dfd0a8] text-xs font-medium text-[#5c4932]">
                  <th className="py-3 pl-6 pr-3 whitespace-nowrap">날짜</th>
                  <th className="py-3 px-3">태그</th>
                  <th className="py-3 px-3 whitespace-nowrap">출금 통장</th>
                  <th className="py-3 px-3 whitespace-nowrap">구분</th>
                  <th className="py-3 px-3 text-right whitespace-nowrap">금액</th>
                  <th className="py-3 pl-3 pr-6 text-right whitespace-nowrap">관리</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1f160d]/20 text-sm">
                {filteredExpenses.map((item) => {
                  const acc = accountMap.get(item.accountId);
                  const itemTags = item.tagIds
                    .map((tid) => tagMap.get(tid))
                    .filter((t): t is ExpenseTag => Boolean(t));
                  const displayLabel =
                    itemTags.length > 0
                      ? itemTags.map((t) => t.name).join(' · ')
                      : item.description;
                  const isConfirming = confirmDeleteId === item.id;

                  return (
                    <tr
                      key={item.id}
                      className="hover:bg-[#e8d9b5] transition-colors"
                    >
                      <td className="py-3 pl-6 pr-3 font-mono text-xs tabular-nums text-[#5c4932] whitespace-nowrap">
                        {selectedMonth === 'all' ? item.date : formatShortDate(item.date)} (
                        {formatWeekday(item.date)})
                      </td>
                      <td className="py-3 px-3 min-w-[200px]">
                        {itemTags.length > 0 ? (
                          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 font-medium text-[#1f160d]">
                            {itemTags.map((t, idx) => (
                              <React.Fragment key={t.id}>
                                {idx > 0 && (
                                  <span aria-hidden="true" className="text-[#725e43]">
                                    ·
                                  </span>
                                )}
                                <button
                                  type="button"
                                  onClick={() => onChangeFilter({ ...filter, tagId: t.id })}
                                  className="inline-flex items-center gap-1.5 hover:text-[#633f06] hover:underline transition-colors"
                                >
                                  <span
                                    className="w-2.5 h-2.5 rounded-xs shrink-0"
                                    style={{ backgroundColor: t.color }}
                                    aria-hidden="true"
                                  />
                                  <span>{t.name}</span>
                                </button>
                              </React.Fragment>
                            ))}
                          </div>
                        ) : (
                          <div className="font-medium text-[#1f160d]">{item.description}</div>
                        )}
                        {item.memo && (
                          <div className="text-xs text-[#5c4932] mt-0.5 truncate max-w-sm">
                            {item.memo}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        {acc ? (
                          <button
                            type="button"
                            onClick={() => onChangeFilter({ ...filter, accountId: acc.id })}
                            className="text-xs text-[#382b1d] hover:text-[#633f06] transition-colors text-left"
                          >
                            <span className="font-medium">{acc.name}</span>
                            <span className="text-[#5c4932]"> · {acc.bankName}</span>
                          </button>
                        ) : (
                          <span className="text-xs text-[#5c4932]">미지정</span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-xs text-[#5c4932] whitespace-nowrap">
                        {item.expenseType === 'fixed' ? '고정' : '변동'}
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-semibold tabular-nums text-[#1f160d] whitespace-nowrap">
                        {formatKRW(item.amount)}
                      </td>
                      <td className="py-3 pl-3 pr-6 text-right whitespace-nowrap">
                        {isConfirming ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                onDeleteExpense(item.id);
                                setConfirmDeleteId(null);
                              }}
                              className="px-2 py-1 text-xs font-medium text-[#f7edd6] bg-[#b83c18] hover:bg-[#993012] rounded-md"
                            >
                              삭제 확인
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-1 text-xs font-medium text-[#4b3b27] hover:text-[#1f160d]"
                            >
                              취소
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => onEditExpense(item)}
                              aria-label={`${displayLabel} 수정`}
                              className="p-1.5 text-[#5c4932] hover:text-[#1f160d] rounded-md transition-colors"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(item.id)}
                              aria-label={`${displayLabel} 삭제`}
                              className="p-1.5 text-[#5c4932] hover:text-[#7a240c] rounded-md transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
