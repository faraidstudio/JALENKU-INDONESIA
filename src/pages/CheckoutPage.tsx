import React, { useEffect, useMemo, useState } from 'react';
import {
  Tag,
  Award,
  ShieldCheck,
  ArrowRight,
  CheckCircle2,
  QrCode,
  Landmark,
  Wallet,
  Store,
  CreditCard,
} from 'lucide-react';
import { getUnitPrice, useCart } from '../contexts/CartContext';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { apiRequest, formatRupiah } from '../services/api';
import { MidtransPayModal } from '../components/MidtransPayModal';
import type { CategoryRecord, MidtransChannelId, OrderRecord, VoucherRecord } from '../types';
import { resolveCheckoutFormType } from '../utils/checkoutForm';
import {
  calculateAdminFee,
  calculateMidtransGatewayFee,
  formatAdminFeePercentLabel,
  MIDTRANS_PAYMENT_CHANNELS,
  normalizeAdminFeePercent,
  resolveMidtransChannelRates,
} from '../utils/pricing';

interface CheckoutPageProps {
  onComplete: () => void;
  onBrowseCatalog: () => void;
}

export function CheckoutPage({ onComplete, onBrowseCatalog }: CheckoutPageProps) {
  const { items, subtotal, clearCart } = useCart();
  const { user, appConfig, quickLogin, authBusy, refreshUser } = useAuth();
  const { showToast } = useToast();

  const [categories, setCategories] = useState<CategoryRecord[]>([]);
  const [gameUserId, setGameUserId] = useState('');
  const [gameServer, setGameServer] = useState('');
  const [phoneNumber, setPhoneNumber] = useState(user?.whatsapp || '');
  const [email, setEmail] = useState(user?.email || '');
  const [emailChoiceMode, setEmailChoiceMode] = useState<'EMAIL_AND_NOTES' | 'NOTES_ONLY'>('EMAIL_AND_NOTES');
  const [catatan, setCatatan] = useState('');
  const [voucherCode, setVoucherCode] = useState('');
  const [appliedVoucher, setAppliedVoucher] = useState<{ voucher: VoucherRecord; discount: number } | null>(null);
  const [usePoints, setUsePoints] = useState(false);
  const [paymentChannel, setPaymentChannel] = useState<MidtransChannelId>('qris');
  const [busy, setBusy] = useState(false);

  const [payModal, setPayModal] = useState<{
    open: boolean;
    orderId: string;
    snapToken: string;
    amount: number;
    mode: 'midtrans' | 'sandbox_preview';
    channel?: MidtransChannelId;
  }>({ open: false, orderId: '', snapToken: '', amount: 0, mode: 'sandbox_preview' });

  useEffect(() => {
    apiRequest<{ categories: CategoryRecord[] }>('/api/categories')
      .then((res) => setCategories(res.categories))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (user) {
      if (!email) setEmail(user.email);
      if (!phoneNumber && user.whatsapp) setPhoneNumber(user.whatsapp);
    }
  }, [user, email, phoneNumber]);

  const categoryMap = useMemo(() => new Map(categories.map((c) => [c.kategori_id, c])), [categories]);

  const activeFormTypes = useMemo(() => {
    const types = items.map((it) =>
      resolveCheckoutFormType(categoryMap.get(it.product.kategori_id) || { kategori_id: it.product.kategori_id })
    );
    return Array.from(new Set(types));
  }, [items, categoryMap]);

  const primaryCategoryName = useMemo(() => {
    if (items.length === 0) return '';
    const firstCat = categoryMap.get(items[0].product.kategori_id);
    return firstCat?.nama_kategori || '';
  }, [items, categoryMap]);

  const hasGameUserServer = activeFormTypes.includes('GAME_USER_SERVER');
  const hasPhoneNumber = activeFormTypes.includes('PHONE_NUMBER');
  const hasEmailChoice = activeFormTypes.includes('CHOICE_EMAIL_OR_NOTES');
  const hasStrictEmail = activeFormTypes.includes('EMAIL_AND_NOTES');
  const showEmailInput = hasStrictEmail || (hasEmailChoice && emailChoiceMode === 'EMAIL_AND_NOTES');

  const pointValue = appConfig?.pointValueRupiah || 100;
  const adminFeePercent = normalizeAdminFeePercent(appConfig?.adminFeePercent);
  const storeAdminFee = calculateAdminFee(subtotal, adminFeePercent);
  const maxPointsRupiah = Math.max(0, subtotal + storeAdminFee - (appliedVoucher?.discount || 0));
  const pointsUsable = user ? Math.min(user.total_poin, Math.floor(maxPointsRupiah / pointValue)) : 0;
  const pointsDiscount = usePoints ? pointsUsable * pointValue : 0;
  const totalDiscount = (appliedVoucher?.discount || 0) + pointsDiscount;
  const netBeforeGateway = Math.max(1000, subtotal + storeAdminFee - totalDiscount);
  const gatewayCalc = calculateMidtransGatewayFee(
    netBeforeGateway,
    paymentChannel,
    appConfig?.midtransFeeConfig
  );
  const gatewayFee = gatewayCalc.gatewayFee;
  const estimatedTotal = gatewayCalc.grossAmount;

  const handleValidateVoucher = async () => {
    if (!voucherCode.trim()) return;
    try {
      const res = await apiRequest<{ valid: boolean; voucher: VoucherRecord; discount: number }>(
        '/api/vouchers/validate',
        {
          method: 'POST',
          body: JSON.stringify({ code: voucherCode.trim(), subtotal }),
        }
      );
      setAppliedVoucher({ voucher: res.voucher, discount: res.discount });
      showToast(`Voucher ${res.voucher.kode_voucher} diterapkan (-${formatRupiah(res.discount)}).`, 'success');
    } catch (err) {
      setAppliedVoucher(null);
      showToast(err instanceof Error ? err.message : 'Voucher tidak valid', 'error');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      await quickLogin();
      return;
    }
    if (items.length === 0) return;

    setBusy(true);
    try {
      const res = await apiRequest<{
        order: OrderRecord;
        snapToken: string;
        midtransMode: 'midtrans' | 'sandbox_preview';
      }>('/api/orders/checkout', {
        method: 'POST',
        body: JSON.stringify({
          namaPelanggan: user.nama,
          email: showEmailInput ? email : user.email,
          phoneNumber: hasPhoneNumber ? phoneNumber : '',
          whatsapp: hasPhoneNumber ? phoneNumber : user.whatsapp,
          gameUserId: hasGameUserServer ? gameUserId : '',
          gameServer: hasGameUserServer ? gameServer : '',
          emailChoiceMode,
          catatan,
          voucherCode: appliedVoucher?.voucher.kode_voucher || '',
          pointsToUse: usePoints ? pointsUsable : 0,
          paymentChannel,
          items: items.map((it) => ({
            productId: it.product.product_id,
            variationId: it.variation?.id,
            quantity: it.quantity,
          })),
        }),
      });

      clearCart();
      setPayModal({
        open: true,
        orderId: res.order.order_id,
        snapToken: res.snapToken,
        amount: res.order.total_bayar,
        mode: res.midtransMode,
        channel: paymentChannel,
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal membuat pesanan', 'error');
    } finally {
      setBusy(false);
    }
  };

  if (items.length === 0 && !payModal.open) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-12 sm:py-16 text-center w-full min-w-0">
        <div className="bg-white dark:bg-[#091536] border border-slate-200 dark:border-blue-900/60 rounded-2xl p-8 sm:p-10">
          <h2 className="text-xl font-bold text-[#041954] dark:text-white font-display">Keranjang Checkout Kosong</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-2 mb-6">Pilih produk digital terlebih dahulu untuk melanjutkan checkout.</p>
          <button
            onClick={onBrowseCatalog}
            className="px-6 py-2.5 rounded-xl bg-gradient-to-r from-[#033EDD] to-[#041954] hover:from-[#0334BE] hover:to-[#021244] text-white text-sm font-semibold"
          >
            Lihat Katalog Produk
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full px-4 sm:px-6 lg:px-10 xl:px-14 py-8 sm:py-10 min-w-0">
      <div className="mb-6 sm:mb-8">
        <div className="text-[11px] font-bold uppercase tracking-wider text-[#033EDD] dark:text-blue-400">
          Pembayaran Aman Midtrans
        </div>
        <h1 className="text-2xl sm:text-3xl font-bold text-[#041954] dark:text-white font-display mt-1">
          Checkout Pesanan Digital
        </h1>
      </div>

      <form onSubmit={handleSubmit} className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
        {/* Left: Category-Specific Checkout Form */}
        <div className="lg:col-span-7 min-w-0 space-y-6">
          {!user ? (
            <div className="p-4 rounded-xl bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
              <p className="text-xs sm:text-sm text-blue-900 dark:text-blue-200">
                Silakan masuk dengan Google terlebih dahulu agar transaksi, kode digital, dan poin tersimpan di akun Anda.
              </p>
              <button
                type="button"
                onClick={() => void quickLogin()}
                disabled={authBusy}
                className="px-4 py-2 rounded-lg bg-[#033EDD] hover:bg-[#022EA8] text-white text-xs font-semibold shrink-0 self-start sm:self-auto whitespace-nowrap disabled:opacity-60"
              >
                {authBusy ? 'Menghubungkan...' : 'Masuk Google'}
              </button>
            </div>
          ) : (
            <div className="px-4 py-3 rounded-xl bg-white dark:bg-[#091536] border border-slate-200 dark:border-blue-900/60 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-slate-500 dark:text-slate-400 shrink-0">Akun Pembeli</span>
              <span className="font-semibold text-[#041954] dark:text-white break-all sm:break-normal sm:truncate max-w-full">
                {user.nama} ({user.email})
              </span>
            </div>
          )}

          <div className="bg-white dark:bg-[#091536] border border-slate-200 dark:border-blue-900/60 rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-[#041954] dark:text-white font-display">
                Data Pesanan {primaryCategoryName ? `· ${primaryCategoryName}` : ''}
              </h2>
            </div>

            {hasEmailChoice && !hasStrictEmail && (
              <div className="space-y-1.5">
                <span className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                  Pilih Metode Pengisian Data
                </span>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setEmailChoiceMode('EMAIL_AND_NOTES')}
                    className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                      emailChoiceMode === 'EMAIL_AND_NOTES'
                        ? 'bg-[#033EDD] text-white'
                        : 'bg-slate-100 dark:bg-[#050C24] text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-blue-950/60'
                    }`}
                  >
                    Email + Catatan Opsional
                  </button>
                  <button
                    type="button"
                    onClick={() => setEmailChoiceMode('NOTES_ONLY')}
                    className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                      emailChoiceMode === 'NOTES_ONLY'
                        ? 'bg-[#033EDD] text-white'
                        : 'bg-slate-100 dark:bg-[#050C24] text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-blue-950/60'
                    }`}
                  >
                    Cukup Catatan Saja
                  </button>
                </div>
              </div>
            )}

            {hasGameUserServer && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="min-w-0">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Nomor User ID
                  </label>
                  <input
                    type="text"
                    required
                    value={gameUserId}
                    onChange={(e) => setGameUserId(e.target.value)}
                    placeholder="Contoh: 123456789"
                    className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-blue-900/70 bg-white dark:bg-[#050C24]"
                  />
                </div>
                <div className="min-w-0">
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Region / Server
                  </label>
                  <input
                    type="text"
                    required
                    value={gameServer}
                    onChange={(e) => setGameServer(e.target.value)}
                    placeholder="Contoh: Asia / Server 2021"
                    className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-blue-900/70 bg-white dark:bg-[#050C24]"
                  />
                </div>
              </div>
            )}

            {hasPhoneNumber && (
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Nomor HP Tujuan
                </label>
                <input
                  type="tel"
                  required
                  value={phoneNumber}
                  onChange={(e) => setPhoneNumber(e.target.value)}
                  placeholder="081234567890"
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-blue-900/70 bg-white dark:bg-[#050C24]"
                />
              </div>
            )}

            {showEmailInput && (
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Email Aktivasi / Pengiriman Akun
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="nama@email.com"
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-blue-900/70 bg-white dark:bg-[#050C24]"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Catatan (Opsional)
              </label>
              <textarea
                rows={3}
                value={catatan}
                onChange={(e) => setCatatan(e.target.value)}
                placeholder="Tambahkan catatan untuk penjual bila diperlukan..."
                className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-blue-900/70 bg-white dark:bg-[#050C24]"
              />
            </div>
          </div>

          {/* Voucher & Poin */}
          <div className="bg-white dark:bg-[#091536] border border-slate-200 dark:border-blue-900/60 rounded-2xl p-5 sm:p-6 space-y-5">
            <div>
              <label className="flex items-center gap-2 text-sm font-bold text-[#041954] dark:text-white mb-2">
                <Tag className="w-4 h-4 text-[#033EDD] dark:text-blue-400" />
                Kode Voucher Diskon
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={voucherCode}
                  onChange={(e) => setVoucherCode(e.target.value.toUpperCase())}
                  placeholder="Contoh: JALENKU10"
                  className="w-full sm:flex-1 min-w-0 px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-blue-900/70 bg-white dark:bg-[#050C24] font-mono uppercase"
                />
                <button
                  type="button"
                  onClick={handleValidateVoucher}
                  className="px-4 py-2.5 rounded-xl bg-[#041954] dark:bg-[#033EDD] text-white text-xs font-semibold hover:bg-[#021244] shrink-0 whitespace-nowrap"
                >
                  Terapkan
                </button>
              </div>
              {appliedVoucher && (
                <div className="mt-2 flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>Voucher {appliedVoucher.voucher.kode_voucher} aktif (-{formatRupiah(appliedVoucher.discount)})</span>
                </div>
              )}
            </div>

            {user && user.total_poin > 0 && (
              <div className="pt-4 border-t border-slate-100 dark:border-blue-900/50 flex items-center justify-between gap-4">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Award className="w-5 h-5 text-[#033EDD] dark:text-blue-400 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[#041954] dark:text-white">
                      Gunakan Poin Loyalitas
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      Saldo: {user.total_poin} poin (maks. potongan {formatRupiah(pointsUsable * pointValue)})
                    </div>
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={usePoints}
                  onChange={(e) => setUsePoints(e.target.checked)}
                  className="w-5 h-5 rounded accent-[#033EDD] shrink-0"
                />
              </div>
            )}
          </div>

          {/* Midtrans Payment Channel Selector & Automatic Gateway Fee */}
          <div className="bg-white dark:bg-[#091536] border border-slate-200 dark:border-blue-900/60 rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-[#041954] dark:text-white font-display">
                  Pilih Metode Pembayaran Midtrans
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Biaya admin dihitung otomatis sesuai ketentuan Midtrans per kanal dan diakumulasikan ke total pembayaran.
                </p>
              </div>
              <span className="px-2.5 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/70 border border-blue-200 dark:border-blue-800/70 text-[11px] font-semibold text-[#033EDD] dark:text-blue-300">
                Otomatis &amp; Akurat
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2.5">
              {MIDTRANS_PAYMENT_CHANNELS.map((ch) => {
                const isSelected = paymentChannel === ch.id;
                const previewCalc = calculateMidtransGatewayFee(
                  netBeforeGateway,
                  ch.id,
                  appConfig?.midtransFeeConfig
                );
                const rateInfo = resolveMidtransChannelRates(ch.id, appConfig?.midtransFeeConfig);
                const IconComp =
                  ch.id === 'qris'
                    ? QrCode
                    : ch.id === 'bank_transfer'
                    ? Landmark
                    : ch.id === 'ewallet'
                    ? Wallet
                    : ch.id === 'cstore'
                    ? Store
                    : CreditCard;

                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => setPaymentChannel(ch.id)}
                    aria-pressed={isSelected}
                    className={`w-full text-left p-3.5 rounded-xl border transition-all flex items-start sm:items-center justify-between gap-3 ${
                      isSelected
                        ? 'border-[#033EDD] bg-blue-50/75 dark:bg-blue-950/70 ring-1 ring-[#033EDD]/30'
                        : 'border-slate-200 dark:border-blue-900/60 hover:border-blue-400 bg-white dark:bg-[#050C24]/50'
                    }`}
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <div
                        className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border ${
                          isSelected
                            ? 'bg-[#033EDD] text-white border-[#033EDD]'
                            : 'bg-slate-50 dark:bg-[#091536] text-[#033EDD] dark:text-blue-400 border-slate-200 dark:border-blue-900/60'
                        }`}
                      >
                        <IconComp className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-xs sm:text-sm text-[#041954] dark:text-white">
                            {ch.label}
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-blue-900/50 text-[10px] font-semibold text-slate-700 dark:text-blue-200">
                            {rateInfo.feeSummary}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                          {ch.subtitle}
                        </p>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div className="text-[10px] text-slate-500 dark:text-slate-400">Biaya Admin</div>
                      <div
                        className={`text-xs sm:text-sm font-bold tabular-nums ${
                          previewCalc.gatewayFee > 0
                            ? 'text-[#033EDD] dark:text-blue-300'
                            : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {previewCalc.gatewayFee > 0 ? `+${formatRupiah(previewCalc.gatewayFee)}` : 'Gratis'}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right: Order Summary */}
        <div className="lg:col-span-5 min-w-0 bg-white dark:bg-[#091536] border border-slate-200 dark:border-blue-900/60 rounded-2xl p-5 sm:p-6 space-y-5 lg:sticky lg:top-24">
          <h2 className="text-base font-bold text-[#041954] dark:text-white font-display">Ringkasan Pembayaran</h2>

          <div className="space-y-3 divide-y divide-slate-100 dark:divide-blue-900/50">
            {items.map((it) => {
              const price = getUnitPrice(it.product, it.variation);
              return (
                <div key={`${it.product.product_id}-${it.variation?.id || 'base'}`} className="pt-3 first:pt-0 flex justify-between gap-3 text-sm">
                  <div className="min-w-0">
                    <div className="font-semibold text-[#041954] dark:text-white break-words">{it.product.nama_produk}</div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {it.variation ? `${it.variation.nama} · ` : ''}{it.quantity}x {formatRupiah(price)}
                    </div>
                  </div>
                  <div className="font-semibold text-[#041954] dark:text-white tabular-nums shrink-0">
                    {formatRupiah(price * it.quantity)}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="pt-4 border-t border-slate-200 dark:border-blue-900/60 space-y-2 text-sm">
            <div className="flex justify-between text-slate-600 dark:text-slate-400">
              <span>Subtotal Produk</span>
              <span className="tabular-nums">{formatRupiah(subtotal)}</span>
            </div>
            {(storeAdminFee > 0 || adminFeePercent > 0) && (
              <div className="flex justify-between text-slate-600 dark:text-slate-400">
                <span>Biaya Layanan Toko ({formatAdminFeePercentLabel(adminFeePercent)})</span>
                <span className="tabular-nums font-medium text-[#041954] dark:text-slate-200">
                  +{formatRupiah(storeAdminFee)}
                </span>
              </div>
            )}
            <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
              <span>Diskon Voucher &amp; Poin</span>
              <span className="tabular-nums">-{formatRupiah(totalDiscount)}</span>
            </div>
            <div className="flex justify-between items-start gap-2 text-slate-600 dark:text-slate-300">
              <div className="min-w-0">
                <div>Biaya Admin Midtrans ({gatewayCalc.channel.shortLabel})</div>
                <div className="text-[11px] text-slate-400 dark:text-slate-400">{gatewayCalc.feeSummary}</div>
              </div>
              <span className="tabular-nums font-semibold text-[#041954] dark:text-white shrink-0">
                {gatewayFee > 0 ? `+${formatRupiah(gatewayFee)}` : 'Gratis'}
              </span>
            </div>
            <div className="pt-3 border-t border-slate-100 dark:border-blue-900/50 space-y-1">
              <div className="flex justify-between items-baseline gap-2">
                <span className="font-bold text-[#041954] dark:text-white">Total Pembayaran</span>
                <span className="text-xl sm:text-2xl font-extrabold text-[#033EDD] dark:text-blue-400 tabular-nums shrink-0">
                  {formatRupiah(estimatedTotal)}
                </span>
              </div>
              {gatewayFee > 0 && (
                <div className="text-[11px] text-slate-500 dark:text-slate-400 text-right tabular-nums">
                  Bersih diterima toko: {formatRupiah(netBeforeGateway)} (potongan Midtrans +{formatRupiah(gatewayFee)} dihitung ke pembeli)
                </div>
              )}
            </div>
          </div>

          <button
            type="submit"
            disabled={busy}
            className="w-full flex items-center justify-center gap-2 py-3.5 px-4 rounded-xl bg-gradient-to-r from-[#F97316] to-[#EA580C] hover:from-[#EA580C] hover:to-[#C2410C] text-white font-bold text-sm shadow-md shadow-orange-950/20 transition-colors disabled:opacity-60"
          >
            {busy ? 'Membuat Transaksi Midtrans...' : 'Bayar Sekarang dengan Midtrans'}
            <ArrowRight className="w-4 h-4 shrink-0" />
          </button>

          <div className="flex items-start gap-2 text-xs text-slate-500 dark:text-slate-400">
            <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            <span>Nominal akhir dihitung ulang di server untuk mencegah manipulasi harga.</span>
          </div>
        </div>
      </form>

      <MidtransPayModal
        open={payModal.open}
        orderId={payModal.orderId}
        snapToken={payModal.snapToken}
        amount={payModal.amount}
        midtransMode={payModal.mode}
        lockedChannel={payModal.channel}
        onClose={() => setPayModal((p) => ({ ...p, open: false }))}
        onPaid={async () => {
          setPayModal((p) => ({ ...p, open: false }));
          await refreshUser();
          onComplete();
        }}
      />
    </div>
  );
}
