import React, { useCallback, useEffect, useState } from 'react';
import {
  BarChart,
  Bar,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import { Download, RefreshCw } from 'lucide-react';
import { apiRequest, formatRupiah } from '../../services/api';
import { fetchAdminCached } from '../../services/adminCache';
import { useToast } from '../../contexts/ToastContext';
import { downloadExcelWorkbook, getWibFileDate, getWibStampLabel } from '../../utils/excelExport';

interface AdminStatsResponse {
  kpis: {
    totalPendapatan: number;
    pendapatanHariIni: number;
    pendapatanBulanIni: number;
    totalTransaksi: number;
    transaksiBerhasil: number;
    transaksiPending: number;
    totalPelanggan: number;
    produkAktif: number;
    langgananAktif: number;
    langgananAkanBerakhir: number;
    tagihanBelumDibayar: number;
    tagihanTerlambat: number;
    totalTagihanLunas: number;
    emailTerkirim: number;
    emailGagal: number;
  };
  charts: {
    dailyRevenue: Array<{ date: string; revenue: number; orders: number }>;
    topProducts: Array<{ name: string; qty: number; revenue: number }>;
    topCategories: Array<{ name: string; qty: number; revenue: number }>;
    billingStats: Array<{ status: string; count: number }>;
    emailStats: Array<{ status: string; count: number }>;
  };
}

export function AdminOverviewSection({ mode }: { mode: 'overview' | 'reports' }) {
  const { showToast } = useToast();
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [data, setData] = useState<AdminStatsResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const loadStats = useCallback(
    async (force = false) => {
      const qs = new URLSearchParams();
      if (startDate) qs.set('startDate', startDate);
      if (endDate) qs.set('endDate', endDate);
      const url = `/api/admin/stats?${qs.toString()}`;
      let hydratedFromCache = false;

      try {
        await fetchAdminCached<AdminStatsResponse>(url, {
          force,
          onImmediate: (cached) => {
            hydratedFromCache = true;
            setData(cached);
            setLoading(false);
          },
          onFresh: (fresh) => {
            setData(fresh);
            setLoading(false);
          },
        });
        if (!hydratedFromCache) {
          setLoading(false);
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Gagal memuat statistik admin', 'error');
        setLoading(false);
      }
    },
    [startDate, endDate, showToast]
  );

  useEffect(() => {
    void loadStats();
  }, [loadStats]);

  const [exporting, setExporting] = useState(false);

  const exportExcel = async () => {
    if (!data || exporting) return;
    setExporting(true);
    try {
      const periodLabel =
        startDate || endDate
          ? `${startDate || 'Awal'} s/d ${endDate || 'Sekarang'}`
          : 'Semua Waktu';
      const subtitle = `Periode: ${periodLabel} · Dicetak: ${getWibStampLabel()}`;

      const kpiRows = [
        { metrik: 'Total Pendapatan', nilai: data.kpis.totalPendapatan },
        { metrik: 'Pendapatan Hari Ini', nilai: data.kpis.pendapatanHariIni },
        { metrik: 'Pendapatan Bulan Ini', nilai: data.kpis.pendapatanBulanIni },
        { metrik: 'Total Transaksi', nilai: data.kpis.totalTransaksi },
        { metrik: 'Transaksi Berhasil', nilai: data.kpis.transaksiBerhasil },
        { metrik: 'Transaksi Pending', nilai: data.kpis.transaksiPending },
        { metrik: 'Total Pelanggan', nilai: data.kpis.totalPelanggan },
        { metrik: 'Produk Aktif', nilai: data.kpis.produkAktif },
        { metrik: 'Langganan Aktif', nilai: data.kpis.langgananAktif },
        { metrik: 'Langganan Akan Berakhir', nilai: data.kpis.langgananAkanBerakhir },
        { metrik: 'Tagihan Belum Dibayar', nilai: data.kpis.tagihanBelumDibayar },
        { metrik: 'Tagihan Terlambat', nilai: data.kpis.tagihanTerlambat },
        { metrik: 'Total Tagihan Lunas', nilai: data.kpis.totalTagihanLunas },
        { metrik: 'Email Terkirim', nilai: data.kpis.emailTerkirim },
        { metrik: 'Email Gagal', nilai: data.kpis.emailGagal },
      ];

      const totalDailyRevenue = data.charts.dailyRevenue.reduce((s, r) => s + Number(r.revenue || 0), 0);
      const totalDailyOrders = data.charts.dailyRevenue.reduce((s, r) => s + Number(r.orders || 0), 0);
      const totalProdQty = data.charts.topProducts.reduce((s, r) => s + Number(r.qty || 0), 0);
      const totalProdRev = data.charts.topProducts.reduce((s, r) => s + Number(r.revenue || 0), 0);
      const totalCatQty = data.charts.topCategories.reduce((s, r) => s + Number(r.qty || 0), 0);
      const totalCatRev = data.charts.topCategories.reduce((s, r) => s + Number(r.revenue || 0), 0);

      await downloadExcelWorkbook({
        fileName: `laporan-jalenku-${getWibFileDate()}.xlsx`,
        sheets: [
          {
            sheetName: 'Ringkasan KPI',
            title: 'LAPORAN KINERJA TOKO — JALENKU INDONESIA',
            subtitle,
            columns: [
              { header: 'Indikator / Metrik Kinerja', key: 'metrik', width: 34, type: 'text' },
              { header: 'Nilai', key: 'nilai', width: 22, type: 'number', align: 'right' },
            ],
            rows: kpiRows,
            rowValueTypes: ['currency', 'currency', 'currency'],
          },
          {
            sheetName: 'Pendapatan Harian',
            title: 'REKAP PENDAPATAN & ORDER HARIAN — JALENKU INDONESIA',
            subtitle,
            columns: [
              { header: 'Tanggal', key: 'date', width: 18, type: 'text' },
              { header: 'Jumlah Order', key: 'orders', width: 18, type: 'number' },
              { header: 'Pendapatan (Rp)', key: 'revenue', width: 24, type: 'currency' },
            ],
            rows: data.charts.dailyRevenue,
            totalsRow:
              data.charts.dailyRevenue.length > 0
                ? { date: 'TOTAL', orders: totalDailyOrders, revenue: totalDailyRevenue }
                : undefined,
          },
          {
            sheetName: 'Produk Terlaris',
            title: 'LAPORAN PRODUK TERLARIS — JALENKU INDONESIA',
            subtitle,
            columns: [
              { header: 'Peringkat', key: 'no', width: 12, type: 'number', align: 'center' },
              { header: 'Nama Produk', key: 'name', width: 40, type: 'text' },
              { header: 'Jumlah Terjual', key: 'qty', width: 18, type: 'number' },
              { header: 'Total Pendapatan (Rp)', key: 'revenue', width: 24, type: 'currency' },
            ],
            rows: data.charts.topProducts.map((p, idx) => ({ no: idx + 1, ...p })),
            totalsRow:
              data.charts.topProducts.length > 0
                ? { no: '', name: 'TOTAL', qty: totalProdQty, revenue: totalProdRev }
                : undefined,
          },
          {
            sheetName: 'Kategori Terlaris',
            title: 'LAPORAN KATEGORI TERLARIS — JALENKU INDONESIA',
            subtitle,
            columns: [
              { header: 'Peringkat', key: 'no', width: 12, type: 'number', align: 'center' },
              { header: 'Nama Kategori', key: 'name', width: 32, type: 'text' },
              { header: 'Jumlah Terjual', key: 'qty', width: 18, type: 'number' },
              { header: 'Total Pendapatan (Rp)', key: 'revenue', width: 24, type: 'currency' },
            ],
            rows: data.charts.topCategories.map((c, idx) => ({ no: idx + 1, ...c })),
            totalsRow:
              data.charts.topCategories.length > 0
                ? { no: '', name: 'TOTAL', qty: totalCatQty, revenue: totalCatRev }
                : undefined,
          },
          {
            sheetName: 'Tagihan & Email',
            title: 'STATISTIK STATUS TAGIHAN & EMAIL — JALENKU INDONESIA',
            subtitle,
            columns: [
              { header: 'Jenis Statistik', key: 'group', width: 22, type: 'text' },
              { header: 'Status', key: 'status', width: 24, type: 'text' },
              { header: 'Jumlah', key: 'count', width: 16, type: 'number' },
            ],
            rows: [
              ...data.charts.billingStats.map((b) => ({ group: 'Tagihan', ...b })),
              ...data.charts.emailStats.map((e) => ({ group: 'Pengiriman Email', ...e })),
            ],
          },
        ],
      });
      showToast('Laporan Excel (.xlsx) berhasil diunduh.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal membuat file Excel', 'error');
    } finally {
      setExporting(false);
    }
  };

  if (loading || !data) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          {Array.from({ length: 10 }).map((_, i) => (
            <div key={i} className="h-24 rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  const kpiCards = [
    { label: 'Total Pendapatan', value: formatRupiah(data.kpis.totalPendapatan), accent: 'text-blue-700 dark:text-blue-400' },
    { label: 'Pendapatan Hari Ini', value: formatRupiah(data.kpis.pendapatanHariIni) },
    { label: 'Pendapatan Bulan Ini', value: formatRupiah(data.kpis.pendapatanBulanIni) },
    { label: 'Total Transaksi', value: String(data.kpis.totalTransaksi) },
    { label: 'Transaksi Berhasil', value: String(data.kpis.transaksiBerhasil), accent: 'text-emerald-700 dark:text-emerald-400' },
    { label: 'Transaksi Pending', value: String(data.kpis.transaksiPending), accent: 'text-amber-600 dark:text-amber-400' },
    { label: 'Total Pelanggan', value: String(data.kpis.totalPelanggan) },
    { label: 'Produk Aktif', value: String(data.kpis.produkAktif) },
    { label: 'Langganan Aktif', value: String(data.kpis.langgananAktif) },
    { label: 'Langganan Akan Berakhir', value: String(data.kpis.langgananAkanBerakhir), accent: 'text-amber-600' },
    { label: 'Tagihan Belum Dibayar', value: String(data.kpis.tagihanBelumDibayar) },
    { label: 'Tagihan Terlambat', value: String(data.kpis.tagihanTerlambat), accent: 'text-rose-600' },
    { label: 'Total Tagihan Lunas', value: String(data.kpis.totalTagihanLunas), accent: 'text-emerald-700 dark:text-emerald-400' },
    { label: 'Email Terkirim', value: String(data.kpis.emailTerkirim) },
    { label: 'Email Gagal', value: String(data.kpis.emailGagal), accent: 'text-rose-600' },
  ];

  return (
    <div className="space-y-6">
      {/* Filter & Export Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white font-display">
            {mode === 'reports' ? 'Laporan Keuangan & Operasional' : 'Ringkasan Eksekutif JALENKU'}
          </h2>
          <p className="text-xs text-slate-500">Data langsung dari Google Sheets & Midtrans webhook.</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
          />
          <span className="text-xs text-slate-400">s/d</span>
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
          />
          <button
            onClick={() => void loadStats(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Muat Ulang
          </button>
          <button
            onClick={() => void exportExcel()}
            disabled={exporting}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-60"
          >
            <Download className="w-3.5 h-3.5" />
            {exporting ? 'Menyiapkan...' : 'Unduh Excel (.xlsx)'}
          </button>
        </div>
      </div>

      {/* 15 KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {kpiCards.map((k) => (
          <div
            key={k.label}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4"
          >
            <div className="text-xs text-slate-500 dark:text-slate-400 truncate">{k.label}</div>
            <div className={`text-lg font-bold mt-1 tabular-nums ${k.accent || 'text-slate-900 dark:text-white'}`}>
              {k.value}
            </div>
          </div>
        ))}
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-4">Pendapatan & Jumlah Transaksi Harian</h3>
          <div className="h-64">
            {data.charts.dailyRevenue.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-500">
                Belum ada data transaksi pada rentang tanggal ini.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={data.charts.dailyRevenue}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Line type="monotone" dataKey="revenue" stroke="#1D4ED8" strokeWidth={2} name="Pendapatan (Rp)" />
                  <Line type="monotone" dataKey="orders" stroke="#0EA5E9" strokeWidth={2} name="Order" />
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-4">Produk Terlaris</h3>
          <div className="h-64">
            {data.charts.topProducts.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-500">
                Belum ada penjualan produk yang terverifikasi.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.charts.topProducts}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="revenue" fill="#1D4ED8" radius={[6, 6, 0, 0]} name="Pendapatan (Rp)" />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-4">Kategori Terlaris</h3>
          <div className="h-56">
            {data.charts.topCategories.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-slate-500">
                Belum ada data penjualan per kategori.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.charts.topCategories}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="qty" fill="#0EA5E9" radius={[6, 6, 0, 0]} name="Terjual" />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white mb-4">Statistik Tagihan & Pengiriman Email</h3>
          <div className="grid grid-cols-2 gap-4">
            <div className="h-52">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.charts.billingStats}>
                  <XAxis dataKey="status" tick={{ fontSize: 10 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
                  <Tooltip />
                  <Bar dataKey="count" fill="#2563EB" radius={[4, 4, 0, 0]} name="Tagihan" />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <div className="h-52">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.charts.emailStats}>
                  <XAxis dataKey="status" tick={{ fontSize: 10 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 10 }} />
                  <Tooltip />
                  <Bar dataKey="count" fill="#0284C7" radius={[4, 4, 0, 0]} name="Email" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
