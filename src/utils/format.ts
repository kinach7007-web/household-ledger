import { BankAccount, ExpenseItem, ExpenseTag } from '../types/ledger';

export function formatKRW(amount: number): string {
  return `${Math.round(amount).toLocaleString('ko-KR')}원`;
}

export function formatNumber(amount: number): string {
  return Math.round(amount).toLocaleString('ko-KR');
}

export function formatCompactKRW(amount: number): string {
  if (amount >= 100000000) {
    return `${(amount / 100000000).toFixed(1)}억원`;
  }
  if (amount >= 10000) {
    const man = amount / 10000;
    return `${Number.isInteger(man) ? man.toFixed(0) : man.toFixed(1)}만원`;
  }
  return formatKRW(amount);
}

export function getTodayISO(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getCurrentYearMonth(): string {
  return getTodayISO().slice(0, 7);
}

export function formatMonthLabel(yearMonth: string): string {
  if (yearMonth === 'all') return '전체 기간';
  const [y, m] = yearMonth.split('-');
  return `${y}년 ${Number(m)}월`;
}

export function shiftMonth(yearMonth: string, delta: number): string {
  const [y, m] = yearMonth.split('-').map(Number);
  const date = new Date(y, m - 1 + delta, 1);
  const nextY = date.getFullYear();
  const nextM = String(date.getMonth() + 1).padStart(2, '0');
  return `${nextY}-${nextM}`;
}

export function getDaysInMonth(yearMonth: string): number {
  const [y, m] = yearMonth.split('-').map(Number);
  return new Date(y, m, 0).getDate();
}

export function formatShortDate(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[1]}.${parts[2]}`;
}

export function formatWeekday(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  const names = ['일', '월', '화', '수', '목', '금', '토'];
  return names[date.getDay()] ?? '';
}

export function exportExpensesToCSV(
  expenses: ExpenseItem[],
  accounts: BankAccount[],
  tags: ExpenseTag[],
  filenamePrefix: string
): void {
  const accountMap = new Map(accounts.map((a) => [a.id, a]));
  const tagMap = new Map(tags.map((t) => [t.id, t]));

  const headers = ['날짜', '지출 내용', '금액(원)', '출금 통장', '은행', '지출 구분', '태그', '메모'];
  const escapeCell = (val: string) => {
    const str = val.replace(/"/g, '""');
    return /[",\n]/.test(str) ? `"${str}"` : str;
  };

  const rows = expenses.map((item) => {
    const acc = accountMap.get(item.accountId);
    const tagNames = item.tagIds
      .map((id) => tagMap.get(id)?.name)
      .filter(Boolean)
      .join(', ');
    return [
      item.date,
      item.description,
      String(item.amount),
      acc ? acc.name : '미지정',
      acc ? acc.bankName : '',
      item.expenseType === 'fixed' ? '고정 지출' : '변동 지출',
      tagNames,
      item.memo ?? '',
    ]
      .map(escapeCell)
      .join(',');
  });

  const bom = '\uFEFF';
  const csvContent = bom + [headers.join(','), ...rows].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${filenamePrefix}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
