import React, { useEffect, useState } from 'react';
import { CreditCard, CheckCircle2, X, ShieldCheck } from 'lucide-react';
import { apiRequest, formatRupiah } from '../services/api';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import type { MidtransChannelId } from '../types';
import { getMidtransChannelSpec } from '../utils/pricing';

declare global {
  interface Window {
    snap?: {
      pay: (
        token: string,
        callbacks?: {
          onSuccess?: (result: unknown) => void;
          onPending?: (result: unknown) => void;
          onError?: (result: unknown) => void;
          onClose?: () => void;
        }
      ) => void;
    };
  }
}

interface MidtransPayModalProps {
  open: boolean;
  orderId: string;
  snapToken: string;
  amount: number;
  midtransMode: 'midtrans' | 'sandbox_preview';
  lockedChannel?: MidtransChannelId;
  onClose: () => void;
  onPaid: () => void;
}

const SANDBOX_METHOD_OPTIONS = [
  { id: 'qris', label: 'QRIS', group: 'qris' as MidtransChannelId },
  { id: 'gopay', label: 'GoPay', group: 'ewallet' as MidtransChannelId },
  { id: 'bca_va', label: 'VA BCA', group: 'bank_transfer' as MidtransChannelId },
  { id: 'bni_va', label: 'VA BNI', group: 'bank_transfer' as MidtransChannelId },
  { id: 'bri_va', label: 'VA BRI', group: 'bank_transfer' as MidtransChannelId },
  { id: 'mandiri_bill', label: 'Mandiri Bill', group: 'bank_transfer' as MidtransChannelId },
  { id: 'cstore', label: 'Alfamart', group: 'cstore' as MidtransChannelId },
  { id: 'credit_card', label: 'Kartu Kredit/Debit', group: 'credit_card' as MidtransChannelId },
];

