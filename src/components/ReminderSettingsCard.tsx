import React, { useEffect, useState } from 'react';
import { collection, limit, onSnapshot, query } from 'firebase/firestore';
import {
  AlertCircle,
  Bell,
  BellOff,
  CheckCircle2,
  Send,
  Smartphone,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { db } from '../lib/firebase';
import { ExpenseItem, ReminderInterval } from '../types/ledger';
import {
  DEFAULT_REMINDER_SETTINGS,
  getIntervalLabel,
  getReminderStatus,
  supportsWebNotification,
} from '../utils/reminder';
import {
  getCurrentPushSubscription,
  getCurrentPushSubscriptionId,
  getWebPushPublicKey,
  isIOSDevice,
  isPushSupported,
  isStandalonePWA,
  removeAllPushDevices,
  removePushDevice,
  requestTestPush,
  subscribeThisDevice,
  unsubscribeThisDevice,
} from '../utils/push';
import { PWAInstallButton } from './PWAInstallButton';

interface ReminderSettingsCardProps {
  expenses: ExpenseItem[];
  onShowToast: (msg: string) => void;
}

interface PushDeviceItem {
  id: string;
  deviceLabel: string;
}

const INTERVAL_OPTIONS: { value: ReminderInterval; label: string; sub: string }[] = [
  { value: 1, label: '1일', sub: '매일' },
  { value: 3, label: '3일', sub: '3일마다' },
  { value: 7, label: '일주일', sub: '7일마다' },
];

export function ReminderSettingsCard({ expenses, onShowToast }: ReminderSettingsCardProps) {
  const { user, profile, updateReminderSettings } = useAuth();
  const saved = profile?.reminderSettings ?? DEFAULT_REMINDER_SETTINGS;

  const [intervalDays, setIntervalDays] = useState<ReminderInterval>(saved.intervalDays);
  const [time, setTime] = useState(saved.time);
  const [saving, setSaving] = useState(false);
  const [togglingEnabled, setTogglingEnabled] = useState(false);
  const [confirmCancelOpen, setConfirmCancelOpen] = useState(false);
  const [confirmClearDevicesOpen, setConfirmClearDevicesOpen] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [noticeMsg, setNoticeMsg] = useState('');

  // Push subscription state
  const pushSupported = isPushSupported();
  const pushKeyConfigured = Boolean(getWebPushPublicKey());
  const isIOS = isIOSDevice();
  const isStandalone = isStandalonePWA();

  const [isSubscribed, setIsSubscribed] = useState(false);
  const [currentSubId, setCurrentSubId] = useState<string | null>(null);
  const [devices, setDevices] = useState<PushDeviceItem[]>([]);
  const [removingDeviceId, setRemovingDeviceId] = useState<string | null>(null);
  const [pushBusy, setPushBusy] = useState(false);
  const [testingPush, setTestingPush] = useState(false);
  const [pushMessage, setPushMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Sync draft when profile loads/updates from another device
  useEffect(() => {
    setIntervalDays(saved.intervalDays);
    setTime(saved.time);
  }, [saved.intervalDays, saved.time]);

  // Check if this browser/device currently has an active push subscription
  useEffect(() => {
    let active = true;
    void Promise.all([getCurrentPushSubscription(), getCurrentPushSubscriptionId()]).then(
      ([sub, subId]) => {
        if (!active) return;
        setIsSubscribed(Boolean(sub));
        setCurrentSubId(subId);
      }
    );
    return () => {
      active = false;
    };
  }, []);

  // Listen to user's own registered push devices (bounded to 20)
  useEffect(() => {
    if (!user?.uid) return;
    const q = query(collection(db, 'users', user.uid, 'pushSubscriptions'), limit(20));
    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        const list: PushDeviceItem[] = [];
        snap.forEach((docSnap) => {
          const d = docSnap.data();
          const label =
            typeof d.deviceLabel === 'string' && d.deviceLabel.trim()
              ? d.deviceLabel.trim()
              : '등록된 기기';
          list.push({ id: docSnap.id, deviceLabel: label });
        });
        setDevices(list);
      },
      () => {
        setDevices([]);
      }
    );
    return unsubscribe;
  }, [user?.uid]);

  const status = getReminderStatus(profile?.reminderSettings, expenses);
  const deviceCount = devices.length;
  const hasScheduleChanges = intervalDays !== saved.intervalDays || time !== saved.time;
  const canCancelReminder = saved.enabled || deviceCount > 0 || isSubscribed;

  // Toggle enabled/disabled immediately so users never forget a second Save click
  const handleToggleEnabled = async () => {
    setErrorMsg('');
    setNoticeMsg('');
    const nextEnabled = !saved.enabled;
    setTogglingEnabled(true);
    try {
      await updateReminderSettings({
        enabled: nextEnabled,
        intervalDays: saved.intervalDays,
        time: saved.time,
      });
      setConfirmCancelOpen(false);
      setNoticeMsg(
        nextEnabled
          ? `${getIntervalLabel(saved.intervalDays)} · ${saved.time} 작성 알림을 켰습니다.`
          : '정기 작성 알림을 껐습니다.'
      );
      onShowToast(nextEnabled ? '정기 알림을 켰습니다.' : '정기 알림을 껐습니다.');
    } catch {
      setErrorMsg('알림 상태 변경에 실패했습니다. 다시 시도해 주세요.');
    } finally {
      setTogglingEnabled(false);
    }
  };

  const handleSaveSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setNoticeMsg('');

    if (!/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(time)) {
      setErrorMsg('올바른 시간(HH:MM)을 선택해 주세요.');
      return;
    }

    setSaving(true);
    try {
      await updateReminderSettings({
        enabled: saved.enabled,
        intervalDays,
        time,
      });
      setNoticeMsg(
        saved.enabled
          ? `알림 주기를 ${getIntervalLabel(intervalDays)} · ${time}(으)로 수정했습니다.`
          : `주기를 ${getIntervalLabel(intervalDays)} · ${time}(으)로 저장했습니다. 필요할 때 위 스위치를 켜 주세요.`
      );
      onShowToast('알림 주기·시간을 저장했습니다.');
    } catch {
      setErrorMsg('알림 설정 저장에 실패했습니다. 다시 시도해 주세요.');
    } finally {
      setSaving(false);
    }
  };

  const handleRevertSchedule = () => {
    setIntervalDays(saved.intervalDays);
    setTime(saved.time);
    setErrorMsg('');
  };

  const handleCancelReminder = async (alsoRemovePushDevices: boolean) => {
    if (!user?.uid) return;
    setErrorMsg('');
    setNoticeMsg('');
    setPushMessage(null);
    setSaving(true);
    try {
      await updateReminderSettings({
        enabled: false,
        intervalDays: saved.intervalDays,
        time: saved.time,
      });
      if (alsoRemovePushDevices && (devices.length > 0 || isSubscribed)) {
        await removeAllPushDevices(
          user.uid,
          devices.map((d) => d.id)
        );
        setIsSubscribed(false);
        setCurrentSubId(null);
        setNoticeMsg('정기 알림을 해지하고 등록된 모든 기기의 푸시 알림을 해제했습니다.');
        onShowToast('알림과 푸시 기기를 모두 해지했습니다.');
      } else {
        setNoticeMsg('정기 작성 알림을 해지했습니다. (기기 푸시 등록은 유지됨)');
        onShowToast('정기 작성 알림을 해지했습니다.');
      }
      setConfirmCancelOpen(false);
    } catch {
      setErrorMsg('알림 해지 처리 중 오류가 발생했습니다. 다시 시도해 주세요.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleDevicePush = async () => {
    if (!user?.uid) return;
    setPushMessage(null);
    setPushBusy(true);
    try {
      if (isSubscribed) {
        await unsubscribeThisDevice(user.uid);
        setIsSubscribed(false);
        setCurrentSubId(null);
        setPushMessage({ type: 'ok', text: '이 기기의 푸시 알림을 해제했습니다.' });
        onShowToast('이 기기의 푸시 알림을 해제했습니다.');
      } else {
        const result = await subscribeThisDevice(user.uid);
        if (result.ok) {
          const newSubId = await getCurrentPushSubscriptionId();
          setIsSubscribed(true);
          setCurrentSubId(newSubId);
          setPushMessage({ type: 'ok', text: '이 기기에 푸시 알림을 등록했습니다.' });
          onShowToast('푸시 알림 기기를 등록했습니다.');
        } else {
          setPushMessage({
            type: 'err',
            text: result.reason || '푸시 알림을 켜지 못했습니다.',
          });
        }
      }
    } catch {
      setPushMessage({ type: 'err', text: '푸시 알림 처리 중 오류가 발생했습니다.' });
    } finally {
      setPushBusy(false);
    }
  };

  const handleRemoveSingleDevice = async (device: PushDeviceItem) => {
    if (!user?.uid) return;
    const isCurrent = currentSubId !== null && device.id === currentSubId;
    setPushMessage(null);
    setRemovingDeviceId(device.id);
    try {
      await removePushDevice(user.uid, device.id, isCurrent);
      if (isCurrent) {
        setIsSubscribed(false);
        setCurrentSubId(null);
      }
      setPushMessage({
        type: 'ok',
        text: `'${device.deviceLabel}' 기기의 푸시 알림을 해제했습니다.`,
      });
      onShowToast('기기의 푸시 알림을 해제했습니다.');
    } catch {
      setPushMessage({ type: 'err', text: '기기 해제 중 오류가 발생했습니다.' });
    } finally {
      setRemovingDeviceId(null);
    }
  };

  const handleRemoveAllDevices = async () => {
    if (!user?.uid) return;
    setPushMessage(null);
    setPushBusy(true);
    try {
      await removeAllPushDevices(
        user.uid,
        devices.map((d) => d.id)
      );
      setIsSubscribed(false);
      setCurrentSubId(null);
      setConfirmClearDevicesOpen(false);
      setPushMessage({ type: 'ok', text: '등록된 모든 기기의 푸시 알림을 해제했습니다.' });
      onShowToast('전체 기기 푸시 알림을 해제했습니다.');
    } catch {
      setPushMessage({ type: 'err', text: '전체 기기 해제 중 오류가 발생했습니다.' });
    } finally {
      setPushBusy(false);
    }
  };

  const handleSendTestPush = async () => {
    if (!user) return;
    setPushMessage(null);
    setTestingPush(true);
    try {
      const idToken = await user.getIdToken();
      const result = await requestTestPush(idToken);
      setPushMessage({ type: result.ok ? 'ok' : 'err', text: result.message });
      if (result.ok) onShowToast('테스트 푸시를 전송했습니다.');
    } catch {
      setPushMessage({ type: 'err', text: '테스트 푸시를 요청하지 못했습니다.' });
    } finally {
      setTestingPush(false);
    }
  };

  const handleForegroundTest = () => {
    if (!supportsWebNotification() || Notification.permission !== 'granted') return;
    try {
      new Notification('지출장부 작성 알림 테스트', {
        body: `${getIntervalLabel(saved.intervalDays)} · ${saved.time}에 지출장부 작성을 알려드립니다.`,
      });
      onShowToast('브라우저 테스트 알림을 보냈습니다.');
    } catch {
      onShowToast('현재 환경에서는 즉시 브라우저 알림을 표시할 수 없습니다.');
    }
  };

  const browserPermission = supportsWebNotification() ? Notification.permission : 'unsupported';

  return (
    <section className="bg-[#f0e5c8] border-2 border-[#1f160d] rounded-xl shadow-[4px_4px_0_0_#1f160d] p-4 sm:p-6 space-y-4 sm:space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-[#1f160d] flex items-center gap-2">
            <Bell className="w-4 h-4 text-[#7a5009] shrink-0" />
            <span>정기 지출장부 작성 알림</span>
          </h3>
          <p className="text-xs text-[#5c4932] mt-0.5">
            현재 설정:{' '}
            {saved.enabled ? (
              <span className="font-semibold text-[#2c2116]">
                사용 중 · {getIntervalLabel(saved.intervalDays)}마다 ·{' '}
                <span className="font-mono tabular-nums">{saved.time}</span>
              </span>
            ) : (
              <span className="font-medium text-[#4b3b27]">알림 꺼짐</span>
            )}
          </p>
        </div>

        <label className="inline-flex items-center gap-2 cursor-pointer select-none shrink-0">
          <span className="text-xs font-medium text-[#382b1d]">
            {togglingEnabled ? '변경 중...' : saved.enabled ? '사용 중' : '꺼짐'}
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={saved.enabled}
            aria-label="정기 작성 알림 켜기/끄기"
            disabled={togglingEnabled || saving}
            onClick={() => void handleToggleEnabled()}
            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors disabled:opacity-60 ${
              saved.enabled ? 'bg-[#2d5e34]' : 'bg-[#967e4f]'
            }`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-[#f0e5c8] transition-transform ${
                saved.enabled ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </label>
      </div>

      {/* Real last recorded expense status */}
      <div className="px-3.5 py-2.5 bg-[#f5ecd4] border border-[#1f160d]/75 rounded-lg text-xs text-[#4b3b27] flex flex-wrap items-center justify-between gap-2">
        <span>
          최근 지출 기록일:{' '}
          <strong className="font-mono text-[#1f160d]">
            {status.lastDate ?? '기록 없음'}
          </strong>
          {status.daysSince !== null && (
            <span className="ml-1.5 text-[#5c4932]">
              ({status.daysSince === 0 ? '오늘 작성함' : `${status.daysSince}일 경과`})
            </span>
          )}
        </span>
        <span className="font-mono text-xs text-[#5c4932]">PC·휴대폰 계정 동기화</span>
      </div>

      {errorMsg && (
        <div className="px-3.5 py-2.5 text-xs font-medium text-[#7a240c] bg-[#e2bfb1] border border-[#b83c18] rounded-lg flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}
      {noticeMsg && (
        <div className="px-3.5 py-2.5 text-xs font-medium text-[#18381d] bg-[#c8d8bd] border border-[#2d5e34] rounded-lg flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{noticeMsg}</span>
        </div>
      )}

      {/* Period & Time Modification Form */}
      <form onSubmit={(e) => void handleSaveSchedule(e)} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {/* Interval selector */}
          <div>
            <span className="block text-xs font-medium text-[#382b1d] mb-1.5">알림 주기 수정</span>
            <div className="grid grid-cols-3 gap-1.5 p-1 bg-[#dfd0a8] rounded-lg">
              {INTERVAL_OPTIONS.map((opt) => {
                const selected = intervalDays === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setIntervalDays(opt.value)}
                    className={`min-h-[44px] py-2 px-2 rounded-md text-center transition-colors ${
                      selected
                        ? 'bg-[#d99f26] text-[#1f160d] font-semibold border border-[#1f160d] shadow-[1px_1px_0_0_#1f160d] font-semibold'
                        : 'text-[#4b3b27] hover:text-[#1f160d] font-medium'
                    }`}
                  >
                    <div className="text-xs leading-tight">{opt.label}</div>
                    <div className="text-xs text-[#5c4932] mt-0.5">{opt.sub}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Time picker */}
          <div className="min-w-0">
            <label
              htmlFor="reminder-time"
              className="block text-xs font-medium text-[#382b1d] mb-1.5"
            >
              희망 알림 시간 (앱 열림 시 기준)
            </label>
            <input
              id="reminder-time"
              type="time"
              value={time}
              onChange={(e) => setTime(e.target.value)}
              className="block w-full min-w-0 max-w-full min-h-[44px] px-3.5 py-2 text-sm font-sans sm:font-mono tabular-nums text-[#1f160d] bg-[#f0e5c8] border border-[#1f160d] rounded-lg focus:border-[#1f160d] focus:outline-none"
            />
          </div>
        </div>

        <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2">
          <div className="flex items-center gap-2">
            {canCancelReminder && !confirmCancelOpen && (
              <button
                type="button"
                disabled={saving || togglingEnabled}
                onClick={() => setConfirmCancelOpen(true)}
                className="w-full sm:w-auto min-h-[40px] px-3.5 py-2 text-xs font-medium text-[#962f12] hover:text-[#7a240c] hover:bg-[#d5aa99] border border-[#b83c18] rounded-lg transition-colors whitespace-nowrap"
              >
                알림 해지
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {hasScheduleChanges && (
              <button
                type="button"
                onClick={handleRevertSchedule}
                className="min-h-[40px] px-3 py-2 text-xs font-medium text-[#4b3b27] hover:text-[#1f160d] rounded-lg whitespace-nowrap"
              >
                되돌리기
              </button>
            )}
            <button
              type="submit"
              disabled={saving || !hasScheduleChanges}
              className={`flex-1 sm:flex-initial min-h-[40px] px-4 py-2 text-xs sm:text-sm font-medium rounded-lg transition-colors whitespace-nowrap disabled:opacity-45 ${
                hasScheduleChanges
                  ? 'text-[#f7edd6] bg-[#2d5e34] hover:bg-[#234a28]'
                  : 'text-[#4b3b27] bg-[#dfd0a8] border border-[#1f160d]/75'
              }`}
            >
              {saving ? '저장 중...' : hasScheduleChanges ? '변경 사항 저장' : '저장됨'}
            </button>
          </div>
        </div>
      </form>

      {/* Inline Cancel Reminder Confirmation Panel */}
      {confirmCancelOpen && (
        <div className="p-3.5 sm:p-4 bg-[#e2bfb1] border border-[#b83c18] rounded-xl space-y-3">
          <div className="space-y-1">
            <h4 className="text-xs font-semibold text-[#7a240c]">
              정기 지출장부 알림을 해지할까요?
            </h4>
            <p className="text-xs text-[#7a240c] leading-relaxed">
              언제든지 위 스위치나 기기 등록 버튼으로 다시 설정할 수 있습니다.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            {saved.enabled && (
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleCancelReminder(false)}
                className="w-full sm:w-auto min-h-[40px] px-3.5 py-2 text-xs font-medium text-[#2c2116] bg-[#f0e5c8] hover:bg-[#e8d9b5] border border-[#1f160d] rounded-lg whitespace-nowrap disabled:opacity-50"
              >
                알림만 끄기
              </button>
            )}
            {(deviceCount > 0 || isSubscribed) && (
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleCancelReminder(true)}
                className="w-full sm:w-auto min-h-[40px] px-3.5 py-2 text-xs font-medium text-[#f7edd6] bg-[#b83c18] hover:bg-[#993012] rounded-lg whitespace-nowrap disabled:opacity-50"
              >
                푸시 기기까지 전체 해지
              </button>
            )}
            <button
              type="button"
              disabled={saving}
              onClick={() => setConfirmCancelOpen(false)}
              className="w-full sm:w-auto min-h-[40px] px-3 py-2 text-xs font-medium text-[#4b3b27] hover:text-[#1f160d] sm:ml-auto whitespace-nowrap"
            >
              취소
            </button>
          </div>
        </div>
      )}

      {/* PWA Install & Web Push Device Registration */}
      <div className="pt-4 border-t border-[#1f160d]/75 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <Smartphone className="w-4 h-4 text-[#7a5009] shrink-0 mt-0.5" />
            <div className="space-y-0.5 min-w-0">
              <h4 className="text-xs font-semibold text-[#1f160d]">
                아이폰 · 안드로이드폰 푸시 알림
              </h4>
              <p className="text-xs text-[#4b3b27]">
                등록된 기기{' '}
                <strong className="font-mono text-[#1f160d]">{deviceCount}대</strong>
              </p>
            </div>
          </div>

          <PWAInstallButton />
        </div>

        {/* Registered Devices List with Per-Device Removal */}
        {devices.length > 0 && (
          <div className="border border-[#1f160d]/75 rounded-lg divide-y divide-[#1f160d]/20 bg-[#dfd0a8]">
            {devices.map((device) => {
              const isCurrent = currentSubId !== null && device.id === currentSubId;
              const isRemoving = removingDeviceId === device.id;
              return (
                <div
                  key={device.id}
                  className="px-3.5 py-2 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="font-medium text-[#2c2116] truncate">
                      {device.deviceLabel}
                    </span>
                    {isCurrent && (
                      <>
                        <span aria-hidden="true" className="text-[#725e43]">
                          ·
                        </span>
                        <span className="text-[#7a5009] font-medium shrink-0">현재 기기</span>
                      </>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={isRemoving || pushBusy}
                    onClick={() => void handleRemoveSingleDevice(device)}
                    className="min-h-[34px] px-2.5 py-1 text-xs font-medium text-[#4b3b27] hover:text-[#7a240c] hover:bg-[#d5aa99] border border-[#1f160d]/75 rounded-md transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    {isRemoving ? '해제 중...' : '해제'}
                  </button>
                </div>
              );
            })}

            {devices.length >= 2 && (
              <div className="px-3.5 py-2 bg-[#f0e5c8] flex flex-wrap items-center justify-between gap-2">
                {confirmClearDevicesOpen ? (
                  <>
                    <span className="text-xs text-[#7a240c] font-medium">
                      등록된 {devices.length}대를 모두 해제할까요?
                    </span>
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setConfirmClearDevicesOpen(false)}
                        className="px-2.5 py-1 text-xs font-medium text-[#4b3b27] hover:text-[#1f160d]"
                      >
                        취소
                      </button>
                      <button
                        type="button"
                        disabled={pushBusy}
                        onClick={() => void handleRemoveAllDevices()}
                        className="px-2.5 py-1 text-xs font-medium text-[#f7edd6] bg-[#b83c18] hover:bg-[#993012] rounded-md disabled:opacity-50"
                      >
                        전체 해제
                      </button>
                    </div>
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={pushBusy}
                    onClick={() => setConfirmClearDevicesOpen(true)}
                    className="text-xs font-medium text-[#962f12] hover:text-[#7a240c] ml-auto"
                  >
                    전체 기기 해제
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {isIOS && !isStandalone && (
          <div className="px-3.5 py-2.5 text-xs text-[#4a2f04] bg-[#e7d192] border border-[#1f160d] rounded-lg leading-relaxed">
            <strong>아이폰 필수 안내:</strong> iOS 16.4 이상에서 Safari 하단{' '}
            <strong>공유 → 홈 화면에 추가</strong>로 앱을 설치한 뒤, 홈 화면 아이콘으로 열어야
            푸시 알림을 켤 수 있습니다.
          </div>
        )}

        {!pushKeyConfigured && (
          <div className="px-3.5 py-2.5 text-xs text-[#4b3b27] bg-[#f5ecd4] border border-[#1f160d]/75 rounded-lg leading-relaxed">
            서버 푸시 발송 키(<code>VITE_WEB_PUSH_PUBLIC_KEY</code>)가 아직 연결되지 않은
            미리보기 상태입니다. GitHub → Vercel 배포 후 환경변수를 등록하면 실제 잠금화면 푸시
            알림이 동작합니다. (Vercel 무료 Cron 기본 발송: 매일 오후 9시 KST)
          </div>
        )}

        {pushMessage && (
          <div
            className={`px-3.5 py-2.5 text-xs font-medium rounded-lg border flex items-start gap-2 ${
              pushMessage.type === 'ok'
                ? 'text-[#18381d] bg-[#c8d8bd] border-[#2d5e34]'
                : 'text-[#7a240c] bg-[#e2bfb1] border-[#b83c18]'
            }`}
          >
            {pushMessage.type === 'ok' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <span className="leading-relaxed">{pushMessage.text}</span>
          </div>
        )}

        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2">
          <button
            type="button"
            disabled={pushBusy || (!pushSupported && !isIOS)}
            onClick={() => void handleToggleDevicePush()}
            className={`w-full sm:w-auto min-h-[42px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap disabled:opacity-50 ${
              isSubscribed
                ? 'text-[#382b1d] bg-[#dfd0a8] hover:bg-[#c2ae7d] border border-[#1f160d]'
                : 'text-[#f7edd6] bg-[#2d5e34] hover:bg-[#234a28]'
            }`}
          >
            {isSubscribed ? (
              <>
                <BellOff className="w-3.5 h-3.5" />
                <span>{pushBusy ? '해제 중...' : '이 기기 푸시 알림 끄기'}</span>
              </>
            ) : (
              <>
                <Bell className="w-3.5 h-3.5" />
                <span>{pushBusy ? '등록 중...' : '이 기기 푸시 알림 켜기'}</span>
              </>
            )}
          </button>

          <button
            type="button"
            disabled={testingPush || deviceCount === 0}
            onClick={() => void handleSendTestPush()}
            className="w-full sm:w-auto min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#382b1d] bg-[#f0e5c8] hover:bg-[#e8d9b5] border border-[#1f160d] disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
          >
            <Send className="w-3.5 h-3.5 text-[#5c4932]" />
            <span>{testingPush ? '발송 중...' : '테스트 푸시 보내기'}</span>
          </button>

          {browserPermission === 'granted' && (
            <button
              type="button"
              onClick={handleForegroundTest}
              className="px-3 py-2 text-xs font-medium text-[#5c4932] hover:text-[#1f160d] whitespace-nowrap"
            >
              현재 브라우저 알림 테스트
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
