import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ThemeProvider } from './contexts/ThemeContext';
import { ToastProvider } from './contexts/ToastContext';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { CartProvider } from './contexts/CartContext';
import { Navbar, Footer, type AppRoute } from './components/Navbar';
import { AuthModal } from './components/AuthModal';
import { CartDrawer } from './components/CartDrawer';
import { ProductShareModal } from './components/ProductShareModal';
import { WhatsAppSupportBubble } from './components/WhatsAppSupportBubble';
import { ButtonClickSpinner } from './components/ButtonClickSpinner';
import {
  OfflineIndicator,
  PWAInstallButton,
  PushNotificationButton,
  PushPermissionPrompt,
} from './components/PWAPushControls';
import { HomePage } from './pages/HomePage';
import { CatalogPage } from './pages/CatalogPage';
import { ProductDetailPage } from './pages/ProductDetailPage';
import { CheckoutPage } from './pages/CheckoutPage';
import { CustomerDashboard } from './pages/CustomerDashboard';
import { AdminDashboard } from './pages/AdminDashboard';
import { InfoPages } from './pages/InfoPages';
import { apiRequest } from './services/api';
import { fetchStorefrontBootstrap, readCachedStorefront } from './services/storeCache';
import { getStoreShareSlug } from './utils/productShare';
import type { CategoryRecord, ProductRecord } from './types';

const DEFAULT_LOGO_PATH = '/assets/aistudio/Jalenku_Chat_Bubble_Logo_fa183cd9.png';

const ROUTE_TITLES: Record<AppRoute, string> = {
  home: 'Beranda Utama',
  products: 'Semua Produk Digital',
  categories: 'Kategori Produk',
  'product-detail': 'Detail Produk',
  checkout: 'Checkout Pesanan',
  dashboard: 'Dashboard Pelanggan',
  admin: 'Dashboard Admin',
  about: 'Tentang Kami',
  'how-to-buy': 'Cara Pembelian',
  terms: 'Syarat & Ketentuan',
  privacy: 'Kebijakan Privasi',
  help: 'Pusat Bantuan',
  contact: 'Hubungi Kami',
};

const INFO_ROUTES: AppRoute[] = ['about', 'how-to-buy', 'terms', 'privacy', 'help', 'contact'];

function getRoutePageTitle(route: AppRoute, subLabel?: string): string {
  const base = ROUTE_TITLES[route] || 'Marketplace Digital';
  return subLabel ? `${subLabel} · ${base} — JALENKU INDONESIA` : `${base} — JALENKU INDONESIA`;
}

function buildRouteUrl(
  route: AppRoute,
  params: Record<string, string> = {},
  product?: ProductRecord | null,
  storeName?: string
): string {
  if (route === 'home') return '/';
  if (route === 'products' || route === 'categories') {
    const base = route === 'categories' ? '/categories' : '/products';
    if (params.category && params.category !== 'ALL') {
      return `${base}?category=${encodeURIComponent(params.category)}`;
    }
    return base;
  }
  if (route === 'product-detail') {
    const slugOrId = product?.slug || product?.product_id || params.slug || '';
    const storeSlug = getStoreShareSlug(storeName);
    return slugOrId ? `/${storeSlug}/${encodeURIComponent(slugOrId)}` : '/products';
  }
  if (route === 'checkout') return '/checkout';
  if (route === 'dashboard') {
    const tab = params.tab || 'overview';
    return `/dashboard?tab=${encodeURIComponent(tab)}`;
  }
  if (route === 'admin') {
    const tab = params.tab || 'overview';
    return `/admin?tab=${encodeURIComponent(tab)}`;
  }
  if (INFO_ROUTES.includes(route)) return `/${route}`;
  return '/';
}

const RESERVED_TOP_SEGMENTS = new Set([
  'api',
  'assets',
  'src',
  'products',
  'categories',
  'checkout',
  'dashboard',
  'admin',
  ...INFO_ROUTES,
]);

