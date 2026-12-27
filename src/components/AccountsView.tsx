import React, { useMemo, useState } from 'react';
import { Plus, Pencil, Trash2, ArrowRight } from 'lucide-react';
import { BankAccount, ExpenseItem, ExpenseTag } from '../types/ledger';
import { formatCompactKRW, formatKRW, formatMonthLabel } from '../utils/format';

interface AccountsViewProps {
  selectedMonth: string;
  accounts: BankAccount[];
  monthExpenses: ExpenseItem[];
  allExpenses: ExpenseItem[];
  tags: ExpenseTag[];
  onOpenNewAccount: () => void;
  onEditAccount: (account: BankAccount) => void;
  onDeleteAccount: (id: string) => void;
  onViewAccountLedger: (accountId: string) => void;
  onLogExpenseForAccount: (accountId: string) => void;
}

export function AccountsView({
  selectedMonth,
  accounts,
  monthExpenses,
  allExpenses,
  tags,
  onOpenNewAccount,
  onEditAccount,
  onDeleteAccount,
  onViewAccountLedger,
  onLogExpenseForAccount,
}: AccountsViewProps) {
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const tagMap = useMemo(() => new Map(tags.map((t) => [t.id, t])), [tags]);

  const accountStats = useMemo(() => {
    const periodMap = new Map<
      string,
      { amount: number; count: number; fixedAmount: number; tagTotals: Map<string, number> }
    >();
    const totalCountMap = new Map<string, number>();

    for (const item of allExpenses) {
      totalCountMap.set(item.accountId, (totalCountMap.get(item.accountId) ?? 0) + 1);
    }

    for (const item of monthExpenses) {
      const curr = periodMap.get(item.accountId) ?? {
        amount: 0,
        count: 0,
        fixedAmount: 0,
        tagTotals: new Map<string, number>(),
      };
      curr.amount += item.amount;
      curr.count += 1;
      if (item.expenseType === 'fixed') curr.fixedAmount += item.amount;
      for (const tid of item.tagIds) {
        curr.tagTotals.set(tid, (curr.tagTotals.get(tid) ?? 0) + item.amount);
      }
      periodMap.set(item.accountId, curr);
    }

    return accounts.map((acc) => {
      const stat = periodMap.get(acc.id) ?? {
        amount: 0,
        count: 0,
        fixedAmount: 0,
        tagTotals: new Map<string, number>(),
      };

      let topTagName = '';
      let topTagAmount = 0;
      for (const [tid, amt] of stat.tagTotals.entries()) {
        if (amt > topTagAmount) {
          topTagAmount = amt;
          topTagName = tagMap.get(tid)?.name ?? '';
        }
      }

      const limitPct =
        acc.monthlyLimit && acc.monthlyLimit > 0 && selectedMonth !== 'all'
          ? Math.round((stat.amount / acc.monthlyLimit) * 100)
          : null;

      return {
        account: acc,
        amount: stat.amount,
        count: stat.count,
        fixedAmount: stat.fixedAmount,
        topTagName,
        limitPct,
        totalLinkedCount: totalCountMap.get(acc.id) ?? 0,
      };
    });
  }, [accounts, monthExpenses, allExpenses, tagMap, selectedMonth]);

  const grandTotal = useMemo(
    () => accountStats.reduce((sum, item) => sum + item.amount, 0),
    [accountStats]
  );

  return (
    <div className="space-y-6">
      {/* Header Summary Strip */}
      <div className="bg-[#f0e5c8] border-2 border-[#1f160d] rounded-xl shadow-[4px_4px_0_0_#1f160d] p-4 sm:p-6 flex flex-wrap items-center justify-between gap-3 sm:gap-4">
        <div>
          <div className="text-xs font-medium text-[#5c4932]">
            등록 통장 {accounts.length}개 · {formatMonthLabel(selectedMonth)} 누적 출금
          </div>
          <div className="mt-1 text-xl sm:text-2xl font-mono font-semibold tabular-nums text-[#1f160d]">
            {formatKRW(grandTotal)}
          </div>
        </div>
        <button
          type="button"
          onClick={onOpenNewAccount}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-[#f7edd6] bg-[#2d5e34] hover:bg-[#234a28] rounded-lg transition-colors whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          <span>새 통장 추가</span>
        </button>
      </div>

      {/* Empty State */}
      {accounts.length === 0 ? (
        <div className="bg-[#f0e5c8] border-2 border-[#1f160d] rounded-xl shadow-[4px_4px_0_0_#1f160d] p-12 text-center">
          <h3 className="text-base font-semibold text-[#1f160d]">등록된 통장이 없습니다</h3>
          <p className="mt-2 text-sm text-[#5c4932]">
            사업자 통장, 법인카드 결제 계좌, 개인 생활비 통장을 추가해 출금 흐름을 분리해 관리하세요.
          </p>
          <button
            type="button"
            onClick={onOpenNewAccount}
            className="mt-5 inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-[#f7edd6] bg-[#2d5e34] hover:bg-[#234a28] rounded-lg"
          >
            <Plus className="w-4 h-4" />
            <span>첫 통장 등록하기</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
          {accountStats.map(
            ({ account, amount, count, fixedAmount, topTagName, limitPct, totalLinkedCount }) => {
              const isOver = limitPct !== null && limitPct > 100;
              const isNear = limitPct !== null && limitPct >= 85 && limitPct <= 100;
              const isConfirming = confirmDeleteId === account.id;
              const share = grandTotal > 0 ? Math.round((amount / grandTotal) * 100) : 0;

              return (
                <article
                  key={account.id}
                  className="bg-[#f0e5c8] border-2 border-[#1f160d] rounded-xl shadow-[4px_4px_0_0_#1f160d] overflow-hidden flex flex-col"
                >
                  {/* Restrained 3px top color bar identifying the passbook */}
                  <div className="h-1 w-full" style={{ backgroundColor: account.color }} />

                  <div className="p-4 sm:p-6 flex-1 flex flex-col justify-between space-y-4 sm:space-y-5">
                    {/* Top Row: Name + Actions */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h3 className="text-base font-semibold text-[#1f160d] truncate">
                          {account.name}
                        </h3>
                        <p className="mt-1 text-xs text-[#5c4932]">
                          {account.bankName}
                          {account.lastFour ? ` · 끝자리 ${account.lastFour}` : ''} · {account.purpose}
                        </p>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => onEditAccount(account)}
                          aria-label={`${account.name} 수정`}
                          className="p-1.5 text-[#5c4932] hover:text-[#1f160d] rounded-md transition-colors"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(isConfirming ? null : account.id)}
                          aria-label={`${account.name} 삭제`}
                          className="p-1.5 text-[#5c4932] hover:text-[#7a240c] rounded-md transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Inline Delete Warning */}
                    {isConfirming && (
                      <div className="p-3 bg-[#e2bfb1] border border-[#b83c18] rounded-lg text-xs text-[#7a240c] space-y-2">
                        <p>
                          이 통장을 삭제하면 연결된 지출 내역{' '}
                          <span className="font-mono font-semibold">{totalLinkedCount}건</span>도 함께
                          삭제됩니다. 계속할까요?
                        </p>
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2.5 py-1 text-[#382b1d] hover:text-[#1f160d] font-medium"
                          >
                            취소
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onDeleteAccount(account.id);
                              setConfirmDeleteId(null);
                            }}
                            className="px-3 py-1 bg-[#b83c18] hover:bg-[#993012] text-[#f7edd6] font-medium rounded-md"
                          >
                            통장 삭제
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Outflow Figure & Metadata */}
                    <div>
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-xl sm:text-2xl font-mono font-semibold tabular-nums text-[#1f160d]">
                          {formatKRW(amount)}
                        </span>
                        <span className="text-xs font-mono tabular-nums text-[#5c4932]">
                          전체 지출의 {share}%
                        </span>
                      </div>

                      <div className="mt-2 text-xs text-[#5c4932] flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="font-mono tabular-nums">{count}건 출금</span>
                        <span aria-hidden="true">·</span>
                        <span>고정비 {formatCompactKRW(fixedAmount)}</span>
                        {topTagName && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>최다 태그: {topTagName}</span>
                          </>
                        )}
                      </div>

                      {/* Monthly Cap Bar */}
                      {account.monthlyLimit && selectedMonth !== 'all' && limitPct !== null && (
                        <div className="mt-4">
                          <div className="flex items-center justify-between text-xs mb-1.5">
                            <span className="text-[#5c4932]">
                              월 지출 한도 {formatKRW(account.monthlyLimit)}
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
                              {isOver ? '한도 초과 · ' : isNear ? '한도 주의 · ' : ''}
                              {limitPct}%
                            </span>
                          </div>
                          <div className="w-full h-1.5 bg-[#dfd0a8] rounded-full overflow-hidden">
                            <div
                              className="h-full rounded-full"
                              style={{
                                width: `${Math.min(limitPct, 100)}%`,
                                backgroundColor: isOver
                                  ? '#b83c18'
                                  : isNear
                                  ? '#d99f26'
                                  : account.color,
                              }}
                            />
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Card Footer Actions */}
                    <div className="pt-4 border-t border-[#1f160d]/25 flex items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => onLogExpenseForAccount(account.id)}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-[#7a5009] hover:text-[#633f06] whitespace-nowrap"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>이 통장에서 지출 기록</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onViewAccountLedger(account.id)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-[#4b3b27] hover:text-[#1f160d] whitespace-nowrap"
                      >
                        <span>출금 내역</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </article>
              );
            }
          )}
        </div>
      )}
    </div>
  );
}
