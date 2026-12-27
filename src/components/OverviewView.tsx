import React, { useMemo, useState } from 'react';
import { ArrowRight, Plus } from 'lucide-react';
import { BankAccount, ExpenseItem, ExpenseTag } from '../types/ledger';
import {
  formatCompactKRW,
  formatKRW,
  formatMonthLabel,
  formatShortDate,
  formatWeekday,
  getDaysInMonth,
} from '../utils/format';

interface OverviewViewProps {
  selectedMonth: string; // 'YYYY-MM' or 'all'
  monthExpenses: ExpenseItem[];
  prevMonthTotal: number;
  accounts: BankAccount[];
  tags: ExpenseTag[];
  onNavigateLedger: (preset?: { accountId?: string; tagId?: string }) => void;
  onNavigateAccounts: () => void;
  onNavigateTags: () => void;
  onOpenNewExpense: () => void;
  onEditExpense: (expense: ExpenseItem) => void;
}

export function OverviewView({
  selectedMonth,
  monthExpenses,
  prevMonthTotal,
  accounts,
  tags,
  onNavigateLedger,
  onNavigateAccounts,
  onNavigateTags,
  onOpenNewExpense,
  onEditExpense,
}: OverviewViewProps) {
  const [hoveredBarKey, setHoveredBarKey] = useState<string | null>(null);

  const accountMap = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);
  const tagMap = useMemo(() => new Map(tags.map((t) => [t.id, t])), [tags]);

  const metrics = useMemo(() => {
    let total = 0;
    let fixed = 0;
    let variable = 0;
    const uniqueDays = new Set<string>();

    for (const item of monthExpenses) {
      total += item.amount;
      if (item.expenseType === 'fixed') fixed += item.amount;
      else variable += item.amount;
      uniqueDays.add(item.date);
    }

    const fixedRatio = total > 0 ? Math.round((fixed / total) * 100) : 0;
    const variableRatio = total > 0 ? 100 - fixedRatio : 0;

    let dailyAvg = 0;
    if (selectedMonth === 'all') {
      dailyAvg = uniqueDays.size > 0 ? Math.round(total / uniqueDays.size) : 0;
    } else {
      const today = new Date();
      const currentYM = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
      const divisor =
        selectedMonth === currentYM ? Math.max(today.getDate(), 1) : getDaysInMonth(selectedMonth);
      dailyAvg = Math.round(total / divisor);
    }

    const momDiff = selectedMonth !== 'all' && prevMonthTotal > 0 ? total - prevMonthTotal : null;
    const momPct =
      momDiff !== null && prevMonthTotal > 0
        ? ((momDiff / prevMonthTotal) * 100).toFixed(1)
        : null;

    return {
      total,
      fixed,
      variable,
      fixedRatio,
      variableRatio,
      dailyAvg,
      count: monthExpenses.length,
      momDiff,
      momPct,
    };
  }, [monthExpenses, prevMonthTotal, selectedMonth]);

  // Daily chart (when specific month) or Monthly chart (when 'all')
  const chartBars = useMemo(() => {
    if (selectedMonth === 'all') {
      const bucket = new Map<string, { label: string; total: number; count: number }>();
      for (const item of monthExpenses) {
        const ym = item.date.slice(0, 7);
        const curr = bucket.get(ym) ?? { label: formatMonthLabel(ym), total: 0, count: 0 };
        curr.total += item.amount;
        curr.count += 1;
        bucket.set(ym, curr);
      }
      return Array.from(bucket.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, val]) => ({
          key,
          shortLabel: key.slice(2),
          fullLabel: val.label,
          total: val.total,
          count: val.count,
        }));
    }

    const daysCount = getDaysInMonth(selectedMonth);
    const byDay = new Map<number, { total: number; count: number }>();
    for (const item of monthExpenses) {
      const day = Number(item.date.slice(8, 10));
      const curr = byDay.get(day) ?? { total: 0, count: 0 };
      curr.total += item.amount;
      curr.count += 1;
      byDay.set(day, curr);
    }

    return Array.from({ length: daysCount }, (_, idx) => {
      const day = idx + 1;
      const entry = byDay.get(day) ?? { total: 0, count: 0 };
      const dd = String(day).padStart(2, '0');
      return {
        key: `${selectedMonth}-${dd}`,
        shortLabel: String(day),
        fullLabel: `${Number(selectedMonth.slice(5, 7))}월 ${day}일`,
        total: entry.total,
        count: entry.count,
      };
    });
  }, [monthExpenses, selectedMonth]);

  const maxBarValue = useMemo(
    () => Math.max(...chartBars.map((b) => b.total), 1),
    [chartBars]
  );

  const activeBar = useMemo(
    () => chartBars.find((b) => b.key === hoveredBarKey) ?? null,
    [chartBars, hoveredBarKey]
  );

  // Tag breakdown
  const tagSummary = useMemo(() => {
    const totals = new Map<string, { amount: number; count: number }>();
    let untaggedAmount = 0;
    let untaggedCount = 0;

    for (const item of monthExpenses) {
      if (item.tagIds.length === 0) {
        untaggedAmount += item.amount;
        untaggedCount += 1;
      } else {
        for (const tid of item.tagIds) {
          const curr = totals.get(tid) ?? { amount: 0, count: 0 };
          curr.amount += item.amount;
          curr.count += 1;
          totals.set(tid, curr);
        }
      }
    }

    const rows = Array.from(totals.entries())
      .map(([tagId, stat]) => {
        const tag = tagMap.get(tagId);
        return {
          id: tagId,
          name: tag?.name ?? '삭제된 태그',
          color: tag?.color ?? '#64748B',
          amount: stat.amount,
          count: stat.count,
          share: metrics.total > 0 ? Math.round((stat.amount / metrics.total) * 100) : 0,
        };
      })
      .sort((a, b) => b.amount - a.amount);

    if (untaggedCount > 0) {
      rows.push({
        id: '__untagged__',
        name: '태그 미지정',
        color: '#6B7268',
        amount: untaggedAmount,
        count: untaggedCount,
        share: metrics.total > 0 ? Math.round((untaggedAmount / metrics.total) * 100) : 0,
      });
    }

    return rows.slice(0, 6);
  }, [monthExpenses, tagMap, metrics.total]);

  // Account breakdown
  const accountSummary = useMemo(() => {
    const totals = new Map<string, { amount: number; count: number }>();
    for (const item of monthExpenses) {
      const curr = totals.get(item.accountId) ?? { amount: 0, count: 0 };
      curr.amount += item.amount;
      curr.count += 1;
      totals.set(item.accountId, curr);
    }

    return accounts
      .map((acc) => {
        const stat = totals.get(acc.id) ?? { amount: 0, count: 0 };
        const limitPct =
          acc.monthlyLimit && acc.monthlyLimit > 0 && selectedMonth !== 'all'
            ? Math.round((stat.amount / acc.monthlyLimit) * 100)
            : null;
        return {
          ...acc,
          amount: stat.amount,
          count: stat.count,
          limitPct,
        };
      })
      .sort((a, b) => b.amount - a.amount);
  }, [accounts, monthExpenses, selectedMonth]);

  const recentExpenses = useMemo(
    () =>
      [...monthExpenses]
        .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt))
        .slice(0, 6),
    [monthExpenses]
  );

  if (monthExpenses.length === 0) {
    return (
      <div className="bg-[#f0e5c8] border-2 border-[#1f160d] rounded-xl shadow-[4px_4px_0_0_#1f160d] p-8 sm:p-12 text-center">
        <h2 className="text-base font-semibold text-[#1f160d]">
          {formatMonthLabel(selectedMonth)}에 기록된 지출이 없습니다
        </h2>
        <p className="mt-2 text-sm text-[#5c4932] max-w-md mx-auto">
          지출 내역을 입력하면 통장별 출금 흐름, 고정·변동 지출 비중, 태그별 분석이 자동으로 집계됩니다.
        </p>
        <button
          type="button"
          onClick={onOpenNewExpense}
          className="mt-6 inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-[#f7edd6] bg-[#2d5e34] hover:bg-[#234a28] rounded-lg transition-colors whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          <span>첫 지출 기록하기</span>
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* KPI Strip - 2x2 grid on mobile, single-row hairline strip on xl desktop */}
      <section
        aria-label="주요 지출 지표"
        className="bg-[#f0e5c8] border-2 border-[#1f160d] rounded-xl shadow-[4px_4px_0_0_#1f160d] grid grid-cols-2 xl:grid-cols-4 overflow-hidden"
      >
        {/* Total Outflow (Focal Anchor) */}
        <div className="p-4 sm:p-6 border-r border-b xl:border-b-0 border-[#1f160d]/75 min-w-0">
          <div className="text-xs font-medium text-[#5c4932] truncate">
            {formatMonthLabel(selectedMonth)} 총 지출
          </div>
          <div className="mt-1.5 sm:mt-2 text-lg sm:text-2xl font-mono font-semibold tabular-nums tracking-tight text-[#1f160d] break-all sm:break-normal">
            {formatKRW(metrics.total)}
          </div>
          <div className="mt-1.5 sm:mt-2 text-xs text-[#5c4932] flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
            <span className="font-mono tabular-nums">{metrics.count}건</span>
            {metrics.momPct !== null && metrics.momDiff !== null && (
              <>
                <span aria-hidden="true">·</span>
                <span
                  className={`font-mono tabular-nums font-medium ${
                    metrics.momDiff > 0 ? 'text-[#962f12]' : 'text-[#214a27]'
                  }`}
                >
                  전월 {metrics.momDiff > 0 ? '+' : ''}
                  {metrics.momPct}%
                </span>
              </>
            )}
          </div>
        </div>

        {/* Fixed Burn */}
        <div className="p-4 sm:p-6 border-b xl:border-b-0 xl:border-r border-[#1f160d]/75 min-w-0">
          <div className="text-xs font-medium text-[#5c4932]">고정 지출</div>
          <div className="mt-1.5 sm:mt-2 text-lg sm:text-2xl font-mono font-semibold tabular-nums tracking-tight text-[#1f160d] break-all sm:break-normal">
            {formatKRW(metrics.fixed)}
          </div>
          <div className="mt-1.5 sm:mt-2 text-xs text-[#5c4932] flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
            <span>
              전체의{' '}
              <span className="font-mono tabular-nums font-medium text-[#382b1d]">
                {metrics.fixedRatio}%
              </span>
            </span>
            <span aria-hidden="true" className="hidden sm:inline">
              ·
            </span>
            <span className="hidden sm:inline">월세·세금·구독 등</span>
          </div>
        </div>

        {/* Variable Outflow */}
        <div className="p-4 sm:p-6 border-r border-[#1f160d]/75 min-w-0">
          <div className="text-xs font-medium text-[#5c4932]">변동 지출</div>
          <div className="mt-1.5 sm:mt-2 text-lg sm:text-2xl font-mono font-semibold tabular-nums tracking-tight text-[#1f160d] break-all sm:break-normal">
            {formatKRW(metrics.variable)}
          </div>
          <div className="mt-1.5 sm:mt-2 text-xs text-[#5c4932] flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
            <span>
              전체의{' '}
              <span className="font-mono tabular-nums font-medium text-[#382b1d]">
                {metrics.variableRatio}%
              </span>
            </span>
            <span aria-hidden="true" className="hidden sm:inline">
              ·
            </span>
            <span className="hidden sm:inline">조절 가능 항목</span>
          </div>
        </div>

        {/* Daily Average */}
        <div className="p-4 sm:p-6 min-w-0">
          <div className="text-xs font-medium text-[#5c4932]">일평균 지출</div>
          <div className="mt-1.5 sm:mt-2 text-lg sm:text-2xl font-mono font-semibold tabular-nums tracking-tight text-[#1f160d] break-all sm:break-normal">
            {formatKRW(metrics.dailyAvg)}
          </div>
          <div className="mt-1.5 sm:mt-2 text-xs text-[#5c4932]">
            {selectedMonth === 'all' ? '지출 발생일 기준' : '경과 일수 기준'}
          </div>
        </div>
      </section>

      {/* Daily Outflow Trend Chart */}
      <section className="bg-[#f0e5c8] border-2 border-[#1f160d] rounded-xl shadow-[4px_4px_0_0_#1f160d] p-4 sm:p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2 sm:gap-4 mb-4 sm:mb-5">
          <div>
            <h2 className="text-sm font-semibold text-[#1f160d]">
              {selectedMonth === 'all' ? '월별 지출 추이' : '일별 지출 추이'}
            </h2>
            <p className="text-xs text-[#5c4932] mt-0.5">
              막대를 누르거나 마우스를 올리면 해당 날짜의 금액과 건수가 표시됩니다.
            </p>
          </div>
          <div className="text-right min-h-[20px]">
            {activeBar ? (
              <div className="text-xs text-[#382b1d] flex items-center gap-2">
                <span className="font-medium text-[#1f160d]">{activeBar.fullLabel}</span>
                <span aria-hidden="true" className="text-[#725e43]">
                  ·
                </span>
                <span className="font-mono tabular-nums font-semibold text-[#7a5009]">
                  {formatKRW(activeBar.total)}
                </span>
                <span aria-hidden="true" className="text-[#725e43]">
                  ·
                </span>
                <span className="font-mono tabular-nums text-[#5c4932]">{activeBar.count}건</span>
              </div>
            ) : (
              <span className="text-xs font-mono tabular-nums text-[#5c4932]">
                최대 {formatCompactKRW(maxBarValue)}
              </span>
            )}
          </div>
        </div>

        <div className="w-full overflow-x-auto">
          <div className="min-w-[460px] sm:min-w-[520px]">
            <div className="h-36 sm:h-44 flex items-end gap-1 sm:gap-1.5 border-b border-[#1f160d]/75 pb-2">
              {chartBars.map((bar) => {
                const heightPct = bar.total > 0 ? Math.max((bar.total / maxBarValue) * 100, 4) : 0;
                const isHovered = hoveredBarKey === bar.key;
                return (
                  <button
                    key={bar.key}
                    type="button"
                    onClick={() =>
                      setHoveredBarKey((curr) => (curr === bar.key ? null : bar.key))
                    }
                    onMouseEnter={() => setHoveredBarKey(bar.key)}
                    onMouseLeave={() => setHoveredBarKey(null)}
                    onFocus={() => setHoveredBarKey(bar.key)}
                    onBlur={() => setHoveredBarKey(null)}
                    aria-label={`${bar.fullLabel}: ${formatKRW(bar.total)} (${bar.count}건)`}
                    className="flex-1 h-full flex flex-col justify-end items-center group focus:outline-none"
                  >
                    <div
                      className={`w-full rounded-t-xs transition-colors ${
                        bar.total === 0
                          ? 'bg-[#ccb98a] h-[2px]'
                          : isHovered
                          ? 'bg-[#d99f26] border border-[#1f160d]'
                          : 'bg-[#2d5e34] border border-[#1f160d] group-hover:bg-[#d99f26]'
                      }`}
                      style={bar.total > 0 ? { height: `${heightPct}%` } : undefined}
                    />
                  </button>
                );
              })}
            </div>
            <div className="flex items-center gap-1 sm:gap-1.5 mt-2">
              {chartBars.map((bar, idx) => {
                const showLabel =
                  selectedMonth === 'all' ||
                  idx === 0 ||
                  idx === chartBars.length - 1 ||
                  (idx + 1) % 5 === 0;
                return (
                  <div
                    key={bar.key}
                    className="flex-1 text-center text-xs sm:text-[11px] font-mono tabular-nums text-[#5c4932]"
                  >
                    {showLabel ? bar.shortLabel : ''}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* 2-Column Split: Tag Breakdown + Account Outflows */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6 items-stretch">
        {/* Tag Breakdown */}
        <section className="bg-[#f0e5c8] border-2 border-[#1f160d] rounded-xl shadow-[4px_4px_0_0_#1f160d] p-4 sm:p-6 flex flex-col">
          <div className="flex items-center justify-between mb-4 sm:mb-5">
            <div>
              <h2 className="text-sm font-semibold text-[#1f160d]">태그별 주요 지출</h2>
              <p className="text-xs text-[#5c4932] mt-0.5">
                태그를 클릭하면 해당 지출 내역으로 이동합니다
              </p>
            </div>
            <button
              type="button"
              onClick={onNavigateTags}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#4b3b27] hover:text-[#1f160d] whitespace-nowrap"
            >
              <span>전체 분석</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="space-y-4 flex-1">
            {tagSummary.map((row) => (
              <button
                key={row.id}
                type="button"
                onClick={() =>
                  row.id !== '__untagged__' ? onNavigateLedger({ tagId: row.id }) : onNavigateLedger()
                }
                className="w-full text-left group"
              >
                <div className="flex items-baseline justify-between gap-3 mb-1.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-xs shrink-0"
                      style={{ backgroundColor: row.color }}
                      aria-hidden="true"
                    />
                    <span className="text-sm font-medium text-[#1f160d] group-hover:text-[#7a5009] transition-colors truncate">
                      {row.name}
                    </span>
                    <span className="text-xs font-mono tabular-nums text-[#5c4932] shrink-0">
                      {row.count}건
                    </span>
                  </div>
                  <div className="flex items-baseline gap-2 shrink-0">
                    <span className="text-sm font-mono font-semibold tabular-nums text-[#1f160d]">
                      {formatKRW(row.amount)}
                    </span>
                    <span className="text-xs font-mono tabular-nums text-[#5c4932] w-9 text-right">
                      {row.share}%
                    </span>
                  </div>
                </div>
                <div className="w-full h-1.5 bg-[#dfd0a8] rounded-full overflow-hidden">
                  <div
                    className="h-full rounded-full transition-opacity group-hover:opacity-80"
                    style={{
                      width: `${Math.min(Math.max(row.share, 2), 100)}%`,
                      backgroundColor: row.color,
                    }}
                  />
                </div>
              </button>
            ))}
          </div>
        </section>

        {/* Account Breakdown */}
        <section className="bg-[#f0e5c8] border-2 border-[#1f160d] rounded-xl shadow-[4px_4px_0_0_#1f160d] p-4 sm:p-6 flex flex-col">
          <div className="flex items-center justify-between mb-4 sm:mb-5">
            <div>
              <h2 className="text-sm font-semibold text-[#1f160d]">통장별 출금 현황</h2>
              <p className="text-xs text-[#5c4932] mt-0.5">
                각 통장별 출금 누적액과 월 지출 한도 소진율
              </p>
            </div>
            <button
              type="button"
              onClick={onNavigateAccounts}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#4b3b27] hover:text-[#1f160d] whitespace-nowrap"
            >
              <span>통장 관리</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="divide-y divide-[#1f160d]/20 flex-1">
            {accountSummary.map((acc) => {
              const isOver = acc.limitPct !== null && acc.limitPct > 100;
              const isNear = acc.limitPct !== null && acc.limitPct >= 85 && acc.limitPct <= 100;
              return (
                <button
                  key={acc.id}
                  type="button"
                  onClick={() => onNavigateLedger({ accountId: acc.id })}
                  className="w-full py-3.5 first:pt-0 last:pb-0 text-left group"
                >
                  <div className="flex items-baseline justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className="w-2.5 h-2.5 rounded-xs shrink-0"
                          style={{ backgroundColor: acc.color }}
                          aria-hidden="true"
                        />
                        <span className="text-sm font-medium text-[#1f160d] group-hover:text-[#7a5009] transition-colors truncate">
                          {acc.name}
                        </span>
                      </div>
                      <div className="mt-0.5 pl-4 text-xs text-[#5c4932]">
                        {acc.bankName}
                        {acc.lastFour ? ` · ${acc.lastFour}` : ''} · {acc.purpose} · {acc.count}건
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-sm font-mono font-semibold tabular-nums text-[#1f160d]">
                        {formatKRW(acc.amount)}
                      </div>
                      {acc.monthlyLimit && selectedMonth !== 'all' && (
                        <div className="text-xs font-mono tabular-nums mt-0.5">
                          {isOver ? (
                            <span className="text-[#962f12] font-medium">
                              한도 초과 ({acc.limitPct}%)
                            </span>
                          ) : isNear ? (
                            <span className="text-[#7a5009] font-medium">
                              한도 주의 ({acc.limitPct}%)
                            </span>
                          ) : (
                            <span className="text-[#5c4932]">
                              한도 {formatCompactKRW(acc.monthlyLimit)} ({acc.limitPct}%)
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {acc.monthlyLimit && selectedMonth !== 'all' && acc.limitPct !== null && (
                    <div className="mt-2 pl-4">
                      <div className="w-full h-1.5 bg-[#dfd0a8] rounded-full overflow-hidden">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${Math.min(acc.limitPct, 100)}%`,
                            backgroundColor: isOver
                              ? '#b83c18'
                              : isNear
                              ? '#d99f26'
                              : acc.color,
                          }}
                        />
                      </div>
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </section>
      </div>

      {/* Recent Expenses: Mobile Card List + Desktop Table */}
      <section className="bg-[#f0e5c8] border-2 border-[#1f160d] rounded-xl shadow-[4px_4px_0_0_#1f160d] overflow-hidden">
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-[#1f160d]/75 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[#1f160d]">최근 지출 내역</h2>
          <button
            type="button"
            onClick={() => onNavigateLedger()}
            className="inline-flex items-center gap-1 text-xs font-medium text-[#4b3b27] hover:text-[#1f160d] whitespace-nowrap"
          >
            <span>전체 내역 보기</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Mobile Card List */}
        <div className="md:hidden divide-y divide-[#1f160d]/20">
          {recentExpenses.map((item) => {
            const acc = accountMap.get(item.accountId);
            const itemTags = item.tagIds
              .map((tid) => tagMap.get(tid))
              .filter((t): t is ExpenseTag => Boolean(t));
            const displayLabel =
              itemTags.length > 0
                ? itemTags.map((t) => t.name).join(' · ')
                : item.description;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onEditExpense(item)}
                className="w-full px-4 py-3.5 text-left hover:bg-[#e8d9b5] active:bg-[#c2ae7d] transition-colors space-y-1"
              >
                <div className="flex items-baseline justify-between gap-3">
                  <span className="flex items-center gap-1.5 text-sm font-medium text-[#1f160d] min-w-0">
                    {itemTags[0] && (
                      <span
                        className="w-2.5 h-2.5 rounded-xs shrink-0"
                        style={{ backgroundColor: itemTags[0].color }}
                        aria-hidden="true"
                      />
                    )}
                    <span className="truncate">{displayLabel}</span>
                  </span>
                  <span className="text-sm font-mono font-semibold tabular-nums text-[#1f160d] whitespace-nowrap shrink-0">
                    {formatKRW(item.amount)}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-[#5c4932]">
                  <span className="font-mono tabular-nums">
                    {formatShortDate(item.date)} ({formatWeekday(item.date)})
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{acc ? acc.name : '미지정'}</span>
                </div>
                {item.memo && (
                  <p className="text-xs text-[#5c4932] truncate">{item.memo}</p>
                )}
              </button>
            );
          })}
        </div>

        {/* Desktop Table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#1f160d]/75 bg-[#dfd0a8] text-xs font-medium text-[#5c4932]">
                <th className="py-2.5 pl-6 pr-3 whitespace-nowrap">날짜</th>
                <th className="py-2.5 px-3">태그</th>
                <th className="py-2.5 px-3 whitespace-nowrap">출금 통장</th>
                <th className="py-2.5 pl-3 pr-6 text-right whitespace-nowrap">금액</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1f160d]/20 text-sm">
              {recentExpenses.map((item) => {
                const acc = accountMap.get(item.accountId);
                const itemTags = item.tagIds
                  .map((tid) => tagMap.get(tid))
                  .filter((t): t is ExpenseTag => Boolean(t));
                const displayLabel =
                  itemTags.length > 0
                    ? itemTags.map((t) => t.name).join(' · ')
                    : item.description;
                return (
                  <tr
                    key={item.id}
                    onClick={() => onEditExpense(item)}
                    className="hover:bg-[#e8d9b5] transition-colors cursor-pointer"
                  >
                    <td className="py-3 pl-6 pr-3 font-mono text-xs tabular-nums text-[#5c4932] whitespace-nowrap">
                      {formatShortDate(item.date)} ({formatWeekday(item.date)})
                    </td>
                    <td className="py-3 px-3">
                      <div className="flex items-center gap-1.5 font-medium text-[#1f160d]">
                        {itemTags[0] && (
                          <span
                            className="w-2.5 h-2.5 rounded-xs shrink-0"
                            style={{ backgroundColor: itemTags[0].color }}
                            aria-hidden="true"
                          />
                        )}
                        <span>{displayLabel}</span>
                      </div>
                      {item.memo && (
                        <div className="text-xs text-[#5c4932] truncate max-w-xs">{item.memo}</div>
                      )}
                    </td>
                    <td className="py-3 px-3 text-xs text-[#4b3b27] whitespace-nowrap">
                      {acc ? acc.name : '미지정'}
                    </td>
                    <td className="py-3 pl-3 pr-6 text-right font-mono font-semibold tabular-nums text-[#1f160d] whitespace-nowrap">
                      {formatKRW(item.amount)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