function parseLocationState(pathname: string, search: string): {
  route: AppRoute;
  params: Record<string, string>;
  productSlug?: string;
} {
  const cleanPath = pathname.replace(/\/+$/, '') || '/';
  const sp = new URLSearchParams(search);
  const params: Record<string, string> = {};
  sp.forEach((v, k) => {
    params[k] = v;
  });

  if (cleanPath.startsWith('/products/')) {
    const slugPart = decodeURIComponent(cleanPath.slice('/products/'.length));
    if (slugPart) {
      return {
        route: 'product-detail',
        params: { ...params, slug: slugPart },
        productSlug: slugPart,
      };
    }
  }
  if (cleanPath === '/products') return { route: 'products', params };
  if (cleanPath === '/categories') return { route: 'categories', params };
  if (cleanPath === '/checkout') return { route: 'checkout', params };
  if (cleanPath === '/dashboard') return { route: 'dashboard', params };
  if (cleanPath === '/admin') return { route: 'admin', params };

  const segment = cleanPath.slice(1) as AppRoute;
  if (INFO_ROUTES.includes(segment)) {
    return { route: segment, params };
  }

  const segments = cleanPath.split('/').filter(Boolean);
  if (segments.length >= 2 && !RESERVED_TOP_SEGMENTS.has(segments[0].toLowerCase())) {
    const slugPart = decodeURIComponent(segments[1]);
    if (slugPart) {
      return {
        route: 'product-detail',
        params: { ...params, slug: slugPart },
        productSlug: slugPart,
      };
    }
  }

  return { route: 'home', params };
}

