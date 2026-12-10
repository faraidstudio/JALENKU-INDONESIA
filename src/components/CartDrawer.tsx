import React from 'react';
import { Plus, Minus, Trash2, ShoppingBag, ArrowRight } from 'lucide-react';
import { getUnitPrice, useCart } from '../contexts/CartContext';
import { useAuth } from '../contexts/AuthContext';
import { formatRupiah } from '../services/api';
import { resolveDisplayImageUrl } from '../utils/imageUrl';
import {
  calculateAdminFee,
  formatAdminFeePercentLabel,
  normalizeAdminFeePercent,
} from '../utils/pricing';

interface CartDrawerProps {
  onCheckout: () => void;
}

export function CartDrawer({ onCheckout }: CartDrawerProps) {
  const { items, drawerOpen, closeDrawer, updateQuantity, removeItem, subtotal } = useCart();
  const { appConfig } = useAuth();
  const adminFeePercent = normalizeAdminFeePercent(appConfig?.adminFeePercent);
  const adminFee = calculateAdminFee(subtotal, adminFeePercent);
  const estimatedTotal = subtotal + adminFee;

  React.useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeDrawer();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawerOpen, closeDrawer]);

  if (!drawerOpen) return null;

  return (
    <div
      className="fixed top-0 inset-x-0 bottom-14 md:bottom-0 z-[45] flex justify-end bg-[#020B2B]/70 backdrop-blur-md"
      onClick={(e) => {
        if (e.target === e.currentTarget) closeDrawer();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="animate-drawer-in bg-white dark:bg-[#091536] w-full max-w-md h-full flex flex-col border-l border-slate-200 dark:border-blue-800/60 shadow-2xl shadow-[#020B2B]/50"
      >
        <div className="h-1 w-full bg-gradient-to-r from-[#033EDD] via-[#38BDF8] to-[#F59E0B] shrink-0" />
        <div className="px-5 sm:px-6 py-4 border-b border-slate-200 dark:border-blue-900/60 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800/60 flex items-center justify-center text-[#033EDD] dark:text-blue-400">
              <ShoppingBag className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-[#041954] dark:text-white font-display leading-tight">
                Keranjang Belanja
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {items.length} item produk digital
              </p>
            </div>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-4">
          {items.length === 0 ? (
            <div className="text-center py-16">
              <ShoppingBag className="w-10 h-10 text-slate-300 dark:text-blue-900 mx-auto mb-3" />
              <p className="text-sm font-medium text-[#041954] dark:text-slate-200">
                Keranjang Anda masih kosong
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Pilih produk digital favorit Anda dari katalog.
              </p>
            </div>
          ) : (
            items.map((item) => {
              const price = getUnitPrice(item.product, item.variation);
              return (
                <div
                  key={`${item.product.product_id}-${item.variation?.id || 'default'}`}
                  className="flex gap-4 pb-4 border-b border-slate-100 dark:border-blue-900/50"
                >
                  <img
                    src={resolveDisplayImageUrl(item.product.gambar, 'w400')}
                    alt={item.product.nama_produk}
                    referrerPolicy="no-referrer"
                    className="w-16 h-16 rounded-lg object-cover bg-slate-100 dark:bg-[#050C24] shrink-0"
                  />
                  <div className="flex-1 min-w-0">
                    <h4 className="text-sm font-semibold text-[#041954] dark:text-white truncate">
                      {item.product.nama_produk}
                    </h4>
                    {item.variation && (
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">{item.variation.nama}</p>
                    )}
                    <p className="text-sm font-bold text-[#033EDD] dark:text-blue-400 mt-1 tabular-nums">
                      {formatRupiah(price)}
                    </p>
                    <div className="flex items-center justify-between mt-2">
                      <div className="inline-flex items-center border border-slate-200 dark:border-blue-900/60 rounded-lg">
                        <button
                          onClick={() =>
                            updateQuantity(item.product.product_id, item.variation?.id, item.quantity - 1)
                          }
                          className="p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-blue-950/60"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="px-3 text-xs font-semibold tabular-nums">{item.quantity}</span>
                        <button
                          onClick={() =>
                            updateQuantity(item.product.product_id, item.variation?.id, item.quantity + 1)
                          }
                          className="p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-blue-950/60"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <button
                        onClick={() => removeItem(item.product.product_id, item.variation?.id)}
                        className="p-1.5 text-slate-400 hover:text-rose-600"
                        aria-label="Hapus item"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {items.length > 0 && (
          <div className="p-5 sm:p-6 border-t border-slate-200 dark:border-blue-900/60 bg-slate-50 dark:bg-[#050C24]/70 space-y-4">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs sm:text-sm">
                <span className="text-slate-600 dark:text-slate-400">
                  {adminFeePercent > 0 ? 'Subtotal Produk' : 'Subtotal'}
                </span>
                <span className={`${adminFeePercent > 0 ? 'font-semibold text-sm' : 'font-bold text-lg'} text-[#041954] dark:text-white tabular-nums`}>
                  {formatRupiah(subtotal)}
                </span>
              </div>
              {adminFeePercent > 0 && (
                <>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-600 dark:text-slate-400">
                      Biaya Layanan ({formatAdminFeePercentLabel(adminFeePercent)})
                    </span>
                    <span className="font-semibold text-slate-700 dark:text-slate-200 tabular-nums">
                      +{formatRupiah(adminFee)}
                    </span>
                  </div>
                  <div className="pt-1.5 border-t border-slate-200/80 dark:border-blue-900/50 flex items-center justify-between text-sm">
                    <span className="font-semibold text-[#041954] dark:text-white">Estimasi Total</span>
                    <span className="text-lg font-bold text-[#033EDD] dark:text-blue-400 tabular-nums">
                      {formatRupiah(estimatedTotal)}
                    </span>
                  </div>
                </>
              )}
              {appConfig?.midtransFeeConfig?.passThroughEnabled !== false && (
                <div className="text-[11px] text-slate-500 dark:text-slate-400 pt-1">
                  + Biaya admin Midtrans (QRIS {String(appConfig?.midtransFeeConfig?.qrisPercent ?? 0.7).replace('.', ',')}% / VA {formatRupiah(appConfig?.midtransFeeConfig?.vaFlatFee ?? 4440)}) menyesuaikan metode bayar saat checkout.
                </div>
              )}
            </div>
            <button
              onClick={() => {
                closeDrawer();
                onCheckout();
              }}
              className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-gradient-to-r from-[#033EDD] to-[#041954] hover:from-[#0334BE] hover:to-[#021244] text-white font-semibold text-sm transition-colors"
            >
              Lanjut ke Checkout
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
