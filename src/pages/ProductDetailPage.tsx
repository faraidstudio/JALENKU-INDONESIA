import React, { useState } from 'react';
import { ArrowLeft, ShoppingBag, Zap, Award, Clock, ShieldCheck, Plus, Minus, Share2 } from 'lucide-react';
import type { ProductRecord, ProductVariation } from '../types';
import { formatRupiah } from '../services/api';
import { useCart } from '../contexts/CartContext';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { resolveDisplayImageUrl } from '../utils/imageUrl';
import { openProductShare } from '../utils/productShare';
import {
  calculateAdminFee,
  formatAdminFeePercentLabel,
  normalizeAdminFeePercent,
} from '../utils/pricing';

interface ProductDetailPageProps {
  product: ProductRecord;
  categoryName: string;
  onBack: () => void;
  onGoCheckout: () => void;
}

export function ProductDetailPage({ product, categoryName, onBack, onGoCheckout }: ProductDetailPageProps) {
  const { addItem, buyNow, openDrawer } = useCart();
  const { appConfig } = useAuth();
  const { showToast } = useToast();
  const adminFeePercent = normalizeAdminFeePercent(appConfig?.adminFeePercent);

  const [selectedVar, setSelectedVar] = useState<ProductVariation | undefined>(
    product.variasi && product.variasi.length > 0 ? product.variasi[0] : undefined
  );
  const [quantity, setQuantity] = useState(1);

  const normalPrice = selectedVar ? selectedVar.harga_normal : product.harga_normal;
  const sellPrice = selectedVar ? selectedVar.harga_jual : product.harga_jual;
  const promoPrice = selectedVar ? selectedVar.harga_promo : product.harga_promo;
  const activePrice = promoPrice > 0 && promoPrice < sellPrice ? promoPrice : sellPrice;
  const activeDays = selectedVar ? selectedVar.masa_aktif : product.masa_aktif;
  const stockAvailable =
    product.sistem_pengiriman === 'OTOMATIS'
      ? product.stok
      : selectedVar
      ? selectedVar.stok
      : product.stok;

  const handleAdd = (goCheckout: boolean) => {
    if (stockAvailable < quantity) {
      showToast('Stok produk tidak mencukupi.', 'error');
      return;
    }
    if (goCheckout) {
      buyNow(product, selectedVar, quantity);
      onGoCheckout();
    } else {
      addItem(product, selectedVar, quantity);
      openDrawer();
      showToast(`${product.nama_produk} ditambahkan ke keranjang.`, 'success');
    }
  };

  return (
    <div className="w-full px-4 sm:px-6 lg:px-10 xl:px-14 py-6 sm:py-10 min-w-0">
      <button
        onClick={onBack}
        className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 dark:text-slate-300 hover:text-[#033EDD] dark:hover:text-blue-400 mb-6"
      >
        <ArrowLeft className="w-4 h-4" />
        Kembali ke Katalog
      </button>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-12 items-start">
        {/* Left Sticky Image & Description */}
        <div className="lg:col-span-7 min-w-0 space-y-6">
          <div className="aspect-[4/3] rounded-2xl overflow-hidden border border-slate-200 dark:border-blue-900/60 bg-slate-100 dark:bg-[#091536]">
            <img
              src={resolveDisplayImageUrl(product.gambar, 'w1600')}
              alt={product.nama_produk}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>

          <div className="bg-white dark:bg-[#091536] border border-slate-200 dark:border-blue-900/60 rounded-2xl p-5 sm:p-6 space-y-6">
            <div>
              <h2 className="text-base font-bold text-[#041954] dark:text-white font-display">Deskripsi Produk</h2>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 leading-relaxed break-words">{product.deskripsi}</p>
            </div>

            {product.ketentuan && (
              <div className="pt-4 border-t border-slate-100 dark:border-blue-900/50">
                <h3 className="text-sm font-bold text-[#041954] dark:text-white">Ketentuan Pembelian</h3>
                <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-300 leading-relaxed break-words">{product.ketentuan}</p>
              </div>
            )}

            {product.cara_penggunaan && (
              <div className="pt-4 border-t border-slate-100 dark:border-blue-900/50">
                <h3 className="text-sm font-bold text-[#041954] dark:text-white">Cara Penggunaan</h3>
                <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-300 leading-relaxed break-words">
                  {product.cara_penggunaan}
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Right Sticky Purchase Module */}
        <div className="lg:col-span-5 min-w-0 lg:sticky lg:top-24 bg-white dark:bg-[#091536] border border-slate-200 dark:border-blue-900/60 rounded-2xl p-5 sm:p-6 space-y-6">
          <div className="min-w-0">
            <div className="flex items-start justify-between gap-3">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                <span className="font-semibold text-[#033EDD] dark:text-blue-400">{categoryName}</span>
                <span aria-hidden="true">·</span>
                <span>Konfirmasi Admin</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">Stok {stockAvailable}</span>
              </div>
              <button
                type="button"
                onClick={() => openProductShare(product)}
                aria-label={`Bagikan ${product.nama_produk}`}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-blue-200 dark:border-blue-800/70 bg-blue-50/70 dark:bg-blue-950/60 text-[#033EDD] dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/60 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>Bagikan</span>
              </button>
            </div>
            <h1 className="mt-2 text-xl sm:text-2xl font-bold text-[#041954] dark:text-white font-display break-words">
              {product.nama_produk}
            </h1>
          </div>

          <div className="pb-4 border-b border-slate-100 dark:border-blue-900/50">
            {normalPrice > activePrice && (
              <div className="text-sm text-slate-400 line-through tabular-nums">{formatRupiah(normalPrice)}</div>
            )}
            <div className="text-2xl sm:text-3xl font-extrabold text-[#033EDD] dark:text-blue-400 tabular-nums mt-0.5">
              {formatRupiah(activePrice)}
            </div>
            {adminFeePercent > 0 && (
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                + Biaya layanan {formatAdminFeePercentLabel(adminFeePercent)} ({formatRupiah(calculateAdminFee(activePrice, adminFeePercent))})
              </div>
            )}
            {appConfig?.midtransFeeConfig?.passThroughEnabled !== false && (
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                + Biaya admin Midtrans (QRIS {String(appConfig?.midtransFeeConfig?.qrisPercent ?? 0.7).replace('.', ',')}% / VA {formatRupiah(appConfig?.midtransFeeConfig?.vaFlatFee ?? 4440)}) dihitung otomatis saat memilih metode bayar di checkout
              </div>
            )}
          </div>

          {product.variasi && product.variasi.length > 0 && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                Pilih Variasi Paket
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {product.variasi.map((v) => {
                  const vPrice = v.harga_promo > 0 && v.harga_promo < v.harga_jual ? v.harga_promo : v.harga_jual;
                  const active = selectedVar?.id === v.id;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => setSelectedVar(v)}
                      className={`p-3 rounded-xl border text-left transition-colors min-w-0 ${
                        active
                          ? 'border-[#F97316] bg-orange-50/70 dark:bg-blue-950/80 ring-1 ring-[#F97316]/40'
                          : 'border-slate-200 dark:border-blue-900/60 hover:border-orange-400'
                      }`}
                    >
                      <div className="text-xs font-semibold text-[#041954] dark:text-white break-words">{v.nama}</div>
                      <div className="text-xs font-bold text-[#EA580C] dark:text-[#FB923C] mt-0.5 tabular-nums">
                        {formatRupiah(vPrice)}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 py-3 px-4 rounded-xl bg-slate-50 dark:bg-[#050C24]/70 border border-slate-100 dark:border-blue-900/40 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <Clock className="w-4 h-4 text-[#033EDD] dark:text-blue-400 shrink-0" />
              <div className="min-w-0">
                <div className="text-slate-500 dark:text-slate-400">Masa Aktif</div>
                <div className="font-semibold text-[#041954] dark:text-white truncate">
                  {activeDays > 0 ? `${activeDays} Hari` : 'Permanen'}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 min-w-0">
              <Award className="w-4 h-4 text-[#033EDD] dark:text-blue-400 shrink-0" />
              <div className="min-w-0">
                <div className="text-slate-500 dark:text-slate-400">Poin Reward</div>
                <div className="font-semibold text-[#041954] dark:text-white tabular-nums truncate">
                  +{product.poin_reward} Poin
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2 min-w-0">
              <Zap className="w-4 h-4 text-[#033EDD] dark:text-blue-400 shrink-0" />
              <div className="min-w-0">
                <div className="text-slate-500 dark:text-slate-400">Proses Pesanan</div>
                <div className="font-semibold text-[#041954] dark:text-white truncate">Konfirmasi Admin</div>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3">
            <span className="text-sm font-medium text-slate-700 dark:text-slate-300">Jumlah Pembelian</span>
            <div className="inline-flex items-center border border-slate-200 dark:border-blue-900/60 rounded-xl shrink-0">
              <button
                type="button"
                onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                className="p-2.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-blue-950/60 rounded-l-xl"
              >
                <Minus className="w-4 h-4" />
              </button>
              <span className="px-4 text-sm font-bold tabular-nums">{quantity}</span>
              <button
                type="button"
                onClick={() => setQuantity((q) => Math.min(stockAvailable || 1, q + 1))}
                className="p-2.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-blue-950/60 rounded-r-xl"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
            <button
              type="button"
              disabled={stockAvailable <= 0}
              onClick={() => handleAdd(false)}
              className="flex items-center justify-center gap-2 py-3 px-4 rounded-xl border border-[#033EDD] text-[#033EDD] dark:text-blue-300 dark:border-blue-600 font-semibold text-sm hover:bg-blue-50 dark:hover:bg-blue-950/40 disabled:opacity-40"
            >
              <ShoppingBag className="w-4 h-4" />
              Keranjang
            </button>
            <button
              type="button"
              disabled={stockAvailable <= 0}
              onClick={() => handleAdd(true)}
              className="flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-gradient-to-r from-[#F97316] to-[#EA580C] hover:from-[#EA580C] hover:to-[#C2410C] text-white font-bold text-sm shadow-md shadow-orange-950/15 disabled:opacity-40"
            >
              Beli Sekarang
            </button>
          </div>

          <div className="flex items-start gap-2 text-xs text-slate-500 dark:text-slate-400 pt-2">
            <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            <span>Harga final &amp; stok diverifikasi langsung oleh server saat checkout.</span>
          </div>
        </div>
      </div>
    </div>
  );
}
