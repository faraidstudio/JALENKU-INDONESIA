import React, { useCallback, useEffect, useState } from 'react';
import {
  LayoutDashboard,
  History,
  Repeat,
  Receipt,
  Award,
  Ticket,
  Bell,
  User as UserIcon,
  LogOut,
  Eye,
  Copy,
  CreditCard,
  CheckCircle2,
  X,
  FileText,
  ReceiptText,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { apiRequest, formatDateId, formatRupiah } from '../services/api';
import { MidtransPayModal } from '../components/MidtransPayModal';
import { PWAInstallButton, PushNotificationButton } from '../components/PWAPushControls';
import type {
  BillingRecord,
  NotificationRecord,
  OrderItemRecord,
  OrderRecord,
  PointRecord,
  SubscriptionRecord,
  VoucherRecord,
} from '../types';

type CustomerTab =
  | 'overview'
  | 'orders'
  | 'subscriptions'
  | 'billing'
  | 'points'
  | 'vouchers'
  | 'notifications'
  | 'profile';

interface EnrichedOrder extends OrderRecord {
  items: OrderItemRecord[];
  digitalCodes: string[];
}

interface CustomerDashboardProps {
  initialTab?: string;
  onActiveTabChange?: (tabId: string, tabLabel: string) => void;
  onLoggedOut?: () => void;
}

function parseOrderNotes(rawCatatan?: string): { adminNotes: string[]; otherNotes: string[] } {
  if (!rawCatatan) return { adminNotes: [], otherNotes: [] };
  const segments = rawCatatan
    .split('|')
    .map((s) => s.trim())
    .filter(Boolean);
  const adminNotes: string[] = [];
  const otherNotes: string[] = [];
  for (const seg of segments) {
    if (seg.startsWith('CATATAN ADMIN:')) {
      adminNotes.push(seg.replace(/^CATATAN ADMIN:\s*/i, '').trim());
    } else if (/^HASIL ADMIN\s*\([^)]*\):/i.test(seg)) {
      adminNotes.push(seg.replace(/^HASIL ADMIN\s*\([^)]*\):\s*/i, '').trim());
    } else {
      otherNotes.push(seg);
    }
  }
  return { adminNotes, otherNotes };
}

