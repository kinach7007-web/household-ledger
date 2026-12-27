export type AccountPurpose = '사업용' | '개인용' | '세금·고정비' | '카드결제';

export type ExpenseType = 'variable' | 'fixed';

export type ActiveTab = 'overview' | 'ledger' | 'accounts' | 'tags' | 'account' | 'admin';

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  createdAt?: string;
  isSuspended?: boolean;
  suspendedReason?: string;
}

export interface BankAccount {
  id: string;
  name: string;
  bankName: string;
  lastFour?: string;
  purpose: AccountPurpose;
  monthlyLimit?: number;
  color: string;
  createdAt: string;
}

export interface ExpenseTag {
  id: string;
  name: string;
  color: string;
  monthlyTarget?: number;
}

export interface ExpenseItem {
  id: string;
  date: string; // YYYY-MM-DD
  amount: number; // positive integer in KRW
  description: string;
  accountId: string;
  tagIds: string[];
  expenseType: ExpenseType;
  memo?: string;
  createdAt: string;
}

export interface LedgerFilter {
  search: string;
  accountId: string; // 'all' or account id
  tagId: string; // 'all' or tag id
  expenseType: 'all' | ExpenseType;
  sortBy: 'date_desc' | 'date_asc' | 'amount_desc' | 'amount_asc';
}

export interface LedgerSnapshot {
  version: number;
  accounts: BankAccount[];
  tags: ExpenseTag[];
  expenses: ExpenseItem[];
}
