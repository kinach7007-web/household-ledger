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
  getWebPushPublicKey,
  isIOSDevice,
  isPushSupported,
  isStandalonePWA,
  requestTestPush,
  subscribeThisDevice,
  unsubscribeThisDevice,
} from '../utils/push';
import { PWAInstallButton } from './PWAInstallButton';

interface ReminderSettingsCardProps {
  expenses: ExpenseItem[];
  onShowToast: (msg: string) => void;
}

const INTERVAL_OPTIONS: { value: ReminderInterval; label: string; sub: string }[] = [
  { value: 1, label: '1일', sub: '매일' },
  { value: 3, label: '3일', sub: '3일마다' },
  { value: 7, label: '일주일', sub: '7일마다' },
];

export function ReminderSettingsCard({ expenses, onShowToast }: ReminderSettingsCardProps) {
  const { user, profile, updateReminderSettings } = useAuth();
  const saved = profile?.reminderSettings ?? DEFAULT_REMINDER_SETTINGS;

  const [enabled, setEnabled] = useState(saved.enabled);
  const [intervalDays, setIntervalDays] = useState<ReminderInterval>(saved.intervalDays);
  const [time, setTime] = useState(saved.time);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [noticeMsg, setNoticeMsg] = useState('');

  // Push subscription state
  const pushSupported = isPushSupported();
  const pushKeyConfigured = Boolean(getWebPushPublicKey());
  const isIOS = isIOSDevice();
  const isStandalone = isStandalonePWA();

  const [isSubscribed, setIsSubscribed] = useState(false);
  const [deviceCount, setDeviceCount] = useState(0);
  const [deviceLabels, setDeviceLabels] = useState<string[]>([]);
  const [pushBusy, setPushBusy] = useState(false);
  const [testingPush, setTestingPush] = useState(false);
  const [pushMessage, setPushMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Sync draft when profile loads/updates from another device
  useEffect(() => {
    setEnabled(saved.enabled);
    setIntervalDays(saved.intervalDays);
    setTime(saved.time);
  }, [saved.enabled, saved.intervalDays, saved.time]);

  // Check if this browser/device currently has an active push subscription
  useEffect(() => {
    let active = true;
    void getCurrentPushSubscription().then((sub) => {
      if (active) setIsSubscribed(Boolean(sub));
    });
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
        setDeviceCount(snap.size);
        const labels: string[] = [];
        snap.forEach((docSnap) => {
          const d = docSnap.data();
          if (typeof d.deviceLabel === 'string' && d.deviceLabel.trim()) {
            labels.push(d.deviceLabel.trim());
          }
        });
        setDeviceLabels(labels);
      },
      () => {
        setDeviceCount(0);
        setDeviceLabels([]);
      }
    );
    return unsubscribe;
  }, [user?.uid]);

  const status = getReminderStatus(profile?.reminderSettings, expenses);

  const handleSave = async (e: React.FormEvent) => {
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
        enabled,
        intervalDays,
        time,
      });
      setNoticeMsg(
        enabled
          ? `${getIntervalLabel(intervalDays)} · ${time} 작성 알림을 저장했습니다.`
          : '정기 작성 알림을 껐습니다.'
      );
      onShowToast('알림 설정을 저장했습니다.');
    } catch {
      setErrorMsg('알림 설정 저장에 실패했습니다. 다시 시도해 주세요.');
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
        setPushMessage({ type: 'ok', text: '이 기기의 푸시 알림을 해제했습니다.' });
        onShowToast('이 기기의 푸시 알림을 해제했습니다.');
      } else {
        const result = await subscribeThisDevice(user.uid);
        if (result.ok) {
          setIsSubscribed(true);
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
        body: `${getIntervalLabel(intervalDays)} · ${time}에 지출장부 작성을 알려드립니다.`,
      });
      onShowToast('브라우저 테스트 알림을 보냈습니다.');
    } catch {
      onShowToast('현재 환경에서는 즉시 브라우저 알림을 표시할 수 없습니다.');
    }
  };

  const browserPermission = supportsWebNotification() ? Notification.permission : 'unsupported';

  return (
    <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-4 sm:space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
            <Bell className="w-4 h-4 text-blue-600" />
            <span>정기 지출장부 작성 알림</span>
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            설정한 주기(1일·3일·일주일) 동안 기록이 없으면 앱 배너와 휴대폰 푸시 알림으로
            알려드립니다.
          </p>
        </div>

        <label className="inline-flex items-center gap-2 cursor-pointer select-none shrink-0">
          <span className="text-xs font-medium text-slate-700">
            {enabled ? '사용 중' : '꺼짐'}
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={enabled}
            onClick={() => setEnabled((prev) => !prev)}
            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
              enabled ? 'bg-blue-600' : 'bg-slate-300'
            }`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                enabled ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </label>
      </div>

      {/* Real last recorded expense status */}
      <div className="px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-600 flex flex-wrap items-center justify-between gap-2">
        <span>
          최근 지출 기록일:{' '}
          <strong className="font-mono text-slate-900">
            {status.lastDate ?? '기록 없음'}
          </strong>
          {status.daysSince !== null && (
            <span className="ml-1.5 text-slate-500">
              ({status.daysSince === 0 ? '오늘 작성함' : `${status.daysSince}일 경과`})
            </span>
          )}
        </span>
        <span className="font-mono text-xs text-slate-500">PC·휴대폰 계정 동기화</span>
      </div>

      {errorMsg && (
        <div className="px-3.5 py-2.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}
      {noticeMsg && (
        <div className="px-3.5 py-2.5 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{noticeMsg}</span>
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {/* Interval selector */}
          <div>
            <span className="block text-xs font-medium text-slate-700 mb-1.5">알림 주기</span>
            <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 rounded-lg">
              {INTERVAL_OPTIONS.map((opt) => {
                const selected = intervalDays === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setIntervalDays(opt.value)}
                    className={`py-2 px-2 rounded-md text-center transition-colors ${
                      selected
                        ? 'bg-white text-slate-900 shadow-xs font-semibold'
                        : 'text-slate-600 hover:text-slate-900 font-medium'
                    }`}
                  >
                    <div className="text-xs leading-tight">{opt.label}</div>
                    <div className="text-xs text-slate-500 mt-0.5">{opt.sub}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Time picker */}
          <div>
            <label
              htmlFor="reminder-time"
              className="block text-xs font-medium text-slate-700 mb-1.5"
            >
              희망 알림 시간 (앱 열림 시 기준)
            </label>
            <input
              id="reminder-time"
              type="time"
              value={time}
              onChange={(e) => setTime(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm font-mono text-slate-900 bg-white border border-slate-300 rounded-lg focus:border-blue-600 focus:outline-none"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="w-full sm:w-auto px-4 py-2.5 sm:py-2 text-sm font-medium text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
          >
            {saving ? '저장 중...' : '알림 설정 저장'}
          </button>
        </div>
      </form>

      {/* PWA Install & Web Push Device Registration */}
      <div className="pt-4 border-t border-slate-200 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <Smartphone className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
            <div className="space-y-0.5 min-w-0">
              <h4 className="text-xs font-semibold text-slate-900">
                아이폰 · 안드로이드폰 푸시 알림
              </h4>
              <p className="text-xs text-slate-600 leading-relaxed">
                등록된 기기:{' '}
                <strong className="font-mono text-slate-900">{deviceCount}대</strong>
                {deviceLabels.length > 0 && (
                  <span className="text-slate-500"> ({deviceLabels.join(', ')})</span>
                )}
              </p>
            </div>
          </div>

          <PWAInstallButton />
        </div>

        {isIOS && !isStandalone && (
          <div className="px-3.5 py-2.5 text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg leading-relaxed">
            <strong>아이폰 필수 안내:</strong> iOS 16.4 이상에서 Safari 하단{' '}
            <strong>공유 → 홈 화면에 추가</strong>로 앱을 설치한 뒤, 홈 화면 아이콘으로 열어야
            푸시 알림을 켤 수 있습니다.
          </div>
        )}

        {!pushKeyConfigured && (
          <div className="px-3.5 py-2.5 text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg leading-relaxed">
            서버 푸시 발송 키(<code>VITE_WEB_PUSH_PUBLIC_KEY</code>)가 아직 연결되지 않은
            미리보기 상태입니다. GitHub → Vercel 배포 후 환경변수를 등록하면 실제 잠금화면 푸시
            알림이 동작합니다. (Vercel 무료 Cron 기본 발송: 매일 오후 9시 KST)
          </div>
        )}

        {pushMessage && (
          <div
            className={`px-3.5 py-2.5 text-xs font-medium rounded-lg border flex items-start gap-2 ${
              pushMessage.type === 'ok'
                ? 'text-emerald-800 bg-emerald-50 border-emerald-200'
                : 'text-red-700 bg-red-50 border-red-200'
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
            className={`w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2.5 sm:py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap disabled:opacity-50 ${
              isSubscribed
                ? 'text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-300'
                : 'text-white bg-blue-600 hover:bg-blue-700'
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
            className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 sm:py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
          >
            <Send className="w-3.5 h-3.5 text-slate-500" />
            <span>{testingPush ? '발송 중...' : '테스트 푸시 보내기'}</span>
          </button>

          {browserPermission === 'granted' && (
            <button
              type="button"
              onClick={handleForegroundTest}
              className="px-3 py-2 text-xs font-medium text-slate-500 hover:text-slate-900 whitespace-nowrap"
            >
              현재 브라우저 알림 테스트
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
