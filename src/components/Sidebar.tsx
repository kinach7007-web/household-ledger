import React, { useRef } from 'react';
import {
  LayoutDashboard,
  ListOrdered,
  Landmark,
  Tags,
  UserRound,
  Shield,
  LogOut,
  Plus,
  Download,
  Upload,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { ActiveTab, BankAccount } from '../types/ledger';
import { formatCompactKRW } from '../utils/format';
import { PWAInstallButton } from './PWAInstallButton';

interface SidebarProps {
  activeTab: ActiveTab;
  onSelectTab: (tab: ActiveTab) => void;
  accounts: BankAccount[];
  accountMonthTotals: Map<string, number>;
  activeAccountFilter: string;
  onQuickSelectAccount: (accountId: string) => void;
  onOpenNewAccount: () => void;
  onExportJSON: () => void;
  onImportJSON: (text: string) => void;
  onResetSample: () => void;
  onClearExpenses: () => void;
  userName: string;
  userEmail: string;
  isAdmin?: boolean;
  onLogout: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_ITEMS: { id: ActiveTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'overview', label: '지출 현황', icon: LayoutDashboard },
  { id: 'ledger', label: '지출 내역', icon: ListOrdered },
  { id: 'accounts', label: '통장 관리', icon: Landmark },
  { id: 'tags', label: '태그 분석', icon: Tags },
  { id: 'account', label: '내 계정', icon: UserRound },
];

export function Sidebar({
  activeTab,
  onSelectTab,
  accounts,
  accountMonthTotals,
  activeAccountFilter,
  onQuickSelectAccount,
  onOpenNewAccount,
  onExportJSON,
  onImportJSON,
  onResetSample,
  onClearExpenses,
  userName,
  userEmail,
  isAdmin = false,
  onLogout,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const navItems = isAdmin
    ? [...NAV_ITEMS, { id: 'admin' as ActiveTab, label: '관리자', icon: Shield }]
    : NAV_ITEMS;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onImportJSON(reader.result);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[#e7d8b4] border-r-2 border-[#1f160d] w-64 select-none">
      {/* iOS PWA status-bar safe area spacer + vintage tri-color stripe */}
      <div className="pt-safe bg-[#284a2f] shrink-0 lg:hidden" aria-hidden="true" />
      <div className="h-[6px] w-full reggae-stripe shrink-0" aria-hidden="true" />
      {/* Brand header - single element wordmark */}
      <div className="h-16 px-6 flex items-center justify-between border-b border-[#1f160d]/75 shrink-0">
        <button
          type="button"
          onClick={() => {
            onSelectTab('overview');
            onCloseMobile();
          }}
          className="text-lg font-bold tracking-tight text-[#1f160d] whitespace-nowrap shrink-0 text-left"
        >
          지출장부
        </button>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="메뉴 닫기"
          className="lg:hidden p-2 -mr-2 text-[#5c4932] hover:text-[#1f160d] rounded-md"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Main Navigation */}
      <nav aria-label="주 메뉴" className="px-3 py-4 space-y-1">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelectTab(item.id);
                onCloseMobile();
              }}
              className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                isActive
                  ? 'bg-[#2d5e34] text-[#f7edd6]'
                  : 'text-[#4b3b27] hover:bg-[#d6c598] hover:text-[#1f160d]'
              }`}
            >
              <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-[#f7edd6]' : 'text-[#5c4932]'}`} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Divider */}
      <div className="mx-4 border-t border-[#1f160d]/75" />

      {/* Registered Accounts Quick Filter List */}
      <div className="flex-1 overflow-y-auto px-3 py-4">
        <div className="flex items-center justify-between px-3 mb-2">
          <span className="text-xs font-semibold text-[#5c4932]">등록 통장</span>
          <button
            type="button"
            onClick={() => {
              onOpenNewAccount();
              onCloseMobile();
            }}
            className="inline-flex items-center gap-1 text-xs font-medium text-[#7a5009] hover:text-[#633f06] whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>추가</span>
          </button>
        </div>

        {accounts.length === 0 ? (
          <div className="px-3 py-4 text-xs text-[#5c4932]">
            등록된 통장이 없습니다.
          </div>
        ) : (
          <ul className="space-y-0.5">
            {accounts.map((acc) => {
              const spent = accountMonthTotals.get(acc.id) ?? 0;
              const isSelected = activeTab === 'ledger' && activeAccountFilter === acc.id;
              return (
                <li key={acc.id}>
                  <button
                    type="button"
                    onClick={() => {
                      onQuickSelectAccount(acc.id);
                      onCloseMobile();
                    }}
                    className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-left transition-colors ${
                      isSelected
                        ? 'bg-[#dfd0a8] text-[#1f160d] font-medium'
                        : 'text-[#4b3b27] hover:bg-[#e8d9b5] hover:text-[#1f160d]'
                    }`}
                  >
                    <div className="min-w-0 flex items-center gap-2">
                      <span
                        className="w-2 h-2 rounded-xs shrink-0"
                        style={{ backgroundColor: acc.color }}
                        aria-hidden="true"
                      />
                      <span className="text-xs truncate">{acc.name}</span>
                    </div>
                    <span className="text-xs font-mono tabular-nums text-[#5c4932] shrink-0">
                      {spent > 0 ? formatCompactKRW(spent) : '0원'}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Data Utilities Footer */}
      <div className="p-4 border-t border-[#1f160d]/75 space-y-2 shrink-0">
        <PWAInstallButton compact />
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onExportJSON}
            className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium text-[#382b1d] bg-[#f5ecd4] hover:bg-[#d6c598] border border-[#1f160d]/75 rounded-md transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 text-[#5c4932]" />
            <span>백업 저장</span>
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-medium text-[#382b1d] bg-[#f5ecd4] hover:bg-[#d6c598] border border-[#1f160d]/75 rounded-md transition-colors whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5 text-[#5c4932]" />
            <span>복원</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json"
            onChange={handleFileChange}
            className="hidden"
          />
        </div>
        <div className="flex items-center justify-between pt-1 text-xs text-[#5c4932]">
          <button
            type="button"
            onClick={onClearExpenses}
            className="inline-flex items-center gap-1 hover:text-[#7a240c] transition-colors whitespace-nowrap"
          >
            <Trash2 className="w-3 h-3" />
            <span>내역 비우기</span>
          </button>
          <button
            type="button"
            onClick={onResetSample}
            className="inline-flex items-center gap-1 hover:text-[#1f160d] transition-colors whitespace-nowrap"
          >
            <RotateCcw className="w-3 h-3" />
            <span>샘플 복구</span>
          </button>
        </div>

        <div className="pt-3 mt-2 border-t border-[#1f160d]/25 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              onSelectTab('account');
              onCloseMobile();
            }}
            className="min-w-0 text-left group"
          >
            <div className="text-xs font-semibold text-[#1f160d] group-hover:text-[#7a5009] truncate">
              {userName}
            </div>
            <div className="text-xs font-mono text-[#5c4932] truncate">
              {userEmail}
            </div>
          </button>
          <button
            type="button"
            onClick={onLogout}
            aria-label="로그아웃"
            title="로그아웃"
            className="p-1.5 text-[#5c4932] hover:text-[#1f160d] rounded-md transition-colors shrink-0"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop fixed sidebar */}
      <aside className="hidden lg:block shrink-0 h-screen sticky top-0">
        {sidebarContent}
      </aside>

      {/* Mobile slide-over drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#1f160d]/55"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full">{sidebarContent}</div>
        </div>
      )}
    </>
  );
}
