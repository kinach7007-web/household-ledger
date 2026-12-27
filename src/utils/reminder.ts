import { ExpenseItem, ReminderInterval, ReminderSettings } from '../types/ledger';
import { getTodayISO } from './format';

export const DEFAULT_REMINDER_SETTINGS: ReminderSettings = {
  enabled: false,
  intervalDays: 3,
  time: '21:00',
};

const TIME_PATTERN = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
const DATE_PATTERN = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;

export function isValidReminderInterval(val: unknown): val is ReminderInterval {
  return val === 1 || val === 3 || val === 7;
}

export function parseReminderSettings(raw: unknown): ReminderSettings | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.enabled !== 'boolean') return undefined;
  const intervalDays: ReminderInterval = isValidReminderInterval(obj.intervalDays)
    ? obj.intervalDays
    : 3;
  const time =
    typeof obj.time === 'string' && TIME_PATTERN.test(obj.time) ? obj.time : '21:00';
  const dismissedDate =
    typeof obj.dismissedDate === 'string' && DATE_PATTERN.test(obj.dismissedDate)
      ? obj.dismissedDate
      : undefined;

  return dismissedDate
    ? { enabled: obj.enabled, intervalDays, time, dismissedDate }
    : { enabled: obj.enabled, intervalDays, time };
}

export function sanitizeReminderSettings(input: ReminderSettings): ReminderSettings {
  const intervalDays: ReminderInterval = isValidReminderInterval(input.intervalDays)
    ? input.intervalDays
    : 3;
  const time = TIME_PATTERN.test(input.time) ? input.time : '21:00';
  const dismissedDate =
    input.dismissedDate && DATE_PATTERN.test(input.dismissedDate)
      ? input.dismissedDate
      : undefined;

  return dismissedDate
    ? { enabled: Boolean(input.enabled), intervalDays, time, dismissedDate }
    : { enabled: Boolean(input.enabled), intervalDays, time };
}

export function getIntervalLabel(days: ReminderInterval): string {
  if (days === 1) return '1일마다 (매일)';
  if (days === 3) return '3일마다';
  return '일주일마다 (7일)';
}

export function getCurrentHHMM(): string {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}

export function getLatestExpenseDate(expenses: ExpenseItem[]): string | null {
  let latest: string | null = null;
  for (const item of expenses) {
    if (!DATE_PATTERN.test(item.date)) continue;
    if (!latest || item.date > latest) {
      latest = item.date;
    }
  }
  return latest;
}

export function diffDaysFromToday(isoDate: string, todayISO = getTodayISO()): number {
  const [y1, m1, d1] = isoDate.split('-').map(Number);
  const [y2, m2, d2] = todayISO.split('-').map(Number);
  const t1 = new Date(y1, m1 - 1, d1).getTime();
  const t2 = new Date(y2, m2 - 1, d2).getTime();
  return Math.max(0, Math.round((t2 - t1) / 86400000));
}

export interface ReminderStatus {
  shouldShowBanner: boolean;
  isOverdue: boolean;
  lastDate: string | null;
  daysSince: number | null;
  headline: string;
}

export function getReminderStatus(
  settings: ReminderSettings | undefined,
  expenses: ExpenseItem[],
  todayISO = getTodayISO()
): ReminderStatus {
  const lastDate = getLatestExpenseDate(expenses);
  const daysSince = lastDate ? diffDaysFromToday(lastDate, todayISO) : null;

  if (!settings || !settings.enabled) {
    return {
      shouldShowBanner: false,
      isOverdue: false,
      lastDate,
      daysSince,
      headline: '',
    };
  }

  const isOverdue = lastDate === null || (daysSince !== null && daysSince >= settings.intervalDays);
  const dismissedToday = settings.dismissedDate === todayISO;
  const shouldShowBanner = isOverdue && !dismissedToday;

  let headline = '';
  if (lastDate === null) {
    headline = `아직 기록된 지출이 없습니다. ${getIntervalLabel(settings.intervalDays)} 알림이 설정되어 있습니다.`;
  } else if (daysSince === 0) {
    headline = '오늘 지출이 이미 기록되어 있습니다.';
  } else {
    headline = `마지막 지출 기록(${lastDate}) 후 ${daysSince}일이 지났습니다. 놓친 지출을 기록해 보세요.`;
  }

  return {
    shouldShowBanner,
    isOverdue,
    lastDate,
    daysSince,
    headline,
  };
}

export function supportsWebNotification(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}
