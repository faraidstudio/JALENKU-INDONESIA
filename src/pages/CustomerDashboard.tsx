import React, { useCallback, useEffect, useRef, useState } from 'react';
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
  Copy,
  CreditCard,
  CheckCircle2,
  FileText,
  ReceiptText,
  Download,
  Share2,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { apiRequest, formatDateId, formatRupiah } from '../services/api';
import { MidtransPayModal } from '../components/MidtransPayModal';
import { OrderReceiptModal } from '../components/OrderReceiptModal';
import { PWAInstallButton, PushNotificationButton } from '../components/PWAPushControls';
import {
  extractPaymentInstructionRows,
  formatPaymentMethodLabel,
  getUnifiedOrderStatus,
  getUnifiedOrderStatusMeta,
  parseOrderNotes,
} from '../utils/orderStatus';
import { downloadReceiptJpg, shareReceipt } from '../utils/receiptGenerator';
import { parseMidtransChannelId } from '../utils/pricing';
import type {
  BillingRecord,
  MidtransChannelId,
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

export function CustomerDashboard({ initialTab, onActiveTabChange, onLoggedOut }: CustomerDashboardProps) {
  const { user, appConfig, logout, refreshUser, quickLogin, authBusy, sessionChecking } = useAuth();
  const { showToast } = useToast();
  const initialOrderQueryRef = useRef<string | null>(
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('order') : null
  );
  const handledOrderQueryRef = useRef<string | null>(null);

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
    channel?: MidtransChannelId;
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
    if (orders.length === 0) return;
    const params = new URLSearchParams(window.location.search);
    const orderQuery = params.get('order') || initialOrderQueryRef.current;
    if (!orderQuery || handledOrderQueryRef.current === orderQuery) return;
    const match = orders.find((o) => o.order_id === orderQuery);
    if (match) {
      handledOrderQueryRef.current = orderQuery;
      initialOrderQueryRef.current = null;
      setTab('orders');
      setSelectedOrder(match);
    }
  }, [orders]);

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
    return getUnifiedOrderStatus(o) === orderFilter;
  });

  const receiptBranding = {
    logoUrl: appConfig?.logoUrl,
    storeName: appConfig?.appName || 'JALENKU INDONESIA',
    tagline: appConfig?.tagline || 'Pusat Produk Digital Terpercaya',
  };

  const handleQuickDownloadReceipt = async (order: EnrichedOrder) => {
    try {
      await downloadReceiptJpg(order, receiptBranding);
      showToast(`Struk ${order.order_id}.jpg berhasil diunduh.`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal mengunduh struk JPG', 'error');
    }
  };

  const handleQuickShareReceipt = async (order: EnrichedOrder) => {
    try {
      const mode = await shareReceipt(order, receiptBranding);
      if (mode === 'copied') {
        showToast('Ringkasan struk disalin ke clipboard untuk dibagikan.', 'success');
      } else {
        showToast('Struk berhasil dibagikan.', 'success');
      }
    } catch (err) {
      if (!(err instanceof Error && err.name === 'AbortError')) {
        showToast(err instanceof Error ? err.message : 'Gagal membagikan struk', 'error');
      }
    }
  };

  const handleRepayOrder = async (order: EnrichedOrder) => {
    try {
      const res = await apiRequest<{ order: OrderRecord; snapToken: string }>(
        `/api/customer/orders/${order.order_id}/repay`,
        { method: 'POST' }
      );
      const lockedChannel = res.order.payment_details?.channel_id
        ? parseMidtransChannelId(res.order.payment_details.channel_id)
        : undefined;
      setPayModal({
        open: true,
        orderId: res.order.order_id,
        snapToken: res.snapToken,
        amount: res.order.total_bayar,
        mode: res.snapToken.startsWith('TEST-SNAP-') ? 'sandbox_preview' : 'midtrans',
        channel: lockedChannel,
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
                        {orders.slice(0, 5).map((o) => {
                          const statusMeta = getUnifiedOrderStatusMeta(o);
                          const methodLabel = formatPaymentMethodLabel(o.payment_method, o.payment_details);
                          return (
                            <div key={o.order_id} className="py-3 flex flex-wrap items-center justify-between gap-3 text-sm">
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-mono text-xs font-semibold text-[#041954] dark:text-white break-all">
                                    {o.order_id}
                                  </span>
                                  <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold ${statusMeta.badgeClass}`}>
                                    <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dotClass}`} />
                                    {statusMeta.label}
                                  </span>
                                </div>
                                <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 break-words">
                                  {o.items.map((i) => i.nama_produk).join(', ') || 'Pesanan'} · {methodLabel} · {formatDateId(o.tanggal_order)}
                                </div>
                              </div>
                              <div className="flex items-center gap-3 shrink-0">
                                <div className="text-left sm:text-right">
                                  <div className="font-bold text-[#041954] dark:text-white tabular-nums">
                                    {formatRupiah(o.total_bayar)}
                                  </div>
                                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                    {statusMeta.sublabel}
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => setSelectedOrder(o)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-blue-900/60 text-xs font-semibold hover:border-[#033EDD] text-[#041954] dark:text-slate-200"
                                >
                                  <ReceiptText className="w-3.5 h-3.5" />
                                  Struk
                                </button>
                              </div>
                            </div>
                          );
                        })}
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
                <div className="bg-white dark:bg-[#091536] border border-slate-200 dark:border-blue-900/60 rounded-2xl p-5 sm:p-6 space-y-5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h2 className="text-lg font-bold text-[#041954] dark:text-white font-display">Riwayat Pembelian</h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Pantau status pembayaran, rekening/VA tujuan, serta unduh, bagikan, atau cetak struk pembelian.
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        { id: 'ALL', label: 'Semua' },
                        { id: 'MENUNGGU', label: 'Menunggu' },
                        { id: 'DIPROSES', label: 'Sedang Diproses' },
                        { id: 'SELESAI', label: 'Selesai' },
                        { id: 'GAGAL', label: 'Batal / Gagal' },
                      ].map((f) => (
                        <button
                          key={f.id}
                          onClick={() => setOrderFilter(f.id)}
                          className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors ${
                            orderFilter === f.id
                              ? 'bg-[#033EDD] text-white'
                              : 'bg-slate-100 dark:bg-blue-950/60 text-slate-600 dark:text-slate-300 hover:bg-slate-200/70'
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
                    <div className="space-y-3">
                      {filteredOrders.map((o) => {
                        const statusMeta = getUnifiedOrderStatusMeta(o);
                        const methodLabel = formatPaymentMethodLabel(o.payment_method, o.payment_details);
                        const isPendingPayment =
                          statusMeta.status === 'MENUNGGU' && o.payment_status === 'PENDING';
                        const paymentRows = isPendingPayment ? extractPaymentInstructionRows(o) : [];
                        const accountRows = paymentRows.slice(1);
                        const { adminNotes, customerNotes, deliveredNotes, cancellationNotes } = parseOrderNotes(
                          o.catatan
                        );

                        return (
                          <div
                            key={o.order_id}
                            className="p-4 sm:p-5 rounded-2xl border border-slate-200 dark:border-blue-900/60 bg-slate-50/50 dark:bg-[#050C24]/50 hover:border-blue-300 dark:hover:border-blue-700 transition-colors space-y-3.5"
                          >
                            {/* Top Row: ID + Unified 4-Status + Total */}
                            <div className="flex flex-wrap items-start justify-between gap-3">
                              <div className="min-w-0 space-y-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-mono text-xs font-bold text-[#041954] dark:text-white">
                                    {o.order_id}
                                  </span>
                                  <span
                                    className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold ${statusMeta.badgeClass}`}
                                  >
                                    <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dotClass}`} />
                                    {statusMeta.label}
                                  </span>
                                </div>
                                <div className="text-xs text-slate-500 dark:text-slate-400">
                                  {formatDateId(o.tanggal_order)} · {statusMeta.sublabel}
                                </div>
                              </div>

                              <div className="text-left sm:text-right shrink-0">
                                <div className="text-xs text-slate-500 dark:text-slate-400">Total Bayar</div>
                                <div className="text-base font-extrabold text-[#033EDD] dark:text-blue-400 tabular-nums">
                                  {formatRupiah(o.total_bayar)}
                                </div>
                              </div>
                            </div>

                            {/* Order Description & Method */}
                            <div className="p-3.5 rounded-xl bg-white dark:bg-[#091536] border border-slate-200/80 dark:border-blue-900/50 space-y-2 text-xs">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-semibold text-[#041954] dark:text-white break-words">
                                  {o.items
                                    .map((i) => `${i.nama_produk}${i.variasi ? ` (${i.variasi})` : ''} (${i.jumlah}x)`)
                                    .join(', ') || 'Pesanan Layanan Digital'}
                                </span>
                                <span className="text-slate-500 dark:text-slate-300 font-medium">
                                  Metode: <strong className="text-[#041954] dark:text-white">{methodLabel}</strong>
                                </span>
                              </div>

                              {customerNotes.length > 0 && (
                                <div className="text-[11px] text-slate-500 dark:text-slate-400 break-words">
                                  Data Pesanan: {customerNotes.join(' · ')}
                                </div>
                              )}
                            </div>

                            {/* Pending Payment Info Box (persists selected bank/VA if closed mid-payment) */}
                            {isPendingPayment && (
                              <div className="p-3.5 rounded-xl bg-amber-50/90 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 space-y-2 text-xs">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="font-bold text-amber-800 dark:text-amber-300">
                                    Pembayaran Belum Selesai · Metode: {methodLabel}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => handleRepayOrder(o)}
                                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#033EDD] hover:bg-[#022EA8] text-white text-xs font-semibold"
                                  >
                                    <CreditCard className="w-3.5 h-3.5" />
                                    Lanjutkan Bayar
                                  </button>
                                </div>

                                {accountRows.length > 0 ? (
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                                    {accountRows.map((row) => (
                                      <div
                                        key={row.label}
                                        className="flex items-center justify-between gap-2 bg-white/90 dark:bg-[#050C24]/80 border border-amber-200/80 dark:border-amber-900/50 rounded-lg px-3 py-1.5"
                                      >
                                        <div className="min-w-0">
                                          <div className="text-[10px] text-amber-800/80 dark:text-amber-300/80">
                                            {row.label}
                                          </div>
                                          <div className="font-mono font-bold text-[#041954] dark:text-white truncate">
                                            {row.value}
                                          </div>
                                        </div>
                                        {row.copyable && (
                                          <button
                                            type="button"
                                            onClick={() => {
                                              void navigator.clipboard.writeText(row.value);
                                              showToast(`${row.label} disalin ke clipboard.`, 'success');
                                            }}
                                            className="p-1.5 rounded hover:bg-amber-100 dark:hover:bg-amber-900/50 text-amber-800 dark:text-amber-300 shrink-0"
                                            aria-label={`Salin ${row.label}`}
                                          >
                                            <Copy className="w-3.5 h-3.5" />
                                          </button>
                                        )}
                                      </div>
                                    ))}
                                  </div>
                                ) : (
                                  <p className="text-[11px] text-amber-800/90 dark:text-amber-200/80">
                                    Silakan klik <strong>Lanjutkan Bayar</strong> untuk melanjutkan pembayaran atau melihat nomor rekening / VA / QRIS Anda.
                                  </p>
                                )}
                              </div>
                            )}

                            {/* Completed / Finalized Receipt Highlights: Digital Codes & Admin Confirmation Notes */}
                            {!isPendingPayment && (adminNotes.length > 0 || deliveredNotes.length > 0) && (
                              <div className="p-3.5 rounded-xl bg-blue-50/80 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800/60 text-xs text-[#041954] dark:text-blue-100 space-y-1">
                                <div className="flex items-center gap-1.5 font-bold text-[#033EDD] dark:text-blue-300">
                                  <FileText className="w-3.5 h-3.5 shrink-0" />
                                  <span>Catatan Konfirmasi dari Admin</span>
                                </div>
                                <p className="leading-relaxed break-words">
                                  {[...adminNotes, ...(o.digitalCodes.length === 0 ? deliveredNotes : [])].join(' · ')}
                                </p>
                              </div>
                            )}

                            {statusMeta.status === 'GAGAL' && cancellationNotes.length > 0 && (
                              <div className="p-3 rounded-xl bg-rose-50/80 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 text-xs text-rose-800 dark:text-rose-200">
                                <strong>Keterangan:</strong> {cancellationNotes.join(' · ')}
                              </div>
                            )}

                            {o.digitalCodes.length > 0 && (
                              <div className="text-xs text-emerald-700 dark:text-emerald-400 font-semibold">
                                ✓ {o.digitalCodes.length} kode / akses produk digital tersedia di Struk Pembelian.
                              </div>
                            )}

                            {/* Actions Row */}
                            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                              <button
                                type="button"
                                onClick={() => setSelectedOrder(o)}
                                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#033EDD] hover:bg-[#022EA8] text-white text-xs font-semibold"
                              >
                                <ReceiptText className="w-3.5 h-3.5" />
                                Struk &amp; Detail
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleQuickDownloadReceipt(o)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-blue-800 bg-white dark:bg-[#091536] text-xs font-semibold text-[#041954] dark:text-slate-200 hover:border-[#033EDD]"
                              >
                                <Download className="w-3.5 h-3.5" />
                                Unduh JPG
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleQuickShareReceipt(o)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-blue-800 bg-white dark:bg-[#091536] text-xs font-semibold text-[#041954] dark:text-slate-200 hover:border-[#033EDD]"
                              >
                                <Share2 className="w-3.5 h-3.5" />
                                Bagikan
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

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

      <OrderReceiptModal
        order={selectedOrder}
        onClose={() => setSelectedOrder(null)}
        onPayNow={(ord) => {
          setSelectedOrder(null);
          void handleRepayOrder(ord as EnrichedOrder);
        }}
      />

      <MidtransPayModal
        open={payModal.open}
        orderId={payModal.orderId}
        snapToken={payModal.snapToken}
        amount={payModal.amount}
        midtransMode={payModal.mode}
        lockedChannel={payModal.channel}
        onClose={() => {
          setPayModal((p) => ({ ...p, open: false }));
          void loadAll();
        }}
        onPaid={async () => {
          setPayModal((p) => ({ ...p, open: false }));
          await refreshUser();
          await loadAll();
        }}
      />
    </div>
  );
}
