import React, { useState } from 'react';
import {
  LayoutDashboard,
  Package,
  FolderTree,
  Layers,
  KeyRound,
  ShoppingCart,
  Clock,
  CheckCircle2,
  Loader,
  Users,
  Repeat,
  RefreshCw,
  Receipt,
  CalendarClock,
  Mail,
  Settings2,
  Award,
  Ticket,
  BarChart3,
  HardDrive,
  PlugZap,
  Sliders,
  ScrollText,
  ArrowLeft,
  LogOut,
  Code2,
  Menu,
  X,
  XCircle,
  Image as ImageIcon,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { StoreLogo } from '../components/StoreLogo';
import { AdminOverviewSection } from './admin/AdminOverviewSection';
import { AdminCatalogSection } from './admin/AdminCatalogSection';
import { AdminBannersSection } from './admin/AdminBannersSection';
import { AdminOperationsSection } from './admin/AdminOperationsSection';
import { AdminBillingEmailSection } from './admin/AdminBillingEmailSection';
import { AdminSystemSection } from './admin/AdminSystemSection';

type AdminMenuKey =
  | 'overview'
  | 'banners'
  | 'products'
  | 'categories'
  | 'variations'
  | 'stock'
  | 'orders-all'
  | 'orders-pending'
  | 'orders-processing'
  | 'orders-success'
  | 'orders-failed'
  | 'customers'
  | 'subscriptions'
  | 'renewals'
  | 'billing'
  | 'billing-schedule'
  | 'email-logs'
  | 'email-settings'
  | 'points'
  | 'vouchers'
  | 'reports'
  | 'drive'
  | 'integrations'
  | 'gas-scripts'
  | 'app-settings'
  | 'logs';

export function AdminDashboard({
  initialMenu,
  onBackToStore,
  onActiveMenuChange,
}: {
  initialMenu?: string;
  onBackToStore: () => void;
  onActiveMenuChange?: (menuId: string, menuLabel: string) => void;
}) {
  const { user, appConfig, quickLogin, logout, authBusy, sessionChecking } = useAuth();
  const [activeMenu, setActiveMenu] = useState<AdminMenuKey>(
    (initialMenu as AdminMenuKey) || 'overview'
  );
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const selectMenu = (id: AdminMenuKey) => {
    setActiveMenu(id);
    setMobileNavOpen(false);
  };

  const menuGroups: Array<{
    group: string;
    items: Array<{ id: AdminMenuKey; label: string; icon: React.ElementType }>;
  }> = [
    {
      group: 'Utama',
      items: [
        { id: 'overview', label: 'Dashboard Utama', icon: LayoutDashboard },
        { id: 'reports', label: 'Laporan', icon: BarChart3 },
      ],
    },
    {
      group: 'Produk & Stok',
      items: [
        { id: 'banners', label: 'Banner Slide', icon: ImageIcon },
        { id: 'products', label: 'Katalog Produk', icon: Package },
        { id: 'categories', label: 'Kategori', icon: FolderTree },
        { id: 'variations', label: 'Variasi Produk', icon: Layers },
        { id: 'stock', label: 'Stok Digital', icon: KeyRound },
      ],
    },
    {
      group: 'Transaksi & Pelanggan',
      items: [
        { id: 'orders-all', label: 'Semua Transaksi', icon: ShoppingCart },
        { id: 'orders-pending', label: 'Menunggu', icon: Clock },
        { id: 'orders-processing', label: 'Sedang Diproses', icon: Loader },
        { id: 'orders-success', label: 'Selesai', icon: CheckCircle2 },
        { id: 'orders-failed', label: 'Batal / Gagal', icon: XCircle },
        { id: 'customers', label: 'Manajemen Pelanggan', icon: Users },
      ],
    },
    {
      group: 'Langganan & Tagihan',
      items: [
        { id: 'subscriptions', label: 'Langganan', icon: Repeat },
        { id: 'renewals', label: 'Perpanjangan', icon: RefreshCw },
        { id: 'billing', label: 'Tagihan', icon: Receipt },
        { id: 'billing-schedule', label: 'Pengaturan Jatuh Tempo', icon: CalendarClock },
      ],
    },
    {
      group: 'Email & Loyalitas',
      items: [
        { id: 'email-logs', label: 'Riwayat Email', icon: Mail },
        { id: 'email-settings', label: 'Pengaturan Email', icon: Settings2 },
        { id: 'points', label: 'Poin', icon: Award },
        { id: 'vouchers', label: 'Voucher', icon: Ticket },
      ],
    },
    {
      group: 'Integrasi & Sistem',
      items: [
        { id: 'drive', label: 'Google Drive', icon: HardDrive },
        { id: 'integrations', label: 'Integrasi Google', icon: PlugZap },
        { id: 'gas-scripts', label: 'Kode Integrasi GAS', icon: Code2 },
        { id: 'app-settings', label: 'Pengaturan Aplikasi', icon: Sliders },
        { id: 'logs', label: 'Log Aktivitas', icon: ScrollText },
      ],
    },
  ];

  React.useEffect(() => {
    if (initialMenu) {
      setActiveMenu(initialMenu as AdminMenuKey);
    }
  }, [initialMenu]);

  React.useEffect(() => {
    if (!onActiveMenuChange || !user || user.role !== 'admin') return;
    for (const grp of menuGroups) {
      const found = grp.items.find((it) => it.id === activeMenu);
      if (found) {
        onActiveMenuChange(found.id, found.label);
        break;
      }
    }
  }, [activeMenu, onActiveMenuChange, user]);

  if (!user && sessionChecking) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8">
          <div className="w-8 h-8 border-2 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto mb-3" />
          <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
            Memverifikasi sesi admin...
          </p>
        </div>
      </div>
    );
  }

  if (!user || user.role !== 'admin') {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8">
          <h2 className="text-xl font-bold text-slate-900 dark:text-white font-display">
            Akses Khusus Admin JALENKU
          </h2>
          <p className="text-sm text-slate-500 mt-2 mb-6">
            Masuk menggunakan akun Google Admin yang terdaftar pada server untuk mengakses panel administrasi.
          </p>
          <button
            onClick={() => void quickLogin()}
            disabled={authBusy}
            className="px-6 py-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold disabled:opacity-60"
          >
            {authBusy ? 'Menghubungkan Google...' : 'Masuk dengan Google'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-[calc(100vh-4rem)] flex flex-col lg:flex-row w-full min-w-0 overflow-x-clip">
      {/* Sidebar */}
      <aside className="w-full lg:w-[270px] shrink-0 min-w-0 bg-white dark:bg-[#091536] border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-blue-900/60 p-4 space-y-4 lg:sticky lg:top-16 lg:max-h-[calc(100vh-4rem)] lg:overflow-y-auto">
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-blue-900/50">
          <div className="flex items-center gap-2.5 min-w-0">
            <StoreLogo src={appConfig?.logoUrl} alt="JALENKU" size="sm" />
            <div className="min-w-0">
              <div className="text-xs font-bold text-[#033EDD] dark:text-blue-400">ADMIN CONSOLE</div>
              <div className="text-sm font-bold text-[#041954] dark:text-white truncate">{user.nama}</div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onBackToStore}
              className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-[#033EDD] dark:hover:text-blue-400"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Toko
            </button>
            <button
              type="button"
              onClick={() => {
                void logout().then(() => onBackToStore());
              }}
              aria-label="Keluar dari akun"
              title="Keluar"
              className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600 hover:text-rose-700 dark:text-rose-400"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Mobile / Tablet / Split-View Navigation Bar (< 1024px) */}
        <div className="lg:hidden space-y-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Pilih Menu Admin"
              value={activeMenu}
              onChange={(e) => selectMenu(e.target.value as AdminMenuKey)}
              className="flex-1 min-w-[180px] px-3 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-blue-800 bg-slate-50 dark:bg-blue-950/60 text-slate-900 dark:text-white"
            >
              {menuGroups.map((grp) => (
                <optgroup key={grp.group} label={grp.group}>
                  {grp.items.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            <button
              type="button"
              onClick={() => selectMenu('gas-scripts')}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold transition-colors ${
                activeMenu === 'gas-scripts'
                  ? 'bg-[#033EDD] text-white'
                  : 'bg-slate-900 dark:bg-blue-900 text-white hover:bg-slate-800 dark:hover:bg-blue-800'
              }`}
            >
              <Code2 className="w-3.5 h-3.5 shrink-0" />
              <span>Kode GAS</span>
            </button>
            <button
              type="button"
              onClick={() => setMobileNavOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-blue-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-blue-950/60"
            >
              {mobileNavOpen ? <X className="w-3.5 h-3.5" /> : <Menu className="w-3.5 h-3.5" />}
              <span>{mobileNavOpen ? 'Tutup' : 'Semua Menu'}</span>
            </button>
          </div>

          {mobileNavOpen && (
            <nav className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100 dark:border-blue-900/50">
              {menuGroups.map((grp) => (
                <div key={grp.group} className="space-y-1">
                  <div className="px-2 text-[11px] font-semibold text-slate-400 dark:text-slate-500">
                    {grp.group}
                  </div>
                  <div className="flex flex-col gap-1">
                    {grp.items.map((item) => {
                      const active = activeMenu === item.id;
                      return (
                        <button
                          key={item.id}
                          onClick={() => selectMenu(item.id)}
                          className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs font-medium text-left transition-colors ${
                            active
                              ? 'bg-[#033EDD] text-white'
                              : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-blue-950/60'
                          }`}
                        >
                          <item.icon className="w-3.5 h-3.5 shrink-0" />
                          <span>{item.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </nav>
          )}
        </div>

        {/* Desktop Sidebar Navigation (>= 1024px) */}
        <nav className="hidden lg:flex lg:flex-col gap-3.5 w-full">
          {menuGroups.map((grp) => (
            <div key={grp.group} className="space-y-1">
              <div className="px-2.5 text-[11px] font-semibold text-slate-400 dark:text-slate-500">
                {grp.group}
              </div>
              <div className="flex flex-col gap-0.5">
                {grp.items.map((item) => {
                  const active = activeMenu === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => selectMenu(item.id)}
                      className={`flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors text-left ${
                        active
                          ? 'bg-[#033EDD] text-white'
                          : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-blue-950/60'
                      }`}
                    >
                      <item.icon className="w-4 h-4 shrink-0" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>
      </aside>

      {/* Main Content */}
      <main className="flex-1 p-4 sm:p-6 lg:p-8 min-w-0 w-full">
        {(activeMenu === 'overview' || activeMenu === 'reports') && (
          <AdminOverviewSection mode={activeMenu} />
        )}
        {activeMenu === 'banners' && <AdminBannersSection />}
        {(activeMenu === 'products' ||
          activeMenu === 'categories' ||
          activeMenu === 'variations' ||
          activeMenu === 'stock') && <AdminCatalogSection tab={activeMenu} />}
        {(activeMenu === 'orders-all' ||
          activeMenu === 'orders-pending' ||
          activeMenu === 'orders-success' ||
          activeMenu === 'orders-processing' ||
          activeMenu === 'orders-failed' ||
          activeMenu === 'customers' ||
          activeMenu === 'subscriptions' ||
          activeMenu === 'renewals') && <AdminOperationsSection tab={activeMenu} />}
        {(activeMenu === 'billing' ||
          activeMenu === 'billing-schedule' ||
          activeMenu === 'email-logs' ||
          activeMenu === 'email-settings') && (
          <AdminBillingEmailSection
            tab={activeMenu}
            onOpenGasScripts={() => selectMenu('gas-scripts')}
          />
        )}
        {(activeMenu === 'points' ||
          activeMenu === 'vouchers' ||
          activeMenu === 'drive' ||
          activeMenu === 'integrations' ||
          activeMenu === 'gas-scripts' ||
          activeMenu === 'app-settings' ||
          activeMenu === 'logs') && (
          <AdminSystemSection
            tab={activeMenu}
            onNavigateTab={(nextTab) => setActiveMenu(nextTab)}
          />
        )}
      </main>
    </div>
  );
}
