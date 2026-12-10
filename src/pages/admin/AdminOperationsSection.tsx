import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  RefreshCw,
  RotateCcw,
  Send,
  Search,
  X,
  MessageSquare,
  AlertTriangle,
  ShieldCheck,
  FileText,
  Download,
  Trash2,
} from 'lucide-react';
import { apiRequest, formatDateId, formatRupiah } from '../../services/api';
import { fetchAdminCached, invalidateAdminCache } from '../../services/adminCache';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import {
  downloadExcelWorkbook,
  getWibFileDate,
  getWibStampLabel,
} from '../../utils/excelExport';
import {
  formatPaymentMethodLabel,
  getUnifiedOrderStatus,
  getUnifiedOrderStatusMeta,
} from '../../utils/orderStatus';
import type {
  OrderItemRecord,
  OrderRecord,
  SubscriptionRecord,
  UnifiedOrderStatus,
  UserRecord,
} from '../../types';

interface AdminOrder extends OrderRecord {
  items: OrderItemRecord[];
  digitalCodes: string[];
}

interface AdminCustomer extends UserRecord {
  ordersCount: number;
  subscriptionsCount: number;
  billsCount: number;
}

export function AdminOperationsSection({
  tab,
}: {
  tab:
    | 'orders-all'
    | 'orders-pending'
    | 'orders-success'
    | 'orders-processing'
    | 'orders-failed'
    | 'customers'
    | 'subscriptions'
    | 'renewals';
}) {
  const { user: currentUser } = useAuth();
  const { showToast, confirmAction } = useToast();
  const [orders, setOrders] = useState<AdminOrder[]>([]);
  const [customers, setCustomers] = useState<AdminCustomer[]>([]);
  const [subscriptions, setSubscriptions] = useState<SubscriptionRecord[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | UnifiedOrderStatus>('ALL');
  const [actionBusy, setActionBusy] = useState(false);
  const [processingOrderId, setProcessingOrderId] = useState<string | null>(null);

  // Popup Form Catatan Opsional — HANYA muncul saat admin mengkonfirmasi SELESAI
  const [fulfillOrder, setFulfillOrder] = useState<AdminOrder | null>(null);
  const [fulfillSendEmail, setFulfillSendEmail] = useState(true);
  const [fulfillResult, setFulfillResult] = useState('');

  // Professional Cancel & Auto-Refund Modal
  const [refundOrder, setRefundOrder] = useState<AdminOrder | null>(null);
  const [refundReason, setRefundReason] = useState('');
  const [refundForceNeeded, setRefundForceNeeded] = useState<string | null>(null);

  // Professional Customer Message Modal
  const [notifyCustomer, setNotifyCustomer] = useState<AdminCustomer | null>(null);
  const [notifySubject, setNotifySubject] = useState('');
  const [notifyMessage, setNotifyMessage] = useState('');
  const [notifyEmailToo, setNotifyEmailToo] = useState(true);

  const loadData = useCallback(
    async (force = false) => {
      try {
        if (tab.startsWith('orders')) {
          await fetchAdminCached<{ orders: AdminOrder[] }>('/api/admin/orders', {
            force,
            onImmediate: (res) => setOrders(res.orders),
            onFresh: (res) => setOrders(res.orders),
          });
        } else if (tab === 'customers') {
          await fetchAdminCached<{ customers: AdminCustomer[] }>('/api/admin/customers', {
            force,
            onImmediate: (res) => setCustomers(res.customers),
            onFresh: (res) => setCustomers(res.customers),
          });
        } else {
          await fetchAdminCached<{ subscriptions: SubscriptionRecord[] }>('/api/admin/subscriptions', {
            force,
            onImmediate: (res) => setSubscriptions(res.subscriptions),
            onFresh: (res) => setSubscriptions(res.subscriptions),
          });
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Gagal memuat data operasional', 'error');
      }
    },
    [tab, showToast]
  );

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !actionBusy) {
        setFulfillOrder(null);
        setRefundOrder(null);
        setRefundForceNeeded(null);
        setNotifyCustomer(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [actionBusy]);

  const handleDirectMarkProcessing = async (order: AdminOrder) => {
    setProcessingOrderId(order.order_id);
    try {
      const res = await apiRequest<{
        order: AdminOrder;
        emailResult?: { ok: boolean; status: string; error?: string };
      }>(`/api/admin/orders/${order.order_id}/fulfill`, {
        method: 'POST',
        body: JSON.stringify({
          status: 'DIPROSES',
          result: '',
          sendEmail: true,
        }),
      });
      invalidateAdminCache('/api/admin/orders');
      invalidateAdminCache('/api/admin/subscriptions');
      invalidateAdminCache('/api/admin/stats');
      const emailSent = res.emailResult?.ok && res.emailResult?.status === 'SENT';
      showToast(
        `Pesanan ${order.order_id} ditandai Sedang Diproses${
          emailSent ? ' & notifikasi email terkirim.' : '.'
        }`,
        'success'
      );
      await loadData(true);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal mengubah status pesanan', 'error');
    } finally {
      setProcessingOrderId(null);
    }
  };

  const submitOrderConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fulfillOrder) return;
    setActionBusy(true);
    try {
      const res = await apiRequest<{
        order: AdminOrder;
        emailResult?: { ok: boolean; status: string; error?: string };
      }>(`/api/admin/orders/${fulfillOrder.order_id}/fulfill`, {
        method: 'POST',
        body: JSON.stringify({
          status: 'SELESAI',
          result: fulfillResult.trim(),
          sendEmail: fulfillSendEmail,
        }),
      });
      invalidateAdminCache('/api/admin/orders');
      invalidateAdminCache('/api/admin/subscriptions');
      invalidateAdminCache('/api/admin/stats');
      const noteSuffix = fulfillResult.trim() ? ' dengan catatan admin' : '';
      const emailSent = res.emailResult?.ok && res.emailResult?.status === 'SENT';
      showToast(
        `Pesanan ${fulfillOrder.order_id} dikonfirmasi selesai${noteSuffix}${
          fulfillSendEmail
            ? emailSent
              ? ' & email notifikasi terkirim.'
              : ` (email belum terkirim: ${res.emailResult?.error || res.emailResult?.status || 'GAS belum aktif'}).`
            : '.'
        }`,
        fulfillSendEmail && res.emailResult && !emailSent ? 'info' : 'success'
      );
      setFulfillOrder(null);
      setFulfillResult('');
      await loadData(true);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menyelesaikan pesanan', 'error');
    } finally {
      setActionBusy(false);
    }
  };

  const submitCancelOrRefund = async (forceRecordOnUnsupported = false) => {
    if (!refundOrder) return;
    setActionBusy(true);
    try {
      const res = await apiRequest<{
        ok: boolean;
        action: string;
        orderStatus: string;
        refundMode: string;
        refundKey?: string;
        requiresManualConfirmation?: boolean;
        message: string;
      }>(`/api/admin/orders/${refundOrder.order_id}/refund`, {
        method: 'POST',
        body: JSON.stringify({
          reason: refundReason.trim() || 'Dibatalkan oleh Admin JALENKU INDONESIA',
          forceRecordOnUnsupported,
        }),
      });
      invalidateAdminCache('/api/admin/orders');
      invalidateAdminCache('/api/admin/stats');
      showToast(res.message, 'success');
      setRefundOrder(null);
      setRefundReason('');
      setRefundForceNeeded(null);
      await loadData(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal memproses pembatalan/refund';
      if (msg.toLowerCase().includes('menolak refund otomatis')) {
        setRefundForceNeeded(msg);
      }
      showToast(msg, 'error');
    } finally {
      setActionBusy(false);
    }
  };

  if (tab === 'customers') {
    const filtered = customers.filter(
      (c) =>
        !search ||
        c.nama.toLowerCase().includes(search.toLowerCase()) ||
        c.email.toLowerCase().includes(search.toLowerCase())
    );
    const exportCustomersExcel = async () => {
      await downloadExcelWorkbook({
        fileName: `pelanggan-jalenku-${getWibFileDate()}.xlsx`,
        sheets: [
          {
            sheetName: 'Pelanggan',
            title: 'JALENKU INDONESIA — DATA PELANGGAN',
            subtitle: `Diekspor pada ${getWibStampLabel()} · Total Ditampilkan: ${filtered.length} pelanggan`,
            columns: [
              { header: 'User ID', key: 'id', width: 22 },
              { header: 'Nama Pelanggan', key: 'nama', width: 26 },
              { header: 'Email', key: 'email', width: 30 },
              { header: 'WhatsApp', key: 'whatsapp', width: 18 },
              { header: 'Role', key: 'role', width: 12, align: 'center' },
              { header: 'Total Order', key: 'orders', type: 'number', width: 14 },
              { header: 'Langganan', key: 'subs', type: 'number', width: 14 },
              { header: 'Tagihan', key: 'bills', type: 'number', width: 14 },
              { header: 'Total Poin', key: 'poin', type: 'number', width: 14 },
              { header: 'Status', key: 'status', width: 14, align: 'center' },
              { header: 'Tanggal Daftar', key: 'daftar', width: 20 },
            ],
            rows: filtered.map((c) => ({
              id: c.user_id,
              nama: c.nama,
              email: c.email,
              whatsapp: c.whatsapp || '-',
              role: c.role,
              orders: c.ordersCount,
              subs: c.subscriptionsCount,
              bills: c.billsCount,
              poin: c.total_poin,
              status: c.status,
              daftar: formatDateId(c.tanggal_daftar),
            })),
            totalsRow: {
              id: 'TOTAL',
              nama: `${filtered.length} pelanggan`,
              email: '',
              whatsapp: '',
              role: '',
              orders: filtered.reduce((s, c) => s + Number(c.ordersCount || 0), 0),
              subs: filtered.reduce((s, c) => s + Number(c.subscriptionsCount || 0), 0),
              bills: filtered.reduce((s, c) => s + Number(c.billsCount || 0), 0),
              poin: filtered.reduce((s, c) => s + Number(c.total_poin || 0), 0),
              status: '',
              daftar: '',
            },
          },
        ],
      });
      showToast('File Excel Pelanggan (.xlsx) berhasil diunduh.', 'success');
    };

    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="text-lg font-bold text-[#041954] dark:text-white font-display">Manajemen Pelanggan</h2>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari nama atau email..."
                className="pl-9 pr-4 py-2 text-xs rounded-xl border border-slate-200 dark:border-blue-900/70 bg-white dark:bg-[#091536]"
              />
            </div>
            <button
              type="button"
              onClick={() => void exportCustomersExcel()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-sm"
            >
              <Download className="w-4 h-4" />
              Unduh Excel (.xlsx)
            </button>
          </div>
        </div>

        {/* Professional Customer Notify Modal */}
        {notifyCustomer && (
          <div
            className="fixed inset-0 z-[105] bg-[#020B2B]/70 backdrop-blur-md flex items-center justify-center p-4"
            onClick={(e) => {
              if (e.target === e.currentTarget && !actionBusy) setNotifyCustomer(null);
            }}
          >
            <form
              role="dialog"
              aria-modal="true"
              onSubmit={async (e) => {
                e.preventDefault();
                setActionBusy(true);
                try {
                  const res = await apiRequest<{
                    ok: boolean;
                    emailResult?: { ok: boolean; status: string; error?: string };
                  }>(`/api/admin/customers/${notifyCustomer.user_id}/notify`, {
                    method: 'POST',
                    body: JSON.stringify({ judul: notifySubject, pesan: notifyMessage, sendEmail: notifyEmailToo }),
                  });
                  const emailSent = res.emailResult?.ok && res.emailResult?.status === 'SENT';
                  if (notifyEmailToo && res.emailResult && !emailSent) {
                    showToast(
                      `Notifikasi dalam aplikasi terkirim, tetapi email gagal: ${res.emailResult.error || res.emailResult.status}`,
                      'error'
                    );
                  } else {
                    showToast(
                      notifyEmailToo
                        ? 'Pesan & email notifikasi berhasil dikirim ke pelanggan.'
                        : 'Pesan/notifikasi terkirim ke pelanggan.',
                      'success'
                    );
                  }
                  setNotifyCustomer(null);
                  setNotifySubject('');
                  setNotifyMessage('');
                } catch (err) {
                  showToast(err instanceof Error ? err.message : 'Gagal mengirim pesan', 'error');
                } finally {
                  setActionBusy(false);
                }
              }}
              className="animate-modal-in bg-white dark:bg-[#091536] border border-slate-200/90 dark:border-blue-800/60 rounded-2xl max-w-lg w-full shadow-2xl shadow-[#020B2B]/40 overflow-hidden"
            >
              <div className="h-1 w-full bg-gradient-to-r from-[#033EDD] via-[#38BDF8] to-[#F59E0B]" />
              <div className="p-6 space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800/60 flex items-center justify-center text-[#033EDD] dark:text-blue-400 shrink-0">
                      <MessageSquare className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-[#033EDD] dark:text-blue-400">
                        Notifikasi Pelanggan
                      </div>
                      <h3 className="text-base font-bold text-[#041954] dark:text-white font-display truncate">
                        Kirim Pesan ke {notifyCustomer.nama}
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{notifyCustomer.email}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => setNotifyCustomer(null)}
                    aria-label="Tutup"
                    className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-blue-950/60"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Judul Pesan
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Masukkan judul pemberitahuan..."
                    value={notifySubject}
                    onChange={(e) => setNotifySubject(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-blue-900/70 bg-white dark:bg-[#050C24]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Isi Pesan
                  </label>
                  <textarea
                    rows={4}
                    required
                    placeholder="Tulis isi pesan atau informasi akun untuk pelanggan..."
                    value={notifyMessage}
                    onChange={(e) => setNotifyMessage(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-blue-900/70 bg-white dark:bg-[#050C24]"
                  />
                </div>
                <label className="flex items-center gap-2.5 text-xs font-medium text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={notifyEmailToo}
                    onChange={(e) => setNotifyEmailToo(e.target.checked)}
                    className="w-4 h-4 rounded accent-[#033EDD]"
                  />
                  Kirim juga notifikasi via Email GAS
                </label>
              </div>
              <div className="px-6 py-4 bg-slate-50/90 dark:bg-[#050C24]/70 border-t border-slate-100 dark:border-blue-900/50 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => setNotifyCustomer(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-blue-900/70 bg-white dark:bg-[#091536] text-xs font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={actionBusy}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-[#033EDD] to-[#041954] text-white text-xs font-semibold disabled:opacity-60"
                >
                  <Send className="w-3.5 h-3.5" />
                  {actionBusy ? 'Mengirim...' : 'Kirim Sekarang'}
                </button>
              </div>
            </form>
          </div>
        )}

        <div className="bg-white dark:bg-[#091536] border border-slate-200 dark:border-blue-900/60 rounded-xl overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-blue-900/60 text-xs text-slate-500">
                <th className="p-4">Pelanggan</th>
                <th className="p-4">Role</th>
                <th className="p-4 text-right">Order</th>
                <th className="p-4 text-right">Poin</th>
                <th className="p-4">Status</th>
                <th className="p-4 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-blue-900/40">
              {filtered.map((c) => (
                <tr key={c.user_id}>
                  <td className="p-4">
                    <div className="font-semibold text-[#041954] dark:text-white">{c.nama}</div>
                    <div className="text-xs text-slate-500">{c.email} · {c.whatsapp || '-'}</div>
                  </td>
                  <td className="p-4 text-xs font-semibold">{c.role}</td>
                  <td className="p-4 text-right tabular-nums text-xs">{c.ordersCount}</td>
                  <td className="p-4 text-right tabular-nums text-xs font-bold text-[#033EDD] dark:text-blue-400">{c.total_poin}</td>
                  <td className="p-4 text-xs font-semibold">{c.status}</td>
                  <td className="p-4 text-right space-x-2 whitespace-nowrap">
                    <button
                      onClick={() => setNotifyCustomer(c)}
                      className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-blue-900/70 text-xs font-medium hover:border-[#033EDD]"
                    >
                      Kirim Pesan
                    </button>
                    <button
                      onClick={async () => {
                        const next = c.status === 'AKTIF' ? 'NONAKTIF' : 'AKTIF';
                        await apiRequest(`/api/admin/customers/${c.user_id}/status`, {
                          method: 'PUT',
                          body: JSON.stringify({ status: next }),
                        });
                        invalidateAdminCache('/api/admin/customers');
                        void loadData(true);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-[#050C24] text-xs font-medium"
                    >
                      {c.status === 'AKTIF' ? 'Nonaktifkan' : 'Aktifkan'}
                    </button>
                    <button
                      type="button"
                      disabled={currentUser?.user_id === c.user_id}
                      title={
                        currentUser?.user_id === c.user_id
                          ? 'Akun Admin yang sedang login tidak dapat dihapus'
                          : 'Hapus pelanggan'
                      }
                      onClick={async () => {
                        const ok = await confirmAction({
                          title: 'Hapus Data Pelanggan?',
                          message: `Pelanggan "${c.nama}" (${c.email}) akan dihapus permanen dari database.`,
                          danger: true,
                          confirmLabel: 'Hapus',
                        });
                        if (!ok) return;
                        try {
                          await apiRequest(`/api/admin/customers/${encodeURIComponent(c.user_id)}`, {
                            method: 'DELETE',
                          });
                          invalidateAdminCache('/api/admin/customers');
                          invalidateAdminCache('/api/admin/stats');
                          showToast('Data pelanggan dihapus.', 'success');
                          await loadData(true);
                        } catch (err) {
                          showToast(err instanceof Error ? err.message : 'Gagal menghapus pelanggan', 'error');
                        }
                      }}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 disabled:opacity-30 disabled:cursor-not-allowed align-middle"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (tab === 'subscriptions' || tab === 'renewals') {
    const exportSubscriptionsExcel = async () => {
      const titleText =
        tab === 'renewals' ? 'RIWAYAT PERPANJANGAN LANGGANAN' : 'DATA LANGGANAN PELANGGAN';
      await downloadExcelWorkbook({
        fileName: `${tab === 'renewals' ? 'perpanjangan-langganan' : 'langganan'}-jalenku-${getWibFileDate()}.xlsx`,
        sheets: [
          {
            sheetName: tab === 'renewals' ? 'Perpanjangan' : 'Langganan',
            title: `JALENKU INDONESIA — ${titleText}`,
            subtitle: `Diekspor pada ${getWibStampLabel()} · Total Data: ${subscriptions.length}`,
            columns: [
              { header: 'ID Langganan', key: 'id', width: 20 },
              { header: 'User ID', key: 'userId', width: 22 },
              { header: 'Produk', key: 'produk', width: 28 },
              { header: 'Periode (Hari)', key: 'periode', type: 'number', width: 15 },
              { header: 'Tanggal Mulai', key: 'mulai', width: 16, align: 'center' },
              { header: 'Tanggal Berakhir', key: 'berakhir', width: 16, align: 'center' },
              { header: 'Order Terkait', key: 'orderId', width: 20 },
              { header: 'Harga Perpanjangan', key: 'harga', type: 'currency', width: 20 },
              { header: 'Status', key: 'status', width: 16, align: 'center' },
            ],
            rows: subscriptions.map((s) => ({
              id: s.subscription_id,
              userId: s.user_id,
              produk: s.nama_produk,
              periode: s.periode,
              mulai: s.tanggal_mulai,
              berakhir: s.tanggal_berakhir,
              orderId: s.order_id || '-',
              harga: s.harga_perpanjangan,
              status: s.status_langganan,
            })),
            totalsRow: {
              id: 'TOTAL',
              userId: '',
              produk: `${subscriptions.length} langganan`,
              periode: '',
              mulai: '',
              berakhir: '',
              orderId: '',
              harga: subscriptions.reduce((s, item) => s + Number(item.harga_perpanjangan || 0), 0),
              status: '',
            },
          },
        ],
      });
      showToast('File Excel Langganan (.xlsx) berhasil diunduh.', 'success');
    };

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-bold text-[#041954] dark:text-white font-display">
            {tab === 'renewals' ? 'Riwayat Perpanjangan Langganan' : 'Manajemen Langganan Pelanggan'}
          </h2>
          <button
            type="button"
            onClick={() => void exportSubscriptionsExcel()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-sm"
          >
            <Download className="w-4 h-4" />
            Unduh Excel (.xlsx)
          </button>
        </div>
        <div className="bg-white dark:bg-[#091536] border border-slate-200 dark:border-blue-900/60 rounded-xl overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-blue-900/60 text-xs text-slate-500">
                <th className="p-4">ID Langganan</th>
                <th className="p-4">Produk</th>
                <th className="p-4">Periode</th>
                <th className="p-4 text-right">Harga Perpanjangan</th>
                <th className="p-4">Status</th>
                <th className="p-4 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-blue-900/40">
              {subscriptions.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-xs text-slate-500">
                    Belum ada data langganan pelanggan.
                  </td>
                </tr>
              ) : (
                subscriptions.map((s) => (
                  <tr key={s.subscription_id}>
                    <td className="p-4 font-mono text-xs">{s.subscription_id}</td>
                    <td className="p-4 text-xs font-semibold">{s.nama_produk}</td>
                    <td className="p-4 text-xs">
                      {s.tanggal_mulai} s/d {s.tanggal_berakhir} ({s.periode}h)
                    </td>
                    <td className="p-4 text-right tabular-nums text-xs font-semibold">
                      {formatRupiah(s.harga_perpanjangan)}
                    </td>
                    <td className="p-4 text-xs font-semibold">{s.status_langganan}</td>
                    <td className="p-4 text-right">
                      <button
                        type="button"
                        title="Hapus langganan"
                        onClick={async () => {
                          const ok = await confirmAction({
                            title: 'Hapus Data Langganan?',
                            message: `Langganan "${s.subscription_id}" (${s.nama_produk}) akan dihapus permanen dari database.`,
                            danger: true,
                            confirmLabel: 'Hapus',
                          });
                          if (!ok) return;
                          try {
                            await apiRequest(`/api/admin/subscriptions/${encodeURIComponent(s.subscription_id)}`, {
                              method: 'DELETE',
                            });
                            invalidateAdminCache('/api/admin/subscriptions');
                            invalidateAdminCache('/api/admin/stats');
                            showToast('Data langganan dihapus.', 'success');
                            await loadData(true);
                          } catch (err) {
                            showToast(err instanceof Error ? err.message : 'Gagal menghapus langganan', 'error');
                          }
                        }}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // Orders Views — 4 Unified Statuses: Menunggu, Sedang Diproses, Selesai, Batal / Gagal
  const filteredOrders = orders.filter((o) => {
    const unified = getUnifiedOrderStatus(o);
    if (tab === 'orders-pending' && unified !== 'MENUNGGU') return false;
    if (tab === 'orders-processing' && unified !== 'DIPROSES') return false;
    if (tab === 'orders-success' && unified !== 'SELESAI') return false;
    if (tab === 'orders-failed' && unified !== 'GAGAL') return false;
    if (tab === 'orders-all' && statusFilter !== 'ALL' && unified !== statusFilter) return false;
    if (search) {
      const q = search.toLowerCase();
      return (
        o.order_id.toLowerCase().includes(q) ||
        o.nama_pelanggan.toLowerCase().includes(q) ||
        o.email.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const orderTabTitle =
    tab === 'orders-pending'
      ? 'Pesanan Menunggu'
      : tab === 'orders-processing'
      ? 'Sedang Diproses'
      : tab === 'orders-success'
      ? 'Pesanan Selesai'
      : tab === 'orders-failed'
      ? 'Pesanan Batal / Gagal'
      : 'Semua Transaksi';

  const exportOrdersExcel = async () => {
    await downloadExcelWorkbook({
      fileName: `${tab}-jalenku-${getWibFileDate()}.xlsx`,
      sheets: [
        {
          sheetName: 'Data Transaksi',
          title: `JALENKU INDONESIA — ${orderTabTitle.toUpperCase()}`,
          subtitle: `Diekspor pada ${getWibStampLabel()} · Jumlah Transaksi: ${filteredOrders.length}`,
          columns: [
            { header: 'Order ID', key: 'orderId', width: 22 },
            { header: 'Tanggal Order', key: 'tanggal', width: 20 },
            { header: 'Nama Pelanggan', key: 'pelanggan', width: 24 },
            { header: 'Email', key: 'email', width: 28 },
            { header: 'WhatsApp', key: 'whatsapp', width: 17 },
            { header: 'Produk Dibeli', key: 'produk', width: 34 },
            { header: 'Subtotal', key: 'subtotal', type: 'currency', width: 17 },
            { header: 'Biaya Admin', key: 'biayaAdmin', type: 'currency', width: 16 },
            { header: 'Diskon', key: 'diskon', type: 'currency', width: 16 },
            { header: 'Poin Dipakai', key: 'poin', type: 'number', width: 14 },
            { header: 'Total Bayar', key: 'total', type: 'currency', width: 18 },
            { header: 'Metode Bayar', key: 'metode', width: 16 },
            { header: 'Status Pembayaran', key: 'payStatus', width: 18, align: 'center' },
            { header: 'Status Proses', key: 'fulfillStatus', width: 18, align: 'center' },
            { header: 'Catatan', key: 'catatan', width: 30 },
          ],
          rows: filteredOrders.map((o) => ({
            orderId: o.order_id,
            tanggal: formatDateId(o.tanggal_order),
            pelanggan: o.nama_pelanggan,
            email: o.email,
            whatsapp: o.whatsapp || '-',
            produk: o.items.map((i) => `${i.nama_produk}${i.variasi ? ` (${i.variasi})` : ''} x${i.jumlah}`).join(', ') || '-',
            subtotal: o.subtotal,
            biayaAdmin: Number(o.biaya_admin || 0),
            diskon: Number(o.diskon || 0),
            poin: Number(o.poin_digunakan || 0),
            total: o.total_bayar,
            metode: o.payment_method || '-',
            payStatus: o.payment_status,
            fulfillStatus: o.fulfillment_status,
            catatan: o.catatan || '-',
          })),
          totalsRow: {
            orderId: 'TOTAL',
            tanggal: `${filteredOrders.length} transaksi`,
            pelanggan: '',
            email: '',
            whatsapp: '',
            produk: '',
            subtotal: filteredOrders.reduce((s, o) => s + Number(o.subtotal || 0), 0),
            biayaAdmin: filteredOrders.reduce((s, o) => s + Number(o.biaya_admin || 0), 0),
            diskon: filteredOrders.reduce((s, o) => s + Number(o.diskon || 0), 0),
            poin: filteredOrders.reduce((s, o) => s + Number(o.poin_digunakan || 0), 0),
            total: filteredOrders.reduce((s, o) => s + Number(o.total_bayar || 0), 0),
            metode: '',
            payStatus: '',
            fulfillStatus: '',
            catatan: '',
          },
        },
      ],
    });
    showToast(`File Excel ${orderTabTitle} (.xlsx) berhasil diunduh.`, 'success');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <h2 className="text-lg font-bold text-[#041954] dark:text-white font-display">
          {orderTabTitle}
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari order ID atau pelanggan..."
              className="pl-9 pr-4 py-2 text-xs rounded-xl border border-slate-200 dark:border-blue-900/70 bg-white dark:bg-[#091536]"
            />
          </div>
          <button
            type="button"
            onClick={() => void exportOrdersExcel()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-sm"
          >
            <Download className="w-4 h-4" />
            Unduh Excel (.xlsx)
          </button>
        </div>
      </div>

      {tab === 'orders-all' && (
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: 'ALL', label: 'Semua' },
              { id: 'MENUNGGU', label: 'Menunggu' },
              { id: 'DIPROSES', label: 'Sedang Diproses' },
              { id: 'SELESAI', label: 'Selesai' },
              { id: 'GAGAL', label: 'Batal / Gagal' },
            ] as const
          ).map((pill) => (
            <button
              key={pill.id}
              type="button"
              onClick={() => setStatusFilter(pill.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                statusFilter === pill.id
                  ? 'bg-[#033EDD] text-white'
                  : 'bg-white dark:bg-[#091536] border border-slate-200 dark:border-blue-900/60 text-slate-600 dark:text-slate-300 hover:border-[#033EDD]'
              }`}
            >
              {pill.label}
            </button>
          ))}
        </div>
      )}

      {/* Popup Form Catatan Opsional — Hanya muncul saat Admin mengkonfirmasi pesanan Selesai */}
      {fulfillOrder && (
        <div
          className="fixed inset-0 z-[105] bg-[#020B2B]/70 backdrop-blur-md flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !actionBusy) setFulfillOrder(null);
          }}
        >
          <form
            role="dialog"
            aria-modal="true"
            onSubmit={submitOrderConfirm}
            className="animate-modal-in bg-white dark:bg-[#091536] border border-slate-200/90 dark:border-blue-800/60 rounded-2xl max-w-lg w-full shadow-2xl shadow-[#020B2B]/40 overflow-hidden"
          >
            <div className="h-1 w-full bg-gradient-to-r from-[#033EDD] via-[#38BDF8] to-[#F59E0B]" />
            <div className="p-6 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800/60 flex items-center justify-center text-[#033EDD] dark:text-blue-400 shrink-0">
                    <CheckCircle2 className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                      Konfirmasi Pesanan Selesai
                    </div>
                    <h3 className="text-base sm:text-lg font-bold text-[#041954] dark:text-white font-display truncate">
                      Order {fulfillOrder.order_id}
                    </h3>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => setFulfillOrder(null)}
                  aria-label="Tutup dialog"
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-blue-950/60"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#050C24]/80 border border-slate-200 dark:border-blue-900/50 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">Pelanggan</span>
                  <span className="font-semibold text-[#041954] dark:text-white truncate">
                    {fulfillOrder.nama_pelanggan} ({fulfillOrder.email})
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">Produk</span>
                  <span className="font-semibold text-[#041954] dark:text-white text-right">
                    {fulfillOrder.items.map((i) => `${i.nama_produk} (${i.jumlah}x)`).join(', ') || '-'}
                  </span>
                </div>
                {Number(fulfillOrder.biaya_admin || 0) > 0 && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-500 dark:text-slate-400">
                      {fulfillOrder.payment_details?.gateway_fee
                        ? `Biaya Admin Midtrans${fulfillOrder.payment_details.fee_formula ? ` (${fulfillOrder.payment_details.fee_formula})` : ''}`
                        : `Biaya Admin${Number(fulfillOrder.persen_biaya_admin || 0) > 0 ? ` (${fulfillOrder.persen_biaya_admin}%)` : ''}`}
                    </span>
                    <span className="font-semibold text-[#041954] dark:text-white tabular-nums">
                      +{formatRupiah(Number(fulfillOrder.biaya_admin || 0))}
                    </span>
                  </div>
                )}
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">Total Pembayaran</span>
                  <span className="font-bold text-[#033EDD] dark:text-blue-400 tabular-nums">
                    {formatRupiah(fulfillOrder.total_bayar)}
                  </span>
                </div>
                {fulfillOrder.catatan && (
                  <div className="pt-2 border-t border-slate-200 dark:border-blue-900/50">
                    <span className="text-slate-500 dark:text-slate-400 block mb-0.5">Info / Catatan Order Pembeli:</span>
                    <p className="text-slate-700 dark:text-slate-200 break-words leading-relaxed">
                      {fulfillOrder.catatan}
                    </p>
                  </div>
                )}
              </div>

              <div>
                <label className="flex items-center gap-1.5 text-xs font-semibold text-[#041954] dark:text-slate-200 mb-1.5">
                  <FileText className="w-3.5 h-3.5 text-[#033EDD] dark:text-blue-400" />
                  <span>Catatan untuk Pembeli (Opsional — boleh dikosongkan)</span>
                </label>
                <textarea
                  rows={3}
                  value={fulfillResult}
                  onChange={(e) => setFulfillResult(e.target.value)}
                  placeholder="Tulis catatan konfirmasi, data akun, nomor resi/ID, atau informasi tambahan... (Opsional, kosongkan jika tidak diperlukan)"
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-blue-900/70 bg-white dark:bg-[#050C24] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  Form catatan ini hanya muncul saat mengkonfirmasi pesanan selesai dan bersifat opsional. Jika diisi, catatan dimuat di email notifikasi dan struk pembelian pelanggan.
                </p>
              </div>

              <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={fulfillSendEmail}
                  onChange={(e) => setFulfillSendEmail(e.target.checked)}
                  className="w-4 h-4 rounded accent-[#033EDD]"
                />
                Kirim email konfirmasi selesai &amp; catatan ke pembeli
              </label>
            </div>

            <div className="px-6 py-4 bg-slate-50/90 dark:bg-[#050C24]/70 border-t border-slate-100 dark:border-blue-900/50 flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => setFulfillOrder(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-blue-900/70 bg-white dark:bg-[#091536] text-xs font-semibold text-slate-700 dark:text-slate-200"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={actionBusy}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-sm disabled:opacity-60"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                {actionBusy ? 'Menyimpan...' : 'Konfirmasi Selesai'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Professional Cancel & Midtrans Auto-Refund Modal */}
      {refundOrder && (
        <div
          className="fixed inset-0 z-[105] bg-[#020B2B]/70 backdrop-blur-md flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !actionBusy) {
              setRefundOrder(null);
              setRefundForceNeeded(null);
            }
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            className="animate-modal-in bg-white dark:bg-[#091536] border border-slate-200/90 dark:border-blue-800/60 rounded-2xl max-w-lg w-full shadow-2xl shadow-[#020B2B]/40 overflow-hidden"
          >
            <div className="h-1 w-full bg-gradient-to-r from-rose-500 via-amber-500 to-rose-600" />
            <div className="p-6 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-900/60 flex items-center justify-center text-rose-600 dark:text-rose-400 shrink-0">
                    <AlertTriangle className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-rose-600 dark:text-rose-400">
                      {refundOrder.payment_status === 'BERHASIL'
                        ? 'Pembatalan & Refund Otomatis Midtrans'
                        : 'Pembatalan Transaksi Pending'}
                    </div>
                    <h3 className="text-base sm:text-lg font-bold text-[#041954] dark:text-white font-display truncate">
                      {refundOrder.order_id}
                    </h3>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => {
                    setRefundOrder(null);
                    setRefundForceNeeded(null);
                  }}
                  aria-label="Tutup dialog"
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-blue-950/60"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-4 rounded-xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 text-xs text-rose-900 dark:text-rose-200 space-y-1.5 leading-relaxed">
                {refundOrder.payment_status === 'BERHASIL' ? (
                  <>
                    <p className="font-semibold flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 shrink-0" />
                      Pengembalian Dana Otomatis ke Nomor / Rekening Pengirim
                    </p>
                    <p>
                      Sistem akan mengirimkan perintah <strong>Midtrans Core API Refund</strong> sebesar{' '}
                      <strong className="tabular-nums">{formatRupiah(refundOrder.total_bayar)}</strong> ke sumber pembayaran asal (
                      <strong>{refundOrder.payment_method || 'Midtrans'}</strong>), mengembalikan stok manual, membatalkan poin loyalitas terkait, dan mengirim email konfirmasi refund ke{' '}
                      <strong>{refundOrder.email}</strong>.
                    </p>
                  </>
                ) : (
                  <p>
                    Transaksi pending akan dibatalkan melalui <strong>Midtrans Cancel API</strong> sehingga invoice tidak dapat dibayar lagi dan pelanggan menerima notifikasi pembatalan.
                  </p>
                )}
              </div>

              {refundForceNeeded && (
                <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-900 dark:text-amber-200 space-y-1">
                  <div className="font-bold">Respon Gateway Midtrans:</div>
                  <p>{refundForceNeeded}</p>
                  <p className="text-[11px] opacity-80">
                    Catatan: Beberapa kanal Virtual Account tertentu memerlukan pengembalian melalui dashboard Midtrans/IRIS atau transfer manual. Anda dapat mencatat status batal &amp; refund pada sistem toko jika refund dilakukan via kanal tersebut.
                  </p>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-[#041954] dark:text-slate-200 mb-1.5">
                  Alasan Pembatalan / Catatan Refund (Opsional)
                </label>
                <textarea
                  rows={2}
                  value={refundReason}
                  onChange={(e) => setRefundReason(e.target.value)}
                  placeholder="Contoh: Stok sedang gangguan atau permintaan pembatalan dari pembeli..."
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-blue-900/70 bg-white dark:bg-[#050C24]"
                />
              </div>
            </div>

            <div className="px-6 py-4 bg-slate-50/90 dark:bg-[#050C24]/70 border-t border-slate-100 dark:border-blue-900/50 flex flex-wrap items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => {
                  setRefundOrder(null);
                  setRefundForceNeeded(null);
                }}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-blue-900/70 bg-white dark:bg-[#091536] text-xs font-semibold"
              >
                Tutup
              </button>
              {refundForceNeeded ? (
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => void submitCancelOrRefund(true)}
                  className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold disabled:opacity-60"
                >
                  {actionBusy ? 'Memproses...' : 'Tetap Batalkan & Catat Refund di Sistem'}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => void submitCancelOrRefund(false)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold shadow-sm disabled:opacity-60"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  {actionBusy
                    ? 'Memproses Midtrans...'
                    : refundOrder.payment_status === 'BERHASIL'
                      ? 'Batalkan & Auto Refund Midtrans'
                      : 'Batalkan Transaksi'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      <div className="bg-white dark:bg-[#091536] border border-slate-200 dark:border-blue-900/60 rounded-xl overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 dark:border-blue-900/60 text-xs text-slate-500">
              <th className="p-4">Order</th>
              <th className="p-4">Pelanggan</th>
              <th className="p-4 text-right">Total</th>
              <th className="p-4">Metode Bayar</th>
              <th className="p-4">Status Pesanan</th>
              <th className="p-4 text-right">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-blue-900/40">
            {filteredOrders.length === 0 ? (
              <tr>
                <td colSpan={6} className="p-8 text-center text-xs text-slate-500">
                  Belum ada data transaksi.
                </td>
              </tr>
            ) : (
              filteredOrders.map((o) => {
                const statusMeta = getUnifiedOrderStatusMeta(o);
                const methodLabel = formatPaymentMethodLabel(o.payment_method, o.payment_details);
                return (
                <tr key={o.order_id} className="hover:bg-slate-50/70 dark:hover:bg-blue-950/30">
                  <td className="p-4">
                    <div className="font-mono text-xs font-semibold text-[#041954] dark:text-white">{o.order_id}</div>
                    <div className="text-[11px] text-slate-500">{formatDateId(o.tanggal_order)}</div>
                  </td>
                  <td className="p-4 text-xs">
                    <div className="font-semibold text-[#041954] dark:text-white">{o.nama_pelanggan}</div>
                    <div className="text-slate-500">{o.email}</div>
                  </td>
                  <td className="p-4 text-right font-semibold tabular-nums text-xs">
                    {formatRupiah(o.total_bayar)}
                  </td>
                  <td className="p-4 text-xs">
                    <div className="font-semibold text-[#041954] dark:text-slate-200">{methodLabel}</div>
                    {(o.payment_details?.va_number || o.payment_details?.bill_key || o.payment_details?.payment_code) && (
                      <div className="text-[11px] font-mono text-slate-500">
                        {o.payment_details?.va_number || o.payment_details?.bill_key || o.payment_details?.payment_code}
                      </div>
                    )}
                  </td>
                  <td className="p-4 text-xs">
                    <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${statusMeta.badgeClass}`}>
                      <span className={`w-1.5 h-1.5 rounded-full ${statusMeta.dotClass}`} />
                      {statusMeta.label}
                    </span>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                      {statusMeta.sublabel}
                    </div>
                  </td>
                  <td className="p-4 text-right space-x-1.5 whitespace-nowrap">
                    {o.payment_status === 'BERHASIL' && (
                      <>
                        {o.fulfillment_status === 'MENUNGGU_PROSES' && (
                          <button
                            type="button"
                            disabled={processingOrderId === o.order_id}
                            onClick={() => void handleDirectMarkProcessing(o)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-[#033EDD] hover:bg-[#022EA8] text-white disabled:opacity-60"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            {processingOrderId === o.order_id ? 'Memproses...' : 'Proses'}
                          </button>
                        )}
                        {(o.fulfillment_status === 'MENUNGGU_PROSES' || o.fulfillment_status === 'DIPROSES') && (
                          <button
                            type="button"
                            onClick={() => {
                              setFulfillOrder(o);
                              setFulfillSendEmail(true);
                              setFulfillResult('');
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Selesai
                          </button>
                        )}
                      </>
                    )}
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await apiRequest<{ status: Record<string, unknown> }>(
                          `/api/admin/orders/${o.order_id}/check-midtrans`,
                          { method: 'POST' }
                        );
                        showToast(`Status Midtrans: ${String(res.status.transaction_status || '-')}`, 'info');
                      }}
                      title="Cek Status Midtrans"
                      className="p-1.5 rounded-lg border border-slate-200 dark:border-blue-900/70 text-slate-600 dark:text-slate-300 hover:text-[#033EDD]"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                    </button>
                    {(o.payment_status === 'BERHASIL' || o.payment_status === 'PENDING') && (
                      <button
                        type="button"
                        onClick={() => {
                          setRefundOrder(o);
                          setRefundReason('');
                          setRefundForceNeeded(null);
                        }}
                        title={
                          o.payment_status === 'BERHASIL'
                            ? 'Batalkan & Auto Refund Midtrans'
                            : 'Batalkan Transaksi Pending'
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-rose-200 dark:border-rose-900/60 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-xs font-semibold"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>{o.payment_status === 'BERHASIL' ? 'Refund' : 'Batalkan'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      title="Hapus transaksi"
                      onClick={async () => {
                        const ok = await confirmAction({
                          title: 'Hapus Data Transaksi?',
                          message: `Transaksi "${o.order_id}" atas nama ${o.nama_pelanggan} beserta item dan catatan pembayarannya akan dihapus permanen.`,
                          danger: true,
                          confirmLabel: 'Hapus Permanen',
                        });
                        if (!ok) return;
                        try {
                          await apiRequest(`/api/admin/orders/${encodeURIComponent(o.order_id)}`, {
                            method: 'DELETE',
                          });
                          invalidateAdminCache('/api/admin/orders');
                          invalidateAdminCache('/api/admin/stats');
                          showToast(`Transaksi ${o.order_id} dihapus.`, 'success');
                          await loadData(true);
                        } catch (err) {
                          showToast(err instanceof Error ? err.message : 'Gagal menghapus transaksi', 'error');
                        }
                      }}
                      className="p-1.5 rounded-lg border border-slate-200 dark:border-blue-900/70 text-slate-400 hover:text-rose-600 hover:border-rose-300 align-middle"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </td>
                </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