export function MidtransPayModal({
  open,
  orderId,
  snapToken,
  amount,
  midtransMode,
  lockedChannel,
  onClose,
  onPaid,
}: MidtransPayModalProps) {
  const { appConfig } = useAuth();
  const { showToast } = useToast();
  const [busy, setBusy] = useState(false);
  const [method, setMethod] = useState('qris');

  const visibleSandboxOptions = React.useMemo(() => {
    if (!lockedChannel) return SANDBOX_METHOD_OPTIONS;
    const filtered = SANDBOX_METHOD_OPTIONS.filter((opt) => opt.group === lockedChannel);
    return filtered.length > 0 ? filtered : SANDBOX_METHOD_OPTIONS;
  }, [lockedChannel]);

  useEffect(() => {
    if (!open || !lockedChannel) return;
    if (!visibleSandboxOptions.some((opt) => opt.id === method)) {
      setMethod(visibleSandboxOptions[0].id);
    }
  }, [open, lockedChannel, visibleSandboxOptions, method]);

  const persistSelectedMethod = React.useCallback(
    async (payload: Record<string, unknown>) => {
      if (!orderId) return;
      try {
        await apiRequest(`/api/customer/orders/${encodeURIComponent(orderId)}/payment-selection`, {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      } catch {
        // Non-blocking persistence attempt
      }
    },
    [orderId]
  );

  useEffect(() => {
    if (!open || midtransMode !== 'sandbox_preview' || !orderId) return;
    void persistSelectedMethod({ payment_type: method, isSandboxMode: true });
  }, [open, midtransMode, orderId, method, persistSelectedMethod]);

  useEffect(() => {
    if (!open || midtransMode !== 'midtrans' || !appConfig?.midtransClientKey) return;

    const scriptId = 'midtrans-snap-script';
    const expectedSrc = appConfig.midtransIsProduction
      ? 'https://app.midtrans.com/snap/snap.js'
      : 'https://app.sandbox.midtrans.com/snap/snap.js';
    const expectedKey = appConfig.midtransClientKey;

    const extractAndPersistSnapResult = async (rawResult: unknown) => {
      if (!rawResult || typeof rawResult !== 'object') return;
      const r = rawResult as Record<string, unknown>;
      await persistSelectedMethod({
        payment_type: r.payment_type,
        va_numbers: r.va_numbers,
        permata_va_number: r.permata_va_number,
        biller_code: r.biller_code,
        bill_key: r.bill_key,
        payment_code: r.payment_code,
        store: r.store,
        bank: r.bank,
        acquirer: r.acquirer,
        masked_card: r.masked_card,
        expiry_time: r.expiry_time,
        pdf_url: r.pdf_url,
        transaction_id: r.transaction_id,
      });
    };

    const triggerSnapPay = () => {
      window.snap?.pay(snapToken, {
        onSuccess: (result) => {
          void extractAndPersistSnapResult(result);
          showToast('Pembayaran dikirim, menunggu konfirmasi server Midtrans.', 'success');
          onPaid();
        },
        onPending: (result) => {
          void extractAndPersistSnapResult(result);
          showToast('Metode pembayaran tersimpan. Silakan selesaikan pembayaran Anda lewat Riwayat Pembelian.', 'info');
          onClose();
        },
        onError: () => {
          showToast('Pembayaran gagal atau dibatalkan.', 'error');
        },
        onClose: () => onClose(),
      });
    };

    const existingScript = document.getElementById(scriptId) as HTMLScriptElement | null;
    if (
      existingScript &&
      (existingScript.src !== expectedSrc || existingScript.getAttribute('data-client-key') !== expectedKey)
    ) {
      existingScript.remove();
      delete window.snap;
    }

    const activeScript = document.getElementById(scriptId) as HTMLScriptElement | null;
    if (!activeScript) {
      const script = document.createElement('script');
      script.id = scriptId;
      script.src = expectedSrc;
      script.setAttribute('data-client-key', expectedKey);
      script.onload = triggerSnapPay;
      document.body.appendChild(script);
    } else if (window.snap) {
      triggerSnapPay();
    }
  }, [open, midtransMode, snapToken, appConfig, onClose, onPaid, showToast, persistSelectedMethod]);

  useEffect(() => {
    if (!open || midtransMode === 'midtrans') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, midtransMode, busy, onClose]);

  if (!open || midtransMode === 'midtrans') return null;

  const handleSimulate = async (status: 'settlement' | 'pending' | 'expire') => {
    setBusy(true);
    try {
      const res = await apiRequest<{ ok: boolean; orderStatus: string; message: string }>(
        '/api/payments/simulate-sandbox',
        {
          method: 'POST',
          body: JSON.stringify({ orderId, status, paymentType: method }),
        }
      );
      showToast(res.message, res.orderStatus === 'BERHASIL' ? 'success' : 'info');
      onPaid();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Simulasi gagal', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#020B2B]/70 backdrop-blur-md flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="animate-modal-in bg-white dark:bg-[#091536] border border-slate-200/90 dark:border-blue-800/60 rounded-2xl max-w-md w-full shadow-2xl shadow-[#020B2B]/40 overflow-hidden"
      >
        <div className="h-1 w-full bg-gradient-to-r from-[#033EDD] via-[#38BDF8] to-[#F59E0B]" />
        <div className="p-6">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800/60 flex items-center justify-center text-[#033EDD] dark:text-blue-400 shrink-0">
                <CreditCard className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-1.5 text-[#033EDD] dark:text-blue-400 text-[11px] font-bold uppercase tracking-wider">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Midtrans Sandbox Preview
                </div>
                <h3 className="text-lg font-bold text-[#041954] dark:text-white font-display">
                  Selesaikan Pembayaran
                </h3>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-blue-950/60 transition-colors"
              aria-label="Tutup"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="mt-4 p-4 rounded-xl bg-slate-50 dark:bg-[#050C24]/80 border border-slate-200 dark:border-blue-900/60 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Nomor Order</div>
              <div className="font-mono text-xs font-semibold text-[#041954] dark:text-white mt-0.5 truncate">
                {orderId}
              </div>
            </div>
            <div className="text-right shrink-0">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Total Bayar</div>
              <div className="text-lg font-extrabold text-[#033EDD] dark:text-blue-400 tabular-nums">
                {formatRupiah(amount)}
              </div>
            </div>
          </div>

          <div className="mt-4">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
              {lockedChannel
                ? `Pilih Kanal ${getMidtransChannelSpec(lockedChannel).shortLabel} (Sesuai Biaya Admin Pesanan)`
                : 'Pilih Kanal Pembayaran (Otomatis Tersimpan di Riwayat)'}
            </label>
            <div className="grid grid-cols-2 gap-2">
              {visibleSandboxOptions.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setMethod(m.id)}
                  className={`px-3 py-2 rounded-xl border text-xs font-semibold text-left transition-colors ${
                    method === m.id
                      ? 'border-[#033EDD] bg-blue-50 dark:bg-blue-950/70 text-[#033EDD] dark:text-blue-300'
                      : 'border-slate-200 dark:border-blue-900/60 text-slate-700 dark:text-slate-300 hover:border-blue-400'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <p className="mt-4 text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
            Pilihan metode &amp; nomor rekening/VA langsung tersimpan ke menu Riwayat Pembelian sehingga tetap muncul meski aplikasi tertutup sebelum pembayaran selesai.
          </p>

          <div className="mt-5 space-y-2.5">
            <button
              type="button"
              disabled={busy}
              onClick={() => handleSimulate('settlement')}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-gradient-to-r from-[#033EDD] to-[#041954] hover:from-[#0334BE] hover:to-[#021244] text-white text-sm font-semibold shadow-md transition-all disabled:opacity-60"
            >
              <CheckCircle2 className="w-4 h-4" />
              {busy ? 'Memproses Webhook...' : 'Simulasikan Pembayaran Berhasil (Settlement)'}
            </button>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => handleSimulate('pending')}
                className="py-2 px-3 rounded-xl border border-slate-200 dark:border-blue-900/60 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-blue-950/50"
              >
                Simulasi Pending
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleSimulate('expire')}
                className="py-2 px-3 rounded-xl border border-rose-200 dark:border-rose-900/50 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30"
              >
                Simulasi Kedaluwarsa
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
