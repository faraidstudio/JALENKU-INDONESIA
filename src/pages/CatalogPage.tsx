import React, { useEffect, useMemo, useState } from 'react';
import { Search, ChevronLeft, ChevronRight } from 'lucide-react';
import { apiRequest } from '../services/api';
import type { CategoryRecord, ProductRecord } from '../types';
import { ProductCard } from '../components/ProductCard';
import { useCart } from '../contexts/CartContext';
import { useToast } from '../contexts/ToastContext';
import { AccentUnderline, CatalogCornerOrnaments } from '../components/DecorativeOrnaments';

interface CatalogPageProps {
  initialMode: 'products' | 'categories';
  initialCategory?: string;
  onSelectProduct: (product: ProductRecord) => void;
  onGoCheckout: () => void;
  onActiveCategoryChange?: (categoryId: string, categoryLabel?: string) => void;
}

export function CatalogPage({
  initialMode,
  initialCategory = 'ALL',
  onSelectProduct,
  onGoCheckout,
  onActiveCategoryChange,
}: CatalogPageProps) {
  const { buyNow } = useCart();
  const { showToast } = useToast();

  const [categories, setCategories] = useState<CategoryRecord[]>([]);
  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedCategory, setSelectedCategory] = useState(initialCategory);
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [sortBy, setSortBy] = useState('latest');
  const [page, setPage] = useState(1);
  const pageSize = 12;

  useEffect(() => {
    setSelectedCategory(initialCategory);
  }, [initialCategory]);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebounced(search);
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      try {
        const [catRes, prodRes] = await Promise.all([
          apiRequest<{ categories: CategoryRecord[] }>('/api/categories'),
          apiRequest<{ products: ProductRecord[] }>(
            `/api/products?q=${encodeURIComponent(debounced)}&category=${encodeURIComponent(selectedCategory)}&sort=${encodeURIComponent(sortBy)}`
          ),
        ]);
        if (!active) return;
        setCategories(catRes.categories);
        setProducts(prodRes.products);
      } catch (err) {
        if (active) showToast(err instanceof Error ? err.message : 'Gagal memuat katalog', 'error');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [debounced, selectedCategory, sortBy, showToast]);

  const categoryMap = useMemo(() => new Map(categories.map((c) => [c.kategori_id, c])), [categories]);
  const totalPages = Math.max(1, Math.ceil(products.length / pageSize));
  const paged = products.slice((page - 1) * pageSize, page * pageSize);

  useEffect(() => {
    if (!onActiveCategoryChange) return;
    if (selectedCategory === 'ALL') {
      onActiveCategoryChange('ALL', undefined);
    } else {
      onActiveCategoryChange(selectedCategory, categoryMap.get(selectedCategory)?.nama_kategori);
    }
  }, [selectedCategory, categoryMap, onActiveCategoryChange]);

  return (
    <div className="relative overflow-x-clip">
      <CatalogCornerOrnaments />
      <div className="relative w-full px-4 sm:px-6 lg:px-10 xl:px-14 py-8 sm:py-10 space-y-6 min-w-0">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="min-w-0">
            <div className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-[#EA580C] dark:text-[#FB923C]">
              <span className="w-1.5 h-1.5 rotate-45 bg-[#F97316] inline-block" aria-hidden="true" />
              <span>Katalog JALENKU INDONESIA</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold text-[#041954] dark:text-white font-display mt-1">
              {selectedCategory === 'ALL'
                ? initialMode === 'categories'
                  ? 'Kategori & Katalog Produk'
                  : 'Semua Produk Digital'
                : categoryMap.get(selectedCategory)?.nama_kategori || 'Katalog Produk'}
            </h1>
            <AccentUnderline className="mt-2 mb-2" />
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 tabular-nums">
              {products.length} produk tersedia · Pilih kategori untuk memfilter langsung
            </p>
          </div>

        <div className="flex flex-col sm:flex-row gap-3 w-full md:w-auto">
          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari produk..."
              className="w-full pl-9 pr-4 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-blue-900/70 bg-white dark:bg-[#091536] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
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
            <option value="latest">Terbaru</option>
            <option value="bestseller">Terlaris</option>
            <option value="featured">Rekomendasi</option>
            <option value="price_asc">Harga Terendah</option>
            <option value="price_desc">Harga Tertinggi</option>
          </select>
        </div>
      </div>

      {/* Compact choice-only category filter without images */}
      <div className="flex flex-wrap items-center gap-2 pb-3 border-b border-slate-200 dark:border-blue-900/60">
        <button
          onClick={() => {
            setSelectedCategory('ALL');
            setPage(1);
          }}
          className={`px-3.5 py-2 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 transition-colors ${
            selectedCategory === 'ALL'
              ? 'bg-gradient-to-r from-[#033EDD] to-[#022488] text-white border-b-2 border-[#F97316]'
              : 'bg-white dark:bg-[#091536] border border-slate-200 dark:border-blue-900/60 text-slate-700 dark:text-slate-200 hover:border-orange-400 dark:hover:border-orange-500/70'
          }`}
        >
          Semua Kategori
        </button>
        {categories.map((c) => (
          <button
            key={c.kategori_id}
            onClick={() => {
              setSelectedCategory(c.kategori_id);
              setPage(1);
            }}
            className={`px-3.5 py-2 text-xs font-semibold rounded-lg whitespace-nowrap shrink-0 transition-colors ${
              selectedCategory === c.kategori_id
                ? 'bg-gradient-to-r from-[#033EDD] to-[#022488] text-white border-b-2 border-[#F97316]'
                : 'bg-white dark:bg-[#091536] border border-slate-200 dark:border-blue-900/60 text-slate-700 dark:text-slate-200 hover:border-orange-400 dark:hover:border-orange-500/70'
            }`}
          >
            {c.nama_kategori}
          </button>
        ))}
      </div>

      <div className="min-w-0">

        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-6">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="h-80 rounded-2xl bg-slate-200 dark:bg-[#091536] animate-pulse" />
            ))}
          </div>
        ) : paged.length === 0 ? (
          <div className="bg-white dark:bg-[#091536] border border-slate-200 dark:border-blue-900/60 rounded-2xl p-8 sm:p-12 text-center">
            <p className="text-sm font-semibold text-[#041954] dark:text-white">Tidak ada produk yang cocok.</p>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4 gap-6">
              {paged.map((p) => (
                <ProductCard
                  key={p.product_id}
                  product={p}
                  category={categoryMap.get(p.kategori_id)}
                  onDetail={onSelectProduct}
                  onBuy={(prod) => {
                    buyNow(prod, prod.variasi?.[0], 1);
                    onGoCheckout();
                  }}
                />
              ))}
            </div>

            {totalPages > 1 && (
              <div className="mt-8 flex items-center justify-center gap-2">
                <button
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                  className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span className="px-3 text-xs font-semibold tabular-nums">
                  {page} / {totalPages}
                </span>
                <button
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => p + 1)}
                  className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </>
        )}
      </div>
      </div>
    </div>
  );
}
