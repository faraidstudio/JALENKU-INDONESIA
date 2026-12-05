import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { apiRequest } from '../services/api';
import {
  PUSH_UPDATED_EVENT,
  ensureAutoPushSubscribed,
  getReadyPushRegistration,
  isPushSupportedInBrowser,
  syncPushSubscriptionWithServer,
} from '../services/pushRegistration';

export function usePushNotifications() {
  const { appConfig, user } = useAuth();
  const vapidPublicKey = (appConfig?.vapidPublicKey || '').trim();
  const supported = isPushSupportedInBrowser();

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
    setPermission(Notification.permission);
    try {
      const reg = await getReadyPushRegistration();
      if (!reg || !reg.pushManager) {
        setSubscribed(false);
        return;
      }
      const existing = await reg.pushManager.getSubscription();
      setSubscribed(Boolean(existing));
      if (existing) {
        const syncSig = `${existing.endpoint}|${user?.user_id || 'VISITOR'}|${user?.role || 'guest'}`;
        if (lastSyncedKeyRef.current !== syncSig) {
          lastSyncedKeyRef.current = syncSig;
          void syncPushSubscriptionWithServer(existing, true).catch(() => {});
        }
      }
    } catch {
      setSubscribed(false);
    } finally {
      setChecking(false);
    }
  }, [supported, user?.role, user?.user_id]);

  useEffect(() => {
    void inspectExistingSubscription();
  }, [inspectExistingSubscription]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPushUpdated = () => {
      void inspectExistingSubscription();
    };
    window.addEventListener(PUSH_UPDATED_EVENT, onPushUpdated);
    return () => {
      window.removeEventListener(PUSH_UPDATED_EVENT, onPushUpdated);
    };
  }, [inspectExistingSubscription]);

  const enablePush = useCallback(async (): Promise<{ ok: boolean; reason?: string }> => {
    setBusy(true);
    try {
      const res = await ensureAutoPushSubscribed({
        vapidPublicKey,
        requestPermissionIfDefault: true,
        silent: false,
      });
      setPermission(res.permission);
      setSubscribed(res.subscribed);
      return res.ok ? { ok: true } : { ok: false, reason: res.reason };
    } finally {
      setBusy(false);
    }
  }, [vapidPublicKey]);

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
