import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { initializeApp, getApps, deleteApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type Auth,
} from 'firebase/auth';
import {
  apiRequest,
  setAuthToken,
  setTokenRefresher,
  setWorkspaceResourceHints,
} from '../services/api';
import {
  fetchStorefrontBootstrap,
  invalidateStorefrontCache,
  readCachedPublicConfig,
} from '../services/storeCache';
import { useToast } from './ToastContext';
import { ensureAutoPushSubscribed } from '../services/pushRegistration';
import type { PublicAppConfig, UserRecord } from '../types';

interface AuthContextValue {
  user: UserRecord | null;
  appConfig: PublicAppConfig | null;
  loading: boolean;
  sessionChecking: boolean;
  authBusy: boolean;
  authModalOpen: boolean;
  openAuthModal: () => void;
  closeAuthModal: () => void;
  quickLogin: () => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  previewCustomerLogin: (payload: { nama: string; email: string; whatsapp: string }) => Promise<void>;
  previewAdminLogin: (password: string) => Promise<void>;
  claimFirstAdmin: (payload: { nama: string; email: string; password: string }) => Promise<void>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
  refreshConfig: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  appConfig: null,
  loading: true,
  sessionChecking: true,
  authBusy: false,
  authModalOpen: false,
  openAuthModal: () => {},
  closeAuthModal: () => {},
  quickLogin: async () => {},
  signInWithGoogle: async () => {},
  previewCustomerLogin: async () => {},
  previewAdminLogin: async () => {},
  claimFirstAdmin: async () => {},
  logout: async () => {},
  refreshUser: async () => {},
  refreshConfig: async () => {},
});

let firebaseAppInstance: FirebaseApp | null = null;
let firebaseAuthInstance: Auth | null = null;
let explicitAuthInFlight = false;

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const { showToast } = useToast();
  const initialCachedConfig = useMemo(() => readCachedPublicConfig(), []);
  const [user, setUser] = useState<UserRecord | null>(null);
  const [appConfig, setAppConfig] = useState<PublicAppConfig | null>(initialCachedConfig);
  const [loading, setLoading] = useState<boolean>(!initialCachedConfig);
  const [sessionChecking, setSessionChecking] = useState<boolean>(true);
  const [authBusy, setAuthBusy] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);

  const loadConfig = useCallback(async (force = false) => {
    try {
      if (force) invalidateStorefrontCache();
      const boot = await fetchStorefrontBootstrap({ force });
      setAppConfig(boot.config);
      return boot.config;
    } catch {
      return null;
    }
  }, []);

  const syncWithBackend = useCallback(async (): Promise<UserRecord> => {
    const res = await apiRequest<{ user: UserRecord }>('/api/auth/sync', { method: 'POST' });
    setUser(res.user);
    return res.user;
  }, []);

  const triggerAutoPushForUser = useCallback(
    (targetUserId?: string, allowPrompt = true) => {
      if (typeof window === 'undefined' || !targetUserId) return;
      const vapidKey = (appConfig?.vapidPublicKey || '').trim();
      let shouldRequest = false;

      if (allowPrompt && typeof Notification !== 'undefined' && Notification.permission === 'default') {
        const sessionPromptKey = `jalenku_push_prompt_${targetUserId}`;
        try {
          if (!window.sessionStorage.getItem(sessionPromptKey)) {
            window.sessionStorage.setItem(sessionPromptKey, '1');
            shouldRequest = true;
          }
        } catch {
          shouldRequest = true;
        }
      }

      void ensureAutoPushSubscribed({
        vapidPublicKey: vapidKey || undefined,
        requestPermissionIfDefault: shouldRequest,
        silent: true,
      }).catch(() => {});
    },
    [appConfig?.vapidPublicKey]
  );

