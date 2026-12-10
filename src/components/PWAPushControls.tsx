import React, { useEffect, useState } from 'react';
import { Bell, BellOff, BellRing, Download, ExternalLink, Share, Smartphone, WifiOff, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { usePushNotifications } from '../hooks/usePushNotifications';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';

export function PWAInstallButton({
  compact = false,
  className = '',
}: {
  compact?: boolean;
  className?: string;
}) {
  const { shouldShowInstall, isIOS, install } = usePWAInstall();
  const { showToast } = useToast();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (!shouldShowInstall) return null;

  const handleClick = async () => {
    const result = await install();
    if (result === 'ios-manual') {
      setShowIOSGuide(true);
    } else if (result === 'accepted') {
      showToast('Aplikasi JALENKU berhasil dipasang di perangkat Anda.', 'success');
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        title={isIOS ? 'Pasang ke Layar Utama (iPhone/iPad)' : 'Install Aplikasi JALENKU'}
        aria-label="Pasang aplikasi JALENKU"
        className={`inline-flex items-center gap-1.5 rounded-lg border border-blue-200 dark:border-blue-800/80 bg-blue-50/90 dark:bg-blue-950/60 text-[#033EDD] dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/60 transition-colors whitespace-nowrap shrink-0 ${
          compact ? 'px-2.5 py-1.5 text-xs font-semibold' : 'px-3.5 py-2 text-xs font-semibold'
        } ${className}`}
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span>{compact ? 'Install' : 'Pasang Aplikasi'}</span>
      </button>

      {showIOSGuide && (
        <div
          className="fixed inset-0 z-[120] bg-[#020B2B]/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowIOSGuide(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            className="animate-modal-in bg-white dark:bg-[#091536] border border-slate-200 dark:border-blue-800/60 rounded-2xl max-w-sm w-full p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950 text-[#033EDD] dark:text-blue-400 flex items-center justify-center shrink-0">
                  <Smartphone className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-[#041954] dark:text-white font-display">
                    Pasang di iPhone / iPad
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Agar notifikasi bilah status iOS aktif penuh
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <ol className="text-xs text-slate-600 dark:text-slate-300 space-y-2.5 bg-slate-50 dark:bg-[#050C24] border border-slate-200 dark:border-blue-900/50 rounded-xl p-3.5">
              <li className="flex items-start gap-2">
                <span className="font-bold text-[#033EDD] dark:text-blue-400">1.</span>
                <span>
                  Ketuk ikon <Share className="inline w-3.5 h-3.5 mx-0.5 text-[#033EDD]" /> <strong>Bagikan (Share)</strong> di bilah Safari.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <span className="font-bold text-[#033EDD] dark:text-blue-400">2.</span>
                <span>
                  Pilih menu <strong>Tambah ke Layar Utama (Add to Home Screen)</strong> lalu ketuk <strong>Tambah</strong>.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <span className="font-bold text-[#033EDD] dark:text-blue-400">3.</span>
                <span>
                  Buka aplikasi dari ikon JALENKU di Layar Utama, lalu ketuk Izinkan Notifikasi agar popup bilah status aktif otomatis.
                </span>
              </li>
            </ol>

            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="w-full py-2.5 rounded-xl bg-gradient-to-r from-[#033EDD] to-[#041954] text-white text-xs font-semibold"
            >
              Mengerti
            </button>
          </div>
        </div>
      )}
    </>
  );
}

export function PushNotificationButton({
  variant = 'icon',
  label,
}: {
  variant?: 'icon' | 'banner';
  label?: string;
}) {
  const { supported, inIframe, permission, subscribed, busy, enablePush, disablePush } =
    usePushNotifications();
  const { isIOS, isInstalled } = usePWAInstall();
  const { showToast } = useToast();

  if (!supported && variant === 'icon') {
    return null;
  }

  const blockedInIframe = inIframe && permission === 'denied';

  const handleToggle = async () => {
    if (!supported) {
      if (isIOS && !isInstalled) {
        showToast(
          'Di iPhone/iPad, pasang dulu aplikasi lewat menu Bagikan → Tambah ke Layar Utama agar notifikasi popup aktif.',
          'info'
        );
      } else {
        showToast('Browser pada perangkat ini belum mendukung notifikasi bilah status.', 'info');
      }
      return;
    }

    if (subscribed) {
      await disablePush();
      showToast('Notifikasi bilah status perangkat ini dinonaktifkan.', 'info');
      return;
    }

    const res = await enablePush();
    if (res.ok) {
      showToast(
        'Notifikasi bilah status aktif! Anda akan menerima popup saat toko buka, maintenance, atau status pesanan berubah.',
        'success'
      );
    } else {
      showToast(res.reason || 'Izin notifikasi belum diaktifkan.', 'info');
    }
  };

  if (variant === 'banner') {
    return (
      <div className="rounded-xl border border-blue-200/80 dark:border-blue-800/60 bg-blue-50/70 dark:bg-blue-950/40 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-left">
        <div className="flex items-start gap-3">
          <div
            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
              subscribed
                ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400'
                : 'bg-[#033EDD] text-white'
            }`}
          >
            {subscribed ? <BellRing className="w-4 h-4" /> : <Bell className="w-4 h-4" />}
          </div>
          <div className="min-w-0">
            <div className="text-xs sm:text-sm font-bold text-[#041954] dark:text-white">
              {subscribed
                ? 'Notifikasi Bilah Status Perangkat Aktif'
                : blockedInIframe
                  ? 'Buka di Tab Browser untuk Mengaktifkan Notifikasi'
                  : label || 'Aktifkan Popup Notifikasi Bilah Status HP / Perangkat'}
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 leading-relaxed">
              {subscribed
                ? 'Perangkat ini akan menampilkan popup di bilah status saat toko buka, tutup, maintenance, maupun pembaruan pesanan.'
                : blockedInIframe
                  ? 'Tampilan preview dalam bingkai (iframe) dibatasi oleh keamanan browser. Buka situs langsung di tab baru agar notifikasi tidak terblokir otomatis.'
                  : permission === 'denied'
                    ? 'Notifikasi saat ini diblokir di browser. Buka ikon pengaturan di sebelah alamat web → Notifikasi → Izinkan.'
                    : 'Terima pemberitahuan langsung di bilah status HP atau desktop meskipun halaman web sedang ditutup.'}
            </p>
          </div>
        </div>
        {blockedInIframe ? (
          <a
            href={typeof window !== 'undefined' ? window.location.href : '/'}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-gradient-to-r from-[#033EDD] to-[#022488] text-white hover:from-[#0334BA] hover:to-[#021C6D] whitespace-nowrap shrink-0"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Buka di Tab Baru
          </a>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleToggle()}
            className={`px-4 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 ${
              subscribed
                ? 'border border-slate-300 dark:border-blue-800 bg-white dark:bg-[#050C24] text-slate-700 dark:text-slate-200 hover:bg-slate-100'
                : 'bg-gradient-to-r from-[#033EDD] to-[#022488] text-white hover:from-[#0334BA] hover:to-[#021C6D]'
            }`}
          >
            {busy ? 'Memproses...' : subscribed ? 'Nonaktifkan Notif' : 'Aktifkan Notif'}
          </button>
        )}
      </div>
    );
  }

  return (
    <button
      type="button"
      disabled={busy}
      onClick={() => void handleToggle()}
      aria-label={subscribed ? 'Notifikasi bilah status aktif' : 'Aktifkan notifikasi bilah status'}
      title={
        subscribed
          ? 'Notifikasi bilah status aktif (klik untuk nonaktifkan)'
          : blockedInIframe
            ? 'Buka situs di tab penuh untuk mengaktifkan notifikasi'
            : 'Aktifkan popup notifikasi ke bilah status perangkat ini'
      }
      className={`relative p-2 rounded-lg transition-colors ${
        subscribed
          ? 'text-[#033EDD] dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 dark:hover:bg-blue-900/60'
          : permission === 'denied'
            ? 'text-slate-400 hover:bg-slate-100 dark:hover:bg-blue-950/60'
            : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-blue-950/60'
      }`}
    >
      {permission === 'denied' ? (
        <BellOff className="w-4 h-4" />
      ) : subscribed ? (
        <BellRing className="w-4 h-4" />
      ) : (
        <Bell className="w-4 h-4" />
      )}
      {subscribed && (
        <span
          aria-hidden="true"
          className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-emerald-500"
        />
      )}
    </button>
  );
}

export function OfflineIndicator() {
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine
  );

  useEffect(() => {
    const goOnline = () => setIsOnline(true);
    const goOffline = () => setIsOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-16 md:bottom-4 left-1/2 -translate-x-1/2 z-[115] px-4 py-2 rounded-xl bg-amber-600 text-white text-xs font-semibold shadow-lg flex items-center gap-2 whitespace-nowrap"
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      <span>Anda sedang offline — menampilkan data tersimpan sementara.</span>
    </div>
  );
}

export function PushPermissionPrompt({ suppressed = false }: { suppressed?: boolean }) {
  const { user } = useAuth();
  const { supported, inIframe, permission, subscribed, checking, busy, enablePush } =
    usePushNotifications();
  const { isIOS, isInstalled } = usePWAInstall();
  const { showToast } = useToast();

  // In-memory only: dismissed for current app session, re-appears every time the app is opened if not yet allowed.
  const [dismissed, setDismissed] = useState(false);
  const [readyToShow, setReadyToShow] = useState(false);

  const hasLoggedInBefore =
    Boolean(user?.user_id) ||
    (typeof window !== 'undefined' &&
      window.localStorage?.getItem('jalenku_logged_in_device') === '1');
  const needsIOSInstall = !supported && isIOS && !isInstalled;
  const needsPushPermission = supported && (permission !== 'granted' || !subscribed);
  const shouldPrompt = !suppressed && !dismissed && !checking && (needsPushPermission || needsIOSInstall);

  useEffect(() => {
    if (!shouldPrompt) {
      setReadyToShow(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setReadyToShow(true);
    }, hasLoggedInBefore ? 250 : 600);
    return () => window.clearTimeout(timer);
  }, [hasLoggedInBefore, shouldPrompt]);

  if (!shouldPrompt || !readyToShow) {
    return null;
  }

  const isDenied = supported && permission === 'denied';
  const blockedInIframe = inIframe && isDenied;

  const handleAllow = async () => {
    const res = await enablePush();
    if (res.ok) {
      showToast(
        'Notifikasi push diaktifkan! Anda akan menerima pemberitahuan status toko dan pesanan.',
        'success'
      );
      setDismissed(true);
    } else if (res.reason) {
      showToast(res.reason, 'info');
    }
  };

  return (
    <div
      className="fixed inset-x-0 top-4 sm:top-auto sm:bottom-5 z-[95] px-4 sm:px-6 flex justify-center sm:justify-end pointer-events-none"
      role="dialog"
      aria-live="polite"
      aria-label="Pemberitahuan Izin Notifikasi Push"
    >
      <div className="pointer-events-auto w-full max-w-md rounded-2xl bg-white dark:bg-[#091536] border border-blue-200 dark:border-blue-800/80 shadow-2xl shadow-[#020B2B]/25 overflow-hidden animate-modal-in">
        <div className="h-1 w-full bg-gradient-to-r from-[#033EDD] via-[#38BDF8] to-[#F97316]" />
        <div className="p-4 sm:p-5 flex items-start gap-3.5">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
              isDenied && !blockedInIframe
                ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400'
                : 'bg-gradient-to-br from-[#033EDD] to-[#022488] text-white shadow-sm'
            }`}
          >
            {isDenied && !blockedInIframe ? <BellOff className="w-5 h-5" /> : <BellRing className="w-5 h-5" />}
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              <h3 className="text-sm font-bold text-[#041954] dark:text-white font-display leading-snug">
                {blockedInIframe
                  ? 'Aktifkan Notifikasi di Tab Browser'
                  : isDenied
                    ? 'Izin Notifikasi Push Diblokir'
                    : needsIOSInstall
                      ? 'Aktifkan Notifikasi Push di iPhone/iPad'
                      : hasLoggedInBefore
                        ? 'Aktifkan Notifikasi Otomatis Akun Anda'
                        : 'Izinkan Notifikasi Push JALENKU'}
              </h3>
              <button
                type="button"
                onClick={() => setDismissed(true)}
                aria-label="Tutup pemberitahuan notifikasi"
                className="p-1 -mr-1 -mt-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-white transition-colors shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              {blockedInIframe
                ? 'Mode preview dalam bingkai membatasi notifikasi browser secara otomatis. Buka aplikasi langsung di tab browser penuh agar Anda dapat mengizinkan notifikasi push.'
                : isDenied
                  ? 'Notifikasi saat ini diblokir di pengaturan browser Anda. Ketuk ikon pengaturan di sebelah alamat web → Izin / Notifikasi → Izinkan, lalu kembali ke tab ini.'
                  : needsIOSInstall
                    ? 'Ketuk ikon Bagikan (Share) di Safari → Tambah ke Layar Utama, lalu buka aplikasi dari Layar Utama untuk mengizinkan notifikasi push.'
                    : hasLoggedInBefore
                      ? 'Izinkan sekali agar perangkat yang terhubung dengan akun ini otomatis menerima popup status pesanan, pembayaran, tagihan, dan jam buka toko tanpa perlu pengaturan ulang.'
                      : 'Izinkan notifikasi agar Anda langsung menerima pemberitahuan saat toko buka/tutup, promo terbaru, dan pembaruan status pesanan.'}
            </p>

            <div className="mt-3.5 flex flex-wrap items-center gap-2">
              {blockedInIframe && (
                <a
                  href={typeof window !== 'undefined' ? window.location.href : '/'}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setDismissed(true)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-[#033EDD] to-[#022488] hover:from-[#0334BA] hover:to-[#021C6D] text-white text-xs font-semibold shadow-sm"
                >
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                  <span>Buka di Tab Browser</span>
                </a>
              )}
              {supported && !isDenied && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleAllow()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-[#033EDD] to-[#022488] hover:from-[#0334BA] hover:to-[#021C6D] text-white text-xs font-semibold shadow-sm disabled:opacity-60"
                >
                  <BellRing className="w-3.5 h-3.5 shrink-0" />
                  <span>{busy ? 'Mengaktifkan...' : 'Izinkan Notifikasi'}</span>
                </button>
              )}
              {isDenied && !blockedInIframe && (
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-[#033EDD] to-[#022488] text-white text-xs font-semibold shadow-sm"
                >
                  Muat Ulang Setelah Izinkan
                </button>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={() => setDismissed(true)}
                className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-blue-800/80 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-blue-950/60"
              >
                {needsIOSInstall ? 'Mengerti' : 'Nanti Saja'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}


