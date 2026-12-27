import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Ban,
  Bell,
  Camera,
  ChevronLeft,
  ChevronRight,
  Landmark,
  LayoutDashboard,
  ListOrdered,
  LogOut,
  Menu,
  Plus,
  Tags,
  UploadCloud,
  UserRound,
} from 'lucide-react';
import { useAuth } from './contexts/AuthContext';
import { useLedgerStore } from './hooks/useLedgerStore';
import {
  ActiveTab,
  BankAccount,
  ExpenseItem,
  ExpenseTag,
  LedgerFilter,
} from './types/ledger';
import {
  formatKRW,
  formatMonthLabel,
  getCurrentYearMonth,
  getTodayISO,
  shiftMonth,
} from './utils/format';
import {
  getCurrentHHMM,
  getReminderStatus,
  supportsWebNotification,
} from './utils/reminder';
import { registerAppServiceWorker } from './utils/push';
import { OfflineIndicator } from './components/OfflineIndicator';
import { AuthScreen } from './components/AuthScreen';
import { AccountSettingsView } from './components/AccountSettingsView';
import { AdminView } from './components/AdminView';
import { Sidebar } from './components/Sidebar';
import { OverviewView } from './components/OverviewView';
import { LedgerView } from './components/LedgerView';
import { AccountsView } from './components/AccountsView';
import { TagsView } from './components/TagsView';
import { ExpenseModal } from './components/ExpenseModal';
import { AccountModal } from './components/AccountModal';
import { TagModal } from './components/TagModal';

const TAB_LABELS: Record<ActiveTab, string> = {
  overview: '지출 현황',
  ledger: '지출 내역',
  accounts: '통장 관리',
  tags: '태그 분석',
  account: '내 계정',
  admin: '관리자',
};

const MOBILE_NAV_ITEMS: {
  id: ActiveTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'overview', label: '현황', icon: LayoutDashboard },
  { id: 'ledger', label: '내역', icon: ListOrdered },
  { id: 'accounts', label: '통장', icon: Landmark },
  { id: 'tags', label: '태그', icon: Tags },
  { id: 'account', label: '계정', icon: UserRound },
];

const INITIAL_FILTER: LedgerFilter = {
  search: '',
  accountId: 'all',
  tagId: 'all',
  expenseType: 'all',
  sortBy: 'date_desc',
};

