import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { apiRequest } from '../services/api';
import {
  PUSH_UPDATED_EVENT,
  ensureAutoPushSubscribed,
  getReadyPushRegistration,
  isEmbeddedIframe,
  isPushSupportedInBrowser,
  requestNotificationPermissionDirect,
  syncPushSubscriptionWithServer,
} from '../services/pushRegistration';

export function usePushNotifications() {
  const { appConfig, user, sessionChecking } = useAuth();
  const vapidPublicKey = (appConfig?.vapidPublicKey || '').trim();
  const supported = isPushSupportedInBrowser();
  const inIframe = isEmbeddedIframe();

  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    supported ? Notification.permission : 'unsupported'
  );
  const [subscribed, setSubscribed] = useState(false);
  const [checking, setChecking] = useState<boolean>(supported);
  const [busy, setBusy] = useState(false);
  const lastSyncedKeyRef = useRef<string>('');

  const inspectExistingSubscription = useCallback(async () => {
    if (!supported) {
      setChecking(false);
      return;
    }
    const currentPerm = Notification.permission;
    setPermission(currentPerm);
    try {
      const reg = await getReadyPushRegistration();
      if (!reg || !reg.pushManager) {
        setSubscribed(false);
        return;
      }
      let existing = await reg.pushManager.getSubscription();
      if (currentPerm === 'granted' && vapidPublicKey && !sessionChecking) {
        const syncSig = `${existing?.endpoint || 'NONE'}|${user?.user_id || 'VISITOR'}|${user?.role || 'guest'}|${vapidPublicKey}`;
        if (!existing || lastSyncedKeyRef.current !== syncSig) {
          const autoRes = await ensureAutoPushSubscribed({
            vapidPublicKey,
            requestPermissionIfDefault: false,
            silent: true,
          });
          if (autoRes.subscribed) {
            existing = await reg.pushManager.getSubscription();
            if (existing) {
              lastSyncedKeyRef.current = `${existing.endpoint}|${user?.user_id || 'VISITOR'}|${user?.role || 'guest'}|${vapidPublicKey}`;
            }
          }
        }
      } else if (existing && !sessionChecking) {
        const syncSig = `${existing.endpoint}|${user?.user_id || 'VISITOR'}|${user?.role || 'guest'}|${vapidPublicKey}`;
        if (lastSyncedKeyRef.current !== syncSig) {
          lastSyncedKeyRef.current = syncSig;
          void syncPushSubscriptionWithServer(existing, true).catch(() => {});
        }
      }
      setSubscribed(Boolean(existing));
    } catch {
      setSubscribed(false);
    } finally {
      setChecking(false);
    }
  }, [sessionChecking, supported, user?.role, user?.user_id, vapidPublicKey]);

  useEffect(() => {
    void inspectExistingSubscription();
  }, [inspectExistingSubscription]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPushUpdated = () => {
      void inspectExistingSubscription();
    };
    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        void inspectExistingSubscription();
      }
    };
    const onSwMessage = (event: MessageEvent) => {
      if (event.data && event.data.type === 'JALENKU_PUSH_RESUBSCRIBED') {
        lastSyncedKeyRef.current = '';
        void inspectExistingSubscription();
      }
    };

    window.addEventListener(PUSH_UPDATED_EVENT, onPushUpdated);
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', onSwMessage);
    }

    let permStatus: PermissionStatus | null = null;
    const handlePermChange = () => {
      void inspectExistingSubscription();
    };
    if (supported && navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'notifications' as PermissionName })
        .then((status) => {
          permStatus = status;
          status.addEventListener('change', handlePermChange);
        })
        .catch(() => {});
    }

    return () => {
      window.removeEventListener(PUSH_UPDATED_EVENT, onPushUpdated);
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('message', onSwMessage);
      }
      if (permStatus) {
        permStatus.removeEventListener('change', handlePermChange);
      }
    };
  }, [inspectExistingSubscription, supported]);

  const enablePush = useCallback(async (): Promise<{ ok: boolean; reason?: string }> => {
    if (inIframe && supported && Notification.permission === 'denied') {
      return {
        ok: false,
        reason:
          'Mode preview dalam bingkai (iframe) membatasi notifikasi secara otomatis. Buka aplikasi di tab browser baru untuk mengaktifkan notifikasi push.',
      };
    }

    // Request permission synchronously while transient user activation is active
    let directPerm: NotificationPermission =
      supported && typeof Notification !== 'undefined' ? Notification.permission : 'denied';
    if (supported && directPerm === 'default') {
      directPerm = await requestNotificationPermissionDirect();
      setPermission(directPerm);
    }

    if (supported && directPerm !== 'granted') {
      return {
        ok: false,
        reason:
          directPerm === 'denied'
            ? inIframe
              ? 'Browser memblokir notifikasi di dalam tampilan preview. Buka di tab browser penuh untuk mengizinkan.'
              : 'Izin notifikasi diblokir browser. Buka Pengaturan Situs di bilah alamat browser lalu ubah Notifikasi ke Izinkan.'
            : 'Izin notifikasi belum disetujui.',
      };
    }

    setBusy(true);
    try {
      const res = await ensureAutoPushSubscribed({
        vapidPublicKey,
        requestPermissionIfDefault: false,
        silent: false,
      });
      setPermission(res.permission);
      setSubscribed(res.subscribed);
      return res.ok ? { ok: true } : { ok: false, reason: res.reason };
    } finally {
      setBusy(false);
    }
  }, [inIframe, supported, vapidPublicKey]);

  const disablePush = useCallback(async (): Promise<{ ok: boolean }> => {
    if (!supported) return { ok: false };
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await apiRequest('/api/push/unsubscribe', {
          method: 'POST',
          body: JSON.stringify({ endpoint: sub.endpoint }),
        }).catch(() => {});
        await sub.unsubscribe().catch(() => {});
      }
      lastSyncedKeyRef.current = '';
      setSubscribed(false);
      window.dispatchEvent(new Event(PUSH_UPDATED_EVENT));
      return { ok: true };
    } finally {
      setBusy(false);
    }
  }, [supported]);

  const getActiveSubscriptionPayload = useCallback(async () => {
    if (!supported) return null;
    try {
      const reg = await getReadyPushRegistration();
      const sub = await reg?.pushManager.getSubscription();
      if (!sub) return null;
      const json = sub.toJSON();
      if (!sub.endpoint || !json.keys?.p256dh || !json.keys?.auth) return null;
      return {
        endpoint: sub.endpoint,
        keys: {
          p256dh: json.keys.p256dh,
          auth: json.keys.auth,
        },
      };
    } catch {
      return null;
    }
  }, [supported]);

  return {
    supported,
    inIframe,
    permission,
    subscribed,
    checking,
    busy,
    hasVapidKey: Boolean(vapidPublicKey),
    enablePush,
    disablePush,
    refreshPushState: inspectExistingSubscription,
    getActiveSubscriptionPayload,
  };
}
