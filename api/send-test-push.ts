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

export default async function handler(req: VercelReq, res: VercelRes) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  const subject = process.env.VAPID_SUBJECT?.trim() || 'mailto:admin@example.com';

  if (!publicKey || !privateKey) {
    res.status(503).json({
      error: 'Vercel 환경변수(VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY)가 아직 설정되지 않았습니다.',
    });
    return;
  }

  const authHeader = req.headers.authorization;
  const bearer = Array.isArray(authHeader) ? authHeader[0] : authHeader;
  const idToken = bearer?.startsWith('Bearer ') ? bearer.slice(7).trim() : '';

  if (!idToken) {
    res.status(401).json({ error: '로그인이 필요합니다.' });
    return;
  }

  try {
    const { auth, db, hasServiceAccount } = getAdminServices();
    const decoded = await auth.verifyIdToken(idToken);
    if (!decoded.email_verified) {
      res.status(403).json({ error: '이메일 인증이 완료된 계정만 사용할 수 있습니다.' });
      return;
    }

    if (!hasServiceAccount) {
      res.status(503).json({
        error:
          'FIREBASE_SERVICE_ACCOUNT_JSON 환경변수가 설정되지 않아 기기 구독 정보를 조회할 수 없습니다.',
      });
      return;
    }

    webpush.setVapidDetails(subject, publicKey, privateKey);

    const subsSnap = await db
      .collection('users')
      .doc(decoded.uid)
      .collection('pushSubscriptions')
      .limit(20)
      .get();

    if (subsSnap.empty) {
      res.status(400).json({ error: '등록된 푸시 알림 기기가 없습니다. 먼저 알림을 켜 주세요.' });
      return;
    }

    const payload = JSON.stringify({
      title: '지출장부 푸시 알림 테스트',
      body: '정상 연결되었습니다! 설정한 주기마다 지출장부 작성을 알려드립니다.',
      url: '/',
      tag: 'jichul-ledger-test',
    });

    let sent = 0;
    const deletions: Promise<unknown>[] = [];

    for (const subDoc of subsSnap.docs) {
      const data = subDoc.data();
      if (typeof data.endpoint !== 'string' || typeof data.p256dh !== 'string' || typeof data.auth !== 'string') {
        continue;
      }
      try {
        await webpush.sendNotification(
          {
            endpoint: data.endpoint,
            keys: { p256dh: data.p256dh, auth: data.auth },
          },
          payload
        );
        sent += 1;
      } catch (err: unknown) {
        const statusCode =
          typeof err === 'object' && err !== null && 'statusCode' in err
            ? Number((err as { statusCode?: unknown }).statusCode)
            : 0;
        if (statusCode === 404 || statusCode === 410) {
          deletions.push(subDoc.ref.delete());
        }
      }
    }

    if (deletions.length > 0) {
      await Promise.allSettled(deletions);
    }

    res.status(200).json({ ok: true, sent });
  } catch (error) {
    console.error('send-test-push error:', error);
    res.status(500).json({ error: '테스트 푸시 발송 중 오류가 발생했습니다.' });
  }
}
