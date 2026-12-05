import React from 'react';
import {
  ShoppingBag,
  Sun,
  Moon,
  User,
  ShieldCheck,
  Home,
  LayoutGrid,
  History,
  Menu,
  X,
  Clock,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useCart } from '../contexts/CartContext';
import { useTheme } from '../contexts/ThemeContext';
import { StoreLogo } from './StoreLogo';
import { PWAInstallButton, PushNotificationButton } from './PWAPushControls';
import { resolveEffectiveStoreState } from '../utils/storeHours';

export type AppRoute =
  | 'home'
  | 'products'
  | 'categories'
  | 'product-detail'
  | 'checkout'
  | 'dashboard'
  | 'admin'
  | 'about'
  | 'how-to-buy'
  | 'terms'
  | 'privacy'
  | 'help'
  | 'contact';

interface NavbarProps {
  currentRoute: AppRoute;
  onNavigate: (route: AppRoute, params?: Record<string, string>) => void;
}

const STORE_STATUS_META: Record<
  'BUKA' | 'SIBUK' | 'TUTUP' | 'MAINTENANCE',
  { label: string; dotClass: string; bannerClass: string }
> = {
  BUKA: {
    label: 'Toko Buka',
    dotClass: 'bg-emerald-400',
    bannerClass: '',
  },
  SIBUK: {
    label: 'Antrean Ramai',
    dotClass: 'bg-amber-400',
    bannerClass: 'bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-900/60 text-amber-900 dark:text-amber-200',
  },
  TUTUP: {
    label: 'Toko Tutup',
    dotClass: 'bg-rose-400',
    bannerClass: 'bg-rose-50 dark:bg-rose-950/40 border-b border-rose-200 dark:border-rose-900/60 text-rose-900 dark:text-rose-200',
  },
  MAINTENANCE: {
    label: 'Pemeliharaan Sistem',
    dotClass: 'bg-rose-500',
    bannerClass: 'bg-rose-50 dark:bg-rose-950/40 border-b border-rose-200 dark:border-rose-900/60 text-rose-900 dark:text-rose-200',
  },
};

