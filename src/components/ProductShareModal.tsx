import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Link2,
  Mail,
  MessageCircle,
  Package,
  Send,
  Share2,
  X,
} from 'lucide-react';
import type { ProductRecord } from '../types';
import { formatRupiah } from '../services/api';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { resolveDisplayImageUrl } from '../utils/imageUrl';
import {
  SHARE_PRODUCT_EVENT,
  buildProductShareText,
  copyTextToClipboard,
  getProductActivePrice,
  getProductShareUrl,
} from '../utils/productShare';

export function ProductShareModal() {
  const { appConfig } = useAuth();
  const { showToast } = useToast();
  const [product, setProduct] = useState<ProductRecord | null>(null);
  const [copied, setCopied] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    const onShareEvent = (event: Event) => {
      const custom = event as CustomEvent<ProductRecord>;
      if (custom.detail) {
        setProduct(custom.detail);
        setCopied(false);
        setImgFailed(false);
      }
    };
    window.addEventListener(SHARE_PRODUCT_EVENT, onShareEvent);
    return () => window.removeEventListener(SHARE_PRODUCT_EVENT, onShareEvent);
  }, []);

  useEffect(() => {
    if (!product) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setProduct(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [product]);

  if (!product) return null;

  const shareUrl = getProductShareUrl(product, appConfig?.appName);
  const shareText = buildProductShareText(product);
  const fullShareMessage = `${shareText} ${shareUrl}`;
  const activePrice = getProductActivePrice(product);
  const thumbUrl = resolveDisplayImageUrl(product.gambar, 'w400');
  const canNativeShare =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const handleCopyLink = async () => {
    const ok = await copyTextToClipboard(shareUrl);
    if (ok) {
      setCopied(true);
      showToast('Link produk disalin ke clipboard!', 'success');
      window.setTimeout(() => setCopied(false), 2500);
    } else {
      showToast('Gagal menyalin otomatis. Salin link dari kotak URL.', 'error');
    }
  };

  const handleNativeDeviceShare = async () => {
    if (!canNativeShare) return;
    try {
      await navigator.share({
        title: `${product.nama_produk} — JALENKU INDONESIA`,
        text: shareText,
        url: shareUrl,
      });
    } catch (err) {
      const name = (err as { name?: string })?.name;
      if (name === 'AbortError') return;
      // Fallback cleanly to copying link if device share fails in restricted context
      await handleCopyLink();
    }
  };

  const socialTargets = [
    {
      name: 'WhatsApp',
      href: `https://wa.me/?text=${encodeURIComponent(fullShareMessage)}`,
      bgClass: 'bg-emerald-500 hover:bg-emerald-600 text-white',
      icon: MessageCircle,
    },
    {
      name: 'Telegram',
      href: `https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(shareText)}`,
      bgClass: 'bg-sky-500 hover:bg-sky-600 text-white',
      icon: Send,
    },
    {
      name: 'Facebook',
      href: `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}`,
      bgClass: 'bg-[#1877F2] hover:bg-[#1565D8] text-white',
      icon: Share2,
    },
    {
      name: 'X / Twitter',
      href: `https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(shareUrl)}`,
      bgClass: 'bg-slate-900 hover:bg-slate-800 dark:bg-slate-700 dark:hover:bg-slate-600 text-white',
      icon: Share2,
    },
    {
      name: 'Email',
      href: `mailto:?subject=${encodeURIComponent(`${product.nama_produk} — JALENKU INDONESIA`)}&body=${encodeURIComponent(fullShareMessage)}`,
      bgClass: 'bg-[#F97316] hover:bg-[#EA580C] text-white',
      icon: Mail,
    },
  ];

  return (
    <div
      className="fixed inset-0 z-[105] bg-[#020B2B]/65 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) setProduct(null);
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Bagikan ${product.nama_produk}`}
        className="animate-modal-in w-full sm:max-w-md bg-white dark:bg-[#091536] border border-slate-200 dark:border-blue-800/70 rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden"
      >
        <div className="h-1 w-full bg-gradient-to-r from-[#033EDD] via-[#38BDF8] to-[#F97316]" />

        <div className="p-5 space-y-5">
          {/* Header */}
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-blue-50 dark:bg-blue-950/70 text-[#033EDD] dark:text-blue-400 flex items-center justify-center shrink-0">
                <Share2 className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-[#041954] dark:text-white font-display">
                  Bagikan Produk
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Klik link langsung membuka halaman produk ini
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setProduct(null)}
              aria-label="Tutup jendela bagikan"
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-blue-950/60 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Product Snippet */}
          <div className="flex items-center gap-3 p-3 rounded-xl bg-slate-50 dark:bg-[#050C24] border border-slate-200/80 dark:border-blue-900/50">
            <div className="w-12 h-12 rounded-lg overflow-hidden bg-slate-200 dark:bg-slate-800 shrink-0 flex items-center justify-center">
              {thumbUrl && !imgFailed ? (
                <img
                  src={thumbUrl}
                  alt={product.nama_produk}
                  referrerPolicy="no-referrer"
                  onError={() => setImgFailed(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <Package className="w-5 h-5 text-[#033EDD]/70 dark:text-blue-400/70" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-bold text-[#041954] dark:text-white truncate">
                {product.nama_produk}
              </div>
              <div className="text-xs font-extrabold text-[#EA580C] dark:text-[#FB923C] tabular-nums mt-0.5">
                {formatRupiah(activePrice)}
              </div>
            </div>
          </div>

          {/* Copy Link Bar (Shopee Style) */}
          <div className="space-y-1.5">
            <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              Link Langsung Produk
            </label>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={shareUrl}
                onFocus={(e) => e.currentTarget.select()}
                aria-label="URL Produk"
                className="flex-1 min-w-0 px-3 py-2 text-xs font-mono rounded-xl border border-slate-200 dark:border-blue-900/70 bg-slate-50 dark:bg-[#050C24] text-slate-700 dark:text-slate-200"
              />
              <button
                type="button"
                onClick={() => void handleCopyLink()}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                  copied
                    ? 'bg-emerald-600 text-white'
                    : 'bg-[#033EDD] hover:bg-[#022EA8] text-white'
                }`}
              >
                {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copied ? 'Disalin' : 'Salin Link'}</span>
              </button>
            </div>
          </div>

          {/* Native Device Share (WhatsApp, Instagram, TikTok, etc. installed on device) */}
          {canNativeShare && (
            <button
              type="button"
              onClick={() => void handleNativeDeviceShare()}
              className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-[#F97316] to-[#EA580C] hover:from-[#EA580C] hover:to-[#C2410C] text-white text-xs font-bold flex items-center justify-center gap-2 shadow-sm"
            >
              <Share2 className="w-4 h-4" />
              <span>Bagikan ke Aplikasi Medsos di Perangkat</span>
            </button>
          )}

          {/* Direct Social Media Quick Grid */}
          <div className="space-y-2">
            <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              Atau bagikan cepat lewat:
            </div>
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
              <button
                type="button"
                onClick={() => void handleCopyLink()}
                className="flex flex-col items-center gap-1.5 p-2 rounded-xl hover:bg-slate-50 dark:hover:bg-blue-950/50 transition-colors"
              >
                <span
                  className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors ${
                    copied
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-100 dark:bg-blue-950 text-[#033EDD] dark:text-blue-300'
                  }`}
                >
                  {copied ? <Check className="w-4 h-4" /> : <Link2 className="w-4 h-4" />}
                </span>
                <span className="text-[11px] font-medium text-slate-700 dark:text-slate-300 text-center leading-tight">
                  {copied ? 'Tersalin' : 'Salin Link'}
                </span>
              </button>

              {socialTargets.map((item) => {
                const IconComp = item.icon;
                return (
                  <a
                    key={item.name}
                    href={item.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex flex-col items-center gap-1.5 p-2 rounded-xl hover:bg-slate-50 dark:hover:bg-blue-950/50 transition-colors"
                  >
                    <span className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors ${item.bgClass}`}>
                      <IconComp className="w-4 h-4" />
                    </span>
                    <span className="text-[11px] font-medium text-slate-700 dark:text-slate-300 text-center leading-tight">
                      {item.name}
                    </span>
                  </a>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