function readViteEnvFirebaseConfig(): PublicAppConfig['firebaseWeb'] {
  const apiKey = (import.meta.env.VITE_FIREBASE_API_KEY || '').trim();
  const projectId = (import.meta.env.VITE_FIREBASE_PROJECT_ID || '').trim();
  const authDomain = (
    import.meta.env.VITE_FIREBASE_AUTH_DOMAIN ||
    (projectId ? `${projectId}.firebaseapp.com` : '')
  ).trim();
  const appId = (import.meta.env.VITE_FIREBASE_APP_ID || '').trim();

  if (apiKey && projectId && authDomain) {
    return {
      apiKey,
      authDomain,
      projectId,
      ...(appId ? { appId } : {}),
    };
  }
  return null;
}

  useEffect(() => {
    let unsub: (() => void) | undefined;
    let cancelled = false;

    (async () => {
      const envClientCfg = readViteEnvFirebaseConfig();
      const cachedCfg = initialCachedConfig;
      const bootstrapPromise = loadConfig();

      let cfg: PublicAppConfig | null = cachedCfg;
      if (!cfg && !envClientCfg) {
        cfg = await bootstrapPromise;
      } else {
        bootstrapPromise.finally(() => {
          if (!cancelled) setLoading(false);
        });
      }

      if (cancelled) return;

      const resolvedFirebaseCfg =
        cfg?.integrations?.firebaseConfigSource === 'env'
          ? cfg.firebaseWeb
          : envClientCfg || cfg?.firebaseWeb || null;

      setLoading(false);

      if (resolvedFirebaseCfg) {
        const existingDefault = getApps().find((a) => a.name === '[DEFAULT]');
        if (
          existingDefault &&
          (existingDefault.options.projectId !== resolvedFirebaseCfg.projectId ||
            existingDefault.options.apiKey !== resolvedFirebaseCfg.apiKey)
        ) {
          await Promise.all(getApps().map((app) => deleteApp(app).catch(() => {})));
        }

        const primaryApp = getApps().find((a) => a.name === '[DEFAULT]');
        firebaseAppInstance = primaryApp || initializeApp(resolvedFirebaseCfg);
        firebaseAuthInstance = getAuth(firebaseAppInstance);

        setTokenRefresher(async () => {
          const cur = firebaseAuthInstance?.currentUser;
          if (!cur) return null;
          return cur.getIdToken(true);
        });
        unsub = onAuthStateChanged(firebaseAuthInstance, async (fbUser) => {
          if (fbUser) {
            if (explicitAuthInFlight) return;
            try {
              const token = await fbUser.getIdToken();
              setAuthToken(token);
              await syncWithBackend();
            } catch {
              setAuthToken(null);
              setUser(null);
            }
          } else {
            if (explicitAuthInFlight) return;
            setAuthToken(null);
            setUser(null);
          }
          if (!cancelled) setSessionChecking(false);
        });
      } else {
        setSessionChecking(false);
      }
    })();

    return () => {
      cancelled = true;
      if (unsub) unsub();
    };
  }, [initialCachedConfig, loadConfig, syncWithBackend]);

  useEffect(() => {
    if (!user?.user_id) return;
    triggerAutoPushForUser(user.user_id, true);
  }, [user?.user_id, triggerAutoPushForUser]);

  const buildAuthError = (err: unknown): Error => {
    const code = (err as { code?: string })?.code || '';
    const projectId = appConfig?.firebaseWeb?.projectId || appConfig?.integrations?.firebaseProjectId || '';
    const host = typeof window !== 'undefined' ? window.location.hostname : '';
    if (code === 'auth/unauthorized-domain' || (err instanceof Error && err.message.includes('auth/unauthorized-domain'))) {
      const domainLabel = host || 'domain ini';
      const formatted = new Error(
        `Domain "${domainLabel}" belum diizinkan di Firebase Authentication${projectId ? ` (${projectId})` : ''}. Buka Firebase Console → Authentication → Settings → Authorized domains lalu tambahkan: ${domainLabel}`
      ) as Error & { code?: string };
      formatted.code = 'auth/unauthorized-domain';
      return formatted;
    }
    if (code === 'auth/popup-blocked') {
      const formatted = new Error(
        'Popup login Google diblokir oleh browser. Izinkan pop-up untuk situs ini pada bilah alamat browser lalu coba lagi.'
      ) as Error & { code?: string };
      formatted.code = 'auth/popup-blocked';
      return formatted;
    }
    if (err instanceof Error) return err;
    return new Error('Gagal melakukan autentikasi Google.');
  };

  const signInWithGoogle = async () => {
    if (!firebaseAuthInstance) {
      throw new Error('Firebase Authentication Web SDK belum dikonfigurasi.');
    }
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    setAuthBusy(true);
    explicitAuthInFlight = true;
    try {
      const cred = await signInWithPopup(firebaseAuthInstance, provider);
      const token = await cred.user.getIdToken(true);
      setAuthToken(token);
      const syncedUser = await syncWithBackend();
      setAuthModalOpen(false);
      triggerAutoPushForUser(syncedUser.user_id, true);
    } catch (err) {
      setAuthToken(null);
      throw buildAuthError(err);
    } finally {
      explicitAuthInFlight = false;
      setAuthBusy(false);
    }
  };

  const quickLogin = async () => {
    if (!firebaseAuthInstance) {
      setAuthModalOpen(true);
      return;
    }
    if (authBusy) return;
    try {
      await signInWithGoogle();
      showToast('Berhasil masuk dengan akun Google.', 'success');
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        return;
      }
      if (code === 'auth/popup-blocked') {
        showToast('Popup login diblokir browser. Izinkan popup lalu klik Masuk kembali.', 'error');
        setAuthModalOpen(true);
        return;
      }
      if (code === 'auth/unauthorized-domain') {
        showToast(
          err instanceof Error ? err.message : 'Domain belum ditambahkan di Firebase Authorized domains.',
          'error'
        );
        setAuthModalOpen(true);
        return;
      }
      showToast(err instanceof Error ? err.message : 'Gagal masuk dengan Google', 'error');
    }
  };

  const previewCustomerLogin = async (payload: { nama: string; email: string; whatsapp: string }) => {
    const res = await apiRequest<{ token: string; user: UserRecord }>('/api/auth/preview-login', {
      method: 'POST',
      body: JSON.stringify({ mode: 'customer', ...payload }),
    });
    setAuthToken(res.token);
    setUser(res.user);
    setAuthModalOpen(false);
    triggerAutoPushForUser(res.user.user_id, true);
  };

  const previewAdminLogin = async (password: string) => {
    const res = await apiRequest<{ token: string; user: UserRecord }>('/api/auth/preview-login', {
      method: 'POST',
      body: JSON.stringify({ mode: 'admin', password }),
    });
    setAuthToken(res.token);
    setUser(res.user);
    setAuthModalOpen(false);
    triggerAutoPushForUser(res.user.user_id, true);
  };

  const claimFirstAdmin = async (payload: { nama: string; email: string; password: string }) => {
    const res = await apiRequest<{ token: string; user: UserRecord }>('/api/auth/claim-admin', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setAuthToken(res.token);
    setUser(res.user);
    await loadConfig();
    setAuthModalOpen(false);
    triggerAutoPushForUser(res.user.user_id, true);
  };

  const logout = async () => {
    try {
      if (firebaseAuthInstance) {
        await signOut(firebaseAuthInstance);
      }
    } catch {
      // Ignore Firebase signOut errors and always clear local session state
    } finally {
      setAuthToken(null);
      setWorkspaceResourceHints(null, null);
      setUser(null);
      showToast('Anda telah keluar dari akun dengan aman.', 'info', {
        title: 'Sesi Akun Berakhir',
      });
    }
  };

  const refreshUser = async () => {
    if (!user) return;
    await syncWithBackend();
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        appConfig,
        loading,
        sessionChecking,
        authBusy,
        authModalOpen,
        openAuthModal: () => setAuthModalOpen(true),
        closeAuthModal: () => setAuthModalOpen(false),
        quickLogin,
        signInWithGoogle,
        previewCustomerLogin,
        previewAdminLogin,
        claimFirstAdmin,
        logout,
        refreshUser,
        refreshConfig: async () => {
          await loadConfig(true);
        },
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
