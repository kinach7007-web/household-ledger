import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

interface VercelReq {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
}

interface VercelRes {
  status: (code: number) => VercelRes;
  json: (body: unknown) => void;
}

interface AccountHint {
  id: string;
  name: string;
  bankName: string;
  lastFour?: string;
  purpose: string;
}

interface TagHint {
  id: string;
  name: string;
}

interface ExtractedExpenseRow {
  date: string;
  description: string;
  amount: number;
  expenseType: 'fixed' | 'variable';
  suggestedTagIds: string[];
  memo: string;
  confidence: 'high' | 'medium' | 'low';
}

const GOOGLE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
const FALLBACK_PROJECT_ID = 'avid-synthesizer-s3zd3';

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
]);
const MAX_BASE64_LENGTH = 6_000_000;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_TOKEN_RE = /\b\d{1,2}:\d{2}(?::\d{2})?\b/g;
const PAYMENT_METHOD_ONLY_RE =
  /^(현금\s*ic|체크\s*카드|신용\s*카드|카드\s*결제|직불\s*카드|법인\s*카드|카드|계좌\s*이체|자동\s*이체|타행\s*이체|당행\s*이체|이체|오픈\s*뱅킹|펌\s*뱅킹|간편\s*결제|모바일\s*결제|인터넷\s*뱅킹|스마트\s*뱅킹|전자\s*금융|출금|입금|지로|cms|fbs|atm|cd|현금)$/i;

const SYSTEM_INSTRUCTION = `당신은 한국 은행·카드사 모바일 앱 거래내역 캡처 사진에서 지출(출금) 내역만 정확하게 추출하는 회계 보조 도구입니다.

반드시 지켜야 할 규칙:
1. 출금/지출 항목만 추출하세요. 음수 금액(예: -155,970원, -30,270원, -1,000원)이나 출금·카드결제·체크카드·현금IC 결제·이체 출금 항목이 지출입니다.
2. 입금/수입 항목은 모두 제외하고 skippedIncomeCount에 제외된 건수를 정확히 세어 넣으세요. 양수 금액(예: +779원, +2,689원), 캐시백, 이자, 입금, 환급은 절대 expenses에 넣지 마세요.
3. 화면 상단·항목 옆의 잔액/출금가능금액(예: 1,919,710원, 2,484,277원)은 지출 금액이 아니므로 절대 expenses에 넣지 마세요.
4. 날짜(YYYY-MM-DD): 화면 상단 조회 기간(예: 2026.12.18 ~ 2026.12.20)의 연도를 기준으로 각 날짜 구분선(예: 12월 20일, 12월 18일) 아래의 항목들에 정확한 YYYY-MM-DD 날짜를 부여하세요. 연도가 전혀 보이지 않으면 제공된 기준일(todayISO)의 연도를 사용하되, 기준일보다 미래 월이면 전년도 연도를 사용하세요.
5. 금액(amount): 부호(-), 쉼표, '원' 없이 양의 정수 숫자로 반환하세요. 예: -155,970원 -> 155970.
6. 사용처(description): 캡처에 보이는 상호/내역을 그대로 적으세요. 예: (주)이마트, ANTHROPIC* CLA, 한국도로공사, 제3경인고속도.
7. 메모(memo): 반드시 빈 문자열("")로 두세요. 결제 수단/결제구분(예: 현금IC, 체크카드, 카드결제, 신용카드, 계좌이체, 자동이체, 출금, 간편결제 등), 거래 시간(예: 17:17, 11:22:17, 18:03 등), 잔액은 절대 적지 마세요.
8. 지출 성격(expenseType): 월세·관리비·공과금·통신비·보험료·세금·정기 구독료(예: ANTHROPIC* CLA, NETFLIX, YOUTUBE, GPT 등)처럼 매달 반복되는 성격이면 "fixed", 그 외 일반 소비·통행료·마트·식대·주유 등은 "variable".
9. 예상 태그(suggestedTagIds): 반드시 사용자가 전달한 tags 목록에 존재하는 id 중에서만 0~2개를 고르세요. 사용처와 자연스럽게 연결되는 기존 태그가 있으면 넣고, 알맞은 기존 태그가 전혀 없으면 빈 배열([])로 두세요. 존재하지 않는 id를 만들지 마세요.
10. 통장 매칭(detectedAccount): 화면 상단에 보이는 은행명(예: 신한), 계좌 끝 4자리(예: 0928), 통장 별칭(예: 공과금&주유)을 적고, 전달받은 accounts 목록과 일치하는 계좌가 있으면 matchedAccountId에 해당 id를 넣으세요. 확실하지 않으면 빈 문자열("")로 두세요.
11. 사진의 글자가 흐리거나 일부 가려져서 금액·상호가 불확실한 항목은 confidence를 "low" 또는 "medium"으로 표시하세요. 명확히 읽히면 "high".`;

const RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    detectedAccount: {
      type: 'object',
      properties: {
        bankName: { type: 'string', description: '화면에 보이는 은행 또는 카드사명' },
        accountLastFour: { type: 'string', description: '계좌번호 또는 카드번호 끝 4자리 숫자' },
        accountLabel: { type: 'string', description: '화면에 보이는 통장 별칭/상품명' },
        matchedAccountId: {
          type: 'string',
          description: '제공된 accounts 목록 중 가장 일치하는 id, 없으면 빈 문자열',
        },
      },
      required: ['bankName', 'accountLastFour', 'accountLabel', 'matchedAccountId'],
    },
    skippedIncomeCount: {
      type: 'integer',
      description: '제외된 입금/캐시백/이자 등 양수 항목 개수',
    },
    expenses: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          date: { type: 'string', description: 'YYYY-MM-DD 형식의 거래 날짜' },
          description: { type: 'string', description: '사용처 또는 지출 내용' },
          amount: { type: 'integer', description: '양의 정수 지출 금액 (원)' },
          expenseType: {
            type: 'string',
            enum: ['fixed', 'variable'],
            description: '고정 지출(fixed) 또는 변동 지출(variable)',
          },
          suggestedTagIds: {
            type: 'array',
            items: { type: 'string' },
            description: '제공된 tags 목록에 존재하는 예상 태그 id (0~2개)',
          },
          memo: { type: 'string', description: '항상 빈 문자열(""). 결제구분·결제수단·시간·잔액 금지' },
          confidence: {
            type: 'string',
            enum: ['high', 'medium', 'low'],
            description: '인식 신뢰도',
          },
        },
        required: [
          'date',
          'description',
          'amount',
          'expenseType',
          'suggestedTagIds',
          'memo',
          'confidence',
        ],
      },
    },
  },
  required: ['detectedAccount', 'skippedIncomeCount', 'expenses'],
} as const;

let cachedCerts: { map: Record<string, string>; expiresAt: number } | null = null;

function readProjectId(): string {
  const envId = process.env.FIREBASE_PROJECT_ID?.trim() || process.env.VITE_FIREBASE_PROJECT_ID?.trim();
  if (envId) return envId;
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { projectId?: unknown };
      if (typeof parsed.projectId === 'string' && parsed.projectId.trim()) {
        return parsed.projectId.trim();
      }
    }
  } catch {
    // Fall back to known public Firebase project ID below
  }
  return FALLBACK_PROJECT_ID;
}

async function fetchGooglePublicCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (cachedCerts && cachedCerts.expiresAt > now) {
    return cachedCerts.map;
  }

  const resp = await fetch(GOOGLE_CERTS_URL, { method: 'GET' });
  if (!resp.ok) {
    throw new Error(`인증 공개키 조회 실패 (HTTP ${resp.status})`);
  }
  const map = (await resp.json()) as Record<string, string>;
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const ttlSec = maxAgeMatch ? Math.max(60, Math.min(Number(maxAgeMatch[1]), 86400)) : 3600;
  cachedCerts = { map, expiresAt: now + ttlSec * 1000 };
  return map;
}

function decodeBase64Url(segment: string): Buffer {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  return Buffer.from(padded, 'base64');
}

async function verifyFirebaseIdToken(
  token: string,
  projectId: string
): Promise<{ uid: string; emailVerified: boolean }> {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Invalid token format');
  }
  const [headerB64, payloadB64, sigB64] = parts;

  const header = JSON.parse(decodeBase64Url(headerB64).toString('utf8')) as {
    alg?: unknown;
    kid?: unknown;
  };
  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    throw new Error('Invalid token header');
  }

  const certs = await fetchGooglePublicCerts();
  if (!Object.prototype.hasOwnProperty.call(certs, header.kid)) {
    throw new Error('Unknown signing key');
  }
  const certPem = certs[header.kid];

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const isValidSig = verifier.verify(certPem, decodeBase64Url(sigB64));
  if (!isValidSig) {
    throw new Error('Invalid token signature');
  }

  const payload = JSON.parse(decodeBase64Url(payloadB64).toString('utf8')) as {
    aud?: unknown;
    iss?: unknown;
    sub?: unknown;
    exp?: unknown;
    iat?: unknown;
    auth_time?: unknown;
    email_verified?: unknown;
  };

  const nowSec = Math.floor(Date.now() / 1000);
  const expectedIss = `https://securetoken.google.com/${projectId}`;

  if (payload.aud !== projectId || payload.iss !== expectedIss) {
    throw new Error('Token project mismatch');
  }
  if (typeof payload.sub !== 'string' || !payload.sub || payload.sub.length > 128) {
    throw new Error('Invalid subject');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('Token expired');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
    throw new Error('Token issued in the future');
  }
  if (typeof payload.auth_time === 'number' && payload.auth_time > nowSec + 300) {
    throw new Error('Invalid auth_time');
  }

  return {
    uid: payload.sub,
    emailVerified: payload.email_verified === true,
  };
}

