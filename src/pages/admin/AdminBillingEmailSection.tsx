import React, { useCallback, useEffect, useState } from 'react';
import {
  Plus,
  Trash2,
  Send,
  Play,
  Save,
  RefreshCw,
  Download,
  Code2,
  CalendarClock,
  ExternalLink,
} from 'lucide-react';
import { apiRequest, formatDateId, formatRupiah } from '../../services/api';
import { fetchAdminCached, invalidateAdminCache } from '../../services/adminCache';
import { useToast } from '../../contexts/ToastContext';
import { resolveDisplayImageUrl } from '../../utils/imageUrl';
import {
  downloadExcelWorkbook,
  getWibFileDate,
  getWibStampLabel,
} from '../../utils/excelExport';
import type {
  BillingRecord,
  BillingScheduleRule,
  EmailConfigPayload,
  EmailLogRecord,
  EmailQueueRecord,
  ProductRecord,
} from '../../types';

function computeScheduledSendLabel(dueDateStr: string, dueTimeStr: string, offsetDays: number): string {
  const m = String(dueDateStr || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return 'Pilih tanggal jatuh tempo';
  const safeOffset = Math.max(0, Math.min(365, Math.round(Number(offsetDays) || 0)));
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  dt.setUTCDate(dt.getUTCDate() - safeOffset);
  const formattedDate = dt.toLocaleDateString('id-ID', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
  const hhmm = /^\d{2}:\d{2}$/.test(dueTimeStr) ? dueTimeStr : '08:00';
  const offsetTag = safeOffset === 0 ? 'Hari H' : `H-${safeOffset}`;
  return `${formattedDate} pukul ${hhmm} WIB (${offsetTag})`;
}

function getDefaultDueDatePlus7(): string {
  const dt = new Date(Date.now() + 7 * 86400000);
  return dt.toISOString().slice(0, 10);
}

export function AdminBillingEmailSection({
  tab,
  onOpenGasScripts,
}: {
  tab: 'billing' | 'billing-schedule' | 'email-logs' | 'email-settings';
  onOpenGasScripts?: () => void;
}) {
  const { showToast, confirmAction } = useToast();
  const [bills, setBills] = useState<BillingRecord[]>([]);
  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [emailConfig, setEmailConfig] = useState<EmailConfigPayload | null>(null);
  const [emailLogs, setEmailLogs] = useState<EmailLogRecord[]>([]);
  const [emailQueue, setEmailQueue] = useState<EmailQueueRecord[]>([]);
  const [emailDiagnostics, setEmailDiagnostics] = useState<{
    gasConfigured: boolean;
    gasSource: string;
    resolvedAdminEmail: string;
    isPlaceholderAdminEmail: boolean;
    autoEmailEnabled: boolean;
    customerEmailEnabled: boolean;
    adminEmailEnabled: boolean;
  } | null>(null);
  const [processingQueue, setProcessingQueue] = useState(false);

  const [newBill, setNewBill] = useState({
    nama_pelanggan: '',
    email: '',
    product_id: '',
    nama_tagihan: '',
    jumlah_tagihan: 50000,
    tanggal_jatuh_tempo: getDefaultDueDatePlus7(),
    waktu_jatuh_tempo: '08:00',
    reminder_offset_days: 7,
    use_custom_schedule: true,
    sendImmediateEmail: false,
    keterangan: '',
  });
  const [showBillForm, setShowBillForm] = useState(false);

  // Custom H-/H+ rule input
  const [customOffset, setCustomOffset] = useState(-5);
  const [customHour, setCustomHour] = useState(8);
  const [customMinute, setCustomMinute] = useState(0);

  // Custom Email Template Editor
  const [selectedTplKey, setSelectedTplKey] = useState('BILLING_REMINDER');
  const [tplSubject, setTplSubject] = useState('');
  const [tplBody, setTplBody] = useState('');

  const loadData = useCallback(
    async (force = false) => {
      try {
        if (tab === 'billing') {
          await Promise.all([
            fetchAdminCached<{ billing: BillingRecord[] }>('/api/admin/billing', {
              force,
              onImmediate: (bRes) => setBills(bRes.billing),
              onFresh: (bRes) => setBills(bRes.billing),
            }),
            fetchAdminCached<{ products: ProductRecord[] }>('/api/admin/products', {
              force,
              onImmediate: (pRes) => setProducts(pRes.products || []),
              onFresh: (pRes) => setProducts(pRes.products || []),
            }),
          ]);
        } else if (tab === 'billing-schedule' || tab === 'email-settings') {
          await fetchAdminCached<{ config: EmailConfigPayload }>('/api/admin/email-settings', {
            force,
            onImmediate: (eCfg) => setEmailConfig(eCfg.config),
            onFresh: (eCfg) => setEmailConfig(eCfg.config),
          });
        } else {
          await fetchAdminCached<{
            logs: EmailLogRecord[];
            queue: EmailQueueRecord[];
            diagnostics?: {
              gasConfigured: boolean;
              gasSource: string;
              resolvedAdminEmail: string;
              isPlaceholderAdminEmail: boolean;
              autoEmailEnabled: boolean;
              customerEmailEnabled: boolean;
              adminEmailEnabled: boolean;
            };
          }>('/api/admin/email-logs', {
            force,
            onImmediate: (eLog) => {
              setEmailLogs(eLog.logs);
              setEmailQueue(eLog.queue);
              if (eLog.diagnostics) setEmailDiagnostics(eLog.diagnostics);
            },
            onFresh: (eLog) => {
              setEmailLogs(eLog.logs);
              setEmailQueue(eLog.queue);
              if (eLog.diagnostics) setEmailDiagnostics(eLog.diagnostics);
            },
          });
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Gagal memuat data tagihan & email', 'error');
      }
    },
    [tab, showToast]
  );

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (emailConfig?.customTemplates?.[selectedTplKey]) {
      setTplSubject(emailConfig.customTemplates[selectedTplKey].subject);
      setTplBody(emailConfig.customTemplates[selectedTplKey].bodyHtml);
    } else {
      setTplSubject('');
      setTplBody('');
    }
  }, [selectedTplKey, emailConfig]);

  const saveEmailConfigNow = async (next: EmailConfigPayload) => {
    const res = await apiRequest<{ config: EmailConfigPayload }>('/api/admin/email-settings', {
      method: 'PUT',
      body: JSON.stringify({ config: next }),
    });
    invalidateAdminCache('/api/admin/email-settings');
    setEmailConfig(res.config);
    showToast('Pengaturan email & jatuh tempo disimpan.', 'success');
  };

  if (tab === 'billing') {
    const exportBillingExcel = async () => {
      await downloadExcelWorkbook({
        fileName: `tagihan-jalenku-${getWibFileDate()}.xlsx`,
        sheets: [
          {
            sheetName: 'Daftar Tagihan',
            title: 'JALENKU INDONESIA — TAGIHAN & JATUH TEMPO PELANGGAN',
            subtitle: `Diekspor pada ${getWibStampLabel()} · Total Tagihan: ${bills.length}`,
            columns: [
              { header: 'Nomor Tagihan', key: 'id', width: 20 },
              { header: 'Nama Pelanggan', key: 'pelanggan', width: 24 },
              { header: 'Email', key: 'email', width: 28 },
              { header: 'Nama Tagihan', key: 'namaTagihan', width: 28 },
              { header: 'Nominal', key: 'nominal', type: 'currency', width: 18 },
              { header: 'Tanggal Dibuat', key: 'dibuat', width: 18 },
              { header: 'Jatuh Tempo', key: 'jatuhTempo', width: 16, align: 'center' },
              { header: 'Status', key: 'status', width: 20, align: 'center' },
              { header: 'Tanggal Bayar', key: 'dibayar', width: 18 },
              { header: 'Keterangan', key: 'keterangan', width: 28 },
            ],
            rows: bills.map((b) => ({
              id: b.billing_id,
              pelanggan: b.nama_pelanggan,
              email: b.email,
              namaTagihan: b.nama_tagihan,
              nominal: b.jumlah_tagihan,
              dibuat: b.tanggal_dibuat ? formatDateId(b.tanggal_dibuat) : '-',
              jatuhTempo: b.tanggal_jatuh_tempo,
              status: b.status_tagihan,
              dibayar: b.tanggal_pembayaran ? formatDateId(b.tanggal_pembayaran) : '-',
              keterangan: b.keterangan || '-',
            })),
            totalsRow: {
              id: 'TOTAL',
              pelanggan: `${bills.length} tagihan`,
              email: '',
              namaTagihan: '',
              nominal: bills.reduce((sum, b) => sum + Number(b.jumlah_tagihan || 0), 0),
              dibuat: '',
              jatuhTempo: '',
              status: '',
              dibayar: '',
              keterangan: '',
            },
          },
        ],
      });
      showToast('File Excel Tagihan (.xlsx) berhasil diunduh.', 'success');
    };

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white font-display">
              Tagihan & Jatuh Tempo Pelanggan
            </h2>
            <p className="text-xs text-slate-500">Buat tagihan manual atau otomatis dari langganan aktif.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void exportBillingExcel()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-sm"
            >
              <Download className="w-4 h-4" />
              Unduh Excel (.xlsx)
            </button>
            <button
              onClick={async () => {
                const res = await apiRequest<{ createdCount: number }>('/api/admin/billing/generate-from-subs', {
                  method: 'POST',
                });
                invalidateAdminCache('/api/admin/billing');
                invalidateAdminCache('/api/admin/stats');
                showToast(`${res.createdCount} tagihan dibuat dari langganan.`, 'success');
                void loadData(true);
              }}
              className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              Generate dari Langganan
            </button>
            <button
              onClick={() => setShowBillForm((v) => !v)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-700 text-white text-xs font-semibold"
            >
              <Plus className="w-4 h-4" />
              Tambah Jadwal Tagihan
            </button>
          </div>
        </div>

        {showBillForm && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await apiRequest('/api/admin/billing', {
                  method: 'POST',
                  body: JSON.stringify(newBill),
                });
                invalidateAdminCache('/api/admin/billing');
                invalidateAdminCache('/api/admin/email-logs');
                invalidateAdminCache('/api/admin/stats');
                const offsetTag =
                  Number(newBill.reminder_offset_days) === 0
                    ? 'Hari H'
                    : `H-${Number(newBill.reminder_offset_days)}`;
                showToast(
                  newBill.sendImmediateEmail
                    ? `Jadwal tagihan disimpan (${offsetTag}) dan email awal langsung dikirim.`
                    : `Jadwal tagihan disimpan. Pengingat email otomatis dijadwalkan pada ${offsetTag} pukul ${newBill.waktu_jatuh_tempo} WIB.`,
                  'success'
                );
                setShowBillForm(false);
                setNewBill({
                  nama_pelanggan: '',
                  email: '',
                  product_id: '',
                  nama_tagihan: '',
                  jumlah_tagihan: 50000,
                  tanggal_jatuh_tempo: getDefaultDueDatePlus7(),
                  waktu_jatuh_tempo: '08:00',
                  reminder_offset_days: 7,
                  use_custom_schedule: true,
                  sendImmediateEmail: false,
                  keterangan: '',
                });
                void loadData(true);
              } catch (err) {
                showToast(err instanceof Error ? err.message : 'Gagal menyimpan jadwal tagihan', 'error');
              }
            }}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
          >
            <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Tambah Jadwal Tagihan Jatuh Tempo Langganan
              </h3>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Isi email penerima, pilih produk langganan untuk tombol <span className="font-semibold">PERPANJANG SEKARANG</span>, tentukan tanggal &amp; waktu jatuh tempo, serta tenggang waktu email (otomatis H-7 bila tidak diubah).
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Email Penerima Pengingat *
                </label>
                <input
                  type="email"
                  required
                  placeholder="pelanggan@email.com"
                  value={newBill.email}
                  onChange={(e) => setNewBill({ ...newBill, email: e.target.value })}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Nama Pelanggan (Opsional)
                </label>
                <input
                  type="text"
                  placeholder="Otomatis dari akun / email jika kosong"
                  value={newBill.nama_pelanggan}
                  onChange={(e) => setNewBill({ ...newBill, nama_pelanggan: e.target.value })}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Pilih Produk yang Akan Diperpanjang *
                </label>
                <select
                  required={products.length > 0}
                  value={newBill.product_id}
                  onChange={(e) => {
                    const pid = e.target.value;
                    const chosen = products.find((p) => p.product_id === pid);
                    if (chosen) {
                      const renewalPrice = Number(
                        chosen.harga_perpanjangan ||
                          (chosen.harga_promo > 0 && chosen.harga_promo < chosen.harga_jual
                            ? chosen.harga_promo
                            : chosen.harga_jual) ||
                          0
                      );
                      setNewBill({
                        ...newBill,
                        product_id: chosen.product_id,
                        nama_tagihan: `Perpanjangan ${chosen.nama_produk}`,
                        jumlah_tagihan: renewalPrice || newBill.jumlah_tagihan,
                      });
                    } else {
                      setNewBill({ ...newBill, product_id: '' });
                    }
                  }}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="">-- Pilih Produk Katalog --</option>
                  {products.map((p) => (
                    <option key={p.product_id} value={p.product_id}>
                      {p.nama_produk} ({formatRupiah(p.harga_perpanjangan || (p.harga_promo > 0 && p.harga_promo < p.harga_jual ? p.harga_promo : p.harga_jual))})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Tanggal Jatuh Tempo *
                </label>
                <input
                  type="date"
                  required
                  value={newBill.tanggal_jatuh_tempo}
                  onChange={(e) => setNewBill({ ...newBill, tanggal_jatuh_tempo: e.target.value })}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Waktu Jatuh Tempo &amp; Kirim (WIB) *
                </label>
                <input
                  type="time"
                  required
                  value={newBill.waktu_jatuh_tempo}
                  onChange={(e) => setNewBill({ ...newBill, waktu_jatuh_tempo: e.target.value || '08:00' })}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Tenggang Waktu Pengingat (Hari Sebelum Jatuh Tempo)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min={0}
                    max={365}
                    required
                    value={newBill.reminder_offset_days}
                    onChange={(e) =>
                      setNewBill({
                        ...newBill,
                        reminder_offset_days: Math.max(0, Math.min(365, Math.round(Number(e.target.value) || 0))),
                        use_custom_schedule: true,
                      })
                    }
                    className="w-24 px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 tabular-nums"
                  />
                  <div className="flex flex-wrap gap-1">
                    {[
                      { label: 'H-7', days: 7 },
                      { label: 'H-3', days: 3 },
                      { label: 'H-1', days: 1 },
                      { label: 'Hari H', days: 0 },
                    ].map((preset) => (
                      <button
                        key={preset.days}
                        type="button"
                        onClick={() =>
                          setNewBill({
                            ...newBill,
                            reminder_offset_days: preset.days,
                            use_custom_schedule: true,
                          })
                        }
                        className={`px-2 py-1 rounded text-[10px] font-bold border ${
                          Number(newBill.reminder_offset_days) === preset.days
                            ? 'bg-blue-700 text-white border-blue-700'
                            : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Judul Tagihan / Langganan *
                </label>
                <input
                  type="text"
                  required
                  placeholder="Perpanjangan Produk Digital"
                  value={newBill.nama_tagihan}
                  onChange={(e) => setNewBill({ ...newBill, nama_tagihan: e.target.value })}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Nominal Tagihan (Rp) *
                </label>
                <input
                  type="number"
                  min={0}
                  required
                  placeholder="Nominal (Rp)"
                  value={newBill.jumlah_tagihan}
                  onChange={(e) => setNewBill({ ...newBill, jumlah_tagihan: Number(e.target.value) })}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                  Keterangan (Opsional)
                </label>
                <input
                  type="text"
                  placeholder="Catatan tambahan untuk tagihan"
                  value={newBill.keterangan}
                  onChange={(e) => setNewBill({ ...newBill, keterangan: e.target.value })}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>

            {/* Live Scheduled Dispatch & Product CTA Redirect Preview */}
            <div className="rounded-lg border border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/30 p-3 text-xs space-y-1.5">
              <div className="flex items-center gap-1.5 font-semibold text-blue-900 dark:text-blue-200">
                <CalendarClock className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0" />
                <span>
                  Jadwal Pengiriman Email Otomatis:{' '}
                  {computeScheduledSendLabel(
                    newBill.tanggal_jatuh_tempo,
                    newBill.waktu_jatuh_tempo,
                    newBill.reminder_offset_days
                  )}
                </span>
              </div>
              {(() => {
                const chosen = products.find((p) => p.product_id === newBill.product_id);
                if (!chosen) return null;
                return (
                  <div className="flex items-center gap-1.5 text-[11px] text-emerald-700 dark:text-emerald-300">
                    <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      Tombol <strong>PERPANJANG SEKARANG</strong> di email akan langsung mengarah ke halaman produk:{' '}
                      <code className="font-mono">/products/{chosen.slug || chosen.product_id}</code>
                    </span>
                  </div>
                );
              })()}
            </div>

            <label className="flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={newBill.sendImmediateEmail}
                onChange={(e) => setNewBill({ ...newBill, sendImmediateEmail: e.target.checked })}
                className="accent-blue-700"
              />
              Kirim juga email pemberitahuan tagihan baru langsung sekarang (selain pengingat otomatis{' '}
              {Number(newBill.reminder_offset_days) === 0 ? 'Hari H' : `H-${newBill.reminder_offset_days}`})
            </label>

            <div className="flex gap-2">
              <button type="submit" className="px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold">
                Simpan Jadwal Tagihan
              </button>
              <button type="button" onClick={() => setShowBillForm(false)} className="px-4 py-2 rounded-lg border text-xs">
                Batal
              </button>
            </div>
          </form>
        )}

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                <th className="p-4">Nomor</th>
                <th className="p-4">Pelanggan</th>
                <th className="p-4">Tagihan &amp; Produk</th>
                <th className="p-4 text-right">Nominal</th>
                <th className="p-4">Jatuh Tempo &amp; Tenggang Email</th>
                <th className="p-4">Status</th>
                <th className="p-4 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {bills.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-xs text-slate-500">
                    Belum ada tagihan. Klik Tambah Jadwal Tagihan untuk membuat jadwal pengingat pertama.
                  </td>
                </tr>
              ) : (
                bills.map((b) => (
                  <tr key={b.billing_id}>
                    <td className="p-4 font-mono text-xs">{b.billing_id}</td>
                    <td className="p-4 text-xs">
                      <div className="font-semibold">{b.nama_pelanggan}</div>
                      <div className="text-slate-500">{b.email}</div>
                    </td>
                    <td className="p-4 text-xs">
                      <div className="font-medium">{b.nama_tagihan}</div>
                      {b.product_name && (
                        <div className="text-[11px] text-blue-700 dark:text-blue-400 mt-0.5">
                          Perpanjang: {b.product_name}
                        </div>
                      )}
                    </td>
                    <td className="p-4 text-right font-semibold tabular-nums text-xs">
                      {formatRupiah(b.jumlah_tagihan)}
                    </td>
                    <td className="p-4 text-xs">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <input
                          type="date"
                          value={b.tanggal_jatuh_tempo}
                          onChange={async (e) => {
                            await apiRequest('/api/admin/billing', {
                              method: 'POST',
                              body: JSON.stringify({ ...b, tanggal_jatuh_tempo: e.target.value }),
                            });
                            invalidateAdminCache('/api/admin/billing');
                            showToast('Tanggal jatuh tempo diperbarui.', 'success');
                            void loadData(true);
                          }}
                          className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-transparent text-xs"
                        />
                        <input
                          type="time"
                          value={b.waktu_jatuh_tempo || '08:00'}
                          onChange={async (e) => {
                            await apiRequest('/api/admin/billing', {
                              method: 'POST',
                              body: JSON.stringify({ ...b, waktu_jatuh_tempo: e.target.value || '08:00' }),
                            });
                            invalidateAdminCache('/api/admin/billing');
                            showToast('Waktu jatuh tempo WIB diperbarui.', 'success');
                            void loadData(true);
                          }}
                          className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-transparent text-xs"
                        />
                        <label className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                          <span>H-</span>
                          <input
                            key={`${b.billing_id}-${b.reminder_offset_days ?? 7}`}
                            type="number"
                            min={0}
                            max={365}
                            defaultValue={b.reminder_offset_days ?? 7}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.currentTarget.blur();
                              }
                            }}
                            onBlur={async (e) => {
                              const prevDays = b.reminder_offset_days ?? 7;
                              const days = Math.max(0, Math.min(365, Math.round(Number(e.target.value) || 0)));
                              if (days === prevDays) return;
                              await apiRequest('/api/admin/billing', {
                                method: 'POST',
                                body: JSON.stringify({ ...b, reminder_offset_days: days, use_custom_schedule: true }),
                              });
                              invalidateAdminCache('/api/admin/billing');
                              showToast(`Tenggang waktu email diubah ke H-${days}.`, 'success');
                              void loadData(true);
                            }}
                            className="w-12 px-1.5 py-1 rounded border border-slate-200 dark:border-slate-700 bg-transparent text-xs tabular-nums"
                          />
                        </label>
                      </div>
                    </td>
                    <td className="p-4 text-xs">
                      <select
                        value={b.status_tagihan}
                        onChange={async (e) => {
                          await apiRequest('/api/admin/billing', {
                            method: 'POST',
                            body: JSON.stringify({ ...b, status_tagihan: e.target.value }),
                          });
                          invalidateAdminCache('/api/admin/billing');
                          invalidateAdminCache('/api/admin/stats');
                          void loadData(true);
                        }}
                        className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold"
                      >
                        <option value="DRAFT">DRAFT</option>
                        <option value="BELUM DIBAYAR">BELUM DIBAYAR</option>
                        <option value="MENUNGGU PEMBAYARAN">MENUNGGU PEMBAYARAN</option>
                        <option value="LUNAS">LUNAS</option>
                        <option value="TERLAMBAT">TERLAMBAT</option>
                        <option value="DIBATALKAN">DIBATALKAN</option>
                      </select>
                    </td>
                    <td className="p-4 text-right whitespace-nowrap space-x-1.5">
                      <button
                        onClick={async () => {
                          await apiRequest(`/api/admin/billing/${b.billing_id}/remind`, { method: 'POST' });
                          invalidateAdminCache('/api/admin/billing');
                          invalidateAdminCache('/api/admin/email-logs');
                          showToast(`Pengingat email dikirim ke ${b.email}.`, 'success');
                          void loadData(true);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-700 text-white text-xs font-semibold"
                      >
                        <Send className="w-3 h-3" />
                        Kirim Pengingat
                      </button>
                      <button
                        type="button"
                        title="Hapus tagihan"
                        onClick={async () => {
                          const ok = await confirmAction({
                            title: 'Hapus Data Tagihan?',
                            message: `Tagihan "${b.billing_id}" (${b.nama_tagihan}) beserta jadwal pengingatnya akan dihapus permanen.`,
                            danger: true,
                            confirmLabel: 'Hapus',
                          });
                          if (!ok) return;
                          try {
                            await apiRequest(`/api/admin/billing/${encodeURIComponent(b.billing_id)}`, {
                              method: 'DELETE',
                            });
                            invalidateAdminCache('/api/admin/billing');
                            invalidateAdminCache('/api/admin/stats');
                            showToast(`Tagihan ${b.billing_id} dihapus.`, 'success');
                            void loadData(true);
                          } catch (err) {
                            showToast(err instanceof Error ? err.message : 'Gagal menghapus tagihan', 'error');
                          }
                        }}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 align-middle"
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

  if (tab === 'billing-schedule' && emailConfig) {
    const formatOffsetLabel = (offset: number) =>
      offset === 0 ? 'Hari H' : offset < 0 ? `H${offset}` : `H+${offset}`;

    const addCustomRule = () => {
      const label = formatOffsetLabel(customOffset);
      const nextRule: BillingScheduleRule = {
        id: `rule-${Date.now().toString(36)}`,
        label,
        offsetDays: customOffset,
        hour: customHour,
        minute: customMinute,
        active: true,
      };
      const updated: EmailConfigPayload = {
        ...emailConfig,
        billingScheduleRules: [...emailConfig.billingScheduleRules, nextRule].sort(
          (a, b) => a.offsetDays - b.offsetDays
        ),
      };
      saveEmailConfigNow(updated);
    };

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white font-display">
              Pengaturan Email Jatuh Tempo (H- & H+)
            </h2>
              <p className="text-xs text-slate-500">
              Atur kapan pengingat otomatis dikirim oleh Google Apps Script (WIB otomatis).
            </p>
          </div>
          <div className="flex gap-2">
            <button
              onClick={async () => {
                const res = await apiRequest<{
                  checkedBills: number;
                  sentCount: number;
                  overdueMarked: number;
                }>('/api/admin/billing/run-scheduler', {
                  method: 'POST',
                  body: JSON.stringify({ ignoreTimeWindow: true }),
                });
                showToast(
                  `Scheduler selesai: ${res.checkedBills} tagihan diperiksa, ${res.sentCount} email dipicu, ${res.overdueMarked} ditandai terlambat.`,
                  'success'
                );
                invalidateAdminCache('/api/admin/billing');
                invalidateAdminCache('/api/admin/email-logs');
                invalidateAdminCache('/api/admin/stats');
                void loadData(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-700 text-white text-xs font-semibold"
            >
              <Play className="w-3.5 h-3.5" />
              Jalankan Pemeriksaan Jatuh Tempo Sekarang
            </button>
          </div>
        </div>

        {/* Global Auto Email Toggle */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
          <label className="flex items-center gap-3 text-sm font-semibold">
            <input
              type="checkbox"
              checked={emailConfig.autoEmailEnabled}
              onChange={(e) => saveEmailConfigNow({ ...emailConfig, autoEmailEnabled: e.target.checked })}
              className="w-4 h-4 accent-blue-700"
            />
            Aktifkan Email Pengingat Jatuh Tempo Otomatis
          </label>
        </div>

        {/* Rules Table */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                <th className="p-4">Jadwal</th>
                <th className="p-4">Offset Hari</th>
                <th className="p-4">Jam Kirim</th>
                <th className="p-4">Menit</th>
                <th className="p-4">Status</th>
                <th className="p-4 text-right">Hapus</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {emailConfig.billingScheduleRules.map((rule, idx) => (
                <tr key={rule.id}>
                  <td className="p-4 font-bold text-slate-900 dark:text-white">{rule.label}</td>
                  <td className="p-4 text-xs tabular-nums">
                    {rule.offsetDays === 0
                      ? 'Hari Jatuh Tempo'
                      : rule.offsetDays < 0
                      ? `${Math.abs(rule.offsetDays)} hari sebelum`
                      : `${rule.offsetDays} hari sesudah`}
                  </td>
                  <td className="p-4">
                    <input
                      type="number"
                      min={0}
                      max={23}
                      value={rule.hour}
                      onChange={(e) => {
                        const copy = [...emailConfig.billingScheduleRules];
                        copy[idx] = { ...rule, hour: Number(e.target.value) };
                        saveEmailConfigNow({ ...emailConfig, billingScheduleRules: copy });
                      }}
                      className="w-16 px-2 py-1 text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 tabular-nums"
                    />
                  </td>
                  <td className="p-4">
                    <input
                      type="number"
                      min={0}
                      max={59}
                      value={rule.minute}
                      onChange={(e) => {
                        const copy = [...emailConfig.billingScheduleRules];
                        copy[idx] = { ...rule, minute: Number(e.target.value) };
                        saveEmailConfigNow({ ...emailConfig, billingScheduleRules: copy });
                      }}
                      className="w-16 px-2 py-1 text-xs rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 tabular-nums"
                    />
                  </td>
                  <td className="p-4">
                    <button
                      onClick={() => {
                        const copy = [...emailConfig.billingScheduleRules];
                        copy[idx] = { ...rule, active: !rule.active };
                        saveEmailConfigNow({ ...emailConfig, billingScheduleRules: copy });
                      }}
                      className={`px-3 py-1 rounded-lg text-xs font-semibold ${
                        rule.active
                          ? 'bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-400'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                      }`}
                    >
                      {rule.active ? 'Aktif' : 'Nonaktif'}
                    </button>
                  </td>
                  <td className="p-4 text-right">
                    <button
                      type="button"
                      title="Hapus jadwal"
                      onClick={async () => {
                        const ok = await confirmAction({
                          title: 'Hapus Jadwal Jatuh Tempo?',
                          message: `Aturan pengingat "${rule.label}" akan dihapus dari jadwal otomatis.`,
                          danger: true,
                          confirmLabel: 'Hapus',
                        });
                        if (!ok) return;
                        const filtered = emailConfig.billingScheduleRules.filter((r) => r.id !== rule.id);
                        await saveEmailConfigNow({ ...emailConfig, billingScheduleRules: filtered });
                      }}
                      className="p-1.5 text-slate-400 hover:text-rose-600"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Add Custom Day Rule */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-wrap items-end gap-4">
          <div>
            <label className="block text-xs text-slate-500 mb-1">Offset Hari (- untuk H-, + untuk H+)</label>
            <input
              type="number"
              value={customOffset}
              onChange={(e) => setCustomOffset(Number(e.target.value))}
              className="w-36 px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-500 mb-1">Jam Kirim (0-23)</label>
            <input
              type="number"
              min={0}
              max={23}
              value={customHour}
              onChange={(e) => setCustomHour(Number(e.target.value))}
              className="w-28 px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-500 mb-1">Menit (0-59)</label>
            <input
              type="number"
              min={0}
              max={59}
              value={customMinute}
              onChange={(e) => setCustomMinute(Number(e.target.value))}
              className="w-28 px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <button
            onClick={addCustomRule}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 text-white text-xs font-semibold"
          >
            <Plus className="w-3.5 h-3.5" />
            Tambah Jadwal Kustom
          </button>
        </div>
      </div>
    );
  }

  if (tab === 'email-logs') {
    const exportEmailLogsExcel = async () => {
      await downloadExcelWorkbook({
        fileName: `riwayat-email-jalenku-${getWibFileDate()}.xlsx`,
        sheets: [
          {
            sheetName: 'Riwayat Email',
            title: 'JALENKU INDONESIA — RIWAYAT PENGIRIMAN EMAIL GAS',
            subtitle: `Diekspor pada ${getWibStampLabel()} · Total Catatan: ${emailLogs.length}`,
            columns: [
              { header: 'ID Email', key: 'id', width: 18 },
              { header: 'Waktu Kirim', key: 'waktu', width: 22 },
              { header: 'Penerima', key: 'penerima', width: 28 },
              { header: 'Tipe Penerima', key: 'tipePenerima', width: 16, align: 'center' },
              { header: 'Jenis Email', key: 'jenis', width: 22 },
              { header: 'Subjek', key: 'subjek', width: 38 },
              { header: 'Status', key: 'status', width: 16, align: 'center' },
            ],
            rows: emailLogs.map((l) => ({
              id: l.email_id,
              waktu: formatDateId(l.sent_at),
              penerima: l.recipient,
              tipePenerima: l.recipient_type,
              jenis: l.email_type,
              subjek: l.subject,
              status: l.status,
            })),
          },
        ],
      });
      showToast('File Excel Riwayat Email (.xlsx) berhasil diunduh.', 'success');
    };

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-bold text-slate-900 dark:text-white font-display">
            Riwayat & Antrean Email GAS
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            {emailLogs.length > 0 && (
              <button
                type="button"
                onClick={async () => {
                  const ok = await confirmAction({
                    title: 'Bersihkan Semua Riwayat Email?',
                    message: `Seluruh ${emailLogs.length} catatan riwayat pengiriman email akan dihapus permanen dari Google Sheets.`,
                    danger: true,
                    confirmLabel: 'Hapus Semua',
                  });
                  if (!ok) return;
                  try {
                    await apiRequest('/api/admin/email-logs', { method: 'DELETE' });
                    invalidateAdminCache('/api/admin/email-logs');
                    invalidateAdminCache('/api/admin/stats');
                    showToast('Seluruh riwayat email dibersihkan.', 'success');
                    void loadData(true);
                  } catch (err) {
                    showToast(err instanceof Error ? err.message : 'Gagal membersihkan riwayat email', 'error');
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-rose-200 dark:border-rose-900/60 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 text-xs font-semibold"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Hapus Semua
              </button>
            )}
            <button
              type="button"
              onClick={() => void exportEmailLogsExcel()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-sm"
            >
              <Download className="w-4 h-4" />
              Unduh Excel (.xlsx)
            </button>
            <button
              onClick={() => void loadData(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh
            </button>
          </div>
        </div>

        {emailDiagnostics && (!emailDiagnostics.gasConfigured || emailDiagnostics.isPlaceholderAdminEmail || !emailDiagnostics.autoEmailEnabled) && (
          <div className="rounded-xl border border-amber-200 dark:border-amber-800/60 bg-amber-50/90 dark:bg-amber-950/30 p-4 text-xs text-amber-900 dark:text-amber-200 space-y-1">
            {!emailDiagnostics.gasConfigured && (
              <div>
                <strong>GAS Web App belum aktif di server:</strong> Simpan ulang <em>URL Web App GAS</em> dan <em>Shared Secret</em> di menu Integrasi Google, Midtrans &amp; GAS agar pengiriman email langsung berjalan.
              </div>
            )}
            {emailDiagnostics.isPlaceholderAdminEmail && (
              <div>
                <strong>Email Admin masih placeholder ({emailDiagnostics.resolvedAdminEmail || 'kosong'}):</strong> Ubah <em>Email Admin Penerima Notifikasi</em> ke Gmail aktif Anda agar notifikasi Admin tidak nyasar.
              </div>
            )}
            {!emailDiagnostics.autoEmailEnabled && (
              <div>
                <strong>Pengiriman Email Otomatis sedang nonaktif</strong> di Pengaturan Email.
              </div>
            )}
          </div>
        )}

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                <th className="p-4">Waktu</th>
                <th className="p-4">Penerima</th>
                <th className="p-4">Jenis</th>
                <th className="p-4">Subjek</th>
                <th className="p-4">Status &amp; Keterangan</th>
                <th className="p-4 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {emailLogs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-xs text-slate-500">
                    Belum ada log email tercatat.
                  </td>
                </tr>
              ) : (
                emailLogs.map((l) => (
                  <tr key={l.email_id}>
                    <td className="p-4 text-xs text-slate-500 whitespace-nowrap">{formatDateId(l.sent_at)}</td>
                    <td className="p-4 text-xs">
                      <div className="font-semibold">{l.recipient}</div>
                      <div className="text-slate-500">{l.recipient_type}</div>
                    </td>
                    <td className="p-4 font-mono text-xs">{l.email_type}</td>
                    <td className="p-4 text-xs">{l.subject}</td>
                    <td className="p-4 text-xs">
                      <span
                        className={`inline-block font-semibold px-2 py-0.5 rounded ${
                          l.status === 'SENT'
                            ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                            : l.status === 'FAILED'
                              ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
                              : 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300'
                        }`}
                      >
                        {l.status}
                      </span>
                      {l.error_message && (
                        <div className="mt-1 text-[11px] text-rose-600 dark:text-rose-400 max-w-xs break-words">
                          {l.error_message}
                        </div>
                      )}
                    </td>
                    <td className="p-4 text-right">
                      <button
                        type="button"
                        title="Hapus riwayat email"
                        onClick={async () => {
                          const ok = await confirmAction({
                            title: 'Hapus Riwayat Email?',
                            message: `Catatan email ke "${l.recipient}" (${l.email_type}) akan dihapus.`,
                            danger: true,
                            confirmLabel: 'Hapus',
                          });
                          if (!ok) return;
                          try {
                            await apiRequest(`/api/admin/email-logs/${encodeURIComponent(l.email_id)}`, {
                              method: 'DELETE',
                            });
                            invalidateAdminCache('/api/admin/email-logs');
                            invalidateAdminCache('/api/admin/stats');
                            showToast('Riwayat email dihapus.', 'success');
                            void loadData(true);
                          } catch (err) {
                            showToast(err instanceof Error ? err.message : 'Gagal menghapus riwayat email', 'error');
                          }
                        }}
                        className="p-1.5 text-slate-400 hover:text-rose-600"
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

        {emailQueue.length > 0 && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold">Antrean Email ({emailQueue.length})</h3>
              {emailQueue.some((q) => q.status === 'QUEUED' || q.status === 'RETRY') && (
                <button
                  type="button"
                  disabled={processingQueue}
                  onClick={async () => {
                    setProcessingQueue(true);
                    try {
                      const res = await apiRequest<{
                        ok: boolean;
                        totalPending: number;
                        sentCount: number;
                        failedCount: number;
                        error?: string;
                      }>('/api/admin/email-queue/process', { method: 'POST' });
                      invalidateAdminCache('/api/admin/email-logs');
                      showToast(
                        res.totalPending === 0
                          ? 'Tidak ada email tertunda di antrean.'
                          : res.sentCount > 0 && res.failedCount === 0
                            ? `${res.sentCount} email antrean berhasil dikirim.`
                            : `Terkirim ${res.sentCount}/${res.totalPending}. ${res.error || ''}`,
                        res.failedCount === 0 ? 'success' : 'error'
                      );
                      void loadData(true);
                    } catch (err) {
                      showToast(err instanceof Error ? err.message : 'Gagal memproses antrean email', 'error');
                    } finally {
                      setProcessingQueue(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold disabled:opacity-60"
                >
                  <Send className="w-3.5 h-3.5" />
                  {processingQueue ? 'Mengirim Antrean...' : 'Kirim Semua Antrean'}
                </button>
              )}
            </div>
            <div className="space-y-2">
              {emailQueue.slice(0, 10).map((q) => (
                <div key={q.queue_id} className="flex items-center justify-between gap-2 text-xs p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60">
                  <div>
                    <span className="font-semibold">{q.recipient}</span> · {q.email_type} · Status: {q.status} (Percobaan {q.attempt_count})
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      onClick={async () => {
                        const res = await apiRequest<{ ok: boolean; error?: string }>(
                          `/api/admin/email-queue/${q.queue_id}/retry`,
                          { method: 'POST' }
                        );
                        invalidateAdminCache('/api/admin/email-logs');
                        showToast(res.ok ? 'Email berhasil dikirim ulang!' : res.error || 'Gagal', res.ok ? 'success' : 'error');
                        void loadData(true);
                      }}
                      className="px-3 py-1 rounded bg-blue-700 text-white font-semibold"
                    >
                      Kirim Ulang
                    </button>
                    <button
                      type="button"
                      title="Hapus antrean email"
                      onClick={async () => {
                        const ok = await confirmAction({
                          title: 'Hapus Antrean Email?',
                          message: `Antrean email untuk "${q.recipient}" (${q.email_type}) akan dihapus.`,
                          danger: true,
                          confirmLabel: 'Hapus',
                        });
                        if (!ok) return;
                        try {
                          await apiRequest(`/api/admin/email-queue/${encodeURIComponent(q.queue_id)}`, {
                            method: 'DELETE',
                          });
                          invalidateAdminCache('/api/admin/email-logs');
                          showToast('Antrean email dihapus.', 'success');
                          void loadData(true);
                        } catch (err) {
                          showToast(err instanceof Error ? err.message : 'Gagal menghapus antrean email', 'error');
                        }
                      }}
                      className="p-1.5 text-slate-400 hover:text-rose-600"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  // tab === 'email-settings'
  if (!emailConfig) return null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white font-display">Pengaturan Email &amp; Template GAS</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            URL Web App GAS &amp; Shared Secret diatur langsung pada menu Integrasi Google, Midtrans &amp; GAS tanpa perlu Env Vercel.
          </p>
        </div>
        {onOpenGasScripts && (
          <button
            type="button"
            onClick={onOpenGasScripts}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 dark:bg-blue-700 hover:bg-slate-800 dark:hover:bg-blue-800 text-white text-xs font-semibold"
          >
            <Code2 className="w-3.5 h-3.5" />
            Lihat Kode GAS (6 File)
          </button>
        )}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          saveEmailConfigNow(emailConfig);
        }}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium mb-1">Email Admin Penerima Notifikasi</label>
            <input
              type="email"
              value={emailConfig.adminEmail}
              onChange={(e) => setEmailConfig({ ...emailConfig, adminEmail: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            {(!emailConfig.adminEmail || emailConfig.adminEmail.trim().toLowerCase() === 'admin@jalenku.id') && (
              <p className="mt-1 text-[11px] text-amber-600 dark:text-amber-400">
                Masih memakai placeholder <span className="font-mono">admin@jalenku.id</span>. Ganti ke alamat Gmail Anda agar notifikasi Admin masuk ke email Anda.
              </p>
            )}
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Nama Pengirim</label>
            <input
              type="text"
              value={emailConfig.senderName}
              onChange={(e) => setEmailConfig({ ...emailConfig, senderName: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Alamat Balasan (Reply-To)</label>
            <input
              type="email"
              value={emailConfig.replyToEmail}
              onChange={(e) => setEmailConfig({ ...emailConfig, replyToEmail: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Warna Utama Template Email</label>
            <input
              type="text"
              value={emailConfig.primaryColor}
              onChange={(e) => setEmailConfig({ ...emailConfig, primaryColor: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium mb-1">URL Logo Email</label>
            <input
              type="text"
              value={emailConfig.emailLogoUrl || ''}
              onChange={(e) => setEmailConfig({ ...emailConfig, emailLogoUrl: e.target.value })}
              placeholder="/assets/aistudio/Jalenku_Chat_Bubble_Logo_fa183cd9.png"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
            />
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              Logo otomatis diunggah ke folder publik Google Drive (Email Assets) agar tampil langsung di bagian atas pesan email tanpa menjadi file lampiran.
            </p>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Footer Email</label>
            <input
              type="text"
              value={emailConfig.footerText}
              onChange={(e) => setEmailConfig({ ...emailConfig, footerText: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="px-3 py-2 text-[11px] font-semibold text-slate-500 bg-slate-50 dark:bg-slate-800/60">
            Pratinjau Header Email Otomatis
          </div>
          <div
            style={{ backgroundColor: emailConfig.primaryColor || '#033EDD' }}
            className="py-7 px-6 text-center text-white"
          >
            <div className="inline-flex items-center justify-center bg-[#033EDD] p-1.5 rounded-[14px] border border-white/15 shadow-md">
              <img
                src={resolveDisplayImageUrl(
                  emailConfig.emailLogoUrl || '/assets/aistudio/Jalenku_Chat_Bubble_Logo_fa183cd9.png',
                  's256'
                )}
                alt="JALENKU INDONESIA"
                referrerPolicy="no-referrer"
                className="w-16 h-16 object-contain rounded-[10px]"
              />
            </div>
            <div className="text-[17px] font-extrabold tracking-wider mt-3.5">JALENKU INDONESIA</div>
            <div className="text-xs text-blue-100 mt-1">Pusat Produk Digital Terpercaya</div>
          </div>
        </div>

        <div className="flex flex-wrap gap-6 pt-2">
          <label className="flex items-center gap-2 text-xs font-semibold">
            <input
              type="checkbox"
              checked={emailConfig.customerEmailEnabled}
              onChange={(e) => setEmailConfig({ ...emailConfig, customerEmailEnabled: e.target.checked })}
            />
            Aktifkan Email Pelanggan
          </label>
          <label className="flex items-center gap-2 text-xs font-semibold">
            <input
              type="checkbox"
              checked={emailConfig.adminEmailEnabled}
              onChange={(e) => setEmailConfig({ ...emailConfig, adminEmailEnabled: e.target.checked })}
            />
            Aktifkan Email Admin
          </label>
        </div>

        <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
          <h3 className="text-sm font-bold">Editor Template Kustom (Opsional)</h3>
          <select
            value={selectedTplKey}
            onChange={(e) => setSelectedTplKey(e.target.value)}
            className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
          >
            <option value="WELCOME">Selamat Datang</option>
            <option value="ORDER_CREATED">Konfirmasi Pesanan</option>
            <option value="PAYMENT_SUCCESS">Pembayaran Berhasil</option>
            <option value="ORDER_COMPLETED">Pesanan Selesai</option>
            <option value="BILLING_NEW">Tagihan Baru</option>
            <option value="BILLING_REMINDER">Pengingat Jatuh Tempo</option>
            <option value="BILLING_OVERDUE">Pemberitahuan Keterlambatan</option>
            <option value="BILLING_PAID">Konfirmasi Tagihan Lunas</option>
          </select>
          <input
            type="text"
            placeholder="Subjek Kustom (kosongkan untuk default sistem)"
            value={tplSubject}
            onChange={(e) => {
              setTplSubject(e.target.value);
              setEmailConfig({
                ...emailConfig,
                customTemplates: {
                  ...emailConfig.customTemplates,
                  [selectedTplKey]: { subject: e.target.value, bodyHtml: tplBody },
                },
              });
            }}
            className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
          />
          <textarea
            rows={4}
            placeholder="HTML Body Kustom (variabel: {{nama}}, {{related_id}}). Kosongkan untuk template standar profesional."
            value={tplBody}
            onChange={(e) => {
              setTplBody(e.target.value);
              setEmailConfig({
                ...emailConfig,
                customTemplates: {
                  ...emailConfig.customTemplates,
                  [selectedTplKey]: { subject: tplSubject, bodyHtml: e.target.value },
                },
              });
            }}
            className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
          />
        </div>

        <button type="submit" className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-blue-700 text-white text-xs font-semibold">
          <Save className="w-4 h-4" />
          Simpan Pengaturan Email
        </button>
      </form>
    </div>
  );
}