export default function App() {
  const {
    user,
    profile,
    authReady,
    isVerified,
    isAdmin,
    isSuspended,
    suspendedReason,
    dismissReminderToday,
    logout,
  } = useAuth();
  const store = useLedgerStore(user?.uid ?? null, authReady && isVerified && !isSuspended);

  const [activeTab, setActiveTab] = useState<ActiveTab>('overview');
  const [selectedMonth, setSelectedMonth] = useState<string>(() => getCurrentYearMonth());
  const [lastSpecificMonth, setLastSpecificMonth] = useState<string>(() => getCurrentYearMonth());
  const [filter, setFilter] = useState<LedgerFilter>(INITIAL_FILTER);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [importingLegacy, setImportingLegacy] = useState(false);

  // Modals
  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<ExpenseItem | null>(null);
  const [expenseDefaultAccountId, setExpenseDefaultAccountId] = useState<string | undefined>(
    undefined
  );
  const [initialPhotoFiles, setInitialPhotoFiles] = useState<File[] | null>(null);
  const quickPhotoInputRef = React.useRef<HTMLInputElement | null>(null);

  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<BankAccount | null>(null);

  const [tagModalOpen, setTagModalOpen] = useState(false);
  const [editingTag, setEditingTag] = useState<ExpenseTag | null>(null);

  // Confirm modal for bulk sidebar actions (avoiding window.confirm)
  const [confirmAction, setConfirmAction] = useState<'clear' | 'reset' | null>(null);

  // Subtle transient toast
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    window.setTimeout(() => {
      setToastMessage((curr) => (curr === msg ? null : curr));
    }, 2800);
  }, []);

  // Filtered expenses by selected month
  const monthExpenses = useMemo(() => {
    if (selectedMonth === 'all') return store.expenses;
    return store.expenses.filter((item) => item.date.startsWith(selectedMonth));
  }, [store.expenses, selectedMonth]);

  // Previous month total for MoM comparison
  const prevMonthTotal = useMemo(() => {
    if (selectedMonth === 'all') return 0;
    const prev = shiftMonth(selectedMonth, -1);
    return store.expenses
      .filter((item) => item.date.startsWith(prev))
      .reduce((sum, item) => sum + item.amount, 0);
  }, [store.expenses, selectedMonth]);

  // Per-account totals for sidebar display
  const accountMonthTotals = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of monthExpenses) {
      map.set(item.accountId, (map.get(item.accountId) ?? 0) + item.amount);
    }
    return map;
  }, [monthExpenses]);

  const legacyTotal = useMemo(
    () =>
      store.legacyBackup
        ? store.legacyBackup.expenses.reduce((sum, item) => sum + item.amount, 0)
        : 0,
    [store.legacyBackup]
  );

  const todayISO = getTodayISO();
  const reminderSettings = profile?.reminderSettings;

  useEffect(() => {
    void registerAppServiceWorker();
  }, []);
  const reminderStatus = useMemo(
    () => getReminderStatus(reminderSettings, store.expenses, todayISO),
    [reminderSettings, store.expenses, todayISO]
  );

  // Foreground browser notification check (strictly guarded for iOS Safari)
  useEffect(() => {
    if (!authReady || !isVerified || isSuspended || store.loading) return;
    if (!user?.uid || !reminderSettings?.enabled || !reminderStatus.isOverdue) return;
    if (!supportsWebNotification() || Notification.permission !== 'granted') return;

    const storageKey = `jichul_last_notified_${user.uid}`;
    const checkAndNotify = () => {
      const currentToday = getTodayISO();
      if (getCurrentHHMM() < reminderSettings.time) return;
      try {
        if (localStorage.getItem(storageKey) === currentToday) return;
        new Notification('지출장부 작성 알림', {
          body: reminderStatus.headline || '오늘 사용한 지출 내역을 기록해 보세요.',
        });
        localStorage.setItem(storageKey, currentToday);
      } catch {
        // Ignore browser notification restrictions on unsupported mobile contexts
      }
    };

    checkAndNotify();
    const timer = window.setInterval(checkAndNotify, 60000);
    return () => window.clearInterval(timer);
  }, [
    authReady,
    isVerified,
    isSuspended,
    store.loading,
    user?.uid,
    reminderSettings?.enabled,
    reminderSettings?.time,
    reminderStatus.isOverdue,
    reminderStatus.headline,
  ]);

  // Auth loading state
  if (!authReady) {
    return (
      <div className="min-h-screen bg-transparent flex items-center justify-center p-6">
        <div className="px-5 py-3 text-sm font-semibold text-[#f0dfc0] bg-[#1f160d] border-2 border-[#d99f26] rounded-lg shadow-[4px_4px_0_0_#b83c18]">
          로그인 상태를 확인하는 중...
        </div>
      </div>
    );
  }

  // Unauthenticated or unverified email gate
  if (!user || !isVerified) {
    return <AuthScreen />;
  }

  // Suspended user gate (database access is also blocked by firestore.rules)
  if (isSuspended) {
    return (
      <div className="min-h-screen bg-[#f5ecd4] flex flex-col items-center justify-center p-4">
        <div className="w-full max-w-md bg-[#f0e5c8] border-2 border-[#1f160d] rounded-xl shadow-[4px_4px_0_0_#1f160d] p-8 text-center space-y-5">
          <div className="w-11 h-11 rounded-lg bg-[#e2bfb1] text-[#962f12] flex items-center justify-center mx-auto">
            <Ban className="w-5 h-5" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-lg font-bold tracking-tight text-[#1f160d]">
              계정 이용이 정지되었습니다
            </h1>
            <p className="text-xs text-[#4b3b27] leading-relaxed">
              <strong className="font-mono text-[#1f160d]">{user.email}</strong> 계정은 관리자에
              의해 일시 정지된 상태입니다. 기존 저장 데이터는 삭제되지 않고 그대로 보관됩니다.
            </p>
            {suspendedReason && (
              <div className="mt-3 px-3.5 py-2.5 text-xs text-[#7a240c] bg-[#e2bfb1] border border-[#b83c18] rounded-lg text-left">
                <strong>정지 사유:</strong> {suspendedReason}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => void logout()}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-[#f7edd6] bg-[#2d5e34] hover:bg-[#234a28] rounded-lg transition-colors"
          >
            <LogOut className="w-4 h-4" />
            <span>로그아웃</span>
          </button>
        </div>
      </div>
    );
  }

  const effectiveTab: ActiveTab = activeTab === 'admin' && !isAdmin ? 'overview' : activeTab;

  const handleStepMonth = (delta: number) => {
    const base = selectedMonth === 'all' ? lastSpecificMonth : selectedMonth;
    const next = shiftMonth(base, delta);
    setSelectedMonth(next);
    setLastSpecificMonth(next);
  };

  const handleToggleAllPeriod = () => {
    if (selectedMonth === 'all') {
      setSelectedMonth(lastSpecificMonth);
    } else {
      setLastSpecificMonth(selectedMonth);
      setSelectedMonth('all');
    }
  };

  const handleNavigateLedger = (preset?: { accountId?: string; tagId?: string }) => {
    if (preset) {
      setFilter({
        ...INITIAL_FILTER,
        accountId: preset.accountId ?? 'all',
        tagId: preset.tagId ?? 'all',
      });
    }
    setActiveTab('ledger');
  };

  const handleQuickSelectAccount = (accountId: string) => {
    setFilter({
      ...INITIAL_FILTER,
      accountId,
    });
    setActiveTab('ledger');
  };

  const openNewExpenseModal = (defaultAccId?: string) => {
    setEditingExpense(null);
    setExpenseDefaultAccountId(defaultAccId);
    setInitialPhotoFiles(null);
    setExpenseModalOpen(true);
  };

  const handleTriggerQuickPhoto = () => {
    quickPhotoInputRef.current?.click();
  };

  const handleQuickPhotoSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;
    setEditingExpense(null);
    setExpenseDefaultAccountId(undefined);
    setInitialPhotoFiles(files);
    setExpenseModalOpen(true);
  };

  const handleSaveExpense = async (
    payload: Omit<ExpenseItem, 'id' | 'createdAt'>,
    editingId?: string
  ) => {
    try {
      if (editingId) {
        await store.updateExpense(editingId, payload);
        showToast('지출 내역을 수정했습니다.');
      } else {
        await store.addExpense(payload);
        const expMonth = payload.date.slice(0, 7);
        if (selectedMonth !== 'all' && expMonth !== selectedMonth) {
          setSelectedMonth(expMonth);
          setLastSpecificMonth(expMonth);
        }
        showToast('새 지출을 기록했습니다.');
      }
    } catch {
      showToast('저장에 실패했습니다. 다시 시도해 주세요.');
    }
  };

  const handleSaveExpensesBatch = async (
    payloads: Omit<ExpenseItem, 'id' | 'createdAt'>[]
  ) => {
    if (payloads.length === 0) return;
    try {
      const created = await store.addExpensesBatch(payloads);
      const totalAmount = created.reduce((sum, item) => sum + item.amount, 0);

      if (selectedMonth !== 'all') {
        const hasAnyInSelected = created.some((item) => item.date.startsWith(selectedMonth));
        if (!hasAnyInSelected) {
          const latestMonth = [...created]
            .map((item) => item.date.slice(0, 7))
            .sort()
            .pop();
          if (latestMonth) {
            setSelectedMonth(latestMonth);
            setLastSpecificMonth(latestMonth);
          }
        }
      }

      showToast(`${created.length}건(총 ${formatKRW(totalAmount)})을 일괄 기록했습니다.`);
    } catch {
      showToast('일괄 저장에 실패했습니다. 다시 시도해 주세요.');
    }
  };

  const handleDeleteExpense = async (id: string) => {
    try {
      await store.deleteExpense(id);
      showToast('지출 내역을 삭제했습니다.');
    } catch {
      showToast('삭제에 실패했습니다.');
    }
  };

  const handleSaveAccount = async (
    payload: Omit<BankAccount, 'id' | 'createdAt'>,
    editingId?: string
  ) => {
    try {
      if (editingId) {
        await store.updateAccount(editingId, payload);
        showToast('통장 정보를 수정했습니다.');
      } else {
        const created = await store.addAccount(payload);
        setExpenseDefaultAccountId(created.id);
        showToast(`'${created.name}' 통장을 추가했습니다.`);
      }
    } catch {
      showToast('통장 저장에 실패했습니다.');
    }
  };

  const handleDeleteAccount = async (id: string) => {
    try {
      await store.deleteAccount(id);
      if (filter.accountId === id) {
        setFilter((prev) => ({ ...prev, accountId: 'all' }));
      }
      showToast('통장을 삭제했습니다.');
    } catch {
      showToast('통장 삭제에 실패했습니다.');
    }
  };

  const handleSaveTag = async (payload: Omit<ExpenseTag, 'id'>, editingId?: string) => {
    try {
      if (editingId) {
        await store.updateTag(editingId, payload);
        showToast('태그를 수정했습니다.');
      } else {
        const created = await store.addTag(payload);
        showToast(`'${created.name}' 태그를 추가했습니다.`);
      }
    } catch {
      showToast('태그 저장에 실패했습니다.');
    }
  };

  const handleDeleteTag = async (id: string) => {
    try {
      await store.deleteTag(id);
      if (filter.tagId === id) {
        setFilter((prev) => ({ ...prev, tagId: 'all' }));
      }
      showToast('태그를 삭제했습니다.');
    } catch {
      showToast('태그 삭제에 실패했습니다.');
    }
  };

  const handleImportJSON = async (text: string) => {
    const ok = await store.importBackupJSON(text);
    showToast(ok ? '백업 데이터를 클라우드로 복원했습니다.' : '유효한 백업 JSON 파일이 아닙니다.');
  };

  const handleImportLegacy = async () => {
    setImportingLegacy(true);
    try {
      await store.importLegacyBackup();
      showToast('이전 브라우저 내역을 내 계정으로 가져왔습니다.');
    } catch {
      showToast('데이터 가져오기에 실패했습니다. 다시 시도해 주세요.');
    } finally {
      setImportingLegacy(false);
    }
  };

  const handleLogout = () => {
    void logout();
  };

  // Breadcrumb context label
  const activeAccountLabel =
    activeTab === 'ledger' && filter.accountId !== 'all'
      ? store.accounts.find((a) => a.id === filter.accountId)?.name
      : null;

  const activeTagLabel =
    activeTab === 'ledger' && filter.tagId !== 'all'
      ? store.tags.find((t) => t.id === filter.tagId)?.name
      : null;

  const userDisplayName = profile?.displayName ?? user.displayName ?? user.email?.split('@')[0] ?? '회원';
  const userEmail = profile?.email ?? user.email ?? '';

  return (
    <div className="min-h-screen bg-transparent text-[#1f160d] flex">
      {/* Sidebar */}
      <Sidebar
        activeTab={effectiveTab}
        onSelectTab={(tab) => setActiveTab(tab)}
        accounts={store.accounts}
        accountMonthTotals={accountMonthTotals}
        activeAccountFilter={filter.accountId}
        onQuickSelectAccount={handleQuickSelectAccount}
        onOpenNewAccount={() => {
          setEditingAccount(null);
          setAccountModalOpen(true);
        }}
        onExportJSON={() => {
          store.exportBackupJSON();
          showToast('JSON 백업 파일을 저장했습니다.');
        }}
        onImportJSON={(text) => {
          void handleImportJSON(text);
        }}
        onResetSample={() => setConfirmAction('reset')}
        onClearExpenses={() => setConfirmAction('clear')}
        userName={userDisplayName}
        userEmail={userEmail}
        isAdmin={isAdmin}
        onLogout={handleLogout}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      {/* Main Workspace */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar Contract: Breadcrumb on left, 1 primary CTA on right */}
        <header className="sticky top-0 z-30 bg-[#284a2f] shrink-0">
          <div className="pt-safe bg-[#284a2f]" aria-hidden="true" />
          <div className="h-[6px] w-full reggae-stripe" aria-hidden="true" />
          <div className="h-12 sm:h-16 bg-[#e7d8b4] border-b-2 border-[#1f160d] px-3.5 sm:px-8 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="메뉴 열기"
              className="lg:hidden min-w-[40px] min-h-[40px] -ml-2 flex items-center justify-center text-[#4b3b27] hover:text-[#1f160d] rounded-lg"
            >
              <Menu className="w-5 h-5" />
            </button>

            <nav aria-label="현재 위치" className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-[#5c4932] hidden sm:inline whitespace-nowrap">지출장부</span>
              <span aria-hidden="true" className="text-[#725e43] hidden sm:inline">
                /
              </span>
              <span className="font-semibold text-[#1f160d] whitespace-nowrap">
                {TAB_LABELS[effectiveTab]}
              </span>
              {activeAccountLabel && (
                <>
                  <span aria-hidden="true" className="text-[#725e43]">
                    /
                  </span>
                  <span className="text-[#4b3b27] truncate max-w-[140px]">
                    {activeAccountLabel}
                  </span>
                </>
              )}
              {activeTagLabel && (
                <>
                  <span aria-hidden="true" className="text-[#725e43]">
                    /
                  </span>
                  <span className="text-[#4b3b27] truncate max-w-[120px]">{activeTagLabel}</span>
                </>
              )}
            </nav>
          </div>

          <button
            type="button"
            onClick={() => openNewExpenseModal()}
            className={`${
              effectiveTab === 'account' || effectiveTab === 'admin'
                ? 'inline-flex'
                : 'hidden lg:inline-flex'
            } items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold text-[#f7edd6] bg-[#2d5e34] hover:bg-[#234a28] border-2 border-[#1f160d] shadow-[3px_3px_0_0_#1f160d] active:translate-x-[2px] active:translate-y-[2px] active:shadow-none rounded-lg transition-all whitespace-nowrap shrink-0`}
          >
            <Plus className="w-4 h-4" />
            <span>지출 기록</span>
          </button>
          </div>
        </header>

        {/* Main Content Canvas */}
        <main className="flex-1 w-full max-w-[1240px] mx-auto px-3.5 sm:px-8 pt-3 sm:py-6 pb-32 lg:pb-6 space-y-3.5 sm:space-y-6">
          {/* Legacy Browser Data Migration Banner */}
          {store.legacyBackup && effectiveTab !== 'account' && effectiveTab !== 'admin' && (
            <div className="bg-[#f0e5c8] border-2 border-[#1f160d] rounded-xl shadow-[4px_4px_0_0_#1f160d] p-4 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-start gap-3 min-w-0">
                <UploadCloud className="w-5 h-5 text-[#7a5009] shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[#1f160d]">
                    이전 브라우저에 저장된 내역이 있습니다
                  </div>
                  <div className="text-xs text-[#4b3b27] mt-0.5">
                    통장 {store.legacyBackup.accounts.length}개 · 태그{' '}
                    {store.legacyBackup.tags.length}개 · 지출{' '}
                    {store.legacyBackup.expenses.length}건 (총{' '}
                    <span className="font-mono font-semibold text-[#1f160d]">
                      {formatKRW(legacyTotal)}
                    </span>
                    )
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={store.dismissLegacyBackup}
                  disabled={importingLegacy}
                  className="px-3 py-1.5 text-xs font-medium text-[#5c4932] hover:text-[#1f160d] whitespace-nowrap"
                >
                  닫기
                </button>
                <button
                  type="button"
                  disabled={importingLegacy}
                  onClick={() => void handleImportLegacy()}
                  className="px-3.5 py-2 text-xs font-medium text-[#f7edd6] bg-[#2d5e34] hover:bg-[#234a28] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
                >
                  {importingLegacy ? '가져오는 중...' : '내 계정으로 가져오기'}
                </button>
              </div>
            </div>
          )}

          {/* Smart Overdue Reminder Banner */}
          {!store.loading &&
            reminderStatus.shouldShowBanner &&
            effectiveTab !== 'account' &&
            effectiveTab !== 'admin' && (
              <div className="bg-[#f0e5c8] border border-[#1f160d] rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-start gap-3 min-w-0">
                  <Bell className="w-5 h-5 text-[#7a5009] shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[#1f160d]">
                      지출장부를 작성할 시간입니다
                    </div>
                    <div className="text-xs text-[#4b3b27] mt-0.5">{reminderStatus.headline}</div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      void dismissReminderToday(todayISO).catch(() =>
                        showToast('알림 닫기 저장에 실패했습니다.')
                      );
                    }}
                    className="px-3 py-1.5 text-xs font-medium text-[#5c4932] hover:text-[#1f160d] whitespace-nowrap"
                  >
                    오늘 닫기
                  </button>
                  <button
                    type="button"
                    onClick={() => openNewExpenseModal()}
                    className="px-3.5 py-2 text-xs font-medium text-[#f7edd6] bg-[#2d5e34] hover:bg-[#234a28] rounded-lg transition-colors whitespace-nowrap"
                  >
                    지금 지출 기록
                  </button>
                </div>
              </div>
            )}

          {/* Workspace Period Toolbar */}
          <div
            className={`flex flex-wrap items-center justify-between gap-3 sm:gap-4 ${
              effectiveTab === 'account' || effectiveTab === 'admin' ? 'hidden sm:flex' : ''
            }`}
          >
            <div className="hidden sm:block">
              <h1 className="text-2xl font-bold tracking-tight text-[#d99f26] drop-shadow-[2px_2px_0_#1f160d]">
                {TAB_LABELS[effectiveTab]}
              </h1>
              <p className="text-xs font-medium text-[#f0dfc0] drop-shadow-[1px_1px_0_#1f160d] mt-0.5">
                {effectiveTab === 'overview' &&
                  '수입 항목 없이 오직 출금 흐름과 고정·변동 지출 통제에 집중합니다.'}
                {effectiveTab === 'ledger' &&
                  '통장과 태그, 지출 성격별로 모든 출금 내역을 빠르게 조회하고 정리합니다.'}
                {effectiveTab === 'accounts' &&
                  '사업용·개인용·카드결제 통장을 추가하고 각 통장별 월 출금 한도를 관리합니다.'}
                {effectiveTab === 'tags' &&
                  '태그별 지출 비중과 월 목표 한도를 비교하고 새 태그를 자유롭게 구성합니다.'}
                {effectiveTab === 'account' &&
                  '개인 회원 정보, 비밀번호 변경, 이전 데이터 가져오기 및 계정 탈퇴를 관리합니다.'}
                {effectiveTab === 'admin' &&
                  '가입 회원 현황을 확인하고 앱 이용 정지·해제를 관리합니다.'}
              </p>
            </div>

            {/* Period Selector Controls (hidden on account/admin tabs) */}
            {effectiveTab !== 'account' && effectiveTab !== 'admin' && (
              <div className="flex items-center justify-between sm:justify-start gap-2 w-full sm:w-auto shrink-0">
                <div className="inline-flex items-center flex-1 sm:flex-initial justify-between bg-[#f0e5c8] border-2 border-[#1f160d] shadow-[3px_3px_0_0_#1f160d] rounded-lg p-0.5">
                  <button
                    type="button"
                    onClick={() => handleStepMonth(-1)}
                    aria-label="이전 달"
                    className="p-2 sm:p-1.5 text-[#382b1d] hover:text-[#1f160d] hover:bg-[#e7d8b4] rounded-md transition-colors"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <span className="px-2 sm:px-3 text-sm font-mono font-semibold tabular-nums text-[#1f160d] min-w-[104px] sm:min-w-[108px] text-center whitespace-nowrap">
                    {formatMonthLabel(selectedMonth)}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleStepMonth(1)}
                    aria-label="다음 달"
                    className="p-2 sm:p-1.5 text-[#382b1d] hover:text-[#1f160d] hover:bg-[#e7d8b4] rounded-md transition-colors"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleToggleAllPeriod}
                  className={`px-3.5 py-2.5 sm:py-2 text-xs font-semibold rounded-lg border-2 border-[#1f160d] shadow-[3px_3px_0_0_#1f160d] active:translate-x-[2px] active:translate-y-[2px] active:shadow-none transition-all whitespace-nowrap shrink-0 ${
                    selectedMonth === 'all'
                      ? 'bg-[#d99f26] text-[#1f160d]'
                      : 'bg-[#f0e5c8] text-[#382b1d] hover:bg-[#e7d8b4]'
                  }`}
                >
                  {selectedMonth === 'all' ? '월별 보기' : '전체 기간'}
                </button>
              </div>
            )}
          </div>

          {/* Initial Cloud Load Skeleton */}
          {store.loading && effectiveTab !== 'account' && effectiveTab !== 'admin' ? (
            <div className="space-y-4 animate-pulse">
              <div className="h-28 bg-[#f0e5c8] border-2 border-[#1f160d] rounded-xl shadow-[4px_4px_0_0_#1f160d]" />
              <div className="h-64 bg-[#f0e5c8] border-2 border-[#1f160d] rounded-xl shadow-[4px_4px_0_0_#1f160d]" />
            </div>
          ) : (
            <>
              {effectiveTab === 'overview' && (
                <OverviewView
                  selectedMonth={selectedMonth}
                  monthExpenses={monthExpenses}
                  prevMonthTotal={prevMonthTotal}
                  accounts={store.accounts}
                  tags={store.tags}
                  onNavigateLedger={handleNavigateLedger}
                  onNavigateAccounts={() => setActiveTab('accounts')}
                  onNavigateTags={() => setActiveTab('tags')}
                  onOpenNewExpense={() => openNewExpenseModal()}
                  onEditExpense={(item) => {
                    setEditingExpense(item);
                    setExpenseModalOpen(true);
                  }}
                />
              )}

              {effectiveTab === 'ledger' && (
                <LedgerView
                  selectedMonth={selectedMonth}
                  monthExpenses={monthExpenses}
                  accounts={store.accounts}
                  tags={store.tags}
                  filter={filter}
                  onChangeFilter={setFilter}
                  onOpenNewExpense={() => openNewExpenseModal()}
                  onEditExpense={(item) => {
                    setEditingExpense(item);
                    setExpenseModalOpen(true);
                  }}
                  onDeleteExpense={(id) => {
                    void handleDeleteExpense(id);
                  }}
                />
              )}

              {effectiveTab === 'accounts' && (
                <AccountsView
                  selectedMonth={selectedMonth}
                  accounts={store.accounts}
                  monthExpenses={monthExpenses}
                  allExpenses={store.expenses}
                  tags={store.tags}
                  onOpenNewAccount={() => {
                    setEditingAccount(null);
                    setAccountModalOpen(true);
                  }}
                  onEditAccount={(acc) => {
                    setEditingAccount(acc);
                    setAccountModalOpen(true);
                  }}
                  onDeleteAccount={(id) => {
                    void handleDeleteAccount(id);
                  }}
                  onViewAccountLedger={(accountId) => handleNavigateLedger({ accountId })}
                  onLogExpenseForAccount={(accountId) => openNewExpenseModal(accountId)}
                />
              )}

              {effectiveTab === 'tags' && (
                <TagsView
                  selectedMonth={selectedMonth}
                  accounts={store.accounts}
                  tags={store.tags}
                  monthExpenses={monthExpenses}
                  onOpenNewTag={() => {
                    setEditingTag(null);
                    setTagModalOpen(true);
                  }}
                  onEditTag={(tag) => {
                    setEditingTag(tag);
                    setTagModalOpen(true);
                  }}
                  onDeleteTag={(id) => {
                    void handleDeleteTag(id);
                  }}
                  onViewTagLedger={(tagId, accountId) =>
                    handleNavigateLedger({ tagId, accountId })
                  }
                />
              )}

              {effectiveTab === 'account' && (
                <AccountSettingsView
                  expenses={store.expenses}
                  legacyBackup={store.legacyBackup}
                  onImportLegacy={handleImportLegacy}
                  onDismissLegacy={store.dismissLegacyBackup}
                  onShowToast={showToast}
                />
              )}

              {effectiveTab === 'admin' && isAdmin && (
                <AdminView onShowToast={showToast} />
              )}
            </>
          )}
        </main>
      </div>

      {/* Hidden Synchronous Photo Input for Mobile Thumb-Zone Shortcut */}
      <input
        ref={quickPhotoInputRef}
        type="file"
        accept="image/*"
        multiple
        onChange={handleQuickPhotoSelected}
        className="hidden"
      />

      {/* Expense Modal */}
      <ExpenseModal
        isOpen={expenseModalOpen}
        editingExpense={editingExpense}
        accounts={store.accounts}
        tags={store.tags}
        existingExpenses={store.expenses}
        defaultAccountId={expenseDefaultAccountId}
        initialPhotoFiles={initialPhotoFiles}
        onConsumeInitialPhotos={() => setInitialPhotoFiles(null)}
        onClose={() => {
          setExpenseModalOpen(false);
          setEditingExpense(null);
          setInitialPhotoFiles(null);
        }}
        onSave={(payload, editingId) => {
          void handleSaveExpense(payload, editingId);
        }}
        onSaveBatch={(payloads) => {
          void handleSaveExpensesBatch(payloads);
        }}
        onCreateInlineTag={(name, color) => store.addTag({ name, color })}
        onOpenNewAccount={() => {
          setEditingAccount(null);
          setAccountModalOpen(true);
        }}
      />

      {/* Account Modal */}
      <AccountModal
        isOpen={accountModalOpen}
        editingAccount={editingAccount}
        onClose={() => {
          setAccountModalOpen(false);
          setEditingAccount(null);
        }}
        onSave={(payload, editingId) => {
          void handleSaveAccount(payload, editingId);
        }}
      />

      {/* Tag Modal */}
      <TagModal
        isOpen={tagModalOpen}
        editingTag={editingTag}
        existingNames={store.tags.map((t) => t.name)}
        onClose={() => {
          setTagModalOpen(false);
          setEditingTag(null);
        }}
        onSave={(payload, editingId) => {
          void handleSaveTag(payload, editingId);
        }}
      />

      {/* Bulk Action Confirmation Dialog */}
      {confirmAction && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#1f160d]/55"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-[#f0e5c8] border border-[#1f160d]/75 rounded-t-2xl sm:rounded-xl w-full max-w-sm p-5 sm:p-6 pb-safe shadow-lg space-y-4">
            <h2 className="text-base font-semibold text-[#1f160d]">
              {confirmAction === 'clear'
                ? '모든 지출 내역을 비울까요?'
                : '기본 샘플 데이터로 불러올까요?'}
            </h2>
            <p className="text-xs text-[#4b3b27] leading-relaxed">
              {confirmAction === 'clear'
                ? '등록해 둔 통장과 태그는 그대로 유지되며, 내 계정의 지출 내역만 모두 삭제됩니다.'
                : '현재 내 계정의 통장, 태그, 지출 내역이 초기 사업자 샘플 데이터로 대체됩니다.'}
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="px-3.5 py-2 text-xs font-medium text-[#4b3b27] hover:text-[#1f160d] rounded-lg"
              >
                취소
              </button>
              <button
                type="button"
                onClick={() => {
                  const action = confirmAction;
                  setConfirmAction(null);
                  if (action === 'clear') {
                    void store
                      .clearAllExpenses()
                      .then(() => showToast('지출 내역을 모두 비웠습니다.'))
                      .catch(() => showToast('내역 비우기에 실패했습니다.'));
                  } else {
                    void store
                      .resetToSampleData()
                      .then(() => showToast('샘플 데이터를 불러왔습니다.'))
                      .catch(() => showToast('샘플 데이터 불러오기에 실패했습니다.'));
                  }
                }}
                className={`px-4 py-2 text-xs font-medium text-[#f7edd6] rounded-lg ${
                  confirmAction === 'clear'
                    ? 'bg-[#b83c18] hover:bg-[#993012]'
                    : 'bg-[#2d5e34] hover:bg-[#234a28]'
                }`}
              >
                {confirmAction === 'clear' ? '내역 비우기' : '샘플 불러오기'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Thumb-Zone Quick Actions (Photo Auto-Fill + Direct Record) */}
      {effectiveTab !== 'account' && effectiveTab !== 'admin' && !expenseModalOpen && (
        <div className="lg:hidden fixed right-3.5 bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-30 flex items-center gap-2">
          <button
            type="button"
            onClick={handleTriggerQuickPhoto}
            className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 py-2.5 text-xs font-semibold text-[#1f160d] bg-[#d99f26] hover:bg-[#c28d1e] border-2 border-[#1f160d] rounded-full shadow-[3px_3px_0_0_#1f160d] active:translate-x-[2px] active:translate-y-[2px] active:shadow-none transition-all whitespace-nowrap"
          >
            <Camera className="w-4 h-4 text-[#1f160d] shrink-0" />
            <span>사진 입력</span>
          </button>
          <button
            type="button"
            onClick={() => openNewExpenseModal()}
            className="inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2.5 text-xs font-semibold text-[#f7edd6] bg-[#2d5e34] hover:bg-[#234a28] border-2 border-[#1f160d] rounded-full shadow-[3px_3px_0_0_#1f160d] active:translate-x-[2px] active:translate-y-[2px] active:shadow-none transition-all whitespace-nowrap"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span>기록</span>
          </button>
        </div>
      )}

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="모바일 하단 메뉴"
        className="lg:hidden fixed inset-x-0 bottom-0 z-30 bg-[#e7d8b4] border-t-2 border-[#1f160d] pb-safe"
      >
        <div className="h-[6px] w-full reggae-stripe absolute inset-x-0 top-0 pointer-events-none" aria-hidden="true" />
        <div className="grid grid-cols-5 h-14">
          {MOBILE_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = effectiveTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`flex flex-col items-center justify-center gap-0.5 transition-colors ${
                  isActive ? 'text-[#7a5009]' : 'text-[#5c4932] hover:text-[#1f160d]'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className={`text-xs leading-tight ${isActive ? 'font-semibold' : 'font-medium'}`}>
                  {item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Subtle Toast */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-[calc(7.5rem+env(safe-area-inset-bottom))] lg:bottom-6 left-4 right-4 sm:left-auto sm:right-6 z-50 px-4 py-2.5 text-xs font-medium text-[#f0e5c8] bg-[#1f160d] border-2 border-[#d99f26] rounded-lg shadow-[3px_3px_0_0_#b83c18] text-center sm:text-left"
        >
          {toastMessage}
        </div>
      )}

      <OfflineIndicator />
    </div>
  );
}
