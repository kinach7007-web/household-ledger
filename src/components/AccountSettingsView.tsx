import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  LogOut,
  UploadCloud,
  Trash2,
  Copy,
  Check,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { translateAuthError } from '../lib/firebase';
import { ExpenseItem, LedgerSnapshot } from '../types/ledger';
import { formatKRW } from '../utils/format';
import { ReminderSettingsCard } from './ReminderSettingsCard';

interface AccountSettingsViewProps {
  expenses: ExpenseItem[];
  legacyBackup: LedgerSnapshot | null;
  onImportLegacy: () => Promise<void>;
  onDismissLegacy: () => void;
  onShowToast: (msg: string) => void;
}

export function AccountSettingsView({
  expenses,
  legacyBackup,
  onImportLegacy,
  onDismissLegacy,
  onShowToast,
}: AccountSettingsViewProps) {
  const {
    user,
    profile,
    updateDisplayName,
    changePassword,
    logout,
    deleteAccountWithData,
  } = useAuth();

  // Display name edit
  const [nameInput, setNameInput] = useState(profile?.displayName ?? user?.displayName ?? '');
  const [nameSaving, setNameSaving] = useState(false);
  const [nameError, setNameError] = useState('');
  const [nameNotice, setNameNotice] = useState('');

  // Password change
  const [currPwd, setCurrPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [newPwdConfirm, setNewPwdConfirm] = useState('');
  const [pwdSaving, setPwdSaving] = useState(false);
  const [pwdError, setPwdError] = useState('');
  const [pwdNotice, setPwdNotice] = useState('');

  // Legacy import
  const [importing, setImporting] = useState(false);

  // Account deletion
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deletePwd, setDeletePwd] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [copiedUid, setCopiedUid] = useState(false);

  const handleCopyUid = async () => {
    if (!user?.uid) return;
    try {
      await navigator.clipboard.writeText(user.uid);
      setCopiedUid(true);
      onShowToast('내 계정 ID(UID)를 복사했습니다.');
      window.setTimeout(() => setCopiedUid(false), 1800);
    } catch {
      onShowToast('복사에 실패했습니다. ID를 직접 선택해 복사해 주세요.');
    }
  };

  const createdDateLabel = profile?.createdAt
    ? new Date(profile.createdAt).toLocaleDateString('ko-KR')
    : '확인됨';

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    setNameError('');
    setNameNotice('');
    const trimmed = nameInput.trim();
    if (!trimmed || trimmed.length > 40) {
      setNameError('표시 이름은 1~40자로 입력해 주세요.');
      return;
    }
    setNameSaving(true);
    try {
      await updateDisplayName(trimmed);
      setNameNotice('이름을 변경했습니다.');
      onShowToast('회원 이름을 변경했습니다.');
    } catch (err) {
      setNameError(translateAuthError(err));
    } finally {
      setNameSaving(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwdError('');
    setPwdNotice('');
    if (!currPwd) {
      setPwdError('현재 비밀번호를 입력해 주세요.');
      return;
    }
    if (newPwd.length < 6) {
      setPwdError('새 비밀번호는 6자 이상으로 입력해 주세요.');
      return;
    }
    if (newPwd !== newPwdConfirm) {
      setPwdError('새 비밀번호와 확인 값이 일치하지 않습니다.');
      return;
    }
    setPwdSaving(true);
    try {
      await changePassword(currPwd, newPwd);
      setCurrPwd('');
      setNewPwd('');
      setNewPwdConfirm('');
      setPwdNotice('비밀번호를 안전하게 변경했습니다.');
      onShowToast('비밀번호를 변경했습니다.');
    } catch (err) {
      setPwdError(translateAuthError(err));
    } finally {
      setPwdSaving(false);
    }
  };

  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setDeleteError('');
    if (!deletePwd) {
      setDeleteError('본인 확인을 위해 현재 비밀번호를 입력해 주세요.');
      return;
    }
    setDeleting(true);
    try {
      await deleteAccountWithData(deletePwd);
    } catch (err) {
      setDeleteError(translateAuthError(err));
      setDeleting(false);
    }
  };

  const legacyTotal = legacyBackup
    ? legacyBackup.expenses.reduce((sum, item) => sum + item.amount, 0)
    : 0;

  return (
    <div className="space-y-4 sm:space-y-6 max-w-3xl">
      {/* Account Summary Card */}
      <section className="bg-[#f0e5c8] border-2 border-[#1f160d] rounded-xl shadow-[4px_4px_0_0_#1f160d] p-4 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-[#1f160d]">
              {profile?.displayName ?? user?.displayName ?? '회원'}
            </h2>
            <p className="mt-1 text-sm font-mono text-[#4b3b27]">{user?.email}</p>
            <p className="mt-1.5 text-xs text-[#5c4932]">
              이메일 인증 완료 · 가입일 {createdDateLabel} · PC·휴대폰 실시간 동기화
            </p>
          </div>
          <button
            type="button"
            onClick={() => void logout()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#382b1d] bg-[#f5ecd4] hover:bg-[#d6c598] border border-[#1f160d]/75 rounded-lg transition-colors whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5 text-[#5c4932]" />
            <span>로그아웃</span>
          </button>
        </div>

        {user?.uid && (
          <div className="pt-3 border-t border-[#1f160d]/25 flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-medium text-[#5c4932]">내 계정 ID (UID)</div>
              <div className="text-xs font-mono text-[#382b1d] break-all">{user.uid}</div>
            </div>
            <button
              type="button"
              onClick={() => void handleCopyUid()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#4b3b27] bg-[#f5ecd4] hover:bg-[#d6c598] border border-[#1f160d]/75 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              {copiedUid ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[#214a27]" />
                  <span>복사됨</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-[#5c4932]" />
                  <span>UID 복사</span>
                </>
              )}
            </button>
          </div>
        )}
      </section>

      {/* Legacy localStorage Migration Card */}
      {legacyBackup && (
        <section className="bg-[#f0e5c8] border border-[#2d5e34] rounded-xl p-4 sm:p-6 space-y-3">
          <div className="flex items-start gap-3">
            <UploadCloud className="w-5 h-5 text-[#7a5009] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-[#1f160d]">
                이전 브라우저에 저장된 지출 내역이 있습니다
              </h3>
              <p className="text-xs text-[#4b3b27] leading-relaxed">
                통장 <strong className="font-mono">{legacyBackup.accounts.length}개</strong> ·
                태그 <strong className="font-mono">{legacyBackup.tags.length}개</strong> ·
                지출 내역 <strong className="font-mono">{legacyBackup.expenses.length}건</strong>{' '}
                (총 합계{' '}
                <strong className="font-mono text-[#1f160d]">
                  {formatKRW(legacyTotal)}
                </strong>
                )
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-[#1f160d]/25">
            <button
              type="button"
              onClick={onDismissLegacy}
              disabled={importing}
              className="px-3 py-1.5 text-xs font-medium text-[#5c4932] hover:text-[#1f160d]"
            >
              가져오지 않음
            </button>
            <button
              type="button"
              disabled={importing}
              onClick={async () => {
                setImporting(true);
                try {
                  await onImportLegacy();
                } finally {
                  setImporting(false);
                }
              }}
              className="px-4 py-2 text-xs font-medium text-[#f7edd6] bg-[#2d5e34] hover:bg-[#234a28] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
            >
              {importing ? '가져오는 중...' : '내 계정 장부로 가져오기'}
            </button>
          </div>
        </section>
      )}

      {/* Periodic Writing Reminder Settings */}
      <ReminderSettingsCard expenses={expenses} onShowToast={onShowToast} />

      {/* Profile Display Name Update */}
      <section className="bg-[#f0e5c8] border-2 border-[#1f160d] rounded-xl shadow-[4px_4px_0_0_#1f160d] p-4 sm:p-6 space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-[#1f160d]">회원 이름 변경</h3>
          <p className="text-xs text-[#5c4932] mt-0.5">
            앱 화면 좌측과 내 계정 정보에 표시될 이름입니다.
          </p>
        </div>

        {nameError && (
          <div className="px-3.5 py-2.5 text-xs font-medium text-[#7a240c] bg-[#e2bfb1] border border-[#b83c18] rounded-lg flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{nameError}</span>
          </div>
        )}
        {nameNotice && (
          <div className="px-3.5 py-2.5 text-xs font-medium text-[#18381d] bg-[#c8d8bd] border border-[#2d5e34] rounded-lg flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{nameNotice}</span>
          </div>
        )}

        <form onSubmit={handleSaveName} className="flex flex-col sm:flex-row sm:flex-wrap sm:items-end gap-3">
          <div className="w-full sm:flex-1 sm:min-w-[220px]">
            <label htmlFor="settings-name" className="block text-xs font-medium text-[#382b1d] mb-1.5">
              표시 이름
            </label>
            <input
              id="settings-name"
              type="text"
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              maxLength={40}
              className="w-full px-3.5 py-2 text-sm text-[#1f160d] bg-[#f0e5c8] border border-[#1f160d] rounded-lg focus:border-[#1f160d] focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={nameSaving}
            className="w-full sm:w-auto px-4 py-2.5 sm:py-2 text-sm font-medium text-[#f7edd6] bg-[#2d5e34] hover:bg-[#234a28] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
          >
            {nameSaving ? '저장 중...' : '이름 저장'}
          </button>
        </form>
      </section>

      {/* Password Change */}
      <section className="bg-[#f0e5c8] border-2 border-[#1f160d] rounded-xl shadow-[4px_4px_0_0_#1f160d] p-4 sm:p-6 space-y-4">
        <div>
          <h3 className="text-sm font-semibold text-[#1f160d]">비밀번호 변경</h3>
          <p className="text-xs text-[#5c4932] mt-0.5">
            보안을 위해 현재 비밀번호를 먼저 확인합니다.
          </p>
        </div>

        {pwdError && (
          <div className="px-3.5 py-2.5 text-xs font-medium text-[#7a240c] bg-[#e2bfb1] border border-[#b83c18] rounded-lg flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{pwdError}</span>
          </div>
        )}
        {pwdNotice && (
          <div className="px-3.5 py-2.5 text-xs font-medium text-[#18381d] bg-[#c8d8bd] border border-[#2d5e34] rounded-lg flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{pwdNotice}</span>
          </div>
        )}

        <form onSubmit={handleChangePassword} className="space-y-4">
          <div>
            <label htmlFor="pwd-curr" className="block text-xs font-medium text-[#382b1d] mb-1.5">
              현재 비밀번호
            </label>
            <input
              id="pwd-curr"
              type="password"
              autoComplete="current-password"
              value={currPwd}
              onChange={(e) => setCurrPwd(e.target.value)}
              className="w-full px-3.5 py-2 text-sm text-[#1f160d] bg-[#f0e5c8] border border-[#1f160d] rounded-lg focus:border-[#1f160d] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="pwd-new" className="block text-xs font-medium text-[#382b1d] mb-1.5">
                새 비밀번호
              </label>
              <input
                id="pwd-new"
                type="password"
                autoComplete="new-password"
                value={newPwd}
                onChange={(e) => setNewPwd(e.target.value)}
                placeholder="6자 이상"
                minLength={6}
                className="w-full px-3.5 py-2 text-sm text-[#1f160d] bg-[#f0e5c8] border border-[#1f160d] rounded-lg focus:border-[#1f160d] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="pwd-new-confirm"
                className="block text-xs font-medium text-[#382b1d] mb-1.5"
              >
                새 비밀번호 확인
              </label>
              <input
                id="pwd-new-confirm"
                type="password"
                autoComplete="new-password"
                value={newPwdConfirm}
                onChange={(e) => setNewPwdConfirm(e.target.value)}
                minLength={6}
                className="w-full px-3.5 py-2 text-sm text-[#1f160d] bg-[#f0e5c8] border border-[#1f160d] rounded-lg focus:border-[#1f160d] focus:outline-none"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={pwdSaving}
              className="px-4 py-2 text-sm font-medium text-[#f7edd6] bg-[#2d5e34] hover:bg-[#234a28] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
            >
              {pwdSaving ? '변경 중...' : '비밀번호 변경'}
            </button>
          </div>
        </form>
      </section>

      {/* Account Deletion */}
      <section className="bg-[#f0e5c8] border-2 border-[#1f160d] rounded-xl shadow-[4px_4px_0_0_#1f160d] p-4 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-[#1f160d]">회원 탈퇴</h3>
            <p className="text-xs text-[#5c4932] mt-0.5">
              탈퇴 시 계정에 저장된 모든 통장·태그·지출 내역이 영구 삭제되며 복구할 수 없습니다.
            </p>
          </div>
          {!showDeleteConfirm && (
            <button
              type="button"
              onClick={() => {
                setShowDeleteConfirm(true);
                setDeleteError('');
                setDeletePwd('');
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#962f12] bg-[#f0e5c8] hover:bg-[#d5aa99] border border-[#b83c18] rounded-lg transition-colors whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>회원 탈퇴</span>
            </button>
          )}
        </div>

        {showDeleteConfirm && (
          <form
            onSubmit={handleDeleteAccount}
            className="p-4 bg-[#e2bfb1] border border-[#b83c18] rounded-lg space-y-3"
          >
            <p className="text-xs text-[#7a240c] leading-relaxed">
              정말 탈퇴하시겠습니까? 삭제 전 필요하다면 좌측 하단의 <strong>백업 저장</strong>을 먼저
              진행해 주세요. 계속하려면 현재 비밀번호를 입력해 주세요.
            </p>

            {deleteError && (
              <div className="text-xs font-medium text-[#7a240c]">{deleteError}</div>
            )}

            <input
              type="password"
              value={deletePwd}
              onChange={(e) => setDeletePwd(e.target.value)}
              placeholder="현재 비밀번호 입력"
              autoComplete="current-password"
              className="w-full px-3 py-2 text-sm text-[#1f160d] bg-[#f0e5c8] border border-[#b83c18] rounded-lg focus:border-[#b83c18] focus:outline-none"
            />

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowDeleteConfirm(false)}
                disabled={deleting}
                className="px-3 py-1.5 text-xs font-medium text-[#382b1d] hover:text-[#1f160d]"
              >
                취소
              </button>
              <button
                type="submit"
                disabled={deleting}
                className="px-4 py-1.5 text-xs font-medium text-[#f7edd6] bg-[#b83c18] hover:bg-[#993012] disabled:opacity-50 rounded-lg"
              >
                {deleting ? '삭제 중...' : '영구 탈퇴 확인'}
              </button>
            </div>
          </form>
        )}
      </section>
    </div>
  );
}
