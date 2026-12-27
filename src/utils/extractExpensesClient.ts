import { BankAccount, ExpenseTag, ExpenseType } from '../types/ledger';
import { getTodayISO } from './format';

export interface ExtractedExpenseItem {
  date: string;
  description: string;
  amount: number;
  expenseType: ExpenseType;
  suggestedTagIds: string[];
  memo: string;
  confidence: 'high' | 'medium' | 'low';
}

export interface ExtractExpensesResponse {
  expenses: ExtractedExpenseItem[];
  skippedIncomeCount: number;
  detectedAccount: {
    bankName: string;
    accountLastFour: string;
    accountLabel: string;
    matchedAccountId: string;
  };
}

const MAX_WIDTH = 1440;
const MAX_HEIGHT = 3200;
const JPEG_QUALITY = 0.86;
const MAX_RAW_FALLBACK_BYTES = 4 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
]);

function readFileAsBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        reject(new Error('파일을 읽지 못했습니다.'));
        return;
      }
      const commaIdx = reader.result.indexOf(',');
      resolve(commaIdx === -1 ? reader.result : reader.result.slice(commaIdx + 1));
    };
    reader.onerror = () => reject(new Error('파일을 읽는 중 오류가 발생했습니다.'));
    reader.readAsDataURL(file);
  });
}

function loadImageElement(objectUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('이미지를 불러오지 못했습니다.'));
    img.src = objectUrl;
  });
}

async function prepareImagePayload(
  file: File
): Promise<{ mimeType: string; imageBase64: string }> {
  const lowerType = (file.type || '').toLowerCase();

  try {
    const objectUrl = URL.createObjectURL(file);
    try {
      const img = await loadImageElement(objectUrl);
      const srcW = img.naturalWidth || img.width;
      const srcH = img.naturalHeight || img.height;

      if (srcW > 0 && srcH > 0) {
        const scale = Math.min(1, MAX_WIDTH / srcW, MAX_HEIGHT / srcH);
        const targetW = Math.max(1, Math.round(srcW * scale));
        const targetH = Math.max(1, Math.round(srcH * scale));

        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, targetW, targetH);
          ctx.drawImage(img, 0, 0, targetW, targetH);
          const dataUrl = canvas.toDataURL('image/jpeg', JPEG_QUALITY);
          const commaIdx = dataUrl.indexOf(',');
          const base64 = commaIdx === -1 ? dataUrl : dataUrl.slice(commaIdx + 1);
          return { mimeType: 'image/jpeg', imageBase64: base64 };
        }
      }
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  } catch {
    // Fallback for formats the browser canvas cannot decode (e.g., HEIC on desktop Chrome)
  }

  const inferredMime = ALLOWED_MIME_TYPES.has(lowerType)
    ? lowerType
    : file.name.toLowerCase().endsWith('.heic')
    ? 'image/heic'
    : file.name.toLowerCase().endsWith('.heif')
    ? 'image/heif'
    : file.name.toLowerCase().endsWith('.png')
    ? 'image/png'
    : file.name.toLowerCase().endsWith('.webp')
    ? 'image/webp'
    : 'image/jpeg';

  if (file.size > MAX_RAW_FALLBACK_BYTES) {
    throw new Error('사진 용량이 너무 큽니다. JPG 또는 PNG로 저장 후 다시 올려 주세요.');
  }

  const imageBase64 = await readFileAsBase64(file);
  return { mimeType: inferredMime, imageBase64 };
}

export async function extractExpensesFromPhoto(params: {
  file: File;
  idToken: string;
  accounts: BankAccount[];
  tags: ExpenseTag[];
}): Promise<ExtractExpensesResponse> {
  const { mimeType, imageBase64 } = await prepareImagePayload(params.file);

  const response = await fetch('/api/extract-expenses', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${params.idToken}`,
    },
    body: JSON.stringify({
      mimeType,
      imageBase64,
      todayISO: getTodayISO(),
      accounts: params.accounts.map((acc) => ({
        id: acc.id,
        name: acc.name,
        bankName: acc.bankName,
        lastFour: acc.lastFour ?? '',
        purpose: acc.purpose,
      })),
      tags: params.tags.map((tag) => ({
        id: tag.id,
        name: tag.name,
      })),
    }),
  });

  let rawText = '';
  let data: unknown = null;
  try {
    rawText = await response.text();
    data = rawText ? JSON.parse(rawText) : null;
  } catch {
    data = null;
  }

  if (!response.ok) {
    const jsonError =
      typeof data === 'object' &&
      data !== null &&
      'error' in data &&
      typeof (data as { error?: unknown }).error === 'string'
        ? (data as { error: string }).error
        : '';

    const plainClue =
      !jsonError && rawText
        ? rawText
            .replace(/<[^>]+>/g, ' ')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 90)
        : '';

    const serverMsg =
      jsonError ||
      (response.status === 404
        ? '사진 분석 서버(/api/extract-expenses)를 찾을 수 없습니다. (HTTP 404) 앱이 최신 서버 버전으로 배포되었는지 확인해 주세요.'
        : response.status === 413
        ? '사진 용량이 너무 큽니다. 더 작은 사진으로 다시 시도해 주세요. (HTTP 413)'
        : response.status === 504 || response.status === 502
        ? `사진 분석 서버 응답이 지연되었거나 오류가 발생했습니다. (HTTP ${response.status})`
        : plainClue
        ? `사진 분석에 실패했습니다. (HTTP ${response.status}: ${plainClue})`
        : `사진 분석에 실패했습니다. 잠시 후 다시 시도해 주세요. (HTTP ${response.status})`);
    throw new Error(serverMsg);
  }

  return data as ExtractExpensesResponse;
}