function AppShell() {
  const { appConfig, user, openAuthModal, authModalOpen } = useAuth();
  const initialLoc = React.useMemo(
    () => parseLocationState(window.location.pathname, window.location.search),
    []
  );

  const [route, setRoute] = useState<AppRoute>(initialLoc.route);
  const [routeParams, setRouteParams] = useState<Record<string, string>>(initialLoc.params);
  const [selectedProduct, setSelectedProduct] = useState<ProductRecord | null>(null);
  const [categories, setCategories] = useState<CategoryRecord[]>(() => readCachedStorefront()?.categories || []);
  const [routeSubLabel, setRouteSubLabel] = useState<string | undefined>(undefined);

  const routeRef = useRef<AppRoute>(route);
  routeRef.current = route;

  // Keep browser favicon synchronized with store logo (preserve static apple-touch-icon PNG)
  useEffect(() => {
    const iconUrl = (appConfig?.logoUrl || '').trim() || DEFAULT_LOGO_PATH;
    ['app-favicon', 'app-shortcut-icon'].forEach((id) => {
      const el = document.getElementById(id) as HTMLLinkElement | null;
      if (el && el.href !== iconUrl) {
        el.href = iconUrl;
      }
    });
  }, [appConfig?.logoUrl]);

  // Synchronize document.title with active page tag
  const activeSubLabel =
    route === 'product-detail' && selectedProduct
      ? selectedProduct.nama_produk
      : routeSubLabel;

  useEffect(() => {
    document.title = getRoutePageTitle(route, activeSubLabel);
  }, [route, activeSubLabel]);

  useEffect(() => {
    fetchStorefrontBootstrap()
      .then((res) => setCategories(res.categories))
      .catch(() => {});
  }, []);

  // Hydrate direct product detail links (/products/<slug>)
  useEffect(() => {
    if (route !== 'product-detail') return;
    const slugOrId = routeParams.slug;
    if (!slugOrId) return;
    if (
      selectedProduct &&
      (selectedProduct.slug === slugOrId || selectedProduct.product_id === slugOrId)
    ) {
      return;
    }

    let active = true;
    if (selectedProduct) {
      setSelectedProduct(null);
    }
    apiRequest<{ product: ProductRecord }>(`/api/products/${encodeURIComponent(slugOrId)}`)
      .then((res) => {
        if (!active) return;
        setSelectedProduct(res.product);
      })
      .catch(() => {
        if (!active) return;
        setRoute('products');
        setRouteParams({});
        window.history.replaceState({}, '', '/products');
      });

    return () => {
      active = false;
    };
  }, [route, routeParams.slug, selectedProduct]);

  // Handle browser Back / Forward navigation
  useEffect(() => {
    const onPopState = () => {
      const parsed = parseLocationState(window.location.pathname, window.location.search);
      setRoute(parsed.route);
      setRouteParams(parsed.params);
      setRouteSubLabel(undefined);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = (
    nextRoute: AppRoute,
    params: Record<string, string> = {},
    productOverride?: ProductRecord | null
  ) => {
    setRoute(nextRoute);
    setRouteParams(params);
    setRouteSubLabel(undefined);

    const nextUrl = buildRouteUrl(nextRoute, params, productOverride, appConfig?.appName);
    const currentUrl = window.location.pathname + window.location.search;
    if (nextUrl !== currentUrl) {
      window.history.pushState({}, '', nextUrl);
    }

    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSelectProduct = (product: ProductRecord) => {
    setSelectedProduct(product);
    navigate('product-detail', { slug: product.slug || product.product_id }, product);
  };

  const handleCatalogTagChange = useCallback(
    (categoryId: string, categoryLabel?: string) => {
      setRouteSubLabel(categoryLabel);
      const currentRoute = routeRef.current;
      if (currentRoute !== 'products' && currentRoute !== 'categories') return;

      const nextParams: Record<string, string> =
        categoryId && categoryId !== 'ALL' ? { category: categoryId } : {};
      setRouteParams((prev) =>
        prev.category === nextParams.category ? prev : nextParams
      );

      const nextUrl = buildRouteUrl(currentRoute, nextParams);
      const currentUrl = window.location.pathname + window.location.search;
      if (nextUrl !== currentUrl) {
        window.history.replaceState({}, '', nextUrl);
      }
    },
    []
  );

  const handleDashboardTabChange = useCallback((tabId: string, tabLabel: string) => {
    setRouteSubLabel(tabLabel);
    if (routeRef.current !== 'dashboard') return;

    const nextParams = { tab: tabId };
    setRouteParams((prev) => (prev.tab === tabId ? prev : nextParams));

    const nextUrl = buildRouteUrl('dashboard', nextParams);
    const currentUrl = window.location.pathname + window.location.search;
    if (nextUrl !== currentUrl) {
      window.history.replaceState({}, '', nextUrl);
    }
  }, []);

  const handleAdminMenuChange = useCallback((menuId: string, menuLabel: string) => {
    setRouteSubLabel(menuLabel);
    if (routeRef.current !== 'admin') return;

    const nextParams = { tab: menuId };
    setRouteParams((prev) => (prev.tab === menuId ? prev : nextParams));

    const nextUrl = buildRouteUrl('admin', nextParams);
    const currentUrl = window.location.pathname + window.location.search;
    if (nextUrl !== currentUrl) {
      window.history.replaceState({}, '', nextUrl);
    }
  }, []);

  if (appConfig?.maintenanceMode && user?.role !== 'admin') {
    const maintenanceNote = (appConfig?.storeStatusNote || '').trim();
    return (
      <>
        <ButtonClickSpinner />
        <OfflineIndicator />
        <div className="min-h-screen flex items-center justify-center p-6 bg-slate-50 dark:bg-slate-950">
          <div className="max-w-md w-full bg-white dark:bg-[#091536] border border-slate-200 dark:border-blue-900/60 rounded-2xl p-7 text-center space-y-5 shadow-xl">
            <img
              src={(appConfig?.logoUrl || '').trim() || DEFAULT_LOGO_PATH}
              alt={appConfig?.appName || 'JALENKU INDONESIA'}
              className="w-14 h-14 rounded-2xl mx-auto object-cover border border-slate-200 dark:border-blue-800/60"
            />
            <div>
              <h1 className="text-xl font-bold text-[#041954] dark:text-white font-display">
                JALENKU INDONESIA — Pemeliharaan Sistem
              </h1>
              <p className="text-sm text-slate-600 dark:text-slate-300 mt-2 leading-relaxed">
                {maintenanceNote ||
                  'Toko sedang dalam pembaruan berkala. Silakan aktifkan notifikasi agar langsung mendapat popup saat toko kembali buka.'}
              </p>
            </div>

            <PushNotificationButton
              variant="banner"
              label="Aktifkan Notif Saat Toko Buka Kembali"
            />

            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              <PWAInstallButton />
              <button
                type="button"
                onClick={openAuthModal}
                className="text-xs font-semibold text-slate-500 hover:text-[#033EDD] dark:text-slate-400 dark:hover:text-blue-300 underline-offset-4 hover:underline"
              >
                Masuk sebagai Admin
              </button>
            </div>
          </div>
        </div>
        <AuthModal />
      </>
    );
  }

  const categoryName =
    categories.find((c) => c.kategori_id === selectedProduct?.kategori_id)?.nama_kategori || 'Produk Digital';

  return (
    <>
      <ButtonClickSpinner />
      <OfflineIndicator />
      <div
        className={`min-h-screen w-full min-w-0 overflow-x-clip flex flex-col bg-slate-50 dark:bg-[#050C24] text-slate-900 dark:text-slate-100 ${
          route !== 'admin' ? 'jalenku-bg-ornament' : ''
        }`}
      >
        <Navbar currentRoute={route} onNavigate={navigate} />

        <main className="flex-1 w-full min-w-0">
          {route === 'home' && (
            <HomePage
              onNavigate={navigate}
              onSelectProduct={handleSelectProduct}
              onGoCheckout={() => navigate('checkout')}
            />
          )}
          {(route === 'products' || route === 'categories') && (
            <CatalogPage
              initialMode={route === 'categories' ? 'categories' : 'products'}
              initialCategory={routeParams.category || 'ALL'}
              onSelectProduct={handleSelectProduct}
              onGoCheckout={() => navigate('checkout')}
              onActiveCategoryChange={handleCatalogTagChange}
            />
          )}
          {route === 'product-detail' && selectedProduct && (
            <ProductDetailPage
              key={selectedProduct.product_id}
              product={selectedProduct}
              categoryName={categoryName}
              onBack={() => navigate('products')}
              onGoCheckout={() => navigate('checkout')}
            />
          )}
          {route === 'product-detail' && !selectedProduct && (
            <div className="w-full px-4 sm:px-6 lg:px-10 xl:px-14 py-12">
              <div className="h-80 rounded-2xl bg-slate-200 dark:bg-[#091536] animate-pulse" />
            </div>
          )}
          {route === 'checkout' && (
            <CheckoutPage
              onComplete={() => navigate('dashboard', { tab: 'orders' })}
              onBrowseCatalog={() => navigate('products')}
            />
          )}
          {route === 'dashboard' && (
            <CustomerDashboard
              initialTab={routeParams.tab}
              onActiveTabChange={handleDashboardTabChange}
              onLoggedOut={() => navigate('home')}
            />
          )}
          {route === 'admin' && (
            <AdminDashboard
              initialMenu={routeParams.tab}
              onBackToStore={() => navigate('home')}
              onActiveMenuChange={handleAdminMenuChange}
            />
          )}
          {(route === 'about' ||
            route === 'how-to-buy' ||
            route === 'terms' ||
            route === 'privacy' ||
            route === 'help' ||
            route === 'contact') && <InfoPages route={route} onNavigate={navigate} />}
        </main>

        {route !== 'admin' && <Footer onNavigate={navigate} />}
        {route !== 'admin' && <WhatsAppSupportBubble />}

        <CartDrawer onCheckout={() => navigate('checkout')} />
        <ProductShareModal />
        <PushPermissionPrompt suppressed={authModalOpen} />
        <AuthModal />
      </div>
    </>
  );
}

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  componentDidCatch() {
    // Handled gracefully by fallback UI
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen w-full flex items-center justify-center p-6 bg-slate-50 dark:bg-[#050C24]">
          <div className="max-w-md w-full bg-white dark:bg-[#091536] border border-slate-200 dark:border-blue-900/60 rounded-2xl p-8 text-center shadow-xl">
            <h1 className="text-lg font-bold text-[#041954] dark:text-white font-display">
              Terjadi Gangguan Tampilan
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300 mt-2 mb-6">
              Halaman mengalami pembaruan status. Klik tombol di bawah untuk kembali ke beranda toko.
            </p>
            <button
              type="button"
              onClick={() => {
                window.history.replaceState({}, '', '/');
                window.location.href = '/';
              }}
              className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#033EDD] to-[#041954] text-white text-sm font-semibold"
            >
              Kembali ke Beranda
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  return (
    <AppErrorBoundary>
      <ThemeProvider>
        <ToastProvider>
          <AuthProvider>
            <CartProvider>
              <AppShell />
            </CartProvider>
          </AuthProvider>
        </ToastProvider>
      </ThemeProvider>
    </AppErrorBoundary>
  );
}
