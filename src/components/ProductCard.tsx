import React, { useEffect, useState } from 'react';
import { Package, Share2 } from 'lucide-react';
import type { CategoryRecord, ProductRecord } from '../types';
import { formatRupiah } from '../services/api';
import { resolveDisplayImageUrl } from '../utils/imageUrl';
import { openProductShare } from '../utils/productShare';

interface ProductCardProps {
  product: ProductRecord;
  category?: CategoryRecord;
  onDetail: (product: ProductRecord) => void;
  onBuy: (product: ProductRecord) => void;
}

export function ProductCard({ product, category, onDetail, onBuy }: ProductCardProps) {
  const [imgError, setImgError] = useState(false);
  const displayImg = resolveDisplayImageUrl(product.gambar, 'w800');

  useEffect(() => {
    setImgError(false);
  }, [displayImg]);

  const hasPromo = product.harga_promo > 0 && product.harga_promo < product.harga_jual;
  const activePrice = hasPromo ? product.harga_promo : product.harga_jual;
  const comparePrice = product.harga_normal > activePrice ? product.harga_normal : hasPromo ? product.harga_jual : 0;
  const discountPct = comparePrice > 0 ? Math.round(((comparePrice - activePrice) / comparePrice) * 100) : 0;
  const inStock = product.stok > 0;

  return (
    <article className="group relative bg-white dark:bg-[#091536] border border-slate-200/90 dark:border-blue-900/60 hover:border-orange-500/50 dark:hover:border-orange-400/60 rounded-2xl overflow-hidden flex flex-col transition-all duration-200 hover:-translate-y-0.5 hover:shadow-xl hover:shadow-blue-950/10 min-w-0">
      <div
        aria-hidden="true"
        className="h-1 w-full bg-gradient-to-r from-[#033EDD] via-[#38BDF8] to-[#F97316] opacity-85 group-hover:opacity-100 transition-opacity shrink-0"
      />
      <button
        type="button"
        onClick={() => onDetail(product)}
        className="relative aspect-[4/3] w-full bg-slate-100 dark:bg-[#050E26] overflow-hidden text-left"
      >
        {!imgError && displayImg ? (
          <img
            src={displayImg}
            alt={product.nama_produk}
            referrerPolicy="no-referrer"
            onError={() => setImgError(true)}
            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-slate-100 to-blue-50 dark:from-[#09173C] dark:to-[#040D26] p-4 text-center">
            <Package className="w-8 h-8 text-[#033EDD]/70 dark:text-blue-400/70 mb-2" />
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 line-clamp-2">
              {product.nama_produk}
            </span>
          </div>
        )}
      </button>

      <div className="p-4 sm:p-5 flex-1 flex flex-col min-w-0">
        {/* Clean unboxed metadata with typographic separators */}
        <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 truncate">
          <span className="font-semibold text-[#033EDD] dark:text-blue-400 truncate">
            {category?.nama_kategori || 'Produk Digital'}
          </span>
          <span aria-hidden="true">·</span>
          <span className="shrink-0">Konfirmasi Admin</span>
          {discountPct > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="font-bold text-[#EA580C] dark:text-[#FB923C] tabular-nums shrink-0">
                Hemat {discountPct}%
              </span>
            </>
          )}
        </div>

        <h3 className="mt-1.5 text-base font-semibold text-slate-900 dark:text-white line-clamp-2 leading-snug">
          {product.nama_produk}
        </h3>

        <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-300/80 line-clamp-2 leading-relaxed">
          {product.deskripsi}
        </p>

        <div className="mt-auto pt-4">
          <div className="flex items-baseline justify-between gap-2">
            <div className="min-w-0">
              {comparePrice > 0 && (
                <div className="text-xs text-slate-400 line-through tabular-nums">
                  {formatRupiah(comparePrice)}
                </div>
              )}
              <div className="text-lg font-bold text-[#041954] dark:text-white tabular-nums truncate">
                {formatRupiah(activePrice)}
              </div>
            </div>
            <span
              className={`text-xs font-medium tabular-nums shrink-0 ${
                inStock ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {inStock ? `Stok ${product.stok}` : 'Habis'}
            </span>
          </div>

          <div className="mt-4 flex items-center gap-2">
            <button
              type="button"
              onClick={() => onDetail(product)}
              className="flex-1 px-3 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-blue-800/70 text-[#041954] dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-blue-950/50 transition-colors whitespace-nowrap"
            >
              Detail
            </button>
            <button
              type="button"
              disabled={!inStock}
              onClick={() => onBuy(product)}
              className="flex-1 px-3 py-2 text-xs font-bold rounded-lg bg-gradient-to-r from-[#F97316] to-[#EA580C] hover:from-[#EA580C] hover:to-[#C2410C] text-white shadow-sm shadow-orange-950/15 transition-colors disabled:opacity-40 whitespace-nowrap"
            >
              {inStock ? 'Beli' : 'Stok Habis'}
            </button>
            <button
              type="button"
              onClick={() => openProductShare(product)}
              aria-label={`Bagikan ${product.nama_produk}`}
              title="Bagikan / Salin Link Produk"
              className="p-2 rounded-lg border border-slate-200 dark:border-blue-800/70 text-[#033EDD] dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/60 transition-colors shrink-0"
            >
              <Share2 className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}
