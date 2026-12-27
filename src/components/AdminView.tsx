import React, { useEffect, useMemo, useState } from 'react';
import {
  Timestamp,
  collection,
  deleteField,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  updateDoc,
} from 'firebase/firestore';
import {
  AlertCircle,
  Ban,
  CheckCircle2,
  Lock,
  Search,
  Shield,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';
import { UserProfile } from '../types/ledger';

interface AdminViewProps {
  onShowToast: (msg: string) => void;
}

type StatusFilter = 'all' | 'active' | 'suspended';

function toISOString(val: unknown): string | undefined {
  if (val instanceof Timestamp) {
    return val.toDate().toISOString();
  }
  return undefined;
}

function formatKoreanDate(iso?: string): string {
  if (!iso) return '-';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleDateString('ko-KR', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
}

export function AdminView({ onShowToast }: AdminViewProps) {
  const { user } = useAuth();
  const [members, setMembers] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

  // Suspension dialog state (no window.confirm/alert)
  const [targetMember, setTargetMember] = useState<UserProfile | null>(null);
  const [suspendReason, setSuspendReason] = useState('');
  const [updatingUid, setUpdatingUid] = useState<string | null>(null);

  useEffect(() => {
    const q = query(collection(db, 'users'), limit(300));
    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        const list: UserProfile[] = [];
        snap.forEach((docSnap) => {
          const d = docSnap.data();
          list.push({
            uid: typeof d.uid === 'string' ? d.uid : docSnap.id,
            displayName:
              typeof d.displayName === 'string' && d.displayName.trim()
                ? d.displayName
                : '회원',
            email: typeof d.email === 'string' ? d.email : '',
            createdAt: toISOString(d.createdAt),
            isSuspended: d.isSuspended === true,
            suspendedReason:
              typeof d.suspendedReason === 'string' && d.suspendedReason.trim()
                ? d.suspendedReason
                : undefined,
          });
        });
        // Newest members first (sorted client-side to avoid custom index requirement)
        list.sort((a, b) => {
          const ta = a.createdAt ? Date.parse(a.createdAt) : 0;
          const tb = b.createdAt ? Date.parse(b.createdAt) : 0;
          return tb - ta;
        });
        setMembers(list);
        setErrorMsg('');
        setLoading(false);
      },
      (error) => {
        setLoading(false);
        setErrorMsg('회원 목록을 불러오지 못했습니다. 관리자 권한 설정을 확인해 주세요.');
        try {
          handleFirestoreError(error, OperationType.LIST, 'users');
        } catch {
          // Handled inline so the admin view shows a clear message
        }
      }
    );
    return unsubscribe;
  }, []);

  const stats = useMemo(() => {
    const total = members.length;
    const suspended = members.filter((m) => m.isSuspended).length;
    return {
      total,
      active: total - suspended,
      suspended,
    };
  }, [members]);

  const filteredMembers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return members.filter((m) => {
      if (statusFilter === 'active' && m.isSuspended) return false;
      if (statusFilter === 'suspended' && !m.isSuspended) return false;
      if (!q) return true;
      return (
        m.displayName.toLowerCase().includes(q) ||
        m.email.toLowerCase().includes(q) ||
        m.uid.toLowerCase().includes(q)
      );
    });
  }, [members, search, statusFilter]);

  const handleConfirmSuspend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!targetMember || targetMember.uid === user?.uid) return;

    const cleanReason = suspendReason.trim().slice(0, 100);
    setUpdatingUid(targetMember.uid);
    try {
      await updateDoc(doc(db, 'users', targetMember.uid), {
        isSuspended: true,
        suspendedReason: cleanReason ? cleanReason : deleteField(),
        updatedAt: serverTimestamp(),
      });
      onShowToast(`'${targetMember.displayName}' 회원의 이용을 정지했습니다.`);
      setTargetMember(null);
      setSuspendReason('');
    } catch (error) {
      try {
        handleFirestoreError(error, OperationType.UPDATE, `users/${targetMember.uid}`);
      } catch {
        onShowToast('이용 정지 처리에 실패했습니다. 다시 시도해 주세요.');
      }
    } finally {
      setUpdatingUid(null);
    }
  };

  const handleRestoreMember = async (member: UserProfile) => {
    if (member.uid === user?.uid) return;
    setUpdatingUid(member.uid);
    try {
      await updateDoc(doc(db, 'users', member.uid), {
        isSuspended: false,
        suspendedReason: deleteField(),
        updatedAt: serverTimestamp(),
      });
      onShowToast(`'${member.displayName}' 회원의 이용 정지를 해제했습니다.`);
    } catch (error) {
      try {
        handleFirestoreError(error, OperationType.UPDATE, `users/${member.uid}`);
      } catch {
        onShowToast('이용 정지 해제에 실패했습니다. 다시 시도해 주세요.');
      }
    } finally {
      setUpdatingUid(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Privacy Boundary Notice */}
      <div className="bg-[#f0e5c8] border-2 border-[#1f160d] rounded-xl shadow-[4px_4px_0_0_#1f160d] p-4 flex items-start gap-3">
        <Lock className="w-4 h-4 text-[#5c4932] shrink-0 mt-0.5" />
        <p className="text-xs text-[#4b3b27] leading-relaxed">
          <strong className="font-semibold text-[#1f160d]">프라이버시 보호 원칙 (A안):</strong>{' '}
          금액·데이터 보호를 위해 관리자도 다른 회원의 통장, 태그, 지출 내역은 열람할 수 없으며,
          회원 현황 조회 및 앱 이용 정지·해제만 관리할 수 있습니다.
        </p>
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-3 gap-2.5 sm:gap-4">
        <div className="bg-[#f0e5c8] border-2 border-[#1f160d] rounded-xl shadow-[4px_4px_0_0_#1f160d] p-3.5 sm:p-5">
          <div className="flex items-center justify-between gap-1">
            <span className="text-xs font-medium text-[#5c4932] truncate">전체 회원</span>
            <Users className="w-4 h-4 text-[#5c4932] hidden sm:block shrink-0" />
          </div>
          <div className="mt-1.5 sm:mt-2 text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#1f160d]">
            {stats.total}
            <span className="ml-0.5 sm:ml-1 text-xs sm:text-sm font-sans font-medium text-[#5c4932]">
              명
            </span>
          </div>
        </div>

        <div className="bg-[#f0e5c8] border-2 border-[#1f160d] rounded-xl shadow-[4px_4px_0_0_#1f160d] p-3.5 sm:p-5">
          <div className="flex items-center justify-between gap-1">
            <span className="text-xs font-medium text-[#5c4932] truncate">정상 이용</span>
            <CheckCircle2 className="w-4 h-4 text-[#214a27] hidden sm:block shrink-0" />
          </div>
          <div className="mt-1.5 sm:mt-2 text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#1f160d]">
            {stats.active}
            <span className="ml-0.5 sm:ml-1 text-xs sm:text-sm font-sans font-medium text-[#5c4932]">
              명
            </span>
          </div>
        </div>

        <div className="bg-[#f0e5c8] border-2 border-[#1f160d] rounded-xl shadow-[4px_4px_0_0_#1f160d] p-3.5 sm:p-5">
          <div className="flex items-center justify-between gap-1">
            <span className="text-xs font-medium text-[#5c4932] truncate">이용 정지</span>
            <Ban className="w-4 h-4 text-[#962f12] hidden sm:block shrink-0" />
          </div>
          <div className="mt-1.5 sm:mt-2 text-xl sm:text-2xl font-bold font-mono tabular-nums text-[#1f160d]">
            {stats.suspended}
            <span className="ml-0.5 sm:ml-1 text-xs sm:text-sm font-sans font-medium text-[#5c4932]">
              명
            </span>
          </div>
        </div>
      </div>

      {/* Filters & Search Toolbar */}
      <div className="bg-[#f0e5c8] border-2 border-[#1f160d] rounded-xl shadow-[4px_4px_0_0_#1f160d] overflow-hidden">
        <div className="p-3.5 sm:p-4 border-b border-[#1f160d]/75 flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2.5 sm:gap-3">
          <div className="relative w-full sm:flex-1 sm:min-w-[220px] sm:max-w-md">
            <Search className="w-4 h-4 text-[#5c4932] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="이름, 이메일 또는 UID 검색"
              className="w-full pl-9 pr-3 py-2 text-xs text-[#1f160d] bg-[#f5ecd4] border border-[#1f160d]/75 rounded-lg focus:bg-[#faf4e3] focus:border-[#1f160d] focus:outline-none"
            />
          </div>

          <div
            role="tablist"
            aria-label="회원 상태 필터"
            className="inline-flex items-center bg-[#dfd0a8] rounded-lg p-0.5"
          >
            {(
              [
                { id: 'all', label: '전체' },
                { id: 'active', label: '정상' },
                { id: 'suspended', label: '정지' },
              ] as { id: StatusFilter; label: string }[]
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={statusFilter === item.id}
                onClick={() => setStatusFilter(item.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  statusFilter === item.id
                    ? 'bg-[#d99f26] text-[#1f160d] font-semibold border border-[#1f160d] shadow-[1px_1px_0_0_#1f160d]'
                    : 'text-[#4b3b27] hover:text-[#1f160d]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        {errorMsg && (
          <div className="m-4 px-3.5 py-2.5 text-xs font-medium text-[#7a240c] bg-[#e2bfb1] border border-[#b83c18] rounded-lg flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {loading ? (
          <div className="p-8 text-center text-xs text-[#5c4932]">회원 목록을 불러오는 중...</div>
        ) : filteredMembers.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#5c4932]">
            조건에 맞는 회원이 없습니다.
          </div>
        ) : (
          <>
            {/* Mobile Card List */}
            <div className="md:hidden divide-y divide-[#1f160d]/20">
              {filteredMembers.map((member) => {
                const isSelf = member.uid === user?.uid;
                const isBusy = updatingUid === member.uid;
                return (
                  <div key={member.uid} className="px-4 py-3.5 space-y-2">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-1.5">
                          <span className="text-sm font-semibold text-[#1f160d] truncate">
                            {member.displayName}
                          </span>
                          {isSelf && (
                            <span className="inline-flex items-center gap-1 text-xs font-medium text-[#18381d] bg-[#c8d8bd] px-1.5 py-0.5 rounded-sm shrink-0">
                              <Shield className="w-3 h-3" />
                              나
                            </span>
                          )}
                        </div>
                        <div className="text-xs font-mono text-[#4b3b27] break-all">
                          {member.email}
                        </div>
                      </div>

                      {member.isSuspended ? (
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#7a240c] shrink-0">
                          <span className="w-1.5 h-1.5 rounded-full bg-[#b83c18]" />
                          이용 정지
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#214a27] shrink-0">
                          <span className="w-1.5 h-1.5 rounded-full bg-[#2d5e34]" />
                          정상
                        </span>
                      )}
                    </div>

                    {member.isSuspended && member.suspendedReason && (
                      <div className="text-xs text-[#7a240c] bg-[#e2bfb1] px-2.5 py-1.5 rounded-md">
                        사유: {member.suspendedReason}
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <span className="text-xs font-mono tabular-nums text-[#5c4932]">
                        가입일 {formatKoreanDate(member.createdAt)}
                      </span>
                      {isSelf ? (
                        <span className="text-xs text-[#5c4932]">현재 관리자</span>
                      ) : member.isSuspended ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleRestoreMember(member)}
                          className="px-3 py-1.5 text-xs font-medium text-[#214a27] bg-[#f0e5c8] hover:bg-[#b8cba9] border border-[#2d5e34] disabled:opacity-50 rounded-md"
                        >
                          {isBusy ? '처리 중...' : '정지 해제'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            setTargetMember(member);
                            setSuspendReason('');
                          }}
                          className="px-3 py-1.5 text-xs font-medium text-[#962f12] bg-[#f0e5c8] hover:bg-[#d5aa99] border border-[#b83c18] disabled:opacity-50 rounded-md"
                        >
                          이용 정지
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#1f160d]/75 bg-[#dfd0a8] text-[11px] font-semibold text-[#5c4932] uppercase tracking-wide">
                  <th className="py-3 px-4 whitespace-nowrap">이름</th>
                  <th className="py-3 px-4 whitespace-nowrap">이메일</th>
                  <th className="py-3 px-4 whitespace-nowrap">가입일</th>
                  <th className="py-3 px-4 whitespace-nowrap">상태</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">관리</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1f160d]/20 text-xs">
                {filteredMembers.map((member) => {
                  const isSelf = member.uid === user?.uid;
                  const isBusy = updatingUid === member.uid;
                  return (
                    <tr key={member.uid} className="hover:bg-[#e8d9b5] transition-colors">
                      <td className="py-3.5 px-4 font-medium text-[#1f160d] whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <span>{member.displayName}</span>
                          {isSelf && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#18381d] bg-[#c8d8bd] px-1.5 py-0.5 rounded-sm">
                              <Shield className="w-3 h-3" />
                              나
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 font-mono text-[#4b3b27] whitespace-nowrap">
                        {member.email}
                      </td>
                      <td className="py-3.5 px-4 font-mono tabular-nums text-[#5c4932] whitespace-nowrap">
                        {formatKoreanDate(member.createdAt)}
                      </td>
                      <td className="py-3.5 px-4">
                        {member.isSuspended ? (
                          <div className="space-y-0.5">
                            <span className="inline-flex items-center gap-1.5 font-medium text-[#7a240c]">
                              <span className="w-1.5 h-1.5 rounded-full bg-[#b83c18]" />
                              이용 정지
                            </span>
                            {member.suspendedReason && (
                              <div className="text-[11px] text-[#5c4932] max-w-[220px] truncate">
                                사유: {member.suspendedReason}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 font-medium text-[#214a27]">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#2d5e34]" />
                            정상
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        {isSelf ? (
                          <span className="text-[11px] text-[#5c4932]">현재 관리자</span>
                        ) : member.isSuspended ? (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleRestoreMember(member)}
                            className="px-3 py-1.5 text-xs font-medium text-[#214a27] bg-[#f0e5c8] hover:bg-[#b8cba9] border border-[#2d5e34] disabled:opacity-50 rounded-md transition-colors"
                          >
                            {isBusy ? '처리 중...' : '정지 해제'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => {
                              setTargetMember(member);
                              setSuspendReason('');
                            }}
                            className="px-3 py-1.5 text-xs font-medium text-[#962f12] bg-[#f0e5c8] hover:bg-[#d5aa99] border border-[#b83c18] disabled:opacity-50 rounded-md transition-colors"
                          >
                            이용 정지
                          </button>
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
      </div>

      {/* Suspend Confirmation Modal */}
      {targetMember && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#1f160d]/55"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleConfirmSuspend}
            className="bg-[#f0e5c8] border border-[#1f160d]/75 rounded-t-2xl sm:rounded-xl w-full max-w-md p-5 sm:p-6 pb-safe shadow-lg space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-[#1f160d]">회원 이용 정지</h2>
                <p className="text-xs text-[#5c4932] mt-0.5">
                  <strong className="text-[#2c2116]">{targetMember.displayName}</strong> (
                  <span className="font-mono">{targetMember.email}</span>)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setTargetMember(null)}
                aria-label="닫기"
                className="p-1 text-[#5c4932] hover:text-[#633f06] rounded-md"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-[#4b3b27] leading-relaxed">
              정지된 회원은 즉시 지출장부 화면과 데이터베이스 접근이 차단되며, 저장된 기존
              데이터는 삭제되지 않고 그대로 보존됩니다. 언제든지 다시 해제할 수 있습니다.
            </p>

            <div>
              <label
                htmlFor="suspend-reason"
                className="block text-xs font-medium text-[#382b1d] mb-1.5"
              >
                정지 사유 (선택 · 회원에게 표시됨)
              </label>
              <input
                id="suspend-reason"
                type="text"
                value={suspendReason}
                onChange={(e) => setSuspendReason(e.target.value)}
                maxLength={100}
                placeholder="예: 사용 기간 만료, 요청에 의한 일시 중지 등"
                className="w-full px-3.5 py-2 text-sm text-[#1f160d] bg-[#f0e5c8] border border-[#1f160d] rounded-lg focus:border-[#b83c18] focus:outline-none"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setTargetMember(null)}
                disabled={updatingUid !== null}
                className="px-3.5 py-2 text-xs font-medium text-[#4b3b27] hover:text-[#1f160d] rounded-lg"
              >
                취소
              </button>
              <button
                type="submit"
                disabled={updatingUid !== null}
                className="px-4 py-2 text-xs font-medium text-[#f7edd6] bg-[#b83c18] hover:bg-[#993012] disabled:opacity-50 rounded-lg transition-colors"
              >
                {updatingUid ? '처리 중...' : '이용 정지 적용'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
