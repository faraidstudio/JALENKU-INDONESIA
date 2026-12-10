import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Copy,
  CreditCard,
  Download,
  FileText,
  Printer,
  ReceiptText,
  Share2,
  X,
} from 'lucide-react';
import { StoreLogo } from './StoreLogo';
import { formatDateId, formatRupiah } from '../services/api';
import {
  extractPaymentInstructionRows,
  formatPaymentMethodLabel,
  getUnifiedOrderStatusMeta,
  parseOrderNotes,
} from '../utils/orderStatus';
import { downloadReceiptJpg, shareReceipt, type ReceiptOrder } from '../utils/receiptGenerator';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';

interface OrderReceiptModalProps {
  order: ReceiptOrder | null;
  onClose: () => void;
  onPayNow?: (order: ReceiptOrder) => void;
}

function ReceiptSheetContent({
  order,
  isPrintView = false,
  onCopy,
  onPayNow,
}: {
  order: ReceiptOrder;
  isPrintView?: boolean;
  onCopy?: (val: string, label: string) => void;
  onPayNow?: (order: ReceiptOrder) => void;
}) {
  const { appConfig } = useAuth();
  const statusMeta = getUnifiedOrderStatusMeta(order);
  const methodLabel = formatPaymentMethodLabel(order.payment_method, order.payment_details);
  const paymentRows =
    statusMeta.status === 'MENUNGGU' ? extractPaymentInstructionRows(order) : [];
  const { adminNotes, customerNotes, deliveredNotes, cancellationNotes } = parseOrderNotes(order.catatan);

  return (
    <div
      className={
        isPrintView
          ? 'max-w-lg mx-auto bg-white text-slate-900 border border-slate-300 rounded-2xl overflow-hidden'
          : 'space-y-4'
      }
    >
      {/* Receipt Brand Header */}
      <div
        className={`rounded-xl bg-gradient-to-r from-[#033EDD] to-[#041954] text-white p-4 sm:p-5 flex items-center justify-between gap-3 ${
          isPrintView ? 'rounded-none' : ''
        }`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <StoreLogo src={appConfig?.logoUrl} alt="JALENKU INDONESIA" size="lg" />
          <div className="min-w-0">
            <div className="font-bold text-sm sm:text-base tracking-wide truncate font-display">
              {appConfig?.appName || 'JALENKU INDONESIA'}
            </div>
            <div className="text-[11px] text-blue-100 truncate">
              {appConfig?.tagline || 'Pusat Produk Digital Terpercaya'}
            </div>
          </div>
        </div>
        <div className="text-right shrink-0">
          <div className="text-[10px] font-extrabold uppercase tracking-wider text-orange-300">
            Struk Pembelian
          </div>
          <div className="font-mono text-xs font-bold mt-0.5">{order.order_id}</div>
        </div>
      </div>

      <div className={isPrintView ? 'p-5 space-y-4' : 'space-y-4'}>
        {/* Unified Status + Core Metadata */}
        <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#050C24]/70 border border-slate-200 dark:border-blue-900/50 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-200 dark:border-blue-900/50">
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold ${
                isPrintView
                  ? 'bg-slate-100 text-slate-900 border border-slate-300'
                  : statusMeta.badgeClass
              }`}
            >
              <span className={`w-2 h-2 rounded-full ${statusMeta.dotClass}`} />
              {statusMeta.label}
            </span>
            <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
              {statusMeta.sublabel}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <span className="text-slate-500 dark:text-slate-400 block">Tanggal Order</span>
              <span className="font-semibold text-[#041954] dark:text-white">
                {formatDateId(order.tanggal_order)}
              </span>
            </div>
            <div>
              <span className="text-slate-500 dark:text-slate-400 block">Metode Pembayaran</span>
              <span className="font-semibold text-[#041954] dark:text-white">{methodLabel}</span>
            </div>
            <div>
              <span className="text-slate-500 dark:text-slate-400 block">Pelanggan</span>
              <span className="font-semibold text-[#041954] dark:text-white break-words">
                {order.nama_pelanggan} ({order.email})
              </span>
            </div>
            {order.tanggal_selesai ? (
              <div>
                <span className="text-slate-500 dark:text-slate-400 block">Tanggal Selesai</span>
                <span className="font-semibold text-[#041954] dark:text-white">
                  {formatDateId(order.tanggal_selesai)}
                </span>
              </div>
            ) : order.tanggal_pembayaran ? (
              <div>
                <span className="text-slate-500 dark:text-slate-400 block">Tanggal Bayar</span>
                <span className="font-semibold text-[#041954] dark:text-white">
                  {formatDateId(order.tanggal_pembayaran)}
                </span>
              </div>
            ) : null}
          </div>
        </div>

        {/* Payment Method & Account Info for Pending / Waiting Orders */}
        {statusMeta.status === 'MENUNGGU' && order.payment_status === 'PENDING' && (
          <div className="p-4 rounded-xl bg-amber-50/90 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-bold text-amber-800 dark:text-amber-300">
                Rekening / Metode Pembayaran Dipilih
              </div>
              {!isPrintView && onPayNow && (
                <button
                  type="button"
                  onClick={() => onPayNow(order)}
                  className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-[#033EDD] hover:bg-[#022EA8] text-white text-[11px] font-semibold"
                >
                  <CreditCard className="w-3 h-3" />
                  Lanjutkan Bayar
                </button>
              )}
            </div>
            <div className="space-y-1.5 text-xs">
              {paymentRows.map((row) => (
                <div key={row.label} className="flex items-center justify-between gap-2">
                  <span className="text-amber-900/80 dark:text-amber-200/80">{row.label}</span>
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono font-bold text-[#041954] dark:text-white">
                      {row.value}
                    </span>
                    {!isPrintView && row.copyable && onCopy && (
                      <button
                        type="button"
                        onClick={() => onCopy(row.value, row.label)}
                        className="p-1 rounded hover:bg-amber-100 dark:hover:bg-amber-900/50 text-amber-800 dark:text-amber-300"
                        aria-label={`Salin ${row.label}`}
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
              {paymentRows.length <= 1 && (
                <p className="text-[11px] text-amber-800/90 dark:text-amber-200/80">
                  Klik tombol <strong>Lanjutkan Bayar</strong> di atas untuk membuka halaman pembayaran Midtrans Anda.
                </p>
              )}
            </div>
          </div>
        )}

        {/* Order Items */}
        {order.items.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-xs font-bold text-[#041954] dark:text-white">Deskripsi Item Pesanan</div>
            <div className="divide-y divide-slate-100 dark:divide-blue-900/40 border border-slate-200 dark:border-blue-900/50 rounded-xl px-4">
              {order.items.map((it) => (
                <div key={it.item_id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-800 dark:text-slate-100 break-words">
                      {it.nama_produk}
                      {it.variasi ? ` (${it.variasi})` : ''}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {it.jumlah}x @ {formatRupiah(it.harga)}
                    </div>
                  </div>
                  <span className="font-semibold tabular-nums shrink-0">{formatRupiah(it.subtotal)}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Customer Inputs / Notes */}
        {customerNotes.length > 0 && (
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#050C24]/70 border border-slate-200 dark:border-blue-900/40 text-xs text-slate-600 dark:text-slate-300 space-y-1">
            <div className="font-semibold text-slate-700 dark:text-slate-200">Data &amp; Catatan Pesanan Pembeli</div>
            <p className="break-words leading-relaxed">{customerNotes.join(' · ')}</p>
          </div>
        )}

        {/* Financial Breakdown */}
        <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#050C24]/70 border border-slate-200 dark:border-blue-900/50 space-y-1.5 text-xs">
          <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
            <span>Subtotal Produk</span>
            <span className="font-semibold tabular-nums">{formatRupiah(order.subtotal)}</span>
          </div>
          {(() => {
            const totalFee = Number(order.biaya_admin || 0);
            if (totalFee <= 0) return null;
            const gwFee = Number(order.payment_details?.gateway_fee || 0);
            const storeFee = Number(order.payment_details?.store_fee || 0);
            const formula = order.payment_details?.fee_formula;

            if (gwFee > 0 && storeFee > 0) {
              return (
                <>
                  <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
                    <span>Biaya Layanan Toko</span>
                    <span className="font-semibold tabular-nums">+{formatRupiah(storeFee)}</span>
                  </div>
                  <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
                    <span>Biaya Admin Midtrans{formula ? ` (${formula})` : ''}</span>
                    <span className="font-semibold tabular-nums">+{formatRupiah(gwFee)}</span>
                  </div>
                </>
              );
            }

            if (gwFee > 0 || formula) {
              return (
                <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
                  <span>Biaya Admin Midtrans{formula ? ` (${formula})` : ''}</span>
                  <span className="font-semibold tabular-nums">+{formatRupiah(totalFee)}</span>
                </div>
              );
            }

            return (
              <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
                <span>
                  Biaya Admin / Layanan
                  {Number(order.persen_biaya_admin || 0) > 0
                    ? ` (${order.persen_biaya_admin}%)`
                    : ''}
                </span>
                <span className="font-semibold tabular-nums">+{formatRupiah(totalFee)}</span>
              </div>
            );
          })()}
          {Number(order.diskon || 0) > 0 && (
            <div className="flex items-center justify-between text-emerald-700 dark:text-emerald-400">
              <span>Diskon Voucher &amp; Poin</span>
              <span className="font-semibold tabular-nums">
                -{formatRupiah(Number(order.diskon || 0))}
              </span>
            </div>
          )}
          <div className="pt-2 border-t border-dashed border-slate-300 dark:border-blue-900/60 flex items-center justify-between font-bold text-sm text-[#041954] dark:text-white">
            <span>Total Bayar</span>
            <span className="tabular-nums text-[#033EDD] dark:text-blue-400">
              {formatRupiah(order.total_bayar)}
            </span>
          </div>
        </div>

        {/* Digital Codes */}
        {order.digitalCodes.length > 0 && (
          <div className="p-4 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 space-y-2">
            <div className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
              Kode / Akses Produk Digital
            </div>
            {order.digitalCodes.map((code, idx) => (
              <div
                key={idx}
                className="flex items-center justify-between gap-2 font-mono text-xs bg-white dark:bg-[#050C24] border border-emerald-200/60 dark:border-emerald-900/50 px-3 py-2 rounded-lg"
              >
                <span className="break-all">{code}</span>
                {!isPrintView && onCopy && (
                  <button
                    type="button"
                    onClick={() => onCopy(code, 'Kode produk')}
                    className="p-1 text-slate-500 hover:text-[#033EDD] shrink-0"
                    aria-label="Salin kode"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Admin Notes (included in email AND receipt) */}
        {(adminNotes.length > 0 || (deliveredNotes.length > 0 && order.digitalCodes.length === 0)) && (
          <div className="p-4 rounded-xl bg-blue-50/80 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800/60 space-y-1.5">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#033EDD] dark:text-blue-300">
              <FileText className="w-3.5 h-3.5" />
              <span>Catatan Konfirmasi dari Admin</span>
            </div>
            {[...adminNotes, ...(order.digitalCodes.length === 0 ? deliveredNotes : [])].map((note, idx) => (
              <p key={idx} className="text-xs sm:text-sm text-[#041954] dark:text-slate-100 leading-relaxed break-words">
                {note}
              </p>
            ))}
          </div>
        )}

        {/* Cancellation / Refund Notes */}
        {cancellationNotes.length > 0 && (
          <div className="p-4 rounded-xl bg-rose-50/80 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 space-y-1">
            <div className="text-xs font-bold text-rose-700 dark:text-rose-300">Keterangan Pembatalan / Refund</div>
            {cancellationNotes.map((note, idx) => (
              <p key={idx} className="text-xs text-rose-900 dark:text-rose-200 leading-relaxed break-words">
                {note}
              </p>
            ))}
          </div>
        )}

        {isPrintView && (
          <div className="pt-3 border-t border-slate-200 text-center text-[11px] text-slate-500">
            Struk ini merupakan bukti transaksi resmi dari JALENKU INDONESIA.
          </div>
        )}
      </div>
    </div>
  );
}

export function OrderReceiptModal({ order, onClose, onPayNow }: OrderReceiptModalProps) {
  const { appConfig } = useAuth();
  const { showToast } = useToast();
  const [downloading, setDownloading] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [isPrinting, setIsPrinting] = useState(false);

  if (!order) return null;

  const receiptBranding = {
    logoUrl: appConfig?.logoUrl,
    storeName: appConfig?.appName || 'JALENKU INDONESIA',
    tagline: appConfig?.tagline || 'Pusat Produk Digital Terpercaya',
  };

  const handleCopy = (val: string, label: string) => {
    void navigator.clipboard.writeText(val);
    showToast(`${label} disalin ke clipboard.`, 'success');
  };

  const handleDownloadJpg = async () => {
    setDownloading(true);
    try {
      await downloadReceiptJpg(order, receiptBranding);
      showToast(`Struk ${order.order_id}.jpg berhasil diunduh.`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal mengunduh gambar struk', 'error');
    } finally {
      setDownloading(false);
    }
  };

  const handleShare = async () => {
    setSharing(true);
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
    } finally {
      setSharing(false);
    }
  };

  const handlePrint = () => {
    setIsPrinting(true);
    document.body.classList.add('jalenku-printing-receipt');

    const cleanup = () => {
      document.body.classList.remove('jalenku-printing-receipt');
      setIsPrinting(false);
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);

    setTimeout(() => {
      try {
        window.print();
      } finally {
        setTimeout(cleanup, 1200);
      }
    }, 80);
  };

  return (
    <>
      <div
        className="fixed inset-0 z-[105] bg-[#020B2B]/70 backdrop-blur-md flex items-center justify-center p-4"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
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
                  Struk &amp; Rincian Transaksi
                </div>
                <h3 className="font-bold text-sm sm:text-base text-[#041954] dark:text-white font-mono truncate">
                  {order.order_id}
                </h3>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup struk"
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-blue-950/60"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-5 sm:p-6 overflow-y-auto">
            <ReceiptSheetContent order={order} onCopy={handleCopy} onPayNow={onPayNow} />
          </div>

          <div className="px-5 sm:px-6 py-3.5 bg-slate-50/90 dark:bg-[#050C24]/70 border-t border-slate-100 dark:border-blue-900/50 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={downloading}
                onClick={() => void handleDownloadJpg()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#033EDD] hover:bg-[#022EA8] text-white text-xs font-semibold disabled:opacity-60"
              >
                <Download className="w-3.5 h-3.5" />
                {downloading ? 'Membuat JPG...' : 'Unduh JPG'}
              </button>
              <button
                type="button"
                disabled={sharing}
                onClick={() => void handleShare()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-blue-800 bg-white dark:bg-[#091536] text-xs font-semibold text-[#041954] dark:text-slate-200 hover:border-[#033EDD] disabled:opacity-60"
              >
                <Share2 className="w-3.5 h-3.5" />
                {sharing ? 'Menyiapkan...' : 'Bagikan'}
              </button>
              <button
                type="button"
                onClick={handlePrint}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-blue-800 bg-white dark:bg-[#091536] text-xs font-semibold text-[#041954] dark:text-slate-200 hover:border-[#033EDD]"
              >
                <Printer className="w-3.5 h-3.5" />
                Print
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-slate-200/80 dark:bg-blue-950 text-[#041954] dark:text-slate-200 text-xs font-semibold hover:bg-slate-300/80 dark:hover:bg-blue-900"
            >
              Tutup
            </button>
          </div>
        </div>
      </div>

      {isPrinting &&
        createPortal(
          <div id="jalenku-receipt-print-portal" className="hidden print:block p-6 bg-white">
            <ReceiptSheetContent order={order} isPrintView />
          </div>,
          document.body
        )}
    </>
  );
}
