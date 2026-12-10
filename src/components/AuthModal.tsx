import React, { useEffect, useState } from 'react';
import { X, ShieldCheck, LogIn, UserPlus, Copy, AlertTriangle } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { StoreLogo } from './StoreLogo';
import {
  isEmbeddedIframe,
  isPushSupportedInBrowser,
  requestNotificationPermissionDirect,
} from '../services/pushRegistration';

export function AuthModal() {
  const {
    authModalOpen,
    closeAuthModal,
    appConfig,
    signInWithGoogle,
    previewCustomerLogin,
    previewAdminLogin,
    claimFirstAdmin,
  } = useAuth();
  const { showToast } = useToast();

  const [tab, setTab] = useState<'customer' | 'admin'>('customer');
  const [nama, setNama] = useState('');
  const [email, setEmail] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [unauthorizedHost, setUnauthorizedHost] = useState<string | null>(null);

  useEffect(() => {
    if (!authModalOpen) {
      setUnauthorizedHost(null);
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) closeAuthModal();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [authModalOpen, busy, closeAuthModal]);

  if (!authModalOpen) return null;

  const firebaseReady = Boolean(appConfig?.firebaseWeb);
  const adminClaimed = Boolean(appConfig?.integrations.adminClaimed || appConfig?.integrations.adminEnvConfigured);

  const handleGoogleLogin = async () => {
    setBusy(true);
    setUnauthorizedHost(null);
    try {
      await signInWithGoogle();
      showToast('Berhasil masuk dengan akun Google.', 'success');
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (
        code === 'auth/unauthorized-domain' ||
        (err instanceof Error && err.message.includes('Authorized domains'))
      ) {
        setUnauthorizedHost(window.location.hostname);
      }
      showToast(err instanceof Error ? err.message : 'Gagal masuk dengan Google', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handlePreviewCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (
        isPushSupportedInBrowser() &&
        !isEmbeddedIframe() &&
        typeof Notification !== 'undefined' &&
        Notification.permission === 'default'
      ) {
        await requestNotificationPermissionDirect().catch(() => {});
      }
      await previewCustomerLogin({ nama, email, whatsapp });
      showToast('Berhasil masuk ke akun pelanggan.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal masuk', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleAdminSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (
        isPushSupportedInBrowser() &&
        !isEmbeddedIframe() &&
        typeof Notification !== 'undefined' &&
        Notification.permission === 'default'
      ) {
        await requestNotificationPermissionDirect().catch(() => {});
      }
      if (!adminClaimed) {
        await claimFirstAdmin({
          nama: nama || 'Admin JALENKU',
          email: email || 'fara.idstudio@gmail.com',
          password,
        });
        showToast('Akses admin pertama berhasil diklaim dan diamankan.', 'success');
      } else {
        await previewAdminLogin(password);
        showToast('Berhasil masuk sebagai Admin.', 'success');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal autentikasi admin', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#020B2B]/70 backdrop-blur-md flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) closeAuthModal();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="animate-modal-in bg-white dark:bg-[#091536] border border-slate-200/90 dark:border-blue-800/60 rounded-2xl max-w-md w-full shadow-2xl shadow-[#020B2B]/40 overflow-hidden"
      >
        <div className="h-1 w-full bg-gradient-to-r from-[#033EDD] via-[#38BDF8] to-[#F59E0B]" />

        <div className="p-6">
          <div className="flex items-start justify-between gap-3 mb-5">
            <div className="flex items-center gap-3 min-w-0">
              <StoreLogo src={appConfig?.logoUrl} alt="JALENKU INDONESIA" size="md" />
              <div className="min-w-0">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[#033EDD] dark:text-blue-400">
                  Akses Akun Terverifikasi
                </div>
                <h2 className="text-lg sm:text-xl font-bold text-[#041954] dark:text-white font-display leading-snug">
                  Masuk ke JALENKU INDONESIA
                </h2>
              </div>
            </div>
            <button
              type="button"
              onClick={closeAuthModal}
              disabled={busy}
              aria-label="Tutup"
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-blue-950/60 transition-colors shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mb-5 leading-relaxed">
            Kelola pesanan digital, riwayat catatan admin, langganan aktif, tagihan, dan poin loyalitas Anda.
          </p>

          {firebaseReady ? (
            <div className="space-y-4">
              {unauthorizedHost && (
                <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 text-xs text-amber-950 dark:text-amber-100 space-y-2">
                  <div className="flex items-start gap-2 font-semibold">
                    <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    <span>Domain belum diizinkan di Firebase Console</span>
                  </div>
                  <p className="leading-relaxed text-amber-900/90 dark:text-amber-200/90">
                    Buka proyek <strong>{appConfig?.firebaseWeb?.projectId}</strong> di Firebase Console →{' '}
                    <strong>Authentication → Settings → Authorized domains</strong>, lalu tambahkan domain berikut:
                  </p>
                  <div className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-white/80 dark:bg-[#050C24] border border-amber-200 dark:border-amber-800/60">
                    <code className="text-[11px] font-mono break-all text-slate-900 dark:text-amber-100">
                      {unauthorizedHost}
                    </code>
                    <button
                      type="button"
                      onClick={async () => {
                        await navigator.clipboard?.writeText(unauthorizedHost);
                        showToast('Domain disalin ke clipboard.', 'success');
                      }}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-semibold shrink-0"
                    >
                      <Copy className="w-3 h-3" />
                      Salin
                    </button>
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={handleGoogleLogin}
                disabled={busy}
                className="w-full flex items-center justify-center gap-3 px-4 py-3 rounded-xl bg-gradient-to-r from-[#033EDD] to-[#041954] hover:from-[#0334BE] hover:to-[#021244] text-white font-semibold text-sm shadow-lg shadow-blue-950/20 transition-all disabled:opacity-60"
              >
                <LogIn className="w-4 h-4" />
                {busy ? 'Menghubungkan Google...' : 'Masuk / Daftar dengan Google'}
              </button>
              <p className="text-xs text-slate-500 dark:text-slate-400 text-center">
                Terverifikasi aman melalui Firebase Authentication &amp; Google Sign-In.
              </p>
            </div>
          ) : (
            <div>
              <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-[#050C24] border border-slate-200 dark:border-blue-900/50 rounded-xl mb-5">
                <button
                  type="button"
                  onClick={() => setTab('customer')}
                  className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-colors ${
                    tab === 'customer'
                      ? 'bg-white dark:bg-[#091536] text-[#041954] dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Pelanggan
                </button>
                <button
                  type="button"
                  onClick={() => setTab('admin')}
                  className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-colors ${
                    tab === 'admin'
                      ? 'bg-white dark:bg-[#091536] text-[#041954] dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Admin Marketplace
                </button>
              </div>

              {tab === 'customer' ? (
                <form onSubmit={handlePreviewCustomer} className="space-y-3.5">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Nama Lengkap
                    </label>
                    <input
                      type="text"
                      required
                      value={nama}
                      onChange={(e) => setNama(e.target.value)}
                      placeholder="Contoh: Budi Santoso"
                      className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-blue-900/70 bg-white dark:bg-[#050C24] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Email
                    </label>
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="nama@email.com"
                      className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-blue-900/70 bg-white dark:bg-[#050C24] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      Nomor WhatsApp
                    </label>
                    <input
                      type="tel"
                      required
                      value={whatsapp}
                      onChange={(e) => setWhatsapp(e.target.value)}
                      placeholder="081234567890"
                      className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-blue-900/70 bg-white dark:bg-[#050C24] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#033EDD] to-[#041954] hover:from-[#0334BE] hover:to-[#021244] text-white text-sm font-semibold disabled:opacity-60"
                  >
                    <UserPlus className="w-4 h-4" />
                    {busy ? 'Memproses...' : 'Masuk sebagai Pelanggan'}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleAdminSubmit} className="space-y-3.5">
                  {!adminClaimed ? (
                    <>
                      <div className="p-3 rounded-xl bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-900 text-xs text-blue-900 dark:text-blue-200">
                        Setup Pertama: Buat password admin untuk mengelola katalog, Google Sheets, Drive, dan tagihan.
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                          Email Admin
                        </label>
                        <input
                          type="email"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="fara.idstudio@gmail.com"
                          className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-blue-900/70 bg-white dark:bg-[#050C24] text-slate-900 dark:text-white"
                        />
                      </div>
                    </>
                  ) : (
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#050C24]/70 border border-slate-200 dark:border-blue-900/50 text-xs text-slate-600 dark:text-slate-300">
                      Masukkan password admin yang telah diklaim atau konfigurasi Firebase Auth.
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      {adminClaimed ? 'Password Admin' : 'Buat Password Admin (min. 8 karakter)'}
                    </label>
                    <input
                      type="password"
                      required
                      minLength={adminClaimed ? 1 : 8}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-blue-900/70 bg-white dark:bg-[#050C24] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#033EDD] to-[#041954] hover:from-[#0334BE] hover:to-[#021244] text-white text-sm font-semibold disabled:opacity-60"
                  >
                    <ShieldCheck className="w-4 h-4" />
                    {busy ? 'Memverifikasi...' : adminClaimed ? 'Masuk ke Dashboard Admin' : 'Klaim & Aktifkan Admin'}
                  </button>
                </form>
              )}

              <p className="mt-4 text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                Firebase Google Sign-In aktif otomatis setelah konfigurasi `VITE_FIREBASE_*` dan `FIREBASE_*` tersedia.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
