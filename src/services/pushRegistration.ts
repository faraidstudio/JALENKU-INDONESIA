import { apiRequest } from './api';

export const PUSH_UPDATED_EVENT = 'jalenku:push-updated';

export function isPushSupportedInBrowser(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean(window.isSecureContext) &&
    'Notification' in window &&
    'serviceWorker' in navigator &&
    'PushManager' in window
  );
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i++) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

async function waitForReadyWithTimeout(timeoutMs = 7000): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
  try {
    const reg = await Promise.race<ServiceWorkerRegistration | null>([
      navigator.serviceWorker.ready,
      new Promise<null>((resolve) => {
        window.setTimeout(() => resolve(null), timeoutMs);
      }),
    ]);
    return reg;
  } catch {
    return null;
  }
}

export async function getReadyPushRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
  try {
    let existing = await navigator.serviceWorker.getRegistration();
    if (!existing) {
      try {
        existing = await navigator.serviceWorker.register('/push-sw.js', { scope: '/' });
      } catch {
        // Fallback already attempted
      }
    }

    const readyReg = await waitForReadyWithTimeout(7000);
    const reg = readyReg || existing || null;
    if (!reg || !reg.pushManager) return null;
    return reg;
  } catch {
    return null;
  }
}

export async function syncPushSubscriptionWithServer(
  sub: PushSubscription,
  silent = true
): Promise<void> {
  const json = sub.toJSON();
  const endpoint = sub.endpoint || json.endpoint || '';
  const p256dh = json.keys?.p256dh || '';
  const auth = json.keys?.auth || '';
  if (!endpoint || !p256dh || !auth) return;

  await apiRequest('/api/push/subscribe', {
    method: 'POST',
    silent,
    body: JSON.stringify({
      subscription: {
        endpoint,
        keys: { p256dh, auth },
      },
    }),
  });
}

async function resolveVapidKey(providedKey?: string): Promise<string> {
  const trimmed = String(providedKey || '').trim();
  if (trimmed) return trimmed;
  try {
    const res = await fetch('/api/public/bootstrap');
    if (!res.ok) return '';
    const data = (await res.json()) as { config?: { vapidPublicKey?: string } };
    return String(data?.config?.vapidPublicKey || '').trim();
  } catch {
    return '';
  }
}

export interface EnsurePushResult {
  ok: boolean;
  permission: NotificationPermission | 'unsupported';
  subscribed: boolean;
  reason?: string;
}

export async function ensureAutoPushSubscribed(options: {
  vapidPublicKey?: string;
  requestPermissionIfDefault?: boolean;
  silent?: boolean;
}): Promise<EnsurePushResult> {
  const silent = options.silent !== false;
  if (!isPushSupportedInBrowser()) {
    return {
      ok: false,
      permission: 'unsupported',
      subscribed: false,
      reason: 'Perangkat atau browser ini belum mendukung notifikasi push.',
    };
  }

  try {
    let perm: NotificationPermission = Notification.permission;
    if (perm === 'default' && options.requestPermissionIfDefault) {
      try {
        perm = await Notification.requestPermission();
      } catch {
        perm = Notification.permission;
      }
    }

    if (perm !== 'granted') {
      window.dispatchEvent(new Event(PUSH_UPDATED_EVENT));
      return {
        ok: false,
        permission: perm,
        subscribed: false,
        reason:
          perm === 'denied'
            ? 'Izin notifikasi diblokir browser. Buka Pengaturan Situs browser Anda lalu izinkan Notifikasi.'
            : 'Izin notifikasi belum disetujui.',
      };
    }

    const vapidKey = await resolveVapidKey(options.vapidPublicKey);
    if (!vapidKey) {
      return {
        ok: false,
        permission: perm,
        subscribed: false,
        reason: 'Kunci push server sedang disiapkan. Coba beberapa detik lagi.',
      };
    }

    const reg = await getReadyPushRegistration();
    if (!reg) {
      return {
        ok: false,
        permission: perm,
        subscribed: false,
        reason: 'Service Worker notifikasi belum siap di browser ini.',
      };
    }

    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidKey),
      });
    }

    await syncPushSubscriptionWithServer(sub, silent);
    window.dispatchEvent(new Event(PUSH_UPDATED_EVENT));
    return {
      ok: true,
      permission: 'granted',
      subscribed: true,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gagal mengaktifkan notifikasi perangkat.';
    return {
      ok: false,
      permission: typeof Notification !== 'undefined' ? Notification.permission : 'unsupported',
      subscribed: false,
      reason: silent ? undefined : msg,
    };
  }
}