export function CustomerDashboard({ initialTab, onActiveTabChange, onLoggedOut }: CustomerDashboardProps) {
  const { user, logout, refreshUser, quickLogin, authBusy, sessionChecking } = useAuth();
  const { showToast } = useToast();

  const [tab, setTab] = useState<CustomerTab>((initialTab as CustomerTab) || 'overview');
  const [loading, setLoading] = useState(true);

  const [summary, setSummary] = useState({
    saldoPoin: 0,
    totalTransaksi: 0,
    transaksiBerhasil: 0,
    langgananAktif: 0,
    tagihanBelumDibayar: 0,
    unreadNotifCount: 0,
  });
  const [orders, setOrders] = useState<EnrichedOrder[]>([]);
  const [orderFilter, setOrderFilter] = useState('ALL');
  const [selectedOrder, setSelectedOrder] = useState<EnrichedOrder | null>(null);

  const [subscriptions, setSubscriptions] = useState<SubscriptionRecord[]>([]);
  const [billing, setBilling] = useState<BillingRecord[]>([]);
  const [pointsHistory, setPointsHistory] = useState<PointRecord[]>([]);
  const [redeemableVouchers, setRedeemableVouchers] = useState<VoucherRecord[]>([]);
  const [myVouchers, setMyVouchers] = useState<VoucherRecord[]>([]);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);

  const [profileNama, setProfileNama] = useState(user?.nama || '');
  const [profileWa, setProfileWa] = useState(user?.whatsapp || '');

  const [payModal, setPayModal] = useState<{
    open: boolean;
    orderId: string;
    snapToken: string;
    amount: number;
    mode: 'midtrans' | 'sandbox_preview';
  }>({ open: false, orderId: '', snapToken: '', amount: 0, mode: 'sandbox_preview' });

  useEffect(() => {
    if (initialTab) setTab(initialTab as CustomerTab);
  }, [initialTab]);

  useEffect(() => {
    if (user) {
      setProfileNama(user.nama);
      setProfileWa(user.whatsapp);
    }
  }, [user]);

  const loadAll = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const [dash, ordRes, subRes, billRes, ptRes, vcrRes, ntfRes] = await Promise.all([
        apiRequest<{ summary: typeof summary }>('/api/customer/dashboard'),
        apiRequest<{ orders: EnrichedOrder[] }>('/api/customer/orders'),
        apiRequest<{ subscriptions: SubscriptionRecord[] }>('/api/customer/subscriptions'),
        apiRequest<{ billing: BillingRecord[] }>('/api/customer/billing'),
        apiRequest<{ history: PointRecord[] }>('/api/customer/points'),
        apiRequest<{ redeemableVouchers: VoucherRecord[]; myVouchers: VoucherRecord[] }>('/api/customer/vouchers'),
        apiRequest<{ notifications: NotificationRecord[] }>('/api/customer/notifications'),
      ]);
      setSummary(dash.summary);
      setOrders(ordRes.orders);
      setSubscriptions(subRes.subscriptions);
      setBilling(billRes.billing);
      setPointsHistory(ptRes.history);
      setRedeemableVouchers(vcrRes.redeemableVouchers);
      setMyVouchers(vcrRes.myVouchers);
      setNotifications(ntfRes.notifications);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memuat data dashboard', 'error');
    } finally {
      setLoading(false);
    }
  }, [user, showToast]);

  const menuItems: Array<{ id: CustomerTab; label: string; icon: React.ElementType }> = [
    { id: 'overview', label: 'Ringkasan', icon: LayoutDashboard },
    { id: 'orders', label: 'Riwayat Pembelian', icon: History },
    { id: 'subscriptions', label: 'Langganan Saya', icon: Repeat },
    { id: 'billing', label: 'Tagihan Saya', icon: Receipt },
    { id: 'points', label: 'Poin Saya', icon: Award },
    { id: 'vouchers', label: 'Tukar & Voucher', icon: Ticket },
    { id: 'notifications', label: 'Notifikasi', icon: Bell },
    { id: 'profile', label: 'Profil Akun', icon: UserIcon },
  ];

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!user) return;
    const label = menuItems.find((m) => m.id === tab)?.label;
    if (label && onActiveTabChange) onActiveTabChange(tab, label);
  }, [user, tab, onActiveTabChange]);

  useEffect(() => {
    if (!selectedOrder) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedOrder(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedOrder]);

  const handleLogout = async () => {
    await logout();
    onLoggedOut?.();
  };

  if (!user && sessionChecking) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8">
          <div className="w-8 h-8 border-2 border-blue-600 border-t-transparent rounded-full animate-spin mx-auto mb-3" />
          <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
            Memverifikasi sesi akun Anda...
          </p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-8">
          <h2 className="text-xl font-bold text-slate-900 dark:text-white font-display">Dashboard Pelanggan</h2>
          <p className="text-sm text-slate-500 mt-2 mb-6">
            Masuk untuk melihat transaksi, kode produk digital, langganan, tagihan, dan poin Anda.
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

  const filteredOrders = orders.filter((o) => {
    if (orderFilter === 'ALL') return true;
    if (orderFilter === 'PENDING') return o.payment_status === 'PENDING';
    if (orderFilter === 'BERHASIL') return o.payment_status === 'BERHASIL';
    if (orderFilter === 'DIPROSES') return o.fulfillment_status === 'MENUNGGU_PROSES' || o.fulfillment_status === 'DIPROSES';
    if (orderFilter === 'SELESAI') return o.fulfillment_status === 'SELESAI';
    if (orderFilter === 'DIBATALKAN') return o.payment_status === 'DIBATALKAN';
    if (orderFilter === 'KEDALUWARSA') return o.payment_status === 'KEDALUWARSA';
    if (orderFilter === 'REFUND') return o.payment_status === 'REFUND';
    return true;
  });

  const handleRepayOrder = async (order: EnrichedOrder) => {
    try {
      const res = await apiRequest<{ order: OrderRecord; snapToken: string }>(
        `/api/customer/orders/${order.order_id}/repay`,
        { method: 'POST' }
      );
      setPayModal({
        open: true,
        orderId: res.order.order_id,
        snapToken: res.snapToken,
        amount: res.order.total_bayar,
        mode: res.snapToken.startsWith('TEST-SNAP-') ? 'sandbox_preview' : 'midtrans',
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal membuka pembayaran', 'error');
    }
  };

  const handleRenewSub = async (sub: SubscriptionRecord) => {
    try {
      const res = await apiRequest<{
        order: OrderRecord;
        snapToken: string;
        midtransMode: 'midtrans' | 'sandbox_preview';
      }>(`/api/customer/subscriptions/${sub.subscription_id}/renew`, { method: 'POST' });
      setPayModal({
        open: true,
        orderId: res.order.order_id,
        snapToken: res.snapToken,
        amount: res.order.total_bayar,
        mode: res.midtransMode,
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memperpanjang langganan', 'error');
    }
  };

  const handlePayBill = async (bill: BillingRecord) => {
    try {
      const res = await apiRequest<{
        order: OrderRecord;
        snapToken: string;
        midtransMode: 'midtrans' | 'sandbox_preview';
      }>(`/api/customer/billing/${bill.billing_id}/pay`, { method: 'POST' });
      setPayModal({
        open: true,
        orderId: res.order.order_id,
        snapToken: res.snapToken,
        amount: res.order.total_bayar,
        mode: res.midtransMode,
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal membayar tagihan', 'error');
    }
  };

  const handleRedeemVoucher = async (voucherId: string) => {
    try {
      await apiRequest('/api/customer/vouchers/redeem', {
        method: 'POST',
        body: JSON.stringify({ voucherId }),
      });
      showToast('Poin berhasil ditukar menjadi voucher pribadi!', 'success');
      await refreshUser();
      await loadAll();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menukar poin', 'error');
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/customer/profile', {
        method: 'PUT',
        body: JSON.stringify({ nama: profileNama, whatsapp: profileWa }),
      });
      showToast('Profil berhasil diperbarui.', 'success');
      await refreshUser();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memperbarui profil', 'error');
    }
  };

  return (
    <div className="w-full px-4 sm:px-6 lg:px-10 xl:px-14 py-6 sm:py-8 min-w-0">
      {/* Customer Header Summary */}
      <div className="bg-white dark:bg-[#091536] border border-slate-200 dark:border-blue-900/60 rounded-2xl p-5 sm:p-6 mb-6 sm:mb-8">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-slate-100 dark:border-blue-900/50">
          <div className="flex items-center gap-3 sm:gap-4 min-w-0">
            <div className="w-12 h-12 rounded-full bg-[#033EDD] text-white font-bold flex items-center justify-center text-lg shrink-0 overflow-hidden">
              {user.foto_profil ? (
                <img src={user.foto_profil} alt={user.nama} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
              ) : (
                user.nama.charAt(0).toUpperCase()
              )}
            </div>
            <div className="min-w-0">
              <h1 className="text-lg font-bold text-[#041954] dark:text-white font-display truncate">{user.nama}</h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 break-all sm:break-normal">
                {user.email} · {user.whatsapp || 'WhatsApp belum diisi'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void handleLogout()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-200 dark:border-blue-900/60 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-blue-950/60 self-start shrink-0"
          >
            <LogOut className="w-3.5 h-3.5" />
            Keluar
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-4 pt-5">
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Saldo Poin</div>
            <div className="text-xl font-bold text-[#033EDD] dark:text-blue-400 tabular-nums mt-0.5">
              {summary.saldoPoin}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Total Transaksi</div>
            <div className="text-xl font-bold text-[#041954] dark:text-white tabular-nums mt-0.5">
              {summary.totalTransaksi}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Transaksi Berhasil</div>
            <div className="text-xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums mt-0.5">
              {summary.transaksiBerhasil}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Langganan Aktif</div>
            <div className="text-xl font-bold text-[#041954] dark:text-white tabular-nums mt-0.5">
              {summary.langgananAktif}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Tagihan Belum Dibayar</div>
            <div className="text-xl font-bold text-amber-600 dark:text-amber-400 tabular-nums mt-0.5">
              {summary.tagihanBelumDibayar}
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
        {/* Menu Sidebar */}
        <aside className="lg:col-span-3 min-w-0 bg-white dark:bg-[#091536] border border-slate-200 dark:border-blue-900/60 rounded-2xl p-3 flex lg:flex-col gap-1 overflow-x-auto lg:overflow-visible">
          {menuItems.map((m) => (
            <button
              key={m.id}
              onClick={() => setTab(m.id)}
              className={`lg:w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                tab === m.id
                  ? 'bg-[#033EDD] text-white'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-blue-950/60'
              }`}
            >
              <span className="flex items-center gap-2.5">
                <m.icon className="w-4 h-4 shrink-0" />
                {m.label}
              </span>
              {m.id === 'notifications' && summary.unreadNotifCount > 0 && (
                <span className="text-xs font-bold tabular-nums px-1.5 py-0.5 rounded bg-rose-600 text-white">
                  {summary.unreadNotifCount}
                </span>
              )}
            </button>
          ))}
        </aside>

        {/* Main Content */}
        <div className="lg:col-span-9 min-w-0 w-full space-y-6">
          {loading ? (
            <div className="bg-white dark:bg-[#091536] border border-slate-200 dark:border-blue-900/60 rounded-2xl p-8 animate-pulse space-y-4">
              <div className="h-5 bg-slate-200 dark:bg-blue-900/50 rounded w-1/3" />
              <div className="h-24 bg-slate-200 dark:bg-blue-900/50 rounded" />
            </div>
          ) : (
            <>
              {tab === 'overview' && (
                <div className="space-y-6">
                  <div className="bg-white dark:bg-[#091536] border border-slate-200 dark:border-blue-900/60 rounded-2xl p-5 sm:p-6">
                    <h2 className="text-base font-bold text-slate-900 dark:text-white mb-4 font-display">
                      Transaksi Terakhir
                    </h2>
                    {orders.length === 0 ? (
                      <p className="text-sm text-slate-500">Belum ada riwayat transaksi.</p>
                    ) : (
                      <div className="divide-y divide-slate-100 dark:divide-slate-800">
                        {orders.slice(0, 5).map((o) => (
                          <div key={o.order_id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-sm">
                            <div className="min-w-0">
                              <div className="font-mono text-xs font-semibold text-[#041954] dark:text-white break-all">
                                {o.order_id}
                              </div>
                              <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 break-words">
                                {o.items.map((i) => i.nama_produk).join(', ') || 'Pesanan'} · {formatDateId(o.tanggal_order)}
                              </div>
                            </div>
                            <div className="text-left sm:text-right shrink-0">
                              <div className="font-bold text-[#041954] dark:text-white tabular-nums">
                                {formatRupiah(o.total_bayar)}
                              </div>
                              <div className="text-xs font-medium text-[#033EDD] dark:text-blue-400">
                                {o.payment_status} · {o.fulfillment_status}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {billing.filter((b) => b.status_tagihan !== 'LUNAS' && b.status_tagihan !== 'DIBATALKAN').length > 0 && (
                    <div className="bg-white dark:bg-[#091536] border border-slate-200 dark:border-blue-900/60 rounded-2xl p-5 sm:p-6">
                      <h2 className="text-base font-bold text-[#041954] dark:text-white mb-4 font-display">
                        Tagihan Perlu Dibayar
                      </h2>
                      <div className="space-y-3">
                        {billing
                          .filter((b) => b.status_tagihan !== 'LUNAS' && b.status_tagihan !== 'DIBATALKAN')
                          .map((b) => (
                            <div key={b.billing_id} className="flex flex-wrap items-center justify-between gap-4 p-4 rounded-xl bg-slate-50 dark:bg-[#050C24]/70 border border-slate-100 dark:border-blue-900/40">
                              <div className="min-w-0">
                                <div className="font-semibold text-sm text-[#041954] dark:text-white break-words">{b.nama_tagihan}</div>
                                <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 break-words">
                                  {b.billing_id} · Jatuh tempo {b.tanggal_jatuh_tempo} · {b.status_tagihan}
                                </div>
                              </div>
                              <div className="flex items-center gap-3 shrink-0">
                                <span className="font-bold text-sm tabular-nums">{formatRupiah(b.jumlah_tagihan)}</span>
                                <button
                                  onClick={() => handlePayBill(b)}
                                  className="px-4 py-2 rounded-lg bg-[#033EDD] hover:bg-[#022EA8] text-white text-xs font-semibold whitespace-nowrap"
                                >
                                  Bayar Sekarang
                                </button>
                              </div>
                            </div>
                          ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {tab === 'orders' && (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <h2 className="text-lg font-bold text-slate-900 dark:text-white font-display">Riwayat Pembelian</h2>
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        { id: 'ALL', label: 'Semua' },
                        { id: 'PENDING', label: 'Pending' },
                        { id: 'BERHASIL', label: 'Berhasil' },
                        { id: 'DIPROSES', label: 'Diproses' },
                        { id: 'SELESAI', label: 'Selesai' },
                        { id: 'DIBATALKAN', label: 'Dibatalkan' },
                        { id: 'KEDALUWARSA', label: 'Kedaluwarsa' },
                        { id: 'REFUND', label: 'Refund' },
                      ].map((f) => (
                        <button
                          key={f.id}
                          onClick={() => setOrderFilter(f.id)}
                          className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors ${
                            orderFilter === f.id
                              ? 'bg-blue-700 text-white'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {filteredOrders.length === 0 ? (
                    <p className="text-sm text-slate-500 py-8 text-center">Belum ada transaksi pada filter ini.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-sm">
                        <thead>
                          <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                            <th className="py-3 pr-4">Order</th>
                            <th className="py-3 pr-4">Produk</th>
                            <th className="py-3 pr-4 text-right">Total</th>
                            <th className="py-3 pr-4">Status</th>
                            <th className="py-3 text-right">Aksi</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {filteredOrders.map((o) => {
                            const { adminNotes } = parseOrderNotes(o.catatan);
                            return (
                              <tr key={o.order_id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                                <td className="py-3.5 pr-4">
                                  <div className="font-mono text-xs font-semibold text-slate-900 dark:text-white">
                                    {o.order_id}
                                  </div>
                                  <div className="text-xs text-slate-500">{formatDateId(o.tanggal_order)}</div>
                                </td>
                                <td className="py-3.5 pr-4">
                                  <div className="font-medium text-slate-900 dark:text-white">
                                    {o.items.map((i) => `${i.nama_produk} (${i.jumlah}x)`).join(', ') || '-'}
                                  </div>
                                  <div className="text-xs text-slate-500">{o.payment_method}</div>
                                  {adminNotes.length > 0 && (
                                    <div className="mt-1 inline-flex items-start gap-1.5 px-2.5 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/60 border border-blue-200/80 dark:border-blue-800/60 text-[11px] text-[#041954] dark:text-blue-200 max-w-md">
                                      <FileText className="w-3 h-3 text-[#033EDD] dark:text-blue-400 shrink-0 mt-0.5" />
                                      <span className="line-clamp-2">
                                        <strong>Catatan Admin:</strong> {adminNotes.join(' · ')}
                                      </span>
                                    </div>
                                  )}
                                </td>
                                <td className="py-3.5 pr-4 text-right font-semibold tabular-nums">
                                  {formatRupiah(o.total_bayar)}
                                </td>
                                <td className="py-3.5 pr-4">
                                  <div className="text-xs font-semibold text-slate-900 dark:text-white">
                                    {o.payment_status}
                                  </div>
                                  <div className="text-xs text-slate-500">{o.fulfillment_status}</div>
                                </td>
                                <td className="py-3.5 text-right space-x-2 whitespace-nowrap">
                                  {o.payment_status === 'PENDING' && (
                                    <button
                                      onClick={() => handleRepayOrder(o)}
                                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-700 text-white text-xs font-semibold"
                                    >
                                      <CreditCard className="w-3.5 h-3.5" />
                                      Bayar
                                    </button>
                                  )}
                                  <button
                                    onClick={() => setSelectedOrder(o)}
                                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:border-[#033EDD]"
                                  >
                                    <Eye className="w-3.5 h-3.5" />
                                    Detail
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {/* Professional Order Detail Modal Popup */}
                  {selectedOrder && (() => {
                    const { adminNotes, otherNotes } = parseOrderNotes(selectedOrder.catatan);
                    return (
                      <div
                        className="fixed inset-0 z-[105] bg-[#020B2B]/70 backdrop-blur-md flex items-center justify-center p-4"
                        onClick={(e) => {
                          if (e.target === e.currentTarget) setSelectedOrder(null);
                        }}
                      >
                        <div
                          role="dialog"
                          aria-modal="true"
                          className="animate-modal-in bg-white dark:bg-[#091536] border border-slate-200/90 dark:border-blue-800/60 rounded-2xl max-w-xl w-full shadow-2xl shadow-[#020B2B]/40 overflow-hidden max-h-[90vh] flex flex-col"
                        >
                          <div className="h-1 w-full bg-gradient-to-r from-[#033EDD] via-[#38BDF8] to-[#F59E0B] shrink-0" />
                          <div className="px-6 py-4 border-b border-slate-100 dark:border-blue-900/50 flex items-center justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800/60 flex items-center justify-center text-[#033EDD] dark:text-blue-400 shrink-0">
                                <ReceiptText className="w-4 h-4" />
                              </div>
                              <div className="min-w-0">
                                <div className="text-[11px] font-bold uppercase tracking-wider text-[#033EDD] dark:text-blue-400">
                                  Rincian Transaksi
                                </div>
                                <h3 className="font-bold text-sm sm:text-base text-[#041954] dark:text-white font-mono truncate">
                                  {selectedOrder.order_id}
                                </h3>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => setSelectedOrder(null)}
                              aria-label="Tutup detail"
                              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-blue-950/60"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>

                          <div className="p-6 space-y-4 overflow-y-auto">
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-4 rounded-xl bg-slate-50 dark:bg-[#050C24]/70 border border-slate-100 dark:border-blue-900/40 text-xs">
                              <div>
                                <span className="text-slate-500 dark:text-slate-400 block">Pembayaran</span>
                                <span className="font-bold text-[#041954] dark:text-white">{selectedOrder.payment_status}</span>
                              </div>
                              <div>
                                <span className="text-slate-500 dark:text-slate-400 block">Pengiriman</span>
                                <span className="font-bold text-[#041954] dark:text-white">{selectedOrder.fulfillment_status}</span>
                              </div>
                              <div>
                                <span className="text-slate-500 dark:text-slate-400 block">Metode</span>
                                <span className="font-semibold text-[#041954] dark:text-white">{selectedOrder.payment_method}</span>
                              </div>
                              <div>
                                <span className="text-slate-500 dark:text-slate-400 block">Total Bayar</span>
                                <span className="font-extrabold text-[#033EDD] dark:text-blue-400 tabular-nums">
                                  {formatRupiah(selectedOrder.total_bayar)}
                                </span>
                              </div>
                            </div>

                            {selectedOrder.items.length > 0 && (
                              <div className="space-y-1.5">
                                <div className="text-xs font-bold text-[#041954] dark:text-white">Item Pesanan</div>
                                <div className="divide-y divide-slate-100 dark:divide-blue-900/40 border border-slate-200 dark:border-blue-900/50 rounded-xl px-4">
                                  {selectedOrder.items.map((it) => (
                                    <div key={it.item_id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                                      <span className="font-medium text-slate-800 dark:text-slate-200">
                                        {it.nama_produk} ({it.jumlah}x)
                                      </span>
                                      <span className="font-semibold tabular-nums">{formatRupiah(it.subtotal)}</span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}

                            <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#050C24]/70 border border-slate-200 dark:border-blue-900/50 space-y-1.5 text-xs">
                              <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
                                <span>Subtotal Produk</span>
                                <span className="font-semibold tabular-nums">{formatRupiah(selectedOrder.subtotal)}</span>
                              </div>
                              {Number(selectedOrder.biaya_admin || 0) > 0 && (
                                <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
                                  <span>
                                    Biaya Admin / Layanan
                                    {Number(selectedOrder.persen_biaya_admin || 0) > 0
                                      ? ` (${selectedOrder.persen_biaya_admin}%)`
                                      : ''}
                                  </span>
                                  <span className="font-semibold tabular-nums">
                                    +{formatRupiah(Number(selectedOrder.biaya_admin || 0))}
                                  </span>
                                </div>
                              )}
                              {Number(selectedOrder.diskon || 0) > 0 && (
                                <div className="flex items-center justify-between text-emerald-700 dark:text-emerald-400">
                                  <span>Diskon Voucher &amp; Poin</span>
                                  <span className="font-semibold tabular-nums">
                                    -{formatRupiah(Number(selectedOrder.diskon || 0))}
                                  </span>
                                </div>
                              )}
                              <div className="pt-1.5 border-t border-slate-200 dark:border-blue-900/50 flex items-center justify-between font-bold text-[#041954] dark:text-white">
                                <span>Total Bayar</span>
                                <span className="tabular-nums text-[#033EDD] dark:text-blue-400">
                                  {formatRupiah(selectedOrder.total_bayar)}
                                </span>
                              </div>
                            </div>

                            {selectedOrder.digitalCodes.length > 0 && (
                              <div className="p-4 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 space-y-2">
                                <div className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
                                  Kode Produk Digital Anda
                                </div>
                                {selectedOrder.digitalCodes.map((code, idx) => (
                                  <div key={idx} className="flex items-center justify-between gap-2 font-mono text-xs bg-white dark:bg-[#050C24] border border-emerald-200/60 dark:border-emerald-900/50 px-3 py-2 rounded-lg">
                                    <span className="break-all">{code}</span>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        navigator.clipboard.writeText(code);
                                        showToast('Kode disalin ke clipboard.', 'success');
                                      }}
                                      className="p-1 text-slate-500 hover:text-[#033EDD] shrink-0"
                                      aria-label="Salin kode"
                                    >
                                      <Copy className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                ))}
                              </div>
                            )}

                            {adminNotes.length > 0 && (
                              <div className="p-4 rounded-xl bg-blue-50/80 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800/60 space-y-1.5">
                                <div className="flex items-center gap-1.5 text-xs font-bold text-[#033EDD] dark:text-blue-300">
                                  <FileText className="w-3.5 h-3.5" />
                                  <span>Catatan Konfirmasi dari Admin</span>
                                </div>
                                {adminNotes.map((note, idx) => (
                                  <p key={idx} className="text-xs sm:text-sm text-[#041954] dark:text-slate-100 leading-relaxed break-words">
                                    {note}
                                  </p>
                                ))}
                              </div>
                            )}

                            {otherNotes.length > 0 && (
                              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#050C24]/70 border border-slate-200 dark:border-blue-900/40 text-xs text-slate-600 dark:text-slate-300 space-y-1">
                                <div className="font-semibold text-slate-700 dark:text-slate-200">Catatan &amp; Info Lainnya</div>
                                <p className="break-words leading-relaxed">{otherNotes.join(' · ')}</p>
                              </div>
                            )}
                          </div>

                          <div className="px-6 py-3.5 bg-slate-50/90 dark:bg-[#050C24]/70 border-t border-slate-100 dark:border-blue-900/50 flex justify-end shrink-0">
                            <button
                              type="button"
                              onClick={() => setSelectedOrder(null)}
                              className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#033EDD] to-[#041954] text-white text-xs font-semibold"
                            >
                              Tutup
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })()}
                </div>
              )}

              {tab === 'subscriptions' && (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
                  <h2 className="text-lg font-bold text-slate-900 dark:text-white font-display">Langganan Produk Digital</h2>
                  {subscriptions.length === 0 ? (
                    <p className="text-sm text-slate-500 py-8 text-center">Anda belum memiliki langganan aktif.</p>
                  ) : (
                    <div className="space-y-3">
                      {subscriptions.map((s) => (
                        <div
                          key={s.subscription_id}
                          className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                        >
                          <div>
                            <div className="font-semibold text-sm text-slate-900 dark:text-white">{s.nama_produk}</div>
                            <div className="text-xs text-slate-500 mt-1">
                              {s.subscription_id} · Aktif {s.tanggal_mulai} s/d {s.tanggal_berakhir} ({s.periode} hari) ·{' '}
                              <span className="font-semibold text-blue-700 dark:text-blue-400">{s.status_langganan}</span>
                            </div>
                          </div>
                          <div className="flex items-center gap-3">
                            <div className="text-right">
                              <div className="text-[11px] text-slate-500">Perpanjangan</div>
                              <div className="font-bold text-sm tabular-nums">{formatRupiah(s.harga_perpanjangan)}</div>
                            </div>
                            <button
                              onClick={() => handleRenewSub(s)}
                              className="px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold whitespace-nowrap"
                            >
                              Perpanjang
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {tab === 'billing' && (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
                  <h2 className="text-lg font-bold text-slate-900 dark:text-white font-display">Tagihan Saya</h2>
                  {billing.length === 0 ? (
                    <p className="text-sm text-slate-500 py-8 text-center">Tidak ada tagihan saat ini.</p>
                  ) : (
                    <div className="space-y-3">
                      {billing.map((b) => (
                        <div
                          key={b.billing_id}
                          className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                        >
                          <div>
                            <div className="font-semibold text-sm text-slate-900 dark:text-white">{b.nama_tagihan}</div>
                            <div className="text-xs text-slate-500 mt-1">
                              {b.billing_id} · Jatuh Tempo: {b.tanggal_jatuh_tempo} · Status:{' '}
                              <span className="font-semibold text-slate-900 dark:text-white">{b.status_tagihan}</span>
                            </div>
                            {b.keterangan && <div className="text-xs text-slate-500 mt-0.5">{b.keterangan}</div>}
                          </div>
                          <div className="flex items-center gap-3">
                            <span className="font-bold text-sm tabular-nums">{formatRupiah(b.jumlah_tagihan)}</span>
                            {b.status_tagihan !== 'LUNAS' && b.status_tagihan !== 'DIBATALKAN' && (
                              <button
                                onClick={() => handlePayBill(b)}
                                className="px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold whitespace-nowrap"
                              >
                                BAYAR SEKARANG
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {tab === 'points' && (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
                  <div className="flex items-center justify-between">
                    <div>
                      <h2 className="text-lg font-bold text-slate-900 dark:text-white font-display">Poin Loyalitas Saya</h2>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Poin reward masuk setelah transaksi berhasil diverifikasi oleh Midtrans.
                      </p>
                    </div>
                    <div className="text-2xl font-extrabold text-blue-700 dark:text-blue-400 tabular-nums">
                      {user.total_poin} Poin
                    </div>
                  </div>

                  {pointsHistory.length === 0 ? (
                    <p className="text-sm text-slate-500 py-8 text-center">Belum ada riwayat mutasi poin.</p>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                      {pointsHistory.map((p) => (
                        <div key={p.point_id} className="py-3 flex items-center justify-between text-sm">
                          <div>
                            <div className="font-medium text-slate-900 dark:text-white">{p.keterangan}</div>
                            <div className="text-xs text-slate-500">
                              {p.tipe} · {formatDateId(p.tanggal)}
                            </div>
                          </div>
                          <div
                            className={`font-bold tabular-nums ${
                              p.jumlah_poin >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600'
                            }`}
                          >
                            {p.jumlah_poin >= 0 ? `+${p.jumlah_poin}` : p.jumlah_poin}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {tab === 'vouchers' && (
                <div className="space-y-6">
                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
                    <h2 className="text-lg font-bold text-slate-900 dark:text-white font-display">Tukar Poin Jadi Voucher</h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {redeemableVouchers.map((v) => (
                        <div key={v.voucher_id} className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-col justify-between gap-3">
                          <div>
                            <div className="font-bold text-sm text-slate-900 dark:text-white">{v.nama_voucher}</div>
                            <div className="text-xs text-slate-500 mt-1">
                              Diskon {v.jenis_diskon === 'PERSENTASE' ? `${v.nilai_diskon}%` : formatRupiah(v.nilai_diskon)} · Min. belanja {formatRupiah(v.minimal_pembelian)}
                            </div>
                          </div>
                          <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
                            <span className="text-xs font-bold text-blue-700 dark:text-blue-400 tabular-nums">
                              {v.biaya_poin} Poin
                            </span>
                            <button
                              disabled={user.total_poin < v.biaya_poin}
                              onClick={() => handleRedeemVoucher(v.voucher_id)}
                              className="px-3.5 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold disabled:opacity-40"
                            >
                              Tukar Poin
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
                    <h3 className="text-base font-bold text-slate-900 dark:text-white font-display">Voucher Saya</h3>
                    {myVouchers.length === 0 ? (
                      <p className="text-sm text-slate-500">Belum ada voucher hasil penukaran poin.</p>
                    ) : (
                      <div className="space-y-2">
                        {myVouchers.map((mv) => (
                          <div key={mv.voucher_id} className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#050C24]/70 border border-slate-100 dark:border-blue-900/40 flex flex-wrap items-center justify-between gap-3">
                            <div className="min-w-0">
                              <div className="font-mono text-sm font-bold text-[#033EDD] dark:text-blue-400 break-all">
                                {mv.kode_voucher}
                              </div>
                              <div className="text-xs text-slate-500 dark:text-slate-400 break-words">{mv.nama_voucher}</div>
                            </div>
                            <button
                              onClick={() => {
                                navigator.clipboard.writeText(mv.kode_voucher);
                                showToast('Kode voucher disalin.', 'success');
                              }}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-blue-900/60 text-xs font-semibold shrink-0"
                            >
                              <Copy className="w-3.5 h-3.5" />
                              Salin
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {tab === 'notifications' && (
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h2 className="text-lg font-bold text-slate-900 dark:text-white font-display">Notifikasi</h2>
                    <PWAInstallButton compact />
                  </div>

                  <PushNotificationButton variant="banner" />

                  {notifications.length === 0 ? (
                    <p className="text-sm text-slate-500 py-8 text-center">Belum ada notifikasi.</p>
                  ) : (
                    <div className="space-y-3">
                      {notifications.map((n) => {
                        const isUnreadPersonal = n.status_baca === 'BELUM' && n.user_id !== 'ALL';
                        return (
                          <div
                            key={n.notification_id}
                            className={`p-4 rounded-xl border flex items-start justify-between gap-4 ${
                              isUnreadPersonal
                                ? 'border-blue-200 dark:border-blue-900 bg-blue-50/50 dark:bg-blue-950/30'
                                : 'border-slate-200 dark:border-slate-800'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-semibold text-sm text-slate-900 dark:text-white">{n.judul}</span>
                                {n.user_id === 'ALL' && (
                                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#033EDD] dark:text-blue-400">
                                    Info Toko
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 break-words">{n.pesan}</p>
                              <div className="text-[11px] text-slate-400 mt-1.5">{formatDateId(n.tanggal)}</div>
                            </div>
                            {isUnreadPersonal && (
                              <button
                                onClick={async () => {
                                  await apiRequest(`/api/customer/notifications/${n.notification_id}/read`, { method: 'POST' });
                                  loadAll();
                                }}
                                className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 dark:text-blue-400 shrink-0"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                Tandai Dibaca
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {tab === 'profile' && (
                <form
                  onSubmit={handleSaveProfile}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4 max-w-xl"
                >
                  <h2 className="text-lg font-bold text-slate-900 dark:text-white font-display">Profil Pelanggan</h2>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Nama Lengkap</label>
                    <input
                      type="text"
                      required
                      value={profileNama}
                      onChange={(e) => setProfileNama(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Email</label>
                    <input
                      type="email"
                      disabled
                      value={user.email}
                      className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">Nomor WhatsApp</label>
                    <input
                      type="tel"
                      value={profileWa}
                      onChange={(e) => setProfileWa(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                  <button
                    type="submit"
                    className="px-5 py-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold"
                  >
                    Simpan Perubahan
                  </button>
                </form>
              )}
            </>
          )}
        </div>
      </div>

      <MidtransPayModal
        open={payModal.open}
        orderId={payModal.orderId}
        snapToken={payModal.snapToken}
        amount={payModal.amount}
        midtransMode={payModal.mode}
        onClose={() => setPayModal((p) => ({ ...p, open: false }))}
        onPaid={async () => {
          setPayModal((p) => ({ ...p, open: false }));
          await refreshUser();
          await loadAll();
        }}
      />
    </div>
  );
}