function sanitizeString(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function sanitizeExtractedMemo(value: unknown): string {
  const raw = sanitizeString(value, 120);
  if (!raw) return '';
  const cleanedParts = raw
    .split(/[·•|/,]+/)
    .map((part) => part.replace(TIME_TOKEN_RE, '').trim())
    .filter((part) => part.length > 0 && !PAYMENT_METHOD_ONLY_RE.test(part));
  return cleanedParts.join(' · ').slice(0, 120);
}

function sanitizeBase64(raw: string): string {
  const trimmed = raw.trim();
  const commaIdx = trimmed.indexOf(',');
  if (trimmed.startsWith('data:') && commaIdx !== -1) {
    return trimmed.slice(commaIdx + 1).replace(/\s+/g, '');
  }
  return trimmed.replace(/\s+/g, '');
}

function isValidISODate(value: string): boolean {
  if (!ISO_DATE_RE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export default async function handler(req: VercelReq, res: VercelRes) {
  try {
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

    const projectId = readProjectId();
    try {
      const verified = await verifyFirebaseIdToken(idToken, projectId);
      if (!verified.emailVerified) {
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

    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      res.status(503).json({
        error:
          '이미지 분석 API 키(GEMINI_API_KEY)가 아직 설정되지 않았습니다. Settings > Secrets 또는 Vercel 환경변수에 GEMINI_API_KEY를 등록해 주세요.',
      });
      return;
    }

    const mimeType = sanitizeString(body.mimeType, 40).toLowerCase();
    if (!ALLOWED_MIME_TYPES.has(mimeType)) {
      res.status(400).json({
        error: '지원하지 않는 이미지 형식입니다. JPG, PNG, WebP, HEIC 사진만 올려 주세요.',
      });
      return;
    }

    if (typeof body.imageBase64 !== 'string' || !body.imageBase64.trim()) {
      res.status(400).json({ error: '분석할 이미지 데이터가 비어 있습니다.' });
      return;
    }

    const base64Data = sanitizeBase64(body.imageBase64);
    if (base64Data.length > MAX_BASE64_LENGTH) {
      res.status(413).json({
        error: '이미지 용량이 너무 큽니다. 더 작은 사진으로 다시 시도해 주세요.',
      });
      return;
    }
    if (!/^[A-Za-z0-9+/=]+$/.test(base64Data)) {
      res.status(400).json({ error: '이미지 데이터 형식이 올바르지 않습니다.' });
      return;
    }

    const todayISO =
      typeof body.todayISO === 'string' && isValidISODate(body.todayISO.trim())
        ? body.todayISO.trim()
        : new Date().toISOString().slice(0, 10);

    const safeAccounts: AccountHint[] = Array.isArray(body.accounts)
      ? body.accounts
          .slice(0, 60)
          .filter((a): a is Record<string, unknown> => typeof a === 'object' && a !== null)
          .map((a) => ({
            id: sanitizeString(a.id, 80),
            name: sanitizeString(a.name, 50),
            bankName: sanitizeString(a.bankName, 30),
            lastFour: sanitizeString(a.lastFour, 4) || undefined,
            purpose: sanitizeString(a.purpose, 20),
          }))
          .filter((a) => a.id && a.name)
      : [];

    const safeTags: TagHint[] = Array.isArray(body.tags)
      ? body.tags
          .slice(0, 100)
          .filter((t): t is Record<string, unknown> => typeof t === 'object' && t !== null)
          .map((t) => ({
            id: sanitizeString(t.id, 80),
            name: sanitizeString(t.name, 30),
          }))
          .filter((t) => t.id && t.name)
      : [];

    const validAccountIds = new Set(safeAccounts.map((a) => a.id));
    const validTagIds = new Set(safeTags.map((t) => t.id));

    const userPrompt = [
      `기준 날짜(todayISO): ${todayISO}`,
      `등록된 출금 통장 목록(accounts): ${JSON.stringify(safeAccounts)}`,
      `등록된 태그 목록(tags): ${JSON.stringify(safeTags)}`,
      '위 첨부된 은행/카드 거래내역 이미지에서 출금(지출) 항목만 모두 추출하고, 입금(+) 및 잔액 숫자는 제외해 주세요. 예상 태그는 반드시 tags 목록의 id 중에서만 고르고, 해당 통장이 accounts 목록에 있으면 matchedAccountId를 채워 주세요.',
    ].join('\n');

    const { GoogleGenAI } = await import('@google/genai');
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    let rawText = '';
    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
        system_instruction: SYSTEM_INSTRUCTION,
        input: [
          {
            type: 'image',
            mime_type: mimeType,
            data: base64Data,
          },
          {
            type: 'text',
            text: userPrompt,
          },
        ],
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: RESPONSE_SCHEMA,
        },
      });
      rawText = interaction.output_text?.trim() ?? '';
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      const status =
        typeof err === 'object' && err !== null && 'status' in err
          ? Number((err as { status?: unknown }).status)
          : 0;

      if (
        status === 403 ||
        message.includes('PERMISSION_DENIED') ||
        message.includes('API_KEY_INVALID')
      ) {
        res.status(502).json({
          error:
            'API 키가 올바르지 않거나 권한이 없습니다. Settings > Secrets 또는 Vercel 환경변수의 GEMINI_API_KEY를 확인해 주세요.',
        });
        return;
      }
      if (status === 429 || message.includes('RESOURCE_EXHAUSTED')) {
        res.status(429).json({
          error: '이미지 분석 요청 한도를 잠시 초과했습니다. 잠시 후 다시 시도해 주세요.',
        });
        return;
      }
      console.error('extract-expenses gemini error:', message);
      res.status(502).json({ error: '사진 분석 중 오류가 발생했습니다. 다시 시도해 주세요.' });
      return;
    }

    if (!rawText) {
      res.status(502).json({
        error: '사진에서 결과를 읽지 못했습니다. 글자가 선명한 캡처 사진으로 다시 시도해 주세요.',
      });
      return;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      res.status(502).json({
        error: '분석 결과를 해석하지 못했습니다. 다시 한 번 시도해 주세요.',
      });
      return;
    }

    if (typeof parsed !== 'object' || parsed === null) {
      res.status(502).json({ error: '분석 결과 형식이 올바르지 않습니다.' });
      return;
    }

    const root = parsed as Record<string, unknown>;
    const rawAcc =
      typeof root.detectedAccount === 'object' && root.detectedAccount !== null
        ? (root.detectedAccount as Record<string, unknown>)
        : {};
    const matchedAccCandidate = sanitizeString(rawAcc.matchedAccountId, 80);

    const detectedAccount = {
      bankName: sanitizeString(rawAcc.bankName, 30),
      accountLastFour: sanitizeString(rawAcc.accountLastFour, 4).replace(/[^0-9]/g, ''),
      accountLabel: sanitizeString(rawAcc.accountLabel, 40),
      matchedAccountId: validAccountIds.has(matchedAccCandidate) ? matchedAccCandidate : '',
    };

    const skippedIncomeCount =
      typeof root.skippedIncomeCount === 'number' &&
      Number.isFinite(root.skippedIncomeCount) &&
      root.skippedIncomeCount >= 0
        ? Math.min(Math.floor(root.skippedIncomeCount), 500)
        : 0;

    const rawExpenses = Array.isArray(root.expenses) ? root.expenses : [];
    const expenses: ExtractedExpenseRow[] = [];

    for (const entry of rawExpenses.slice(0, 150)) {
      if (typeof entry !== 'object' || entry === null) continue;
      const item = entry as Record<string, unknown>;
      const rawDate = sanitizeString(item.date, 10);
      const date = isValidISODate(rawDate) ? rawDate : todayISO;
      const description = sanitizeString(item.description, 80);
      const amountNum =
        typeof item.amount === 'number'
          ? Math.round(Math.abs(item.amount))
          : Number(String(item.amount ?? '').replace(/[^0-9]/g, ''));

      if (!description || !Number.isFinite(amountNum) || amountNum <= 0) {
        continue;
      }

      const expenseType: 'fixed' | 'variable' =
        item.expenseType === 'fixed' ? 'fixed' : 'variable';

      const suggestedTagIds = Array.isArray(item.suggestedTagIds)
        ? Array.from(
            new Set(
              item.suggestedTagIds
                .map((tid) => sanitizeString(tid, 80))
                .filter((tid) => tid && validTagIds.has(tid))
            )
          ).slice(0, 3)
        : [];

      const memo = sanitizeExtractedMemo(item.memo);
      const confidence: 'high' | 'medium' | 'low' =
        item.confidence === 'low' || item.confidence === 'medium' ? item.confidence : 'high';

      expenses.push({
        date,
        description,
        amount: amountNum,
        expenseType,
        suggestedTagIds,
        memo,
        confidence,
      });
    }

    res.status(200).json({
      expenses,
      skippedIncomeCount,
      detectedAccount,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error('extract-expenses unexpected error:', msg);
    res.status(500).json({ error: `사진 분석 처리 중 서버 오류가 발생했습니다. (${msg.slice(0, 100)})` });
  }
}