export function Navbar({ currentRoute, onNavigate }: NavbarProps) {
  const { user, appConfig, authBusy, quickLogin } = useAuth();
  const { totalItems, drawerOpen, openDrawer, closeDrawer } = useCart();
  const { theme, toggleTheme } = useTheme();
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);
  const [nowTick, setNowTick] = React.useState(() => Date.now());

  React.useEffect(() => {
    const timer = window.setInterval(() => {
      setNowTick(Date.now());
    }, 30000);
    return () => window.clearInterval(timer);
  }, []);

  const navItems: Array<{ label: string; route: AppRoute; params?: Record<string, string> }> = [
    { label: 'Beranda', route: 'home' },
    { label: 'Semua Produk', route: 'products' },
    { label: 'Kategori', route: 'categories' },
    { label: 'Riwayat', route: 'dashboard', params: { tab: 'orders' } },
    { label: 'Langganan', route: 'dashboard', params: { tab: 'subscriptions' } },
    { label: 'Tukar Poin', route: 'dashboard', params: { tab: 'vouchers' } },
  ];

  const handleLink = (route: AppRoute, params?: Record<string, string>) => {
    setMobileMenuOpen(false);
    closeDrawer();
    if (route === 'dashboard' && !user) {
      void quickLogin();
      return;
    }
    onNavigate(route, params);
  };

  const tickerText =
    appConfig?.announcement ||
    'Selamat datang di JALENKU INDONESIA! Belanja produk digital favoritmu dengan harga terjangkau, proses terverifikasi, dan konfirmasi admin cepat.';
  const operationalHours =
    appConfig?.operationalHours ||
    'Senin – Minggu, 08:00 – 22:00 WIB';
  const resolvedState = React.useMemo(
    () =>
      resolveEffectiveStoreState({
        operationalHours,
        manualStoreStatus: appConfig?.manualStoreStatus ?? appConfig?.storeStatus,
        maintenanceMode: Boolean(appConfig?.maintenanceMode),
        rawStatusNote: appConfig?.storeStatusNote,
        now: new Date(nowTick),
      }),
    [
      operationalHours,
      appConfig?.manualStoreStatus,
      appConfig?.storeStatus,
      appConfig?.maintenanceMode,
      appConfig?.storeStatusNote,
      nowTick,
    ]
  );
  const activeStoreStatus = resolvedState.storeStatus;
  const statusMeta = STORE_STATUS_META[activeStoreStatus] || STORE_STATUS_META.BUKA;
  const statusNote = resolvedState.storeStatusNote;

  return (
    <>
      {tickerText && (
        <div
          className="w-full h-8 bg-gradient-to-r from-[#021652] via-[#033EDD] to-[#021652] text-white text-xs font-medium flex items-center overflow-hidden border-b border-orange-500/40 jalenku-marquee-wrapper"
          role="region"
          aria-label="Pengumuman toko"
        >
          <div className="jalenku-marquee-track">
            <span className="inline-flex items-center gap-6 px-6 whitespace-nowrap">
              <span className="inline-flex items-center gap-1.5 font-semibold text-white">
                <span aria-hidden="true" className={`w-2 h-2 rounded-full ${statusMeta.dotClass} shrink-0`} />
                <span>{statusMeta.label}</span>
              </span>
              <span aria-hidden="true" className="w-1.5 h-1.5 rotate-45 bg-[#F97316] shrink-0" />
              <span>{statusNote ? `${statusNote} — ${tickerText}` : tickerText}</span>
              <span aria-hidden="true" className="w-1.5 h-1.5 rotate-45 bg-[#FB923C] shrink-0" />
              <span className="text-orange-200 font-semibold">Jam Operasional: {operationalHours}</span>
            </span>
            <span aria-hidden="true" className="inline-flex items-center gap-6 px-6 whitespace-nowrap">
              <span className="inline-flex items-center gap-1.5 font-semibold text-white">
                <span className={`w-2 h-2 rounded-full ${statusMeta.dotClass} shrink-0`} />
                <span>{statusMeta.label}</span>
              </span>
              <span className="w-1.5 h-1.5 rotate-45 bg-[#F97316] shrink-0" />
              <span>{statusNote ? `${statusNote} — ${tickerText}` : tickerText}</span>
              <span className="w-1.5 h-1.5 rotate-45 bg-[#FB923C] shrink-0" />
              <span className="text-orange-200 font-semibold">Jam Operasional: {operationalHours}</span>
            </span>
          </div>
        </div>
      )}

      <header className="sticky top-0 z-40 w-full bg-white/95 dark:bg-[#050C24]/95 backdrop-blur-md border-b border-slate-200/90 dark:border-blue-950/70">
        <div className="w-full px-3 sm:px-6 lg:px-10 xl:px-14 h-16 flex items-center justify-between gap-2 sm:gap-4 lg:gap-8 min-w-0">
          {/* Zone 1: Single-line Brand Logo & Full Wordmark (never truncated on mobile/tablet) */}
          <button
            onClick={() => handleLink('home')}
            className="inline-flex items-center gap-2 sm:gap-2.5 text-[15px] sm:text-lg font-extrabold tracking-tight text-[#041954] dark:text-white whitespace-nowrap shrink-0 font-display text-left"
          >
            <StoreLogo src={appConfig?.logoUrl} alt={appConfig?.appName || 'JALENKU INDONESIA'} size="md" />
            <span>{appConfig?.appName || 'JALENKU INDONESIA'}</span>
          </button>

          {/* Zone 2: Concise single-line navigation links */}
          <nav className="hidden lg:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-300">
            {navItems.map((item) => {
              const active = currentRoute === item.route;
              return (
                <button
                  key={item.label}
                  onClick={() => handleLink(item.route, item.params)}
                  className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
                    active
                      ? 'text-[#033EDD] dark:text-blue-300 border-[#F97316] font-semibold'
                      : 'border-transparent hover:text-[#041954] dark:hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Actions */}
          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            <div className="hidden lg:inline-flex">
              <PWAInstallButton compact />
            </div>

            <div className="hidden lg:inline-flex">
              <PushNotificationButton variant="icon" />
            </div>

            <button
              onClick={toggleTheme}
              aria-label="Ubah tema"
              className="hidden lg:inline-flex p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-blue-950/60 transition-colors"
            >
              {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            </button>

            <button
              onClick={openDrawer}
              aria-label="Keranjang belanja"
              className="relative p-2 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-blue-950/60 transition-colors"
            >
              <ShoppingBag className="w-5 h-5" />
              {totalItems > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#F97316] text-white text-[11px] font-bold flex items-center justify-center tabular-nums">
                  {totalItems}
                </span>
              )}
            </button>

            {user?.role === 'admin' && (
              <button
                onClick={() => handleLink('admin')}
                className="hidden lg:inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-blue-200 dark:border-blue-800 text-[#033EDD] dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 dark:hover:bg-blue-900/60 whitespace-nowrap shrink-0"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                Admin
              </button>
            )}

            {user ? (
              <button
                onClick={() => handleLink('dashboard')}
                className="hidden lg:inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-lg bg-gradient-to-r from-[#033EDD] to-[#022488] hover:from-[#0334BA] hover:to-[#021C6D] text-white transition-colors whitespace-nowrap shrink-0"
              >
                <User className="w-3.5 h-3.5 shrink-0" />
                <span className="max-w-[110px] truncate">{user.nama}</span>
              </button>
            ) : (
              <button
                onClick={() => void quickLogin()}
                disabled={authBusy}
                className="hidden lg:inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-lg bg-gradient-to-r from-[#033EDD] to-[#022488] hover:from-[#0334BA] hover:to-[#021C6D] text-white transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
              >
                <svg className="w-3.5 h-3.5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="currentColor"
                    d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27 3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10 5.35 0 9.25-3.67 9.25-9.09 0-1.15-.15-1.81-.15-1.81Z"
                  />
                </svg>
                <span>{authBusy ? 'Menghubungkan...' : 'Masuk Google'}</span>
              </button>
            )}

            <button
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Menu navigasi"
              className="lg:hidden p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-blue-950/60"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {activeStoreStatus !== 'BUKA' && statusMeta.bannerClass && (
          <div className={`w-full px-4 sm:px-6 lg:px-10 xl:px-14 py-2 text-xs flex flex-wrap items-center justify-center gap-2 text-center ${statusMeta.bannerClass}`}>
            <span className={`w-2 h-2 rounded-full ${statusMeta.dotClass} shrink-0`} />
            <span className="font-bold">{statusMeta.label}:</span>
            <span>
              {statusNote ||
                (activeStoreStatus === 'SIBUK'
                  ? 'Pesanan sedang ramai — pemrosesan mungkin memerlukan beberapa menit tambahan.'
                  : activeStoreStatus === 'TUTUP'
                    ? 'Admin sedang istirahat. Pesanan akan diproses saat toko kembali buka.'
                    : 'Sistem sedang dalam pemeliharaan berkala.')}
            </span>
          </div>
        )}

        {/* Mobile & Tablet dropdown menu */}
        {mobileMenuOpen && (
          <div className="lg:hidden border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 px-4 py-3 space-y-1">
            {navItems.map((item) => (
              <button
                key={item.label}
                onClick={() => handleLink(item.route, item.params)}
                className="block w-full text-left px-3 py-2.5 rounded-lg text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                {item.label}
              </button>
            ))}
            {user?.role === 'admin' && (
              <button
                onClick={() => handleLink('admin')}
                className="block w-full text-left px-3 py-2.5 rounded-lg text-sm font-semibold text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/50"
              >
                Dashboard Admin
              </button>
            )}
            <div className="pt-2 mt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-2 px-1">
              {user ? (
                <button
                  onClick={() => handleLink('dashboard')}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-lg bg-gradient-to-r from-[#033EDD] to-[#022488] text-white"
                >
                  <User className="w-3.5 h-3.5" />
                  <span>{user.nama}</span>
                </button>
              ) : (
                <button
                  onClick={() => {
                    setMobileMenuOpen(false);
                    void quickLogin();
                  }}
                  disabled={authBusy}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-lg bg-gradient-to-r from-[#033EDD] to-[#022488] text-white disabled:opacity-60"
                >
                  <span>{authBusy ? 'Menghubungkan...' : 'Masuk dengan Google'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={toggleTheme}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                {theme === 'light' ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
                <span>{theme === 'light' ? 'Mode Gelap' : 'Mode Terang'}</span>
              </button>
              <PWAInstallButton />
            </div>
          </div>
        )}
      </header>

      {/* Mobile Bottom Navigation */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-[46] w-full h-14 bg-white/95 dark:bg-[#050C24]/95 backdrop-blur-md border-t border-slate-200 dark:border-blue-950/70 flex items-center justify-around px-1">
        <button
          onClick={() => handleLink('home')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium px-2 py-1 min-w-0 ${
            !drawerOpen && currentRoute === 'home'
              ? 'text-[#033EDD] dark:text-blue-400'
              : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <Home className="w-4 h-4" />
          <span>Beranda</span>
        </button>
        <button
          onClick={() => handleLink('products')}
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium px-2 py-1 min-w-0 ${
            !drawerOpen && (currentRoute === 'products' || currentRoute === 'categories')
              ? 'text-[#033EDD] dark:text-blue-400'
              : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <LayoutGrid className="w-4 h-4" />
          <span>Produk</span>
        </button>
        <button
          onClick={() => (drawerOpen ? closeDrawer() : openDrawer())}
          className={`relative flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium px-2 py-1 min-w-0 ${
            drawerOpen ? 'text-[#033EDD] dark:text-blue-400' : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <ShoppingBag className="w-4 h-4" />
          <span>Keranjang</span>
          {totalItems > 0 && (
            <span className="absolute top-0 right-1 w-4 h-4 rounded-full bg-[#F97316] text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
              {totalItems}
            </span>
          )}
        </button>
        <button
          onClick={() => handleLink('dashboard', { tab: 'orders' })}
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium px-2 py-1 min-w-0 ${
            !drawerOpen && currentRoute === 'dashboard'
              ? 'text-[#033EDD] dark:text-blue-400'
              : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <History className="w-4 h-4" />
          <span>Transaksi</span>
        </button>
        <button
          onClick={() => {
            closeDrawer();
            if (user) {
              handleLink(user.role === 'admin' ? 'admin' : 'dashboard');
            } else {
              void quickLogin();
            }
          }}
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium px-2 py-1 min-w-0 ${
            !drawerOpen && currentRoute === 'admin'
              ? 'text-[#033EDD] dark:text-blue-400'
              : 'text-slate-500 dark:text-slate-400'
          }`}
        >
          <User className="w-4 h-4" />
          <span>{user ? 'Akun' : 'Masuk'}</span>
        </button>
      </nav>
    </>
  );
}

export function Footer({ onNavigate }: { onNavigate: (route: AppRoute) => void }) {
  const { appConfig } = useAuth();
  const operationalHours =
    appConfig?.operationalHours ||
    'Senin – Minggu, 08:00 – 22:00 WIB';

  return (
    <footer className="relative overflow-hidden bg-gradient-to-b from-[#041547] to-[#020B2B] text-slate-200 pb-24 md:pb-10 pt-14 w-full">
      <div
        aria-hidden="true"
        className="absolute top-0 inset-x-0 h-1 bg-gradient-to-r from-[#033EDD] via-[#F97316] to-[#EA580C]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none select-none absolute -right-24 -bottom-24 w-72 h-72 rounded-full border border-orange-400/15"
      />
      <div className="relative w-full px-4 sm:px-6 lg:px-10 xl:px-14 grid grid-cols-1 md:grid-cols-4 gap-8">
        <div className="md:col-span-2 min-w-0">
          <div className="inline-flex items-center gap-3">
            <StoreLogo src={appConfig?.logoUrl} alt={appConfig?.appName || 'JALENKU INDONESIA'} size="lg" />
            <div className="text-lg font-extrabold text-white font-display">
              {appConfig?.appName || 'JALENKU INDONESIA'}
            </div>
          </div>
          <p className="mt-3 text-sm text-blue-100/80 max-w-md leading-relaxed">
            {appConfig?.tagline || 'Pusat Pembelian Produk Digital Murah, Mudah, Cepat, dan Terpercaya.'}
          </p>
          <div className="mt-4 inline-flex items-start gap-2.5 px-3.5 py-2.5 rounded-xl bg-[#031B5B]/80 border border-orange-400/30 text-xs">
            <Clock className="w-4 h-4 text-[#FB923C] shrink-0 mt-0.5" />
            <div>
              <div className="font-bold text-[#FB923C] uppercase tracking-wider text-[10px]">
                Jam Operasional Layanan
              </div>
              <div className="text-white font-medium mt-0.5">{operationalHours}</div>
            </div>
          </div>
        </div>
        <div>
          <h4 className="text-sm font-semibold text-white mb-3 flex items-center gap-2">
            <span className="w-1.5 h-1.5 rounded-full bg-[#F97316]" aria-hidden="true" />
            Informasi
          </h4>
          <ul className="space-y-2 text-sm text-blue-100/75">
            <li><button onClick={() => onNavigate('about')} className="hover:text-[#FB923C] transition-colors">Tentang Kami</button></li>
            <li><button onClick={() => onNavigate('how-to-buy')} className="hover:text-[#FB923C] transition-colors">Cara Pembelian</button></li>
            <li><button onClick={() => onNavigate('terms')} className="hover:text-[#FB923C] transition-colors">Syarat dan Ketentuan</button></li>
            <li><button onClick={() => onNavigate('privacy')} className="hover:text-[#FB923C] transition-colors">Kebijakan Privasi</button></li>
          </ul>
        </div>
        <div className="min-w-0">
          <h4 className="text-sm font-semibold text-white mb-3 flex items-center gap-2">
            <span className="w-1.5 h-1.5 rounded-full bg-[#F97316]" aria-hidden="true" />
            Bantuan
          </h4>
          <ul className="space-y-2 text-sm text-blue-100/75">
            <li><button onClick={() => onNavigate('help')} className="hover:text-[#FB923C] transition-colors">Pusat Bantuan</button></li>
            <li><button onClick={() => onNavigate('contact')} className="hover:text-[#FB923C] transition-colors">Hubungi Kami</button></li>
            <li className="text-xs text-blue-200/70 pt-1 break-all">Email: {appConfig?.emailAdmin || 'admin@jalenku.id'}</li>
          </ul>
        </div>
      </div>
      <div className="w-full px-4 sm:px-6 lg:px-10 xl:px-14 mt-10 pt-6 border-t border-blue-900/60 flex items-center justify-center sm:justify-start text-xs text-blue-200/70 text-center sm:text-left">
        <span>© {new Date().getFullYear()} JALENKU INDONESIA. Seluruh hak cipta dilindungi.</span>
      </div>
    </footer>
  );
}
