import React, { useEffect, useMemo, useState } from 'react';
import { Plus, Pencil, Trash2, ArrowRight } from 'lucide-react';
import { BankAccount, ExpenseItem, ExpenseTag } from '../types/ledger';
import { formatCompactKRW, formatKRW, formatMonthLabel } from '../utils/format';

interface TagsViewProps {
  selectedMonth: string;
  accounts: BankAccount[];
  tags: ExpenseTag[];
  monthExpenses: ExpenseItem[];
  onOpenNewTag: () => void;
  onEditTag: (tag: ExpenseTag) => void;
  onDeleteTag: (id: string) => void;
  onViewTagLedger: (tagId: string, accountId?: string) => void;
}

type TagViewMode = 'detail' | 'matrix';

export function TagsView({
  selectedMonth,
  accounts,
  tags,
  monthExpenses,
  onOpenNewTag,
  onEditTag,
  onDeleteTag,
  onViewTagLedger,
}: TagsViewProps) {
  const [viewMode, setViewMode] = useState<TagViewMode>('detail');
  const [selectedAccountId, setSelectedAccountId] = useState<string>('all');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Reset account selection if the selected account was removed
  useEffect(() => {
    if (
      selectedAccountId !== 'all' &&
      !accounts.some((acc) => acc.id === selectedAccountId)
    ) {
      setSelectedAccountId('all');
    }
  }, [accounts, selectedAccountId]);

  // Actual deduplicated outflow per account for the selected period
  const accountActualTotals = useMemo(() => {
    const map = new Map<string, number>();
    let grandTotal = 0;
    for (const item of monthExpenses) {
      grandTotal += item.amount;
      map.set(item.accountId, (map.get(item.accountId) ?? 0) + item.amount);
    }
    return { byAccount: map, grandTotal };
  }, [monthExpenses]);

  const selectedAccount = useMemo(
    () =>
      selectedAccountId === 'all'
        ? null
        : accounts.find((acc) => acc.id === selectedAccountId) ?? null,
    [accounts, selectedAccountId]
  );

  // Expenses scoped to selected account (for detail mode)
  const scopedExpenses = useMemo(() => {
    if (selectedAccountId === 'all') return monthExpenses;
    return monthExpenses.filter((item) => item.accountId === selectedAccountId);
  }, [monthExpenses, selectedAccountId]);

  const scopedTotal = useMemo(
    () => scopedExpenses.reduce((sum, item) => sum + item.amount, 0),
    [scopedExpenses]
  );

  // Detail mode tag analytics
  const tagAnalytics = useMemo(() => {
    const statMap = new Map<string, { amount: number; count: number }>();

    for (const item of scopedExpenses) {
      for (const tid of item.tagIds) {
        const curr = statMap.get(tid) ?? { amount: 0, count: 0 };
        curr.amount += item.amount;
        curr.count += 1;
        statMap.set(tid, curr);
      }
    }

    const totalTagAssignments = Array.from(statMap.values()).reduce(
      (sum, s) => sum + s.amount,
      0
    );

    return tags
      .map((tag) => {
        const stat = statMap.get(tag.id) ?? { amount: 0, count: 0 };
        const shareOfTotal = scopedTotal > 0 ? (stat.amount / scopedTotal) * 100 : 0;
        const proportionBarPct =
          totalTagAssignments > 0 ? (stat.amount / totalTagAssignments) * 100 : 0;
        const targetPct =
          selectedAccountId === 'all' &&
          tag.monthlyTarget &&
          tag.monthlyTarget > 0 &&
          selectedMonth !== 'all'
            ? Math.round((stat.amount / tag.monthlyTarget) * 100)
            : null;
        return {
          tag,
          amount: stat.amount,
          count: stat.count,
          shareOfTotal,
          proportionBarPct,
          targetPct,
        };
      })
      .sort((a, b) => b.amount - a.amount || a.tag.name.localeCompare(b.tag.name, 'ko'));
  }, [tags, scopedExpenses, scopedTotal, selectedAccountId, selectedMonth]);

  const activeTagsForBar = useMemo(
    () => tagAnalytics.filter((row) => row.amount > 0),
    [tagAnalytics]
  );

  const untaggedSummary = useMemo(() => {
    const list = scopedExpenses.filter((e) => e.tagIds.length === 0);
    return {
      count: list.length,
      amount: list.reduce((sum, e) => sum + e.amount, 0),
    };
  }, [scopedExpenses]);

  // Matrix mode: Account x Tag cross-tabulation
  const matrixData = useMemo(() => {
    const cellMap = new Map<string, { amount: number; count: number }>();
    const tagTotalMap = new Map<string, { amount: number; count: number }>();
    const untaggedByAccount = new Map<string, { amount: number; count: number }>();
    let untaggedTotalAmount = 0;
    let untaggedTotalCount = 0;

    for (const item of monthExpenses) {
      if (item.tagIds.length === 0) {
        untaggedTotalAmount += item.amount;
        untaggedTotalCount += 1;
        const prevAcc = untaggedByAccount.get(item.accountId) ?? { amount: 0, count: 0 };
        prevAcc.amount += item.amount;
        prevAcc.count += 1;
        untaggedByAccount.set(item.accountId, prevAcc);
        continue;
      }

      for (const tid of item.tagIds) {
        const key = `${tid}__${item.accountId}`;
        const prevCell = cellMap.get(key) ?? { amount: 0, count: 0 };
        prevCell.amount += item.amount;
        prevCell.count += 1;
        cellMap.set(key, prevCell);

        const prevTag = tagTotalMap.get(tid) ?? { amount: 0, count: 0 };
        prevTag.amount += item.amount;
        prevTag.count += 1;
        tagTotalMap.set(tid, prevTag);
      }
    }

    const rows = tags
      .map((tag) => {
        const total = tagTotalMap.get(tag.id) ?? { amount: 0, count: 0 };
        const perAccount = accounts.map((acc) => {
          const cell = cellMap.get(`${tag.id}__${acc.id}`) ?? { amount: 0, count: 0 };
          return {
            accountId: acc.id,
            amount: cell.amount,
            count: cell.count,
          };
        });
        return {
          tag,
          totalAmount: total.amount,
          totalCount: total.count,
          perAccount,
        };
      })
      .sort((a, b) => b.totalAmount - a.totalAmount || a.tag.name.localeCompare(b.tag.name, 'ko'));

    return {
      rows,
      untaggedByAccount,
      untaggedTotalAmount,
      untaggedTotalCount,
    };
  }, [monthExpenses, tags, accounts]);

  const activeAccountParam = selectedAccountId === 'all' ? undefined : selectedAccountId;

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Top Card: View Switcher + Account Filter Bar + Proportion Bar */}
      <section className="bg-[#f0e5c8] border-2 border-[#1f160d] rounded-xl shadow-[4px_4px_0_0_#1f160d] p-4 sm:p-6 space-y-4 sm:space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <div
              role="tablist"
              aria-label="태그 분석 보기 방식"
              className="inline-flex items-center p-1 bg-[#dfd0a8] rounded-lg"
            >
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'detail'}
                onClick={() => setViewMode('detail')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  viewMode === 'detail'
                    ? 'bg-[#d99f26] text-[#1f160d] font-semibold border border-[#1f160d] shadow-[1px_1px_0_0_#1f160d]'
                    : 'text-[#4b3b27] hover:text-[#1f160d]'
                }`}
              >
                통장별 상세
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={viewMode === 'matrix'}
                onClick={() => setViewMode('matrix')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  viewMode === 'matrix'
                    ? 'bg-[#d99f26] text-[#1f160d] font-semibold border border-[#1f160d] shadow-[1px_1px_0_0_#1f160d]'
                    : 'text-[#4b3b27] hover:text-[#1f160d]'
                }`}
              >
                통장 × 태그 비교표
              </button>
            </div>

            <div>
              <h2 className="text-sm font-semibold text-[#1f160d]">
                {viewMode === 'matrix'
                  ? `${formatMonthLabel(selectedMonth)} 통장별 태그 교차 비교`
                  : `${formatMonthLabel(selectedMonth)} ${
                      selectedAccount ? selectedAccount.name : '전체 통장'
                    } 태그 분포`}
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenNewTag}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-[#f7edd6] bg-[#2d5e34] hover:bg-[#234a28] rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>새 태그 만들기</span>
          </button>
        </div>

        {/* Detail Mode: Account Selector Strip + Stacked Proportion Bar */}
        {viewMode === 'detail' && (
          <>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => setSelectedAccountId('all')}
                className={`inline-flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                  selectedAccountId === 'all'
                    ? 'bg-[#2d5e34] text-[#f7edd6] border-[#1f160d]'
                    : 'bg-[#f0e5c8] text-[#382b1d] border-[#1f160d]/75 hover:border-[#1f160d]'
                }`}
              >
                <span>전체 통장</span>
                <span
                  className={`font-mono tabular-nums ${
                    selectedAccountId === 'all' ? 'text-[#725e43]' : 'text-[#5c4932]'
                  }`}
                >
                  {formatCompactKRW(accountActualTotals.grandTotal)}
                </span>
              </button>

              {accounts.map((acc) => {
                const isSelected = selectedAccountId === acc.id;
                const accTotal = accountActualTotals.byAccount.get(acc.id) ?? 0;
                return (
                  <button
                    key={acc.id}
                    type="button"
                    onClick={() => setSelectedAccountId(acc.id)}
                    className={`inline-flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                      isSelected
                        ? 'bg-[#2d5e34] text-[#f7edd6] border-[#1f160d]'
                        : 'bg-[#f0e5c8] text-[#382b1d] border-[#1f160d]/75 hover:border-[#1f160d]'
                    }`}
                  >
                    <span
                      className="w-2 h-2 rounded-xs shrink-0"
                      style={{ backgroundColor: acc.color }}
                      aria-hidden="true"
                    />
                    <span>{acc.name}</span>
                    <span
                      className={`font-mono tabular-nums ${
                        isSelected ? 'text-[#725e43]' : 'text-[#5c4932]'
                      }`}
                    >
                      {accTotal > 0 ? formatCompactKRW(accTotal) : '0원'}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Scoped Summary Line */}
            <div className="pt-2 border-t border-[#1f160d]/25 flex flex-wrap items-baseline justify-between gap-2 text-xs text-[#5c4932]">
              <span>
                {selectedAccount
                  ? `${selectedAccount.name} (${selectedAccount.bankName})의 출금 내역만 집계합니다. 비중은 이 통장 총 출금 대비 비율입니다.`
                  : '지출 1건에 여러 태그가 연결된 경우 각 태그별 합계에 모두 반영됩니다.'}
              </span>
              <span className="text-[#382b1d] whitespace-nowrap">
                선택 기준 총 출금{' '}
                <strong className="font-mono font-semibold tabular-nums text-[#1f160d]">
                  {formatKRW(scopedTotal)}
                </strong>{' '}
                <span className="font-mono tabular-nums text-[#5c4932]">
                  ({scopedExpenses.length}건)
                </span>
              </span>
            </div>

            {/* Stacked Proportion Bar */}
            {activeTagsForBar.length > 0 ? (
              <div>
                <div className="h-3 w-full bg-[#dfd0a8] rounded-full overflow-hidden flex gap-0.5">
                  {activeTagsForBar.map((row) => (
                    <button
                      key={row.tag.id}
                      type="button"
                      onClick={() => onViewTagLedger(row.tag.id, activeAccountParam)}
                      title={`${row.tag.name}: ${formatKRW(row.amount)}`}
                      className="h-full transition-opacity hover:opacity-80 focus:outline-none"
                      style={{
                        width: `${Math.max(row.proportionBarPct, 1.5)}%`,
                        backgroundColor: row.tag.color,
                      }}
                    />
                  ))}
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[#4b3b27]">
                  {activeTagsForBar.slice(0, 6).map((row) => (
                    <button
                      key={row.tag.id}
                      type="button"
                      onClick={() => onViewTagLedger(row.tag.id, activeAccountParam)}
                      className="inline-flex items-center gap-1.5 hover:text-[#1f160d]"
                    >
                      <span
                        className="w-2 h-2 rounded-xs shrink-0"
                        style={{ backgroundColor: row.tag.color }}
                        aria-hidden="true"
                      />
                      <span>{row.tag.name}</span>
                      <span className="font-mono tabular-nums text-[#5c4932]">
                        {Math.round(row.shareOfTotal)}%
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="py-3 text-xs text-[#5c4932]">
                {selectedAccount
                  ? `'${selectedAccount.name}' 통장에 태그가 지정된 지출이 아직 없습니다.`
                  : '선택된 기간에 태그가 지정된 지출이 아직 없습니다.'}
              </div>
            )}
          </>
        )}

        {/* Matrix Mode Helper Copy */}
        {viewMode === 'matrix' && (
          <p className="text-xs text-[#5c4932]">
            각 금액 칸을 클릭하면 해당 통장과 태그가 동시에 필터링된 지출 내역으로 바로 이동합니다.
          </p>
        )}
      </section>

      {/* DETAIL MODE TABLE */}
      {viewMode === 'detail' ? (
        <section className="bg-[#f0e5c8] border-2 border-[#1f160d] rounded-xl shadow-[4px_4px_0_0_#1f160d] overflow-hidden">
          {tags.length === 0 ? (
            <div className="p-12 text-center">
              <h3 className="text-sm font-semibold text-[#1f160d]">등록된 태그가 없습니다</h3>
              <p className="mt-1.5 text-xs text-[#5c4932]">
                사업운영, 임대료, 원자재, 식대 등 지출을 분류할 태그를 만들어 보세요.
              </p>
              <button
                type="button"
                onClick={onOpenNewTag}
                className="mt-5 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-[#f7edd6] bg-[#2d5e34] hover:bg-[#234a28] rounded-lg"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>첫 태그 만들기</span>
              </button>
            </div>
          ) : (
            <>
              {/* Mobile Card List */}
              <div className="md:hidden divide-y divide-[#1f160d]/20">
                {tagAnalytics.map(({ tag, amount, count, shareOfTotal, targetPct }) => {
                  const isOver = targetPct !== null && targetPct > 100;
                  const isNear = targetPct !== null && targetPct >= 85 && targetPct <= 100;
                  const isConfirming = confirmDeleteId === tag.id;

                  return (
                    <div key={tag.id} className="px-4 py-3.5 space-y-2">
                      <div className="flex items-baseline justify-between gap-3">
                        <button
                          type="button"
                          onClick={() => onViewTagLedger(tag.id, activeAccountParam)}
                          className="inline-flex items-center gap-2 min-w-0 text-left group"
                        >
                          <span
                            className="w-2.5 h-2.5 rounded-xs shrink-0"
                            style={{ backgroundColor: tag.color }}
                            aria-hidden="true"
                          />
                          <span className="text-sm font-semibold text-[#1f160d] group-hover:text-[#7a5009] truncate">
                            {tag.name}
                          </span>
                          <span className="text-xs font-mono tabular-nums text-[#5c4932] shrink-0">
                            {count}건
                          </span>
                        </button>
                        <div className="flex items-baseline gap-2 shrink-0">
                          <span className="text-sm font-mono font-semibold tabular-nums text-[#1f160d]">
                            {formatKRW(amount)}
                          </span>
                          <span className="text-xs font-mono tabular-nums text-[#5c4932]">
                            {shareOfTotal.toFixed(1)}%
                          </span>
                        </div>
                      </div>

                      {selectedAccount ? (
                        <div className="w-full h-1.5 bg-[#dfd0a8] rounded-full overflow-hidden">
                          {amount > 0 && (
                            <div
                              className="h-full rounded-full"
                              style={{
                                width: `${Math.min(Math.max(shareOfTotal, 2), 100)}%`,
                                backgroundColor: tag.color,
                              }}
                            />
                          )}
                        </div>
                      ) : tag.monthlyTarget && selectedMonth !== 'all' && targetPct !== null ? (
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-mono tabular-nums text-[#5c4932]">
                              목표 {formatKRW(tag.monthlyTarget)}
                            </span>
                            <span
                              className={`font-mono tabular-nums font-medium ${
                                isOver
                                  ? 'text-[#962f12]'
                                  : isNear
                                  ? 'text-[#7a5009]'
                                  : 'text-[#382b1d]'
                              }`}
                            >
                              {isOver ? '초과 ' : isNear ? '주의 ' : ''}
                              {targetPct}%
                            </span>
                          </div>
                          <div className="w-full h-1.5 bg-[#dfd0a8] rounded-full overflow-hidden">
                            <div
                              className="h-full rounded-full"
                              style={{
                                width: `${Math.min(targetPct, 100)}%`,
                                backgroundColor: isOver
                                  ? '#b83c18'
                                  : isNear
                                  ? '#d99f26'
                                  : tag.color,
                              }}
                            />
                          </div>
                        </div>
                      ) : null}

                      <div className="flex items-center justify-end gap-2 pt-0.5">
                        {isConfirming ? (
                          <>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2.5 py-1 text-xs font-medium text-[#4b3b27] hover:text-[#1f160d]"
                            >
                              취소
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onDeleteTag(tag.id);
                                setConfirmDeleteId(null);
                              }}
                              className="px-3 py-1 text-xs font-medium text-[#f7edd6] bg-[#b83c18] hover:bg-[#993012] rounded-md"
                            >
                              삭제 확인
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => onViewTagLedger(tag.id, activeAccountParam)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#7a5009] bg-[#c8d8bd] hover:bg-[#b8cba9] rounded-md"
                            >
                              <span>내역</span>
                              <ArrowRight className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onEditTag(tag)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#4b3b27] bg-[#f5ecd4] hover:bg-[#d6c598] border border-[#1f160d]/75 rounded-md"
                            >
                              <Pencil className="w-3 h-3" />
                              <span>수정</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(tag.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#5c4932] hover:text-[#7a240c] bg-[#f0e5c8] hover:bg-[#d5aa99] border border-[#1f160d]/75 rounded-md"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>삭제</span>
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}

                {untaggedSummary.count > 0 && (
                  <div className="px-4 py-3.5 bg-[#dfd0a8] space-y-1">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="text-sm text-[#4b3b27]">
                        태그 미지정{' '}
                        <span className="font-mono text-xs tabular-nums text-[#5c4932]">
                          {untaggedSummary.count}건
                        </span>
                      </span>
                      <div className="flex items-baseline gap-2 shrink-0">
                        <span className="text-sm font-mono font-semibold tabular-nums text-[#382b1d]">
                          {formatKRW(untaggedSummary.amount)}
                        </span>
                        <span className="text-xs font-mono tabular-nums text-[#5c4932]">
                          {scopedTotal > 0
                            ? ((untaggedSummary.amount / scopedTotal) * 100).toFixed(1)
                            : '0.0'}
                          %
                        </span>
                      </div>
                    </div>
                    <p className="text-xs text-[#5c4932]">
                      지출 내역에서 태그를 지정해 분류할 수 있습니다
                    </p>
                  </div>
                )}
              </div>

              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#1f160d]/75 bg-[#dfd0a8] text-xs font-medium text-[#5c4932]">
                    <th className="py-3 pl-6 pr-3 whitespace-nowrap">태그</th>
                    <th className="py-3 px-3 text-right whitespace-nowrap">건수</th>
                    <th className="py-3 px-3 text-right whitespace-nowrap">지출 합계</th>
                    <th className="py-3 px-3 text-right whitespace-nowrap">
                      {selectedAccount ? '통장 내 비중' : '비중'}
                    </th>
                    <th className="py-3 px-3 min-w-[200px] whitespace-nowrap">
                      {selectedAccount ? '비중 막대' : '월 목표 대비'}
                    </th>
                    <th className="py-3 pl-3 pr-6 text-right whitespace-nowrap">관리</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1f160d]/20 text-sm">
                  {tagAnalytics.map(({ tag, amount, count, shareOfTotal, targetPct }) => {
                    const isOver = targetPct !== null && targetPct > 100;
                    const isNear = targetPct !== null && targetPct >= 85 && targetPct <= 100;
                    const isConfirming = confirmDeleteId === tag.id;

                    return (
                      <tr key={tag.id} className="hover:bg-[#e8d9b5] transition-colors">
                        <td className="py-3.5 pl-6 pr-3 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onViewTagLedger(tag.id, activeAccountParam)}
                            className="inline-flex items-center gap-2.5 group"
                          >
                            <span
                              className="w-2.5 h-2.5 rounded-xs shrink-0"
                              style={{ backgroundColor: tag.color }}
                              aria-hidden="true"
                            />
                            <span className="font-medium text-[#1f160d] group-hover:text-[#7a5009] transition-colors">
                              {tag.name}
                            </span>
                          </button>
                        </td>
                        <td className="py-3.5 px-3 text-right font-mono text-xs tabular-nums text-[#5c4932] whitespace-nowrap">
                          {count}건
                        </td>
                        <td className="py-3.5 px-3 text-right font-mono font-semibold tabular-nums text-[#1f160d] whitespace-nowrap">
                          {formatKRW(amount)}
                        </td>
                        <td className="py-3.5 px-3 text-right font-mono text-xs tabular-nums text-[#4b3b27] whitespace-nowrap">
                          {shareOfTotal.toFixed(1)}%
                        </td>
                        <td className="py-3.5 px-3">
                          {selectedAccount ? (
                            <div className="w-full h-1.5 bg-[#dfd0a8] rounded-full overflow-hidden">
                              {amount > 0 && (
                                <div
                                  className="h-full rounded-full"
                                  style={{
                                    width: `${Math.min(Math.max(shareOfTotal, 2), 100)}%`,
                                    backgroundColor: tag.color,
                                  }}
                                />
                              )}
                            </div>
                          ) : tag.monthlyTarget &&
                            selectedMonth !== 'all' &&
                            targetPct !== null ? (
                            <div className="space-y-1">
                              <div className="flex items-center justify-between text-xs">
                                <span className="font-mono tabular-nums text-[#5c4932]">
                                  목표 {formatKRW(tag.monthlyTarget)}
                                </span>
                                <span
                                  className={`font-mono tabular-nums font-medium ${
                                    isOver
                                      ? 'text-[#962f12]'
                                      : isNear
                                      ? 'text-[#7a5009]'
                                      : 'text-[#382b1d]'
                                  }`}
                                >
                                  {isOver ? '초과 ' : isNear ? '주의 ' : ''}
                                  {targetPct}%
                                </span>
                              </div>
                              <div className="w-full h-1.5 bg-[#dfd0a8] rounded-full overflow-hidden">
                                <div
                                  className="h-full rounded-full"
                                  style={{
                                    width: `${Math.min(targetPct, 100)}%`,
                                    backgroundColor: isOver
                                      ? '#b83c18'
                                      : isNear
                                      ? '#d99f26'
                                      : tag.color,
                                  }}
                                />
                              </div>
                            </div>
                          ) : (
                            <span className="text-xs text-[#5c4932]">목표 미설정</span>
                          )}
                        </td>
                        <td className="py-3.5 pl-3 pr-6 text-right whitespace-nowrap">
                          {isConfirming ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  onDeleteTag(tag.id);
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
                                onClick={() => onViewTagLedger(tag.id, activeAccountParam)}
                                title={
                                  selectedAccount
                                    ? `${selectedAccount.name}의 '${tag.name}' 내역 보기`
                                    : `'${tag.name}' 내역 보기`
                                }
                                className="p-1.5 text-[#5c4932] hover:text-[#633f06] rounded-md transition-colors"
                              >
                                <ArrowRight className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onEditTag(tag)}
                                aria-label={`${tag.name} 수정`}
                                className="p-1.5 text-[#5c4932] hover:text-[#1f160d] rounded-md transition-colors"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(tag.id)}
                                aria-label={`${tag.name} 삭제`}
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

                  {untaggedSummary.count > 0 && (
                    <tr className="bg-[#e8d9b5]">
                      <td className="py-3.5 pl-6 pr-3 text-[#5c4932] text-sm">태그 미지정</td>
                      <td className="py-3.5 px-3 text-right font-mono text-xs tabular-nums text-[#5c4932]">
                        {untaggedSummary.count}건
                      </td>
                      <td className="py-3.5 px-3 text-right font-mono font-semibold tabular-nums text-[#382b1d]">
                        {formatKRW(untaggedSummary.amount)}
                      </td>
                      <td className="py-3.5 px-3 text-right font-mono text-xs tabular-nums text-[#5c4932]">
                        {scopedTotal > 0
                          ? ((untaggedSummary.amount / scopedTotal) * 100).toFixed(1)
                          : '0.0'}
                        %
                      </td>
                      <td colSpan={2} className="py-3.5 pl-3 pr-6 text-xs text-[#5c4932]">
                        지출 내역에서 태그를 지정해 분류할 수 있습니다
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
              </div>
            </>
          )}
        </section>
      ) : (
        /* MATRIX MODE TABLE: Account x Tag Cross-Tabulation */
        <section className="bg-[#f0e5c8] border-2 border-[#1f160d] rounded-xl shadow-[4px_4px_0_0_#1f160d] overflow-hidden">
          {accounts.length === 0 || tags.length === 0 ? (
            <div className="p-12 text-center">
              <h3 className="text-sm font-semibold text-[#1f160d]">
                비교표를 표시할 통장 또는 태그가 부족합니다
              </h3>
              <p className="mt-1.5 text-xs text-[#5c4932]">
                통장과 태그를 각각 1개 이상 등록하면 통장별 태그 교차 비교표가 자동으로 구성됩니다.
              </p>
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#1f160d]/75 bg-[#dfd0a8] text-xs font-medium text-[#5c4932]">
                      <th className="py-2.5 sm:py-3 pl-3.5 sm:pl-6 pr-2.5 sm:pr-4 sticky left-0 bg-[#f5ecd4] z-10 whitespace-nowrap min-w-[112px] sm:min-w-[150px] border-r border-[#1f160d]/75">
                        태그
                      </th>
                      {accounts.map((acc) => (
                        <th
                          key={acc.id}
                          className="py-2.5 sm:py-3 px-3 sm:px-4 text-right whitespace-nowrap min-w-[108px] sm:min-w-[140px]"
                        >
                          <div className="inline-flex items-center justify-end gap-1.5 text-[#2c2116] font-semibold">
                            <span
                              className="w-2 h-2 rounded-xs shrink-0"
                              style={{ backgroundColor: acc.color }}
                              aria-hidden="true"
                            />
                            <span>{acc.name}</span>
                          </div>
                          <div className="text-xs sm:text-[11px] font-normal text-[#5c4932] mt-0.5">
                            {acc.bankName}
                          </div>
                        </th>
                      ))}
                      <th className="py-2.5 sm:py-3 pl-3 sm:pl-4 pr-3.5 sm:pr-6 text-right whitespace-nowrap min-w-[108px] sm:min-w-[140px] border-l border-[#1f160d]/75 text-[#2c2116] font-semibold">
                        태그 합계
                      </th>
                    </tr>
                  </thead>

                  <tbody className="divide-y divide-[#1f160d]/20 text-sm">
                    {matrixData.rows.map((row) => (
                      <tr key={row.tag.id} className="hover:bg-[#e8d9b5] transition-colors">
                        <td className="py-3 pl-3.5 sm:pl-6 pr-2.5 sm:pr-4 sticky left-0 bg-[#f0e5c8] z-10 whitespace-nowrap border-r border-[#1f160d]/25">
                          <button
                            type="button"
                            onClick={() => onViewTagLedger(row.tag.id)}
                            className="inline-flex items-center gap-1.5 sm:gap-2 group"
                          >
                            <span
                              className="w-2.5 h-2.5 rounded-xs shrink-0"
                              style={{ backgroundColor: row.tag.color }}
                              aria-hidden="true"
                            />
                            <span className="text-xs sm:text-sm font-medium text-[#1f160d] group-hover:text-[#7a5009] transition-colors">
                              {row.tag.name}
                            </span>
                          </button>
                        </td>

                        {row.perAccount.map((cell) => (
                          <td
                            key={cell.accountId}
                            className="py-3 px-3 sm:px-4 text-right font-mono text-xs tabular-nums whitespace-nowrap"
                          >
                            {cell.amount > 0 ? (
                              <button
                                type="button"
                                onClick={() => onViewTagLedger(row.tag.id, cell.accountId)}
                                title={`${row.tag.name} (${cell.count}건) 내역 보기`}
                                className="text-[#1f160d] hover:text-[#633f06] hover:underline font-medium transition-colors"
                              >
                                {formatKRW(cell.amount)}
                              </button>
                            ) : (
                              <span className="text-[#725e43]">-</span>
                            )}
                          </td>
                        ))}

                        <td className="py-3 pl-3 sm:pl-4 pr-3.5 sm:pr-6 text-right font-mono text-xs font-semibold tabular-nums text-[#1f160d] whitespace-nowrap border-l border-[#1f160d]/25">
                          {row.totalAmount > 0 ? (
                            <button
                              type="button"
                              onClick={() => onViewTagLedger(row.tag.id)}
                              className="hover:text-[#633f06] hover:underline transition-colors"
                            >
                              {formatKRW(row.totalAmount)}
                            </button>
                          ) : (
                            <span className="text-[#725e43] font-normal">0원</span>
                          )}
                        </td>
                      </tr>
                    ))}

                    {matrixData.untaggedTotalCount > 0 && (
                      <tr className="bg-[#e8d9b5]">
                        <td className="py-3 pl-3.5 sm:pl-6 pr-2.5 sm:pr-4 sticky left-0 bg-[#dfd0a8] z-10 whitespace-nowrap text-[#5c4932] text-xs sm:text-sm border-r border-[#1f160d]/25">
                          태그 미지정
                        </td>
                        {accounts.map((acc) => {
                          const cell = matrixData.untaggedByAccount.get(acc.id);
                          return (
                            <td
                              key={acc.id}
                              className="py-3 px-3 sm:px-4 text-right font-mono text-xs tabular-nums text-[#5c4932] whitespace-nowrap"
                            >
                              {cell && cell.amount > 0 ? formatKRW(cell.amount) : (
                                <span className="text-[#725e43]">-</span>
                              )}
                            </td>
                          );
                        })}
                        <td className="py-3 pl-3 sm:pl-4 pr-3.5 sm:pr-6 text-right font-mono text-xs font-semibold tabular-nums text-[#4b3b27] whitespace-nowrap border-l border-[#1f160d]/25">
                          {formatKRW(matrixData.untaggedTotalAmount)}
                        </td>
                      </tr>
                    )}
                  </tbody>

                  <tfoot>
                    <tr className="border-t-2 border-[#1f160d]/75 bg-[#f5ecd4]">
                      <td className="py-3 sm:py-3.5 pl-3.5 sm:pl-6 pr-2.5 sm:pr-4 sticky left-0 bg-[#f5ecd4] z-10 text-xs font-semibold text-[#1f160d] whitespace-nowrap border-r border-[#1f160d]/75">
                        <span className="sm:hidden">실제 총 출금</span>
                        <span className="hidden sm:inline">실제 통장 총 출금 (중복 제외)</span>
                      </td>
                      {accounts.map((acc) => {
                        const actual = accountActualTotals.byAccount.get(acc.id) ?? 0;
                        return (
                          <td
                            key={acc.id}
                            className="py-3 sm:py-3.5 px-3 sm:px-4 text-right font-mono text-xs font-semibold tabular-nums text-[#1f160d] whitespace-nowrap"
                          >
                            {formatKRW(actual)}
                          </td>
                        );
                      })}
                      <td className="py-3 sm:py-3.5 pl-3 sm:pl-4 pr-3.5 sm:pr-6 text-right font-mono text-xs sm:text-sm font-bold tabular-nums text-[#1f160d] whitespace-nowrap border-l border-[#1f160d]/75">
                        {formatKRW(accountActualTotals.grandTotal)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              <div className="px-4 sm:px-6 py-3 border-t border-[#1f160d]/25 text-xs text-[#5c4932]">
                한 건의 지출에 여러 태그가 연결된 경우 각 태그 행에 모두 표시되며, 맨 아래 행은 중복을 제외한 통장별 실제 출금 총액입니다.
              </div>
            </>
          )}
        </section>
      )}
    </div>
  );
}
