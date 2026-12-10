import { apiRequest } from './api';

export const PUSH_UPDATED_EVENT = 'jalenku:push-updated';

export function isEmbeddedIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function isPushSupportedInBrowser(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean(window.isSecureContext) &&
    'Notification' in window &&
    'serviceWorker' in navigator &&
    'PushManager' in window
  );
}

export async function requestNotificationPermissionDirect(): Promise<NotificationPermission> {
  if (typeof Notification === 'undefined') return 'denied';
  if (Notification.permission !== 'default') return Notification.permission;
  if (isEmbeddedIframe()) return Notification.permission;

  return await new Promise<NotificationPermission>((resolve) => {
    try {
      const maybePromise = Notification.requestPermission((legacyResult) => {
        resolve(legacyResult);
      });
      if (maybePromise && typeof maybePromise.then === 'function') {
        maybePromise.then(resolve).catch(() => resolve(Notification.permission));
      }
    } catch {
      resolve(Notification.permission);
    }
  });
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

function applicationServerKeysMatch(
  existingKey: ArrayBuffer | null | undefined,
  expectedBytes: Uint8Array
): boolean {
  if (!existingKey) return true; // Browser didn't expose options.applicationServerKey; assume valid
  const existingBytes = new Uint8Array(existingKey);
  if (existingBytes.byteLength !== expectedBytes.byteLength) return false;
  for (let i = 0; i < expectedBytes.byteLength; i++) {
    if (existingBytes[i] !== expectedBytes[i]) return false;
  }
  return true;
}

async function ensureActiveServiceWorker(
  reg: ServiceWorkerRegistration,
  timeoutMs = 5000
): Promise<void> {
  if (reg.active) return;
  const pending = reg.installing || reg.waiting;
  if (!pending) return;
  await new Promise<void>((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      pending.removeEventListener('statechange', onState);
      resolve();
    };
    const onState = () => {
      if (pending.state === 'activated' || pending.state === 'redundant' || reg.active) {
        done();
      }
    };
    const timer = window.setTimeout(done, timeoutMs);
    pending.addEventListener('statechange', onState);
  });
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
    // Wait briefly for VitePWA's SW (/sw.js or /dev-sw.js) first so we don't race and overwrite scope '/'
    let existing = await navigator.serviceWorker.getRegistration();
    if (!existing) {
      const readyFirst = await waitForReadyWithTimeout(2500);
      if (readyFirst) {
        existing = readyFirst;
      } else {
        existing = await navigator.serviceWorker.getRegistration();
      }
    }

    if (!existing) {
      try {
        existing = await navigator.serviceWorker.register('/push-sw.js', { scope: '/' });
      } catch {
        // Fallback already attempted
      }
    }

    const readyReg = await waitForReadyWithTimeout(5000);
    const reg = readyReg || existing || null;
    if (!reg || !reg.pushManager) return null;
    await ensureActiveServiceWorker(reg, 4000);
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
      perm = await requestNotificationPermissionDirect();
    }

    if (perm !== 'granted') {
      window.dispatchEvent(new Event(PUSH_UPDATED_EVENT));
      const inIframe = isEmbeddedIframe();
      return {
        ok: false,
        permission: perm,
        subscribed: false,
        reason:
          perm === 'denied'
            ? inIframe
              ? 'Browser memblokir izin notifikasi di dalam tampilan preview bingkai (iframe). Buka aplikasi di tab browser penuh untuk mengizinkan notifikasi.'
              : 'Izin notifikasi diblokir browser. Buka Pengaturan Situs di bilah alamat browser lalu ubah Notifikasi ke Izinkan.'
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

    const expectedKeyBytes = urlBase64ToUint8Array(vapidKey);
    let sub = await reg.pushManager.getSubscription();
    if (sub && !applicationServerKeysMatch(sub.options?.applicationServerKey, expectedKeyBytes)) {
      const oldEndpoint = sub.endpoint;
      await sub.unsubscribe().catch(() => {});
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: expectedKeyBytes,
      });
      await apiRequest('/api/push/subscribe', {
        method: 'POST',
        silent,
        body: JSON.stringify({
          previousEndpoint: oldEndpoint,
          subscription: {
            endpoint: sub.endpoint,
            keys: {
              p256dh: sub.toJSON().keys?.p256dh || '',
              auth: sub.toJSON().keys?.auth || '',
            },
          },
        }),
      });
      window.dispatchEvent(new Event(PUSH_UPDATED_EVENT));
      return {
        ok: true,
        permission: 'granted',
        subscribed: true,
      };
    }

    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: expectedKeyBytes,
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
