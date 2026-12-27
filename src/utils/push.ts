import { deleteDoc, doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';

export function getWebPushPublicKey(): string {
  const key = import.meta.env.VITE_WEB_PUSH_PUBLIC_KEY;
  return typeof key === 'string' ? key.trim() : '';
}

export function isPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export function isStandalonePWA(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

export function isIOSDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /iphone|ipad|ipod/.test(navigator.userAgent.toLowerCase());
}

export function detectDeviceLabel(): string {
  if (typeof navigator === 'undefined') return '기기';
  const ua = navigator.userAgent.toLowerCase();
  if (/iphone/.test(ua)) return 'iPhone';
  if (/ipad/.test(ua)) return 'iPad';
  if (/android/.test(ua)) return 'Android';
  if (/macintosh|mac os x/.test(ua)) return 'Mac';
  if (/windows/.test(ua)) return 'Windows PC';
  return '웹 브라우저';
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

async function endpointToSubId(endpoint: string): Promise<string> {
  const data = new TextEncoder().encode(endpoint);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const bytes = Array.from(new Uint8Array(hashBuffer));
  return bytes
    .slice(0, 16)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function registerAppServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
  try {
    return await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  } catch {
    return null;
  }
}

export async function getCurrentPushSubscription(): Promise<PushSubscription | null> {
  if (!isPushSupported()) return null;
  try {
    const reg = await navigator.serviceWorker.getRegistration('/');
    if (!reg) return null;
    return await reg.pushManager.getSubscription();
  } catch {
    return null;
  }
}

export async function subscribeThisDevice(uid: string): Promise<{
  ok: boolean;
  reason?: string;
}> {
  if (!isPushSupported()) {
    return {
      ok: false,
      reason: isIOSDevice()
        ? '아이폰에서는 Safari 공유 → 홈 화면에 추가 후 설치된 앱에서 실행해야 푸시 알림을 켤 수 있습니다.'
        : '현재 브라우저는 푸시 알림을 지원하지 않습니다.',
    };
  }

  const publicKey = getWebPushPublicKey();
  if (!publicKey) {
    return {
      ok: false,
      reason:
        '아직 서버 푸시 공개키(VITE_WEB_PUSH_PUBLIC_KEY)가 설정되지 않았습니다. Vercel 배포 후 환경변수를 등록해 주세요.',
    };
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    return {
      ok: false,
      reason: '알림 권한이 거부되었습니다. 브라우저 또는 기기 설정에서 알림을 허용해 주세요.',
    };
  }

  const reg = (await registerAppServiceWorker()) ?? (await navigator.serviceWorker.ready);
  if (!reg) {
    return {
      ok: false,
      reason: '서비스 워커를 등록하지 못했습니다. HTTPS 주소에서 다시 시도해 주세요.',
    };
  }

  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey),
    });
  }

  const json = sub.toJSON();
  const endpoint = json.endpoint ?? sub.endpoint;
  const p256dh = json.keys?.p256dh;
  const authKey = json.keys?.auth;

  if (!endpoint || !endpoint.startsWith('https://') || !p256dh || !authKey) {
    return {
      ok: false,
      reason: '푸시 구독 정보를 가져오지 못했습니다. 다시 시도해 주세요.',
    };
  }

  const subId = await endpointToSubId(endpoint);
  const path = `users/${uid}/pushSubscriptions/${subId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'pushSubscriptions', subId), {
      ownerId: uid,
      endpoint: endpoint.slice(0, 1024),
      p256dh: p256dh.slice(0, 256),
      auth: authKey.slice(0, 128),
      deviceLabel: detectDeviceLabel().slice(0, 60),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { ok: true };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function unsubscribeThisDevice(uid: string): Promise<void> {
  const sub = await getCurrentPushSubscription();
  if (!sub) return;
  const endpoint = sub.endpoint;
  await sub.unsubscribe().catch(() => undefined);

  const subId = await endpointToSubId(endpoint);
  const path = `users/${uid}/pushSubscriptions/${subId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'pushSubscriptions', subId));
  } catch {
    // Ignore delete failure if already removed or expired
  }
}

export async function getCurrentPushSubscriptionId(): Promise<string | null> {
  const sub = await getCurrentPushSubscription();
  if (!sub?.endpoint) return null;
  try {
    return await endpointToSubId(sub.endpoint);
  } catch {
    return null;
  }
}

export async function removePushDevice(
  uid: string,
  subId: string,
  isCurrentDevice: boolean
): Promise<void> {
  if (isCurrentDevice) {
    const sub = await getCurrentPushSubscription();
    if (sub) {
      await sub.unsubscribe().catch(() => undefined);
    }
  }
  const path = `users/${uid}/pushSubscriptions/${subId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'pushSubscriptions', subId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function removeAllPushDevices(uid: string, subIds: string[]): Promise<void> {
  const sub = await getCurrentPushSubscription();
  if (sub) {
    await sub.unsubscribe().catch(() => undefined);
  }
  await Promise.all(
    subIds.map((subId) => deleteDoc(doc(db, 'users', uid, 'pushSubscriptions', subId)))
  );
}

export async function requestTestPush(idToken: string): Promise<{
  ok: boolean;
  message: string;
}> {
  try {
    const res = await fetch('/api/send-test-push', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
    });
    const text = await res.text();
    let data: { ok?: boolean; error?: string; sent?: number } = {};
    try {
      data = JSON.parse(text);
    } catch {
      return {
        ok: false,
        message:
          '현재 미리보기 환경에는 푸시 발송 서버가 연결되어 있지 않습니다. Vercel 배포 및 환경변수 설정 후 테스트해 주세요.',
      };
    }
    if (!res.ok) {
      return {
        ok: false,
        message: data.error || '테스트 푸시 발송에 실패했습니다.',
      };
    }
    return {
      ok: true,
      message: `등록된 기기 ${data.sent ?? 1}대로 테스트 푸시를 보냈습니다.`,
    };
  } catch {
    return {
      ok: false,
      message: '푸시 발송 서버에 연결할 수 없습니다. Vercel 배포 상태를 확인해 주세요.',
    };
  }
}
