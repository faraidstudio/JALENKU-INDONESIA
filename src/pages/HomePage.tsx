import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  ArrowRight,
  Zap,
  ShieldCheck,
  Award,
  Wallet,
  Clock,
  ChevronLeft,
  ChevronRight,
  Sparkles,
  CheckCircle2,
  CreditCard,
} from 'lucide-react';
import { fetchStorefrontBootstrap, readCachedStorefront } from '../services/storeCache';
import type { BannerSlideRecord, CategoryRecord, ProductRecord } from '../types';
import { ProductCard } from '../components/ProductCard';
import { useAuth } from '../contexts/AuthContext';
import { useCart } from '../contexts/CartContext';
import { useToast } from '../contexts/ToastContext';
import type { AppRoute } from '../components/Navbar';
import { StoreLogo } from '../components/StoreLogo';
import { resolveDisplayImageUrl } from '../utils/imageUrl';
import {
  HeroOrnaments,
  HeroBottomWave,
  CatalogCornerOrnaments,
  AccentUnderline,
} from '../components/DecorativeOrnaments';

interface HomePageProps {
  onNavigate: (route: AppRoute, params?: Record<string, string>) => void;
  onSelectProduct: (product: ProductRecord) => void;
  onGoCheckout: () => void;
}

interface HeroSlide {
  banner_id: string;
  src: string;
  alt: string;
  eyebrow: string;
  title: string;
  subtitle: string;
}

function mapBannerRecordsToSlides(records?: BannerSlideRecord[]): HeroSlide[] {
  if (!records || records.length === 0) return [];
  const active = [...records]
    .filter((b) => b.status === 'AKTIF' && Boolean(b.gambar))
    .sort((a, b) => Number(a.urutan || 0) - Number(b.urutan || 0));
  return active.map((b) => ({
    banner_id: b.banner_id,
    src: b.gambar,
    alt: b.alt || b.title,
    eyebrow: b.eyebrow,
    title: b.title,
    subtitle: b.subtitle,
  }));
}

