import crypto from 'node:crypto';
import * as webpush from 'web-push';
import { getAdminServices } from './_lib/firebaseAdmin.ts';

interface VercelReq {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
}

interface VercelRes {
  status: (code: number) => VercelRes;
  json: (body: unknown) => void;
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function getKoreaTodayISO(): string {
  const now = new Date();
  const kst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  const y = kst.getUTCFullYear();
  const m = String(kst.getUTCMonth() + 1).padStart(2, '0');
  const d = String(kst.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function diffDaysISO(fromISO: string, toISO: string): number {
  const [y1, m1, d1] = fromISO.split('-').map(Number);
  const [y2, m2, d2] = toISO.split('-').map(Number);
  const t1 = Date.UTC(y1, m1 - 1, d1);
  const t2 = Date.UTC(y2, m2 - 1, d2);
  return Math.max(0, Math.round((t2 - t1) / 86400000));
}

export default async function handler(req: VercelReq, res: VercelRes) {
  if (req.method !== 'GET' && req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const cronSecret = process.env.CRON_SECRET?.trim();
  const authHeader = req.headers.authorization;
  const bearer = Array.isArray(authHeader) ? authHeader[0] : authHeader;
  const token = bearer?.startsWith('Bearer ') ? bearer.slice(7).trim() : '';

  if (!cronSecret || !token || !safeEqual(token, cronSecret)) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  const subject = process.env.VAPID_SUBJECT?.trim() || 'mailto:admin@example.com';

  if (!publicKey || !privateKey) {
    res.status(503).json({ error: 'VAPID environment variables not configured' });
    return;
  }

  try {
    const { db, hasServiceAccount } = getAdminServices();
    if (!hasServiceAccount) {
      res.status(503).json({ error: 'FIREBASE_SERVICE_ACCOUNT_JSON not configured' });
      return;
    }

    webpush.setVapidDetails(subject, publicKey, privateKey);

    const todayISO = getKoreaTodayISO();
    const usersSnap = await db
      .collection('users')
      .where('reminderSettings.enabled', '==', true)
      .limit(500)
      .get();

    let notifiedUsers = 0;
    let sentCount = 0;
    let removedCount = 0;

    for (const userDoc of usersSnap.docs) {
      const userData = userDoc.data();
      if (userData.isSuspended === true) continue;

      const settings = userData.reminderSettings as
        | { enabled?: boolean; intervalDays?: number; dismissedDate?: string }
        | undefined;
      if (!settings?.enabled) continue;
      if (settings.dismissedDate === todayISO) continue;

      const intervalDays =
        settings.intervalDays === 1 || settings.intervalDays === 3 || settings.intervalDays === 7
          ? settings.intervalDays
          : 3;

      // Check most recent recorded expense date
      const latestSnap = await userDoc.ref
        .collection('expenses')
        .orderBy('date', 'desc')
        .limit(1)
        .get();

      let daysSince: number | null = null;
      let lastDate: string | null = null;
      if (!latestSnap.empty) {
        const d = latestSnap.docs[0].data();
        if (typeof d.date === 'string' && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(d.date)) {
          lastDate = d.date;
          daysSince = diffDaysISO(d.date, todayISO);
        }
      }

      const isDue = lastDate === null || (daysSince !== null && daysSince >= intervalDays);
      if (!isDue) continue;

      const subsSnap = await userDoc.ref.collection('pushSubscriptions').limit(20).get();
      if (subsSnap.empty) continue;

      const bodyText =
        lastDate === null
          ? '아직 기록된 지출이 없습니다. 오늘 첫 지출을 기록해 보세요.'
          : `마지막 지출 기록(${lastDate}) 후 ${daysSince}일이 지났습니다. 놓친 지출을 기록해 보세요.`;

      const payload = JSON.stringify({
        title: '지출장부 작성할 시간입니다',
        body: bodyText,
        url: '/',
        tag: `jichul-reminder-${todayISO}`,
      });

      let userSent = false;
      for (const subDoc of subsSnap.docs) {
        const subData = subDoc.data();
        if (
          typeof subData.endpoint !== 'string' ||
          typeof subData.p256dh !== 'string' ||
          typeof subData.auth !== 'string'
        ) {
          continue;
        }
        try {
          await webpush.sendNotification(
            {
              endpoint: subData.endpoint,
              keys: { p256dh: subData.p256dh, auth: subData.auth },
            },
            payload
          );
          sentCount += 1;
          userSent = true;
        } catch (err: unknown) {
          const statusCode =
            typeof err === 'object' && err !== null && 'statusCode' in err
              ? Number((err as { statusCode?: unknown }).statusCode)
              : 0;
          if (statusCode === 404 || statusCode === 410) {
            await subDoc.ref.delete();
            removedCount += 1;
          }
        }
      }

      if (userSent) notifiedUsers += 1;
    }

    res.status(200).json({ ok: true, todayISO, notifiedUsers, sentCount, removedCount });
  } catch (error) {
    console.error('send-reminders error:', error);
    res.status(500).json({ error: 'Reminder cron failed' });
  }
}
