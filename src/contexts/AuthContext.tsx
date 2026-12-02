import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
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
  getWorkspaceAccessToken,
  setAuthToken,
  setTokenRefresher,
  setWorkspaceAccessToken,
  setWorkspaceResourceHints,
} from '../services/api';
import { useToast } from './ToastContext';
import type { PublicAppConfig, UserRecord } from '../types';

export const SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/drive',
];

interface AuthContextValue {
  user: UserRecord | null;
  appConfig: PublicAppConfig | null;
  loading: boolean;
  authBusy: boolean;
  authModalOpen: boolean;
  workspaceConnected: boolean;
  workspaceUserEmail: string | null;
  openAuthModal: () => void;
  closeAuthModal: () => void;
  quickLogin: () => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  connectGoogleWorkspace: () => Promise<string>;
  disconnectGoogleWorkspace: () => void;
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
  authBusy: false,
  authModalOpen: false,
  workspaceConnected: false,
  workspaceUserEmail: null,
  openAuthModal: () => {},
  closeAuthModal: () => {},
  quickLogin: async () => {},
  signInWithGoogle: async () => {},
  connectGoogleWorkspace: async () => '',
  disconnectGoogleWorkspace: () => {},
  previewCustomerLogin: async () => {},
  previewAdminLogin: async () => {},
  claimFirstAdmin: async () => {},
  logout: async () => {},
  refreshUser: async () => {},
  refreshConfig: async () => {},
});

let firebaseAppInstance: FirebaseApp | null = null;
let firebaseAuthInstance: Auth | null = null;
let workspaceAppInstance: FirebaseApp | null = null;
let workspaceAuthInstance: Auth | null = null;
let explicitAuthInFlight = false;

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const { showToast } = useToast();
  const [user, setUser] = useState<UserRecord | null>(null);
  const [appConfig, setAppConfig] = useState<PublicAppConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [authBusy, setAuthBusy] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [workspaceConnected, setWorkspaceConnected] = useState(() => Boolean(getWorkspaceAccessToken()));
  const [workspaceUserEmail, setWorkspaceUserEmail] = useState<string | null>(null);

  const loadConfig = useCallback(async () => {
    try {
      const cfg = await apiRequest<PublicAppConfig>('/api/public/config');
      setAppConfig(cfg);
      return cfg;
    } catch {
      return null;
    }
  }, []);

  const syncWithBackend = useCallback(async () => {
    const res = await apiRequest<{ user: UserRecord }>('/api/auth/sync', { method: 'POST' });
    setUser(res.user);
  }, []);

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

    (async () => {
      const cfg = await loadConfig();
      const envClientCfg = readViteEnvFirebaseConfig();
      const resolvedFirebaseCfg =
        cfg?.integrations?.firebaseConfigSource === 'env'
          ? cfg.firebaseWeb
          : envClientCfg || cfg?.firebaseWeb || null;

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

        const secondaryApp = getApps().find((a) => a.name === 'workspace-oauth');
        workspaceAppInstance = secondaryApp || initializeApp(resolvedFirebaseCfg, 'workspace-oauth');
        workspaceAuthInstance = getAuth(workspaceAppInstance);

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
              setWorkspaceAccessToken(null);
              setWorkspaceResourceHints(null, null);
              setWorkspaceConnected(false);
              setWorkspaceUserEmail(null);
              setUser(null);
            }
          } else {
            if (explicitAuthInFlight) return;
            setAuthToken(null);
            setWorkspaceAccessToken(null);
            setWorkspaceResourceHints(null, null);
            setWorkspaceConnected(false);
            setWorkspaceUserEmail(null);
            setUser(null);
          }
          setLoading(false);
        });
      } else {
        setLoading(false);
      }
    })();

    return () => {
      if (unsub) unsub();
    };
  }, [loadConfig, syncWithBackend]);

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
      await syncWithBackend();
      setAuthModalOpen(false);
    } catch (err) {
      setAuthToken(null);
      throw buildAuthError(err);
    } finally {
      explicitAuthInFlight = false;
      setAuthBusy(false);
    }
  };

  const connectGoogleWorkspace = async (): Promise<string> => {
    const targetAuth = workspaceAuthInstance || firebaseAuthInstance;
    if (!targetAuth) {
      throw new Error('Firebase Authentication Web SDK belum dikonfigurasi.');
    }
    const provider = new GoogleAuthProvider();
    for (const scope of SCOPES) {
      provider.addScope(scope);
    }
    provider.setCustomParameters({
      prompt: 'consent select_account',
      include_granted_scopes: 'true',
    });
    setAuthBusy(true);
    try {
      const cred = await signInWithPopup(targetAuth, provider);
      const credential = GoogleAuthProvider.credentialFromResult(cred);
      if (!credential?.accessToken) {
        throw new Error('Gagal memperoleh token akses Google Workspace. Pastikan popup izin disetujui.');
      }

      // Verify granular consent actually granted both Google Sheets & Google Drive scopes
      try {
        const infoRes = await fetch(
          `https://www.googleapis.com/oauth2/v3/tokeninfo?access_token=${encodeURIComponent(credential.accessToken)}`
        );
        if (infoRes.ok) {
          const info = (await infoRes.json()) as { scope?: string };
          const granted = (info.scope || '').split(/\s+/);
          const hasSheets = granted.some((s) => s === 'https://www.googleapis.com/auth/spreadsheets');
          const hasDrive = granted.some((s) => s === 'https://www.googleapis.com/auth/drive');
          if (!hasSheets || !hasDrive) {
            throw new Error(
              'Izin Google Sheets & Google Drive belum dicentang semua pada layar persetujuan Google. Silakan klik "Sign in with Google" lagi dan centang seluruh kotak izin.'
            );
          }
        }
      } catch (scopeErr) {
        if (scopeErr instanceof Error && scopeErr.message.includes('belum dicentang')) {
          throw scopeErr;
        }
      }

      setWorkspaceAccessToken(credential.accessToken);
      setWorkspaceConnected(true);
      setWorkspaceUserEmail(cred.user.email || null);
      return credential.accessToken;
    } catch (err) {
      throw buildAuthError(err);
    } finally {
      setAuthBusy(false);
    }
  };

  const disconnectGoogleWorkspace = () => {
    setWorkspaceAccessToken(null);
    setWorkspaceConnected(false);
    setWorkspaceUserEmail(null);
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
  };

  const previewAdminLogin = async (password: string) => {
    const res = await apiRequest<{ token: string; user: UserRecord }>('/api/auth/preview-login', {
      method: 'POST',
      body: JSON.stringify({ mode: 'admin', password }),
    });
    setAuthToken(res.token);
    setUser(res.user);
    setAuthModalOpen(false);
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
      setWorkspaceAccessToken(null);
      setWorkspaceResourceHints(null, null);
      setWorkspaceConnected(false);
      setWorkspaceUserEmail(null);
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
        authBusy,
        authModalOpen,
        workspaceConnected,
        workspaceUserEmail,
        openAuthModal: () => setAuthModalOpen(true),
        closeAuthModal: () => setAuthModalOpen(false),
        quickLogin,
        signInWithGoogle,
        connectGoogleWorkspace,
        disconnectGoogleWorkspace,
        previewCustomerLogin,
        previewAdminLogin,
        claimFirstAdmin,
        logout,
        refreshUser,
        refreshConfig: async () => {
          await loadConfig();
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
