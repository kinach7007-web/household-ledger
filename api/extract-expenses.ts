import { getAdminServices } from './_lib/firebaseAdmin.ts';
import {
  ExtractExpensesError,
  extractExpensesFromImage,
} from './_lib/extractExpenses.ts';

interface VercelReq {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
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

  const authHeader = req.headers.authorization;
  const bearer = Array.isArray(authHeader) ? authHeader[0] : authHeader;
  const idToken = bearer?.startsWith('Bearer ') ? bearer.slice(7).trim() : '';

  if (!idToken) {
    res.status(401).json({ error: '로그인이 필요합니다.' });
    return;
  }

  try {
    const { auth } = getAdminServices();
    const decoded = await auth.verifyIdToken(idToken);
    if (!decoded.email_verified) {
      res.status(403).json({ error: '이메일 인증이 완료된 계정만 사용할 수 있습니다.' });
      return;
    }
  } catch (err) {
    console.error('extract-expenses auth error:', err);
    res.status(401).json({ error: '인증 정보를 확인하지 못했습니다. 다시 로그인해 주세요.' });
    return;
  }

  let rawBody: unknown = req.body;
  if (typeof rawBody === 'string') {
    try {
      rawBody = JSON.parse(rawBody);
    } catch {
      res.status(400).json({ error: '요청 데이터 형식이 올바르지 않습니다.' });
      return;
    }
  }
  const body =
    typeof rawBody === 'object' && rawBody !== null
      ? (rawBody as Record<string, unknown>)
      : {};

  try {
    const result = await extractExpensesFromImage({
      mimeType: body.mimeType,
      imageBase64: body.imageBase64,
      accounts: body.accounts,
      tags: body.tags,
      todayISO: body.todayISO,
    });
    res.status(200).json(result);
  } catch (err) {
    if (err instanceof ExtractExpensesError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    console.error('extract-expenses error:', err);
    res.status(500).json({ error: '사진 분석 처리 중 서버 오류가 발생했습니다.' });
  }
}