export function HomePage({ onNavigate, onSelectProduct, onGoCheckout }: HomePageProps) {
  const { appConfig } = useAuth();
  const { buyNow } = useCart();
  const { showToast } = useToast();

  const operationalHours =
    appConfig?.operationalHours ||
    'Senin – Minggu, 08:00 – 22:00 WIB';

  const initialStore = useMemo(() => readCachedStorefront(), []);
  const [categories, setCategories] = useState<CategoryRecord[]>(() => initialStore?.categories || []);
  const [allProducts, setAllProducts] = useState<ProductRecord[]>(() => initialStore?.products || []);
  const [bannerRecords, setBannerRecords] = useState<BannerSlideRecord[] | undefined>(
    () => initialStore?.banners
  );
  const [loading, setLoading] = useState<boolean>(() => !initialStore);

  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [sortBy, setSortBy] = useState('featured');
  const [page, setPage] = useState(1);
  const pageSize = 8;

  const slides = useMemo(() => mapBannerRecordsToSlides(bannerRecords), [bannerRecords]);

  // Auto-sliding hero carousel state
  const [activeSlide, setActiveSlide] = useState(0);
  const [carouselPaused, setCarouselPaused] = useState(false);
  const [failedSlides, setFailedSlides] = useState<Record<string, boolean>>({});
  const touchStartX = useRef<number | null>(null);

  const safeActiveSlide = slides.length > 0 ? activeSlide % slides.length : 0;

  const goToSlide = useCallback(
    (index: number) => {
      const total = slides.length || 1;
      setActiveSlide(((index % total) + total) % total);
    },
    [slides.length]
  );

  const nextSlide = useCallback(() => {
    const total = slides.length || 1;
    setActiveSlide((prev) => (prev + 1) % total);
  }, [slides.length]);

  const prevSlide = useCallback(() => {
    const total = slides.length || 1;
    setActiveSlide((prev) => (prev - 1 + total) % total);
  }, [slides.length]);

  useEffect(() => {
    if (carouselPaused || slides.length <= 1) return;
    const total = slides.length;
    const timer = window.setInterval(() => {
      setActiveSlide((prev) => (prev + 1) % total);
    }, 4500);
    return () => window.clearInterval(timer);
  }, [carouselPaused, slides.length]);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedQuery(searchInput);
      setPage(1);
    }, 150);
    return () => clearTimeout(t);
  }, [searchInput]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const boot = await fetchStorefrontBootstrap();
        if (!active) return;
        setCategories(boot.categories);
        setAllProducts(boot.products);
        if (Array.isArray(boot.banners)) {
          setBannerRecords(boot.banners);
        }
      } catch (err) {
        if (active && !initialStore) {
          showToast(err instanceof Error ? err.message : 'Gagal memuat katalog', 'error');
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [initialStore, showToast]);

  const products = useMemo(() => {
    const q = debouncedQuery.trim().toLowerCase();
    let list = allProducts.filter((p) => p.status === 'AKTIF');
    if (q) {
      list = list.filter(
        (p) =>
          p.nama_produk.toLowerCase().includes(q) ||
          p.deskripsi.toLowerCase().includes(q)
      );
    }
    if (selectedCategory && selectedCategory !== 'ALL') {
      list = list.filter((p) => p.kategori_id === selectedCategory);
    }
    const effectivePrice = (p: ProductRecord) =>
      p.harga_promo > 0 && p.harga_promo < p.harga_jual ? p.harga_promo : p.harga_jual;

    const sorted = [...list];
    if (sortBy === 'price_asc') {
      sorted.sort((a, b) => effectivePrice(a) - effectivePrice(b));
    } else if (sortBy === 'price_desc') {
      sorted.sort((a, b) => effectivePrice(b) - effectivePrice(a));
    } else if (sortBy === 'bestseller') {
      sorted.sort((a, b) => (b.terlaris_count || 0) - (a.terlaris_count || 0));
    } else if (sortBy === 'featured') {
      sorted.sort((a, b) => Number(b.produk_unggulan) - Number(a.produk_unggulan));
    } else {
      sorted.sort((a, b) => b.tanggal_dibuat.localeCompare(a.tanggal_dibuat));
    }
    return sorted;
  }, [allProducts, debouncedQuery, selectedCategory, sortBy]);

  const categoryMap = useMemo(() => new Map(categories.map((c) => [c.kategori_id, c])), [categories]);
  const totalPages = Math.max(1, Math.ceil(products.length / pageSize));
  const pagedProducts = products.slice((page - 1) * pageSize, page * pageSize);

  const handleQuickBuy = (product: ProductRecord) => {
    const firstVar = product.variasi && product.variasi.length > 0 ? product.variasi[0] : undefined;
    buyNow(product, firstVar, 1);
    onGoCheckout();
  };

  return (
    <div className="w-full min-w-0">
      {/* Hero Section — Deep Navy & Royal Blue Architectural Showcase */}
      <section className="relative overflow-x-clip bg-gradient-to-br from-[#021244] via-[#062375] to-[#033EDD] text-white">
        <HeroOrnaments />
        {/* Subtle ambient geometric depth */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_18%_20%,rgba(59,130,246,0.28),transparent_48%),radial-gradient(circle_at_85%_80%,rgba(2,18,68,0.65),transparent_55%)]"
        />

        <div className="relative w-full px-4 sm:px-6 lg:px-10 xl:px-14 py-8 sm:py-12 lg:py-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 lg:gap-10 items-center">
            {/* Left Copy */}
            <div className="lg:col-span-5 min-w-0 flex flex-col justify-center">
              <div className="inline-flex items-center gap-2 text-[11px] sm:text-xs font-bold tracking-wider uppercase text-[#FB923C] mb-3">
                <span className="w-2 h-2 rounded-full bg-[#F97316] shrink-0" aria-hidden="true" />
                <span>JALENKU INDONESIA · Marketplace Produk Digital</span>
              </div>
              <h1 className="text-2xl sm:text-4xl lg:text-[2.85rem] font-extrabold text-white tracking-tight leading-[1.12] text-balance font-display">
                Semua Kebutuhan Digitalmu, Ada di JALENKU!
              </h1>
              <p className="mt-4 text-sm sm:text-base text-blue-100/90 leading-relaxed max-w-xl">
                Belanja produk digital favoritmu dengan harga terjangkau, pembayaran via QRIS &amp; Virtual Account, serta konfirmasi pesanan cepat oleh admin.
              </p>

              <div className="mt-6 sm:mt-8 flex flex-wrap items-center gap-3">
                <button
                  onClick={() => {
                    const el = document.getElementById('katalog-section');
                    el?.scrollIntoView({ behavior: 'smooth' });
                  }}
                  className="inline-flex items-center justify-center gap-2 px-5 sm:px-6 py-3 rounded-xl bg-gradient-to-r from-[#F97316] to-[#EA580C] hover:from-[#FB923C] hover:to-[#F97316] text-white text-sm font-bold shadow-lg shadow-orange-950/35 transition-all whitespace-nowrap"
                >
                  Belanja Sekarang
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  onClick={() => onNavigate('products')}
                  className="inline-flex items-center justify-center gap-2 px-5 sm:px-6 py-3 rounded-xl bg-white text-[#041954] hover:bg-blue-50 text-sm font-bold shadow-md transition-colors whitespace-nowrap"
                >
                  Lihat Semua Katalog
                </button>
              </div>

              <div className="mt-5 inline-flex items-center gap-2 text-xs text-blue-100/90">
                <Clock className="w-4 h-4 text-[#FB923C] shrink-0" />
                <span>
                  <strong className="text-white font-semibold">Jam Operasional:</strong> {operationalHours}
                </span>
              </div>
            </div>

            {/* Right Auto-Sliding Multi-Image Hero Banner */}
            <div className="lg:col-span-7 min-w-0 w-full">
              {loading && bannerRecords === undefined ? (
                <div
                  aria-busy="true"
                  aria-label="Memuat banner toko"
                  className="relative w-full aspect-[16/10] sm:aspect-[16/9] overflow-hidden rounded-2xl border border-white/15 bg-[#021038] shadow-2xl shadow-blue-950/50 animate-pulse"
                >
                  <div className="absolute inset-0 bg-gradient-to-br from-[#021244] via-[#07267D]/70 to-[#033EDD]/40" />
                  <div className="absolute inset-0 flex flex-col justify-end p-4 sm:p-6 lg:p-7 gap-2.5">
                    <div className="h-3 w-28 rounded bg-white/15" />
                    <div className="h-6 w-2/3 rounded bg-white/20" />
                    <div className="h-4 w-1/2 rounded bg-white/10" />
                  </div>
                </div>
              ) : slides.length === 0 ? (
                <div className="relative w-full aspect-[16/10] sm:aspect-[16/9] overflow-hidden rounded-2xl border border-white/15 bg-gradient-to-br from-[#021244] via-[#07267D] to-[#033EDD] shadow-2xl shadow-blue-950/50 flex flex-col justify-between p-5 sm:p-7 lg:p-8">
                  <div className="flex items-center gap-3">
                    <StoreLogo src={appConfig?.logoUrl} alt={appConfig?.appName || 'JALENKU INDONESIA'} size="lg" />
                    <div>
                      <div className="text-[11px] font-bold uppercase tracking-wider text-[#FB923C]">
                        Marketplace Digital Terpercaya
                      </div>
                      <div className="text-base sm:text-lg font-extrabold text-white font-display">
                        {appConfig?.appName || 'JALENKU INDONESIA'}
                      </div>
                    </div>
                  </div>
                  <div className="max-w-lg">
                    <h2 className="text-lg sm:text-2xl font-bold text-white leading-snug font-display">
                      {appConfig?.tagline || 'Pusat Pembelian Produk Digital Murah, Mudah, Cepat, dan Terpercaya.'}
                    </h2>
                    <p className="mt-2 text-xs sm:text-sm text-blue-100/85">
                      Top up game, voucher digital, aplikasi premium, &amp; layanan streaming dengan proses verifikasi cepat.
                    </p>
                  </div>
                </div>
              ) : (
                <div
                  className="relative w-full overflow-hidden rounded-2xl border border-white/15 bg-[#021038] shadow-2xl shadow-blue-950/50"
                  onMouseEnter={() => setCarouselPaused(true)}
                  onMouseLeave={() => setCarouselPaused(false)}
                  onFocus={() => setCarouselPaused(true)}
                  onBlur={() => setCarouselPaused(false)}
                  onTouchStart={(e) => {
                    setCarouselPaused(true);
                    touchStartX.current = e.touches[0]?.clientX ?? null;
                  }}
                  onTouchEnd={(e) => {
                    const startX = touchStartX.current;
                    const endX = e.changedTouches[0]?.clientX ?? null;
                    if (startX !== null && endX !== null) {
                      const diff = startX - endX;
                      if (Math.abs(diff) > 40) {
                        if (diff > 0) nextSlide();
                        else prevSlide();
                      }
                    }
                    touchStartX.current = null;
                    setCarouselPaused(false);
                  }}
                  role="region"
                  aria-roledescription="carousel"
                  aria-label="Banner Promosi Produk Digital JALENKU"
                >
                  <div
                    className="flex transition-transform duration-700 ease-out will-change-transform"
                    style={{ transform: `translate3d(-${safeActiveSlide * 100}%, 0, 0)` }}
                  >
                    {slides.map((slide) => {
                      const failKey = `${slide.banner_id}:${slide.src}`;
                      const resolvedSrc = resolveDisplayImageUrl(slide.src, 'w1600');
                      return (
                        <div
                          key={slide.banner_id}
                          className="w-full shrink-0 relative aspect-[16/10] sm:aspect-[16/9] bg-gradient-to-br from-[#021244] via-[#07267D] to-[#033EDD]"
                        >
                          {!failedSlides[failKey] && resolvedSrc ? (
                            <img
                              src={resolvedSrc}
                              alt={slide.alt}
                              referrerPolicy="no-referrer"
                              onError={() => setFailedSlides((prev) => ({ ...prev, [failKey]: true }))}
                              className="w-full h-full object-cover select-none"
                              draggable={false}
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center p-6 text-blue-200/70">
                              <Sparkles className="w-12 h-12" />
                            </div>
                          )}

                          {/* Contrast Scrim & Slide Caption */}
                          <div className="absolute inset-0 bg-gradient-to-t from-[#020E36]/95 via-[#020E36]/35 to-transparent flex flex-col justify-end p-4 sm:p-6 lg:p-7">
                            <div className="max-w-lg">
                              <div className="text-[10px] sm:text-xs font-bold uppercase tracking-wider text-[#FB923C]">
                                {slide.eyebrow}
                              </div>
                              <h2 className="mt-1 text-base sm:text-xl lg:text-2xl font-bold text-white leading-snug font-display">
                                {slide.title}
                              </h2>
                              <p className="mt-1 text-xs sm:text-sm text-blue-100/90 line-clamp-2">
                                {slide.subtitle}
                              </p>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Prev / Next Controls */}
                  {slides.length > 1 && (
                    <>
                      <button
                        type="button"
                        onClick={prevSlide}
                        aria-label="Banner sebelumnya"
                        className="absolute left-2.5 sm:left-3 top-1/2 -translate-y-1/2 w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-[#021244]/75 hover:bg-[#021244] text-white border border-white/20 flex items-center justify-center backdrop-blur-xs transition-colors"
                      >
                        <ChevronLeft className="w-4 h-4 sm:w-5 sm:h-5" />
                      </button>
                      <button
                        type="button"
                        onClick={nextSlide}
                        aria-label="Banner berikutnya"
                        className="absolute right-2.5 sm:right-3 top-1/2 -translate-y-1/2 w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-[#021244]/75 hover:bg-[#021244] text-white border border-white/20 flex items-center justify-center backdrop-blur-xs transition-colors"
                      >
                        <ChevronRight className="w-4 h-4 sm:w-5 sm:h-5" />
                      </button>
                    </>
                  )}

                  {/* Slide Counter & Progress Bars */}
                  <div className="absolute bottom-3.5 right-3.5 sm:bottom-5 sm:right-5 flex items-center gap-2 z-10">
                    <div className="flex items-center gap-1.5 bg-[#021244]/75 backdrop-blur-xs px-2.5 py-1.5 rounded-xl border border-white/15">
                      {slides.map((s, idx) => (
                        <button
                          key={s.banner_id}
                          type="button"
                          onClick={() => goToSlide(idx)}
                          aria-label={`Pilih banner ${idx + 1}`}
                          className={`h-1.5 rounded-full transition-all duration-300 ${
                            safeActiveSlide === idx ? 'w-6 bg-[#F97316]' : 'w-2 bg-white/40 hover:bg-white/70'
                          }`}
                        />
                      ))}
                    </div>
                    <span className="hidden sm:inline-block text-[11px] font-semibold text-blue-100 bg-[#021244]/75 px-2.5 py-1 rounded-xl border border-white/15 tabular-nums">
                      {safeActiveSlide + 1} / {slides.length}
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* 5 Keunggulan Strip anchored inside Hero */}
          <div className="mt-8 sm:mt-10 pt-6 sm:pt-8 border-t border-white/15 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
            {[
              { icon: Wallet, title: 'Harga bersahabat', desc: 'Kompetitif & promo transparan', orange: false },
              { icon: Zap, title: 'Pembayaran lengkap', desc: 'QRIS, VA, & e-Wallet via Midtrans', orange: true },
              { icon: ShieldCheck, title: 'Transaksi terverifikasi', desc: 'Konfirmasi langsung oleh Admin', orange: false },
              { icon: Award, title: 'Poin setiap pembelian', desc: 'Tukar voucher potongan harga', orange: true },
              { icon: Clock, title: 'Jam Operasional', desc: operationalHours, orange: false },
            ].map((item) => (
              <div
                key={item.title}
                className="flex items-start gap-3 p-3.5 rounded-xl bg-white/10 border border-white/15 backdrop-blur-xs min-w-0"
              >
                <div
                  className={`p-2 rounded-lg shrink-0 ${
                    item.orange
                      ? 'bg-[#F97316]/25 border border-orange-400/35 text-[#FB923C]'
                      : 'bg-[#021244]/60 border border-blue-400/20 text-blue-200'
                  }`}
                >
                  <item.icon className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-white leading-snug">{item.title}</div>
                  <div className="text-xs text-blue-100/80 mt-0.5 leading-snug">{item.desc}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>
      <HeroBottomWave />

      {/* Catalog Section */}
      <section id="katalog-section" className="relative overflow-x-clip">
        <CatalogCornerOrnaments />
        <div className="relative w-full px-4 sm:px-6 lg:px-10 xl:px-14 py-10 sm:py-14">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 mb-6 lg:mb-8">
            <div className="min-w-0">
              <div className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-[#EA580C] dark:text-[#FB923C]">
                <span className="w-1.5 h-1.5 rotate-45 bg-[#F97316] inline-block" aria-hidden="true" />
                <span>Pilihan Terbaik</span>
              </div>
              <h2 className="text-2xl sm:text-3xl font-bold text-[#041954] dark:text-white font-display mt-1">
                Katalog Produk Digital
              </h2>
              <AccentUnderline className="mt-2 mb-2.5" />
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Pilih layanan digital terbaik dengan stok terverifikasi langsung dari database toko.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row sm:flex-wrap gap-3 w-full lg:w-auto">
              <div className="relative w-full sm:flex-1 sm:min-w-[200px] lg:flex-none lg:w-64">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Cari produk digital..."
                  className="w-full pl-10 pr-4 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-blue-900/70 bg-white dark:bg-[#091536] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <select
                value={sortBy}
                onChange={(e) => {
                  setSortBy(e.target.value);
                  setPage(1);
                }}
                aria-label="Urutkan produk"
                className="w-full sm:w-auto px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-blue-900/70 bg-white dark:bg-[#091536] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="featured">Produk Rekomendasi</option>
                <option value="latest">Produk Terbaru</option>
                <option value="bestseller">Produk Terlaris</option>
                <option value="price_asc">Harga Terendah</option>
                <option value="price_desc">Harga Tertinggi</option>
              </select>

              <select
                value={selectedCategory}
                onChange={(e) => {
                  setSelectedCategory(e.target.value);
                  setPage(1);
                }}
                aria-label="Filter kategori produk"
                className="lg:hidden w-full sm:w-auto px-3.5 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-blue-900/70 bg-white dark:bg-[#091536] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="ALL">Semua Kategori</option>
                {categories.map((cat) => (
                  <option key={cat.kategori_id} value={cat.kategori_id}>
                    {cat.nama_kategori}
                  </option>
                ))}
              </select>
            </div>
          </div>

        <div className="hidden lg:flex flex-wrap items-center gap-2 mb-8">
          <button
            onClick={() => {
              setSelectedCategory('ALL');
              setPage(1);
            }}
            className={`px-3.5 py-2 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 transition-colors ${
              selectedCategory === 'ALL'
                ? 'bg-gradient-to-r from-[#033EDD] to-[#022488] text-white border-b-2 border-[#F97316] shadow-xs shadow-blue-900/20'
                : 'bg-white dark:bg-[#091536] border border-slate-200 dark:border-blue-900/60 text-slate-700 dark:text-slate-200 hover:border-orange-400 dark:hover:border-orange-500/70'
            }`}
          >
            Semua Kategori
          </button>
          {categories.map((cat) => (
            <button
              key={cat.kategori_id}
              onClick={() => {
                setSelectedCategory(cat.kategori_id);
                setPage(1);
              }}
              className={`px-3.5 py-2 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 transition-colors ${
                selectedCategory === cat.kategori_id
                  ? 'bg-gradient-to-r from-[#033EDD] to-[#022488] text-white border-b-2 border-[#F97316] shadow-xs shadow-blue-900/20'
                  : 'bg-white dark:bg-[#091536] border border-slate-200 dark:border-blue-900/60 text-slate-700 dark:text-slate-200 hover:border-orange-400 dark:hover:border-orange-500/70'
              }`}
            >
              {cat.nama_kategori}
            </button>
          ))}
        </div>

        {/* Product Grid */}
        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-6">
            {Array.from({ length: 8 }).map((_, idx) => (
              <div
                key={idx}
                className="bg-white dark:bg-[#091536] border border-slate-200 dark:border-blue-900/60 rounded-2xl overflow-hidden animate-pulse"
              >
                <div className="aspect-[4/3] bg-slate-200 dark:bg-blue-950/60" />
                <div className="p-5 space-y-3">
                  <div className="h-3 bg-slate-200 dark:bg-blue-900/50 rounded w-1/3" />
                  <div className="h-5 bg-slate-200 dark:bg-blue-900/50 rounded w-3/4" />
                  <div className="h-4 bg-slate-200 dark:bg-blue-900/50 rounded w-1/2" />
                </div>
              </div>
            ))}
          </div>
        ) : pagedProducts.length === 0 ? (
          <div className="bg-white dark:bg-[#091536] border border-slate-200 dark:border-blue-900/60 rounded-2xl p-8 sm:p-12 text-center">
            <p className="text-base font-semibold text-[#041954] dark:text-white">
              Produk tidak ditemukan
            </p>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
              Coba kata kunci lain atau pilih kategori berbeda.
            </p>
            <button
              onClick={() => {
                setSearchInput('');
                setSelectedCategory('ALL');
              }}
              className="mt-4 px-4 py-2 text-xs font-semibold rounded-lg bg-[#033EDD] text-white"
            >
              Reset Filter
            </button>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-6">
              {pagedProducts.map((prod) => (
                <ProductCard
                  key={prod.product_id}
                  product={prod}
                  category={categoryMap.get(prod.kategori_id)}
                  onDetail={onSelectProduct}
                  onBuy={handleQuickBuy}
                />
              ))}
            </div>

            {totalPages > 1 && (
              <div className="mt-10 flex items-center justify-center gap-2">
                <button
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                  aria-label="Halaman sebelumnya"
                  className="p-2 rounded-lg border border-slate-200 dark:border-blue-900/60 bg-white dark:bg-[#091536] disabled:opacity-40"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="px-4 text-xs font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
                  Halaman {page} dari {totalPages}
                </span>
                <button
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => p + 1)}
                  aria-label="Halaman berikutnya"
                  className="p-2 rounded-lg border border-slate-200 dark:border-blue-900/60 bg-white dark:bg-[#091536] disabled:opacity-40"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </>
        )}
        </div>
      </section>

      {/* Section 3: Cara Transaksi Cepat & Aman */}
      <section className="w-full px-4 sm:px-6 lg:px-10 xl:px-14 pb-12 sm:pb-16">
        <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#041954] via-[#062375] to-[#033EDD] text-white p-6 sm:p-10 border border-blue-800/60 shadow-xl shadow-blue-950/15">
          {/* Decorative geometric grid & corner glow inside CTA card */}
          <div
            aria-hidden="true"
            className="pointer-events-none select-none absolute -top-16 -right-16 w-64 h-64 rounded-full border border-blue-300/15"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none select-none absolute -bottom-20 -left-16 w-56 h-56 rounded-full border border-orange-400/30"
          />
          <div className="relative flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
            <div className="min-w-0">
              <div className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-[#FB923C]">
                <span className="w-1.5 h-1.5 rotate-45 bg-[#F97316] inline-block" aria-hidden="true" />
                <span>Alur Pembelian Mudah</span>
              </div>
              <h2 className="text-xl sm:text-2xl font-bold font-display mt-1">
                3 Langkah Cepat Terima Produk Digitalmu
              </h2>
            </div>
            <button
              onClick={() => onNavigate('how-to-buy')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#FB923C] hover:text-orange-200 self-start md:self-auto whitespace-nowrap"
            >
              Panduan Lengkap
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-6">
            {[
              {
                step: '01',
                icon: Sparkles,
                title: 'Pilih Produk & Klik Beli',
                desc: 'Langsung menuju halaman checkout sesuai kategori produk tanpa perlu repot.',
              },
              {
                step: '02',
                icon: CreditCard,
                title: 'Bayar via Midtrans',
                desc: 'Dukung QRIS, GoPay, OVO, DANA, ShopeePay, hingga Virtual Account bank besar.',
              },
              {
                step: '03',
                icon: CheckCircle2,
                title: 'Konfirmasi Admin & Poin',
                desc: 'Admin mengonfirmasi pesanan Anda lalu rincian & catatan dikirim ke akun dan email.',
              },
            ].map((card) => (
              <div
                key={card.step}
                className="rounded-xl bg-[#021244]/55 border border-white/15 hover:border-orange-400/40 transition-colors p-5 flex flex-col justify-between gap-3"
              >
                <div className="flex items-center justify-between">
                  <div className="w-9 h-9 rounded-lg bg-gradient-to-br from-[#F97316] to-[#EA580C] border border-white/20 flex items-center justify-center text-white shadow-sm">
                    <card.icon className="w-4 h-4" />
                  </div>
                  <span className="text-xs font-extrabold tracking-widest text-[#FB923C] tabular-nums">
                    {card.step}
                  </span>
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-white">{card.title}</h3>
                  <p className="text-xs sm:text-sm text-blue-100/85 mt-1 leading-relaxed">{card.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
