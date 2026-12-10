import { Router, type NextFunction, type Response } from 'express';
import multer from 'multer';
import { requireAdmin, type AuthedRequest } from '../middleware/auth.js';
import {
  appendSheetRow,
  appendSheetRows,
  clearSheetRows,
  DEFAULT_HERO_BANNERS,
  deleteBillingMetadata,
  deleteSheetRow,
  deleteSheetRowsWhere,
  enrichBillingWithMetadata,
  enrichOrdersWithMetadata,
  enrichProductsWithMetadata,
  getActiveSpreadsheetId,
  getBannersConfig,
  getEmailConfig,
  getSettingsMap,
  hasServiceAccountSheets,
  initializeDatabase,
  invalidateSheetCache,
  isSheetsConfigured,
  prefetchSheets,
  readSheet,
  saveBannersConfig,
  saveBillingMetadata,
  saveEmailConfig,
  saveProductWithMetadata,
  syncSheetsBidirectional,
  testSheetsConnection,
  upsertSheetRow,
  writeAllSheetRows,
} from '../services/googleSheets.js';
import {
  cleanupUnusedDriveFile,
  createFolderStructure,
  deleteFile,
  downloadDriveFile,
  extractDriveFileIdFromUrl,
  getActiveRootFolderId,
  hasServiceAccountDrive,
  isDriveConfigured,
  listDriveFiles,
  testDriveConnection,
  uploadFile,
  type DriveFolderName,
} from '../services/googleDrive.js';
import {
  applyCloudHydratedWorkspaceConfig,
  clearWorkspaceResourceConfig,
  extractGoogleResourceId,
  getRequestGoogleAccessToken,
  getRuntimeGasCredentials,
  getWorkspaceResourceConfig,
  getAppBaseUrl,
  getWorkspaceResourceOverrideState,
  isGasBridgeConfigured,
  saveWorkspaceResourceConfig,
  syncVerifiedAdminHeadersToRuntime,
} from '../services/workspaceContext.js';
import {
  ensureWorkspaceHydratedFromCloud,
  invalidateCloudHydrationCache,
  persistWorkspaceConfigToCloud,
} from '../services/cloudWorkspaceSync.js';
import { callGasWebApp } from '../services/gasBridge.js';
import {
  dispatchEmail,
  getEmailDiagnostics,
  getGasAdminView,
  processPendingEmailQueue,
  retryEmailQueueItem,
  saveGasAdminConfig,
  testGasConnection,
} from '../services/gasEmail.js';
import {
  cancelOrRefundOrderViaMidtrans,
  getMidtransAdminView,
  getMidtransTransactionStatus,
  saveMidtransAdminConfig,
  testMidtransCredentials,
} from '../services/midtrans.js';
import {
  createBillingRecord,
  generateBillingFromSubscriptions,
  normalizeTimeHhMm,
  resolveBillingEmailCta,
  runBillingReminderScheduler,
} from '../services/billing.js';
import { createNotification, recordAdminLog } from '../services/notifications.js';
import {
  broadcastStoreInfoPush,
  broadcastStoreStatusNotification,
  getVapidStatusForAdmin,
  registerDevicePushSubscription,
  sendPushToTarget,
  sendUserPushNotification,
  syncOrRegenerateVapidForAdmin,
} from '../services/webPush.js';
import { resolveEffectiveStoreState } from '../../src/utils/storeHours.js';
import type {
  AdminLogRecord,
  BannerSlideRecord,
  BillingRecord,
  BillingReminderRecord,
  CategoryRecord,
  DigitalStockRecord,
  EmailLogRecord,
  EmailQueueRecord,
  OrderItemRecord,
  OrderRecord,
  PaymentRecord,
  PointRecord,
  ProductRecord,
  PushSubscriptionRecord,
  SettingRecord,
  StoreStatus,
  SubscriptionRecord,
  UserRecord,
  VoucherRecord,
} from '../../src/types/index.js';
import { formatWibDateOnly, generateId, isSafeHttpUrl, nowWibIso, sanitizeText } from '../utils/crypto.js';
import { resolveCheckoutFormType } from '../../src/utils/checkoutForm.js';
import { detectImageAsset, isSafeImageAssetUrl } from '../utils/imageValidation.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});

function handleSingleUpload(req: AuthedRequest, res: Response, next: NextFunction) {
  upload.single('file')(req, res, (err: unknown) => {
    if (err) {
      if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
        res.status(400).json({ error: 'Ukuran file maksimal 5 MB.' });
        return;
      }
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Gagal memproses file yang diunggah.',
      });
      return;
    }
    next();
  });
}

export const adminRouter = Router();
for (const method of ['get', 'post', 'put', 'delete'] as const) {
  const orig = adminRouter[method].bind(adminRouter);
  (adminRouter as unknown as Record<string, (...args: unknown[]) => unknown>)[method] = (
    path: unknown,
    ...handlers: unknown[]
  ) => {
    const wrapped = handlers.map((h) =>
      typeof h === 'function'
        ? (req: unknown, res: unknown, next: (err?: unknown) => void) => {
            try {
              const out = (h as (...a: unknown[]) => unknown)(req, res, next);
              if (out && typeof (out as Promise<unknown>).catch === 'function') {
                (out as Promise<unknown>).catch(next);
              }
            } catch (err) {
              next(err);
            }
          }
        : h
    );
    return (orig as (...a: unknown[]) => unknown)(path, ...wrapped);
  };
}
adminRouter.use(requireAdmin);
adminRouter.use((_req, _res, next) => {
  const promoted = syncVerifiedAdminHeadersToRuntime();
  if (promoted.workspaceChanged || promoted.gasChanged) {
    invalidateSheetCache();
    invalidateCloudHydrationCache();
  }
  if (promoted.gasChanged) {
    ensureWorkspaceHydratedFromCloud()
      .then(async () => {
        if (isSheetsConfigured()) {
          const gas = getRuntimeGasCredentials();
          if (gas.webAppUrl || gas.sharedSecret) {
            await saveGasAdminConfig({
              ...(gas.webAppUrl ? { webAppUrl: gas.webAppUrl } : {}),
              ...(gas.sharedSecret ? { sharedSecret: gas.sharedSecret } : {}),
            }).catch(() => {});
          }
        }
      })
      .catch(() => {})
      .finally(() => next());
    return;
  }
  next();
});

// 1. Dashboard Stats & Analytics
adminRouter.get('/admin/stats', async (req: AuthedRequest, res) => {
  try {
    const startDate = sanitizeText(req.query.startDate, 20);
    const endDate = sanitizeText(req.query.endDate, 20);

    await prefetchSheets([
      'Orders',
      'Order_Items',
      'Users',
      'Products',
      'Categories',
      'Subscriptions',
      'Billing',
      'Email_Logs',
    ]);

    const [orders, orderItems, users, products, categories, subs, bills, emailLogs] = await Promise.all([
      readSheet<OrderRecord>('Orders'),
      readSheet<OrderItemRecord>('Order_Items'),
      readSheet<UserRecord>('Users'),
      readSheet<ProductRecord>('Products'),
      readSheet<CategoryRecord>('Categories'),
      readSheet<SubscriptionRecord>('Subscriptions'),
      readSheet<BillingRecord>('Billing'),
      readSheet<EmailLogRecord>('Email_Logs'),
    ]);

    const today = formatWibDateOnly();
    const monthPrefix = today.slice(0, 7);

    const filteredOrders = orders.filter((o) => {
      const d = o.tanggal_order.slice(0, 10);
      if (startDate && d < startDate) return false;
      if (endDate && d > endDate) return false;
      return true;
    });

    const paidOrders = filteredOrders.filter((o) => o.payment_status === 'BERHASIL');
    const totalPendapatan = paidOrders.reduce((s, o) => s + Number(o.total_bayar || 0), 0);
    const pendapatanHariIni = paidOrders
      .filter((o) => o.tanggal_order.slice(0, 10) === today)
      .reduce((s, o) => s + Number(o.total_bayar || 0), 0);
    const pendapatanBulanIni = paidOrders
      .filter((o) => o.tanggal_order.slice(0, 7) === monthPrefix)
      .reduce((s, o) => s + Number(o.total_bayar || 0), 0);

    // Daily revenue chart data
    const dailyMap = new Map<string, { date: string; revenue: number; orders: number }>();
    for (const o of filteredOrders) {
      const d = o.tanggal_order.slice(0, 10);
      const cur = dailyMap.get(d) || { date: d, revenue: 0, orders: 0 };
      cur.orders += 1;
      if (o.payment_status === 'BERHASIL') cur.revenue += Number(o.total_bayar || 0);
      dailyMap.set(d, cur);
    }

    // Top products & categories
    const paidIds = new Set(paidOrders.map((o) => o.order_id));
    const prodSales = new Map<string, { name: string; qty: number; revenue: number }>();
    const catSales = new Map<string, { name: string; qty: number; revenue: number }>();
    const prodToCat = new Map(products.map((p) => [p.product_id, p.kategori_id]));
    const catNames = new Map(categories.map((c) => [c.kategori_id, c.nama_kategori]));

    for (const it of orderItems) {
      if (!paidIds.has(it.order_id)) continue;
      const pCur = prodSales.get(it.product_id) || { name: it.nama_produk, qty: 0, revenue: 0 };
      pCur.qty += Number(it.jumlah || 1);
      pCur.revenue += Number(it.subtotal || 0);
      prodSales.set(it.product_id, pCur);

      const catId = prodToCat.get(it.product_id) || 'CAT-08';
      const cName = catNames.get(catId) || catId;
      const cCur = catSales.get(catId) || { name: cName, qty: 0, revenue: 0 };
      cCur.qty += Number(it.jumlah || 1);
      cCur.revenue += Number(it.subtotal || 0);
      catSales.set(catId, cCur);
    }

    const billingStats = [
      { status: 'Belum Dibayar', count: bills.filter((b) => b.status_tagihan === 'BELUM DIBAYAR').length },
      { status: 'Terlambat', count: bills.filter((b) => b.status_tagihan === 'TERLAMBAT').length },
      { status: 'Lunas', count: bills.filter((b) => b.status_tagihan === 'LUNAS').length },
      { status: 'Dibatalkan', count: bills.filter((b) => b.status_tagihan === 'DIBATALKAN').length },
    ];

    const emailStats = [
      { status: 'Terkirim', count: emailLogs.filter((e) => e.status === 'SENT').length },
      { status: 'Antrean Preview', count: emailLogs.filter((e) => e.status === 'QUEUED_PREVIEW').length },
      { status: 'Gagal', count: emailLogs.filter((e) => e.status === 'FAILED').length },
    ];

    res.json({
      kpis: {
        totalPendapatan,
        pendapatanHariIni,
        pendapatanBulanIni,
        totalTransaksi: filteredOrders.length,
        transaksiBerhasil: paidOrders.length,
        transaksiPending: filteredOrders.filter((o) => o.payment_status === 'PENDING').length,
        totalPelanggan: users.length,
        produkAktif: products.filter((p) => p.status === 'AKTIF').length,
        langgananAktif: subs.filter((s) => s.status_langganan === 'AKTIF').length,
        langgananAkanBerakhir: subs.filter((s) => s.status_langganan === 'AKAN_BERAKHIR').length,
        tagihanBelumDibayar: bills.filter((b) => b.status_tagihan === 'BELUM DIBAYAR' || b.status_tagihan === 'MENUNGGU PEMBAYARAN').length,
        tagihanTerlambat: bills.filter((b) => b.status_tagihan === 'TERLAMBAT').length,
        totalTagihanLunas: bills.filter((b) => b.status_tagihan === 'LUNAS').length,
        emailTerkirim: emailLogs.filter((e) => e.status === 'SENT' || e.status === 'QUEUED_PREVIEW').length,
        emailGagal: emailLogs.filter((e) => e.status === 'FAILED').length,
      },
      charts: {
        dailyRevenue: Array.from(dailyMap.values()).sort((a, b) => a.date.localeCompare(b.date)),
        topProducts: Array.from(prodSales.values()).sort((a, b) => b.revenue - a.revenue).slice(0, 6),
        topCategories: Array.from(catSales.values()).sort((a, b) => b.revenue - a.revenue),
        billingStats,
        emailStats,
      },
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memuat statistik' });
  }
});

// 2. Products CRUD & Variations
adminRouter.get('/admin/products', async (_req, res) => {
  await prefetchSheets(['Products', 'Settings', 'Digital_Stock', 'Orders', 'Order_Items']);
  const raw = await readSheet<ProductRecord>('Products');
  const products = await enrichProductsWithMetadata(raw);
  res.json({ products });
});

adminRouter.post('/admin/products', async (req: AuthedRequest, res) => {
  try {
    const b = req.body;
    const rawId = sanitizeText(b.product_id, 60);
    const existingList = rawId ? await readSheet<ProductRecord>('Products') : [];
    const existingProd = rawId ? existingList.find((x) => x.product_id === rawId) : undefined;
    const productId = rawId || generateId('PRD');
    const nama = sanitizeText(b.nama_produk, 160);
    if (!nama) {
      res.status(400).json({ error: 'Nama produk wajib diisi.' });
      return;
    }
    const slug = sanitizeText(b.slug, 160) || nama.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const nextGambar = String(b.gambar || '').trim() || '/src/assets/images/cat_software_cloud_1795968734635.jpg';
    if (!isSafeImageAssetUrl(nextGambar)) {
      res.status(400).json({ error: 'URL gambar produk tidak valid.' });
      return;
    }
    const product: ProductRecord = {
      product_id: productId,
      nama_produk: nama,
      slug,
      kategori_id: sanitizeText(b.kategori_id, 40) || 'CAT-08',
      deskripsi: sanitizeText(b.deskripsi, 3000),
      gambar: nextGambar,
      harga_normal: Number(b.harga_normal || b.harga_jual || 0),
      harga_jual: Number(b.harga_jual || 0),
      harga_promo: Number(b.harga_promo || 0),
      tipe_produk: b.tipe_produk || 'OTOMATIS',
      sistem_pengiriman: b.sistem_pengiriman || 'OTOMATIS',
      masa_aktif: Number(b.masa_aktif || 0),
      stok: Number(b.stok || 0),
      status: b.status === 'NONAKTIF' ? 'NONAKTIF' : 'AKTIF',
      produk_unggulan: Boolean(b.produk_unggulan),
      poin_reward: Number(b.poin_reward || 0),
      tanggal_dibuat: b.tanggal_dibuat || existingProd?.tanggal_dibuat || nowWibIso(),
      tanggal_update: nowWibIso(),
      variasi: Array.isArray(b.variasi) ? b.variasi : [],
      ketentuan: sanitizeText(b.ketentuan, 2000),
      cara_penggunaan: sanitizeText(b.cara_penggunaan, 2000),
      harga_perpanjangan: Number(b.harga_perpanjangan || b.harga_jual || 0),
    };
    await saveProductWithMetadata(product);
    if (existingProd?.gambar && existingProd.gambar !== nextGambar) {
      await cleanupUnusedDriveFile(existingProd.gambar, { productId: product.product_id });
    }
    await recordAdminLog(req.userRecord!.firebase_uid, 'SIMPAN_PRODUK', `${product.product_id} (${product.nama_produk})`);
    res.json({ product });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal menyimpan produk' });
  }
});

adminRouter.delete('/admin/products/:id', async (req: AuthedRequest, res) => {
  const id = sanitizeText(req.params.id, 80);
  const existing = (await readSheet<ProductRecord>('Products')).find((p) => p.product_id === id);
  const ok = await deleteSheetRow<ProductRecord>('Products', 'product_id', id);
  if (ok && existing?.gambar) {
    await cleanupUnusedDriveFile(existing.gambar);
  }
  await recordAdminLog(req.userRecord!.firebase_uid, 'HAPUS_PRODUK', id);
  res.json({ ok });
});

// 2B. Banner Slides CRUD & Drive Upload Integration
adminRouter.get('/admin/banners', async (_req, res) => {
  const banners = await getBannersConfig(true);
  res.json({ banners });
});

adminRouter.post('/admin/banners', async (req: AuthedRequest, res) => {
  try {
    const b = req.body as Partial<BannerSlideRecord>;
    const title = sanitizeText(b.title, 160);
    const gambar = String(b.gambar || '').trim();
    if (!title) {
      res.status(400).json({ error: 'Judul banner wajib diisi.' });
      return;
    }
    if (!isSafeImageAssetUrl(gambar)) {
      res.status(400).json({ error: 'Gambar banner wajib diunggah atau menggunakan URL gambar yang valid.' });
      return;
    }

    const banners = await getBannersConfig(true);
    const bannerId = sanitizeText(b.banner_id, 60) || generateId('BNR');
    const existing = banners.find((item) => item.banner_id === bannerId);
    const driveFileId = sanitizeText(b.drive_file_id, 120) || extractDriveFileIdFromUrl(gambar) || undefined;

    const nextBanner: BannerSlideRecord = {
      banner_id: bannerId,
      eyebrow: sanitizeText(b.eyebrow, 80) || 'Promo Pilihan JALENKU',
      title,
      subtitle: sanitizeText(b.subtitle, 280),
      alt: sanitizeText(b.alt, 160) || title,
      gambar,
      ...(driveFileId ? { drive_file_id: driveFileId } : {}),
      urutan: Number(b.urutan || (existing ? existing.urutan : banners.length + 1)),
      status: b.status === 'NONAKTIF' ? 'NONAKTIF' : 'AKTIF',
      updated_at: nowWibIso(),
    };

    const nextList = existing
      ? banners.map((item) => (item.banner_id === bannerId ? nextBanner : item))
      : [...banners, nextBanner];

    const savedList = await saveBannersConfig(nextList);

    if (existing && existing.gambar !== nextBanner.gambar) {
      await cleanupUnusedDriveFile(existing.drive_file_id || existing.gambar, { bannerId });
    }

    await recordAdminLog(req.userRecord!.firebase_uid, 'SIMPAN_BANNER', `${bannerId} (${nextBanner.title})`);
    res.json({ banner: nextBanner, banners: savedList });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal menyimpan banner slide' });
  }
});

adminRouter.delete('/admin/banners/:id', async (req: AuthedRequest, res) => {
  const bannerId = sanitizeText(req.params.id, 80);
  if (!bannerId) {
    res.status(400).json({ error: 'ID banner tidak valid.' });
    return;
  }
  const banners = await getBannersConfig(true);
  const target = banners.find((b) => b.banner_id === bannerId);
  if (!target) {
    res.status(404).json({ error: 'Banner slide tidak ditemukan.' });
    return;
  }
  const filtered = banners.filter((b) => b.banner_id !== bannerId);
  const savedList = await saveBannersConfig(filtered);
  await cleanupUnusedDriveFile(target.drive_file_id || target.gambar);
  await recordAdminLog(req.userRecord!.firebase_uid, 'HAPUS_BANNER', `${bannerId} (${target.title})`);
  res.json({ ok: true, banners: savedList });
});

adminRouter.post('/admin/banners/reset', async (req: AuthedRequest, res) => {
  const existing = await getBannersConfig(true);
  const savedList = await saveBannersConfig(structuredClone(DEFAULT_HERO_BANNERS));
  for (const b of existing) {
    if (b.drive_file_id || extractDriveFileIdFromUrl(b.gambar)) {
      await cleanupUnusedDriveFile(b.drive_file_id || b.gambar);
    }
  }
  await recordAdminLog(req.userRecord!.firebase_uid, 'RESET_BANNER', 'Mengembalikan 5 banner default');
  res.json({ ok: true, banners: savedList });
});

// 3. Categories CRUD
adminRouter.get('/admin/categories', async (_req, res) => {
  const categories = await readSheet<CategoryRecord>('Categories');
  const normalized = categories
    .map((c) => ({ ...c, checkout_form_type: resolveCheckoutFormType(c) }))
    .sort((a, b) => Number(a.urutan) - Number(b.urutan));
  res.json({ categories: normalized });
});

adminRouter.post('/admin/categories', async (req: AuthedRequest, res) => {
  const b = req.body;
  const nama = sanitizeText(b.nama_kategori, 100);
  if (!nama) {
    res.status(400).json({ error: 'Nama kategori wajib diisi.' });
    return;
  }
  const rawId = sanitizeText(b.kategori_id, 40);
  const existingCat = rawId
    ? (await readSheet<CategoryRecord>('Categories')).find((c) => c.kategori_id === rawId)
    : undefined;
  const kategoriId = rawId || generateId('CAT');
  const slug = sanitizeText(b.slug, 120) || nama.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const nextGambar = String(b.gambar || '').trim() || '/src/assets/images/cat_premium_apps_1795968735715.jpg';
  if (!isSafeImageAssetUrl(nextGambar)) {
    res.status(400).json({ error: 'URL gambar kategori tidak valid.' });
    return;
  }
  const cat: CategoryRecord = {
    kategori_id: kategoriId,
    nama_kategori: nama,
    slug,
    gambar: nextGambar,
    deskripsi: sanitizeText(b.deskripsi, 500),
    status: b.status === 'NONAKTIF' ? 'NONAKTIF' : 'AKTIF',
    urutan: Number(b.urutan || 99),
    checkout_form_type: resolveCheckoutFormType({
      kategori_id: kategoriId,
      nama_kategori: nama,
      slug,
      checkout_form_type: b.checkout_form_type,
    }),
  };
  await upsertSheetRow<CategoryRecord>('Categories', 'kategori_id', cat);
  if (existingCat?.gambar && existingCat.gambar !== nextGambar) {
    await cleanupUnusedDriveFile(existingCat.gambar, { categoryId: cat.kategori_id });
  }
  await recordAdminLog(req.userRecord!.firebase_uid, 'SIMPAN_KATEGORI', `${cat.kategori_id} (${cat.nama_kategori})`);
  res.json({ category: cat });
});

adminRouter.delete('/admin/categories/:id', async (req: AuthedRequest, res) => {
  const id = sanitizeText(req.params.id, 60);
  const existing = (await readSheet<CategoryRecord>('Categories')).find((c) => c.kategori_id === id);
  const ok = await deleteSheetRow<CategoryRecord>('Categories', 'kategori_id', id);
  if (ok && existing?.gambar) {
    await cleanupUnusedDriveFile(existing.gambar);
  }
  await recordAdminLog(req.userRecord!.firebase_uid, 'HAPUS_KATEGORI', id);
  res.json({ ok });
});

// 4. Digital Stock CRUD
adminRouter.get('/admin/stock', async (_req, res) => {
  const stock = await readSheet<DigitalStockRecord>('Digital_Stock');
  res.json({ stock });
});

adminRouter.post('/admin/stock', async (req: AuthedRequest, res) => {
  const productId = sanitizeText(req.body.product_id, 60);
  const rawCodes = String(req.body.codes || '');
  const lines = rawCodes
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (!productId || lines.length === 0) {
    res.status(400).json({ error: 'Produk dan minimal 1 kode digital wajib diisi.' });
    return;
  }
  const added: DigitalStockRecord[] = lines.map((code) => ({
    kode_id: generateId('STK'),
    product_id: productId,
    kode_digital: code,
    status_stok: 'TERSEDIA',
    order_id: '',
    tanggal_penggunaan: '',
  }));
  await appendSheetRows<DigitalStockRecord>('Digital_Stock', added);
  await recordAdminLog(req.userRecord!.firebase_uid, 'TAMBAH_STOK_DIGITAL', `${added.length} kode untuk ${productId}`);
  res.json({ addedCount: added.length, added });
});

adminRouter.delete('/admin/stock/:id', async (req: AuthedRequest, res) => {
  const id = sanitizeText(req.params.id, 80);
  const ok = await deleteSheetRow<DigitalStockRecord>('Digital_Stock', 'kode_id', id);
  if (!ok) {
    res.status(404).json({ error: 'Stok digital tidak ditemukan.' });
    return;
  }
  await recordAdminLog(req.userRecord!.firebase_uid, 'HAPUS_STOK_DIGITAL', id);
  res.json({ ok });
});

// 5. Orders & Manual Fulfillment & Refund
adminRouter.get('/admin/orders', async (_req, res) => {
  await prefetchSheets(['Orders', 'Order_Items', 'Digital_Stock']);
  const [orders, items, stocks] = await Promise.all([
    readSheet<OrderRecord>('Orders'),
    readSheet<OrderItemRecord>('Order_Items'),
    readSheet<DigitalStockRecord>('Digital_Stock'),
  ]);
  const enrichedOrders = await enrichOrdersWithMetadata(orders);
  const enriched = enrichedOrders
    .sort((a, b) => b.tanggal_order.localeCompare(a.tanggal_order))
    .map((o) => ({
      ...o,
      items: items.filter((i) => i.order_id === o.order_id),
      digitalCodes: stocks.filter((s) => s.order_id === o.order_id).map((s) => s.kode_digital),
    }));
  res.json({ orders: enriched });
});

adminRouter.post('/admin/orders/:id/fulfill', async (req: AuthedRequest, res) => {
  const [orders, items] = await Promise.all([
    readSheet<OrderRecord>('Orders'),
    readSheet<OrderItemRecord>('Order_Items'),
  ]);
  const order = orders.find((o) => o.order_id === req.params.id);
  if (!order) {
    res.status(404).json({ error: 'Order tidak ditemukan.' });
    return;
  }
  if (order.payment_status !== 'BERHASIL') {
    res.status(400).json({ error: 'Pesanan hanya dapat dikonfirmasi setelah pembayaran BERHASIL.' });
    return;
  }

  const adminNote = sanitizeText(req.body.result ?? req.body.catatan, 1500);
  const nextStatus = req.body.status === 'DIPROSES' ? 'DIPROSES' : 'SELESAI';
  const sendEmail =
    req.body.sendEmail !== undefined
      ? Boolean(req.body.sendEmail)
      : nextStatus === 'SELESAI';
  const now = nowWibIso();
  const appUrl = getAppBaseUrl();
  const orderItems = items.filter((i) => i.order_id === order.order_id);
  const productSummary = orderItems.map((i) => `${i.nama_produk} (${i.jumlah}x)`).join(', ') || 'Produk Digital';

  const allocatedCodes: string[] = [];
  let stocksToSave: DigitalStockRecord[] | null = null;
  let singleStockToUpsert: DigitalStockRecord | null = null;

  if (nextStatus === 'SELESAI') {
    const stocks = await readSheet<DigitalStockRecord>('Digital_Stock');
    const alreadyAssigned = stocks.some((s) => s.order_id === order.order_id);
    if (!alreadyAssigned) {
      const updatedStockList = [...stocks];
      let touchedCount = 0;
      for (const item of orderItems) {
        const availableIndices: number[] = [];
        for (let idx = 0; idx < updatedStockList.length; idx++) {
          const s = updatedStockList[idx];
          if (s.product_id === item.product_id && s.status_stok === 'TERSEDIA') {
            availableIndices.push(idx);
            if (availableIndices.length >= item.jumlah) break;
          }
        }
        if (availableIndices.length >= item.jumlah) {
          for (const idx of availableIndices) {
            const updatedStk: DigitalStockRecord = {
              ...updatedStockList[idx],
              status_stok: 'TERPAKAI',
              order_id: order.order_id,
              tanggal_penggunaan: now,
            };
            updatedStockList[idx] = updatedStk;
            singleStockToUpsert = updatedStk;
            touchedCount++;
            allocatedCodes.push(`${item.nama_produk}: ${updatedStk.kode_digital}`);
          }
        }
      }
      if (touchedCount > 1) {
        stocksToSave = updatedStockList;
        singleStockToUpsert = null;
      } else if (touchedCount === 0) {
        singleStockToUpsert = null;
      }
    }
  }

  const noteSegments: string[] = [];
  if (order.catatan) noteSegments.push(order.catatan);
  if (allocatedCodes.length) noteSegments.push(`DELIVERED: ${allocatedCodes.join(' ; ')}`);
  if (adminNote) noteSegments.push(`CATATAN ADMIN: ${adminNote}`);

  const updated: OrderRecord = {
    ...order,
    fulfillment_status: nextStatus,
    tanggal_selesai: nextStatus === 'SELESAI' ? now : order.tanggal_selesai,
    catatan: noteSegments.join(' | '),
  };

  const parallelTasks: Array<Promise<unknown>> = [
    upsertSheetRow<OrderRecord>('Orders', 'order_id', updated),
    createNotification({
      userId: order.user_id,
      judul: nextStatus === 'SELESAI' ? `Pesanan ${order.order_id} Dikonfirmasi & Selesai` : `Pesanan ${order.order_id} Sedang Diproses`,
      pesan: adminNote
        ? `Catatan Admin: ${adminNote}`
        : `Pesanan ${order.order_id} (${productSummary}) telah dikonfirmasi oleh Admin dan berstatus ${nextStatus}.`,
      jenis: 'TRANSAKSI',
    }),
    recordAdminLog(
      req.userRecord!.firebase_uid,
      'CONFIRM_FULFILL_ORDER',
      `${order.order_id} -> ${nextStatus}${adminNote ? ' (dengan catatan)' : ''}`
    ),
  ];

  if (stocksToSave) {
    parallelTasks.push(writeAllSheetRows<DigitalStockRecord>('Digital_Stock', stocksToSave));
  } else if (singleStockToUpsert) {
    parallelTasks.push(upsertSheetRow<DigitalStockRecord>('Digital_Stock', 'kode_id', singleStockToUpsert));
  }

  const [enrichedUpdatedOrder] = await enrichOrdersWithMetadata([updated]);
  let emailResult: Awaited<ReturnType<typeof dispatchEmail>> | undefined;
  if (sendEmail && order.email) {
    const statusLabelEmail = nextStatus === 'SELESAI' ? 'Selesai' : 'Sedang Diproses';
    parallelTasks.push(
      dispatchEmail({
        recipient: order.email,
        recipientType: 'CUSTOMER',
        emailType: nextStatus === 'SELESAI' ? 'ORDER_COMPLETED' : 'ADMIN_MESSAGE',
        relatedId: order.order_id,
        subject:
          nextStatus === 'SELESAI'
            ? `Jalenku Indonesia — Pesanan ${order.order_id} Dikonfirmasi & Selesai`
            : `Jalenku Indonesia — Pesanan ${order.order_id} Sedang Diproses`,
        title:
          nextStatus === 'SELESAI'
            ? 'Pesanan Digital Anda Telah Dikonfirmasi Selesai'
            : 'Pesanan Anda Sedang Diproses Admin',
        recipientName: order.nama_pelanggan,
        bodyLines: [
          nextStatus === 'SELESAI'
            ? 'Pesanan Anda telah dikonfirmasi dan diselesaikan oleh tim Admin JALENKU INDONESIA.'
            : 'Pesanan Anda sedang diproses secara manual oleh tim Admin JALENKU INDONESIA.',
          ...(allocatedCodes.length ? [`Kode / Data Produk: ${allocatedCodes.join(', ')}`] : []),
          ...(adminNote
            ? [
                'Berikut catatan yang ditambahkan oleh Admin terkait pesanan Anda (juga tersimpan pada struk pembelian di menu Riwayat Pembelian):',
              ]
            : ['Silakan buka menu Riwayat Pembelian akun Anda untuk melihat struk dan detail transaksi ini.']),
        ],
        ...(adminNote
          ? {
              highlightTitle: 'Catatan Konfirmasi dari Admin',
              highlightBox: adminNote,
              adminNote,
            }
          : {}),
        details: [
          { label: 'Nomor Order', value: order.order_id },
          { label: 'Produk', value: productSummary },
          { label: 'Metode Pembayaran', value: enrichedUpdatedOrder.payment_method || order.payment_method },
          { label: 'Total Pembayaran', value: `Rp ${Number(order.total_bayar || 0).toLocaleString('id-ID')}` },
          { label: 'Status Pesanan', value: statusLabelEmail },
          ...(adminNote ? [{ label: 'Catatan Admin', value: adminNote }] : []),
        ],
        ctaLabel: 'Lihat Struk & Riwayat Pembelian',
        ctaUrl: `${appUrl}/dashboard?tab=orders&order=${order.order_id}`,
        uniqueKey: `ORDER_${nextStatus}:${order.order_id}:${Date.now()}`,
        forceResend: true,
      }).then((r) => {
        emailResult = r;
      })
    );
  }

  if (order.user_id) {
    parallelTasks.push(
      sendUserPushNotification({
        userId: order.user_id,
        title:
          nextStatus === 'SELESAI'
            ? `Pesanan ${order.order_id} Selesai!`
            : `Pesanan ${order.order_id} Sedang Diproses`,
        body: adminNote
          ? `Catatan Admin: ${adminNote}`
          : `Status pesanan (${productSummary}) diperbarui ke ${nextStatus === 'SELESAI' ? 'Selesai' : 'Sedang Diproses'}.`,
        url: `/dashboard?tab=orders&order=${order.order_id}`,
        tag: `order-${order.order_id}`,
        statusType: nextStatus === 'SELESAI' ? 'ORDER_COMPLETED' : 'ORDER_PROCESSING',
      })
    );
  }

  await Promise.all(parallelTasks);
  res.json({ order: enrichedUpdatedOrder, ...(emailResult ? { emailResult } : {}) });
});

adminRouter.post('/admin/orders/:id/check-midtrans', async (req, res) => {
  try {
    const status = await getMidtransTransactionStatus(String(req.params.id));
    res.json({ status });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal cek Midtrans' });
  }
});

async function handleAdminOrderCancelOrRefund(req: AuthedRequest, res: import('express').Response) {
  try {
    const reason = sanitizeText(req.body?.reason, 250);
    const forceRecordOnUnsupported = Boolean(req.body?.forceRecordOnUnsupported);
    const result = await cancelOrRefundOrderViaMidtrans({
      orderId: String(req.params.id),
      reason,
      forceRecordOnUnsupported,
    });
    if (!result.ok) {
      res.status(400).json(result);
      return;
    }
    await recordAdminLog(
      req.userRecord!.firebase_uid,
      result.action === 'REFUND' ? 'AUTO_REFUND_MIDTRANS' : 'CANCEL_ORDER_MIDTRANS',
      `${req.params.id} (${result.refundMode}${result.refundKey ? ` · ${result.refundKey}` : ''})`
    );
    res.json(result);
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Gagal memproses pembatalan/refund Midtrans' });
  }
}

adminRouter.post('/admin/orders/:id/refund', handleAdminOrderCancelOrRefund);
adminRouter.post('/admin/orders/:id/cancel', handleAdminOrderCancelOrRefund);

adminRouter.delete('/admin/orders/:id', async (req: AuthedRequest, res) => {
  const id = sanitizeText(req.params.id, 80);
  if (!id) {
    res.status(400).json({ error: 'ID order tidak valid.' });
    return;
  }
  const ok = await deleteSheetRow<OrderRecord>('Orders', 'order_id', id);
  if (!ok) {
    res.status(404).json({ error: 'Transaksi tidak ditemukan.' });
    return;
  }
  await Promise.all([
    deleteSheetRowsWhere<OrderItemRecord>('Order_Items', (item) => item.order_id === id),
    deleteSheetRowsWhere<PaymentRecord>('Payments', (pay) => pay.order_id === id),
  ]);
  await recordAdminLog(req.userRecord!.firebase_uid, 'HAPUS_ORDER', id);
  res.json({ ok: true });
});

// 6. Customers Management
adminRouter.get('/admin/customers', async (_req, res) => {
  await prefetchSheets(['Users', 'Orders', 'Subscriptions', 'Billing', 'Points']);
  const [users, orders, subs, bills, points] = await Promise.all([
    readSheet<UserRecord>('Users'),
    readSheet<OrderRecord>('Orders'),
    readSheet<SubscriptionRecord>('Subscriptions'),
    readSheet<BillingRecord>('Billing'),
    readSheet<PointRecord>('Points'),
  ]);
  const customers = users.map((u) => ({
    ...u,
    ordersCount: orders.filter((o) => o.user_id === u.user_id).length,
    subscriptionsCount: subs.filter((s) => s.user_id === u.user_id).length,
    billsCount: bills.filter((b) => b.user_id === u.user_id).length,
    pointsEntries: points.filter((p) => p.user_id === u.user_id).length,
  }));
  res.json({ customers });
});

adminRouter.put('/admin/customers/:id/status', async (req: AuthedRequest, res) => {
  const users = await readSheet<UserRecord>('Users');
  const user = users.find((u) => u.user_id === req.params.id);
  if (!user) {
    res.status(404).json({ error: 'Pelanggan tidak ditemukan' });
    return;
  }
  const status = req.body.status === 'NONAKTIF' || req.body.status === 'DIBEKUKAN' ? req.body.status : 'AKTIF';
  const updated: UserRecord = { ...user, status };
  await upsertSheetRow<UserRecord>('Users', 'user_id', updated);
  await recordAdminLog(req.userRecord!.firebase_uid, 'UBAH_STATUS_PELANGGAN', `${user.user_id} -> ${status}`);
  res.json({ user: updated });
});

adminRouter.post('/admin/customers/:id/notify', async (req: AuthedRequest, res) => {
  const users = await readSheet<UserRecord>('Users');
  const user = users.find((u) => u.user_id === req.params.id);
  if (!user) {
    res.status(404).json({ error: 'Pelanggan tidak ditemukan' });
    return;
  }
  const judul = sanitizeText(req.body.judul, 120);
  const pesan = sanitizeText(req.body.pesan, 1000);
  const sendEmail = Boolean(req.body.sendEmail);

  await createNotification({ userId: user.user_id, judul, pesan, jenis: 'SISTEM' });
  await sendUserPushNotification({
    userId: user.user_id,
    title: `JALENKU INDONESIA — ${judul}`,
    body: pesan,
    url: '/dashboard?tab=notifications',
    tag: `msg-${user.user_id}`,
  });
  let emailResult: Awaited<ReturnType<typeof dispatchEmail>> | undefined;
  if (sendEmail && user.email) {
    emailResult = await dispatchEmail({
      recipient: user.email,
      recipientType: 'CUSTOMER',
      emailType: 'ADMIN_MESSAGE',
      relatedId: user.user_id,
      subject: `Jalenku Indonesia — ${judul}`,
      title: judul,
      recipientName: user.nama,
      bodyLines: [pesan],
      uniqueKey: `ADMIN_MSG:${user.user_id}:${Date.now()}`,
      forceResend: true,
    });
  }
  res.json({ ok: true, ...(emailResult ? { emailResult } : {}) });
});

adminRouter.delete('/admin/customers/:id', async (req: AuthedRequest, res) => {
  const id = sanitizeText(req.params.id, 80);
  if (!id) {
    res.status(400).json({ error: 'ID pelanggan tidak valid.' });
    return;
  }
  if (req.userRecord && (req.userRecord.user_id === id || req.userRecord.firebase_uid === id)) {
    res.status(400).json({ error: 'Tidak dapat menghapus akun Admin yang sedang aktif login.' });
    return;
  }
  const ok = await deleteSheetRow<UserRecord>('Users', 'user_id', id);
  if (!ok) {
    res.status(404).json({ error: 'Pelanggan tidak ditemukan.' });
    return;
  }
  await recordAdminLog(req.userRecord!.firebase_uid, 'HAPUS_PELANGGAN', id);
  res.json({ ok: true });
});

// 7. Subscriptions Management
adminRouter.get('/admin/subscriptions', async (_req, res) => {
  const subs = await readSheet<SubscriptionRecord>('Subscriptions');
  res.json({ subscriptions: subs });
});

adminRouter.post('/admin/subscriptions', async (req: AuthedRequest, res) => {
  const b = req.body;
  const sub: SubscriptionRecord = {
    subscription_id: sanitizeText(b.subscription_id, 60) || generateId('SUB'),
    user_id: sanitizeText(b.user_id, 60),
    product_id: sanitizeText(b.product_id, 60),
    order_id: sanitizeText(b.order_id, 60),
    nama_produk: sanitizeText(b.nama_produk, 150),
    tanggal_mulai: sanitizeText(b.tanggal_mulai, 20) || formatWibDateOnly(),
    tanggal_berakhir: sanitizeText(b.tanggal_berakhir, 20),
    periode: Number(b.periode || 30),
    harga_perpanjangan: Number(b.harga_perpanjangan || 0),
    status_langganan: b.status_langganan || 'AKTIF',
    pengingat_terakhir: '',
    tanggal_perpanjangan: nowWibIso(),
  };
  await upsertSheetRow<SubscriptionRecord>('Subscriptions', 'subscription_id', sub);
  await recordAdminLog(req.userRecord!.firebase_uid, 'SIMPAN_LANGGANAN', sub.subscription_id);
  res.json({ subscription: sub });
});

adminRouter.delete('/admin/subscriptions/:id', async (req: AuthedRequest, res) => {
  const id = sanitizeText(req.params.id, 80);
  if (!id) {
    res.status(400).json({ error: 'ID langganan tidak valid.' });
    return;
  }
  const ok = await deleteSheetRow<SubscriptionRecord>('Subscriptions', 'subscription_id', id);
  if (!ok) {
    res.status(404).json({ error: 'Langganan tidak ditemukan.' });
    return;
  }
  await recordAdminLog(req.userRecord!.firebase_uid, 'HAPUS_LANGGANAN', id);
  res.json({ ok: true });
});

// 8. Billing & Due Date Automation
adminRouter.get('/admin/billing', async (_req, res) => {
  await prefetchSheets(['Billing', 'Billing_Reminders', 'Settings', 'Products', 'Subscriptions']);
  const [rawBilling, reminders] = await Promise.all([
    readSheet<BillingRecord>('Billing'),
    readSheet('Billing_Reminders'),
  ]);
  const billing = await enrichBillingWithMetadata(rawBilling);
  res.json({ billing: billing.sort((a, b) => b.tanggal_dibuat.localeCompare(a.tanggal_dibuat)), reminders });
});

adminRouter.post('/admin/billing', async (req: AuthedRequest, res) => {
  try {
    const b = req.body;
    const products = await readSheet<ProductRecord>('Products');
    const selectedProduct = b.product_id
      ? products.find((p) => p.product_id === sanitizeText(b.product_id, 60))
      : undefined;

    if (b.billing_id) {
      const existingList = await enrichBillingWithMetadata(await readSheet<BillingRecord>('Billing'));
      const existing = existingList.find((x) => x.billing_id === b.billing_id);
      if (!existing) {
        res.status(404).json({ error: 'Tagihan tidak ditemukan' });
        return;
      }
      const nextDueTime =
        b.waktu_jatuh_tempo !== undefined
          ? normalizeTimeHhMm(String(b.waktu_jatuh_tempo))
          : existing.waktu_jatuh_tempo || '08:00';
      const nextOffset =
        b.reminder_offset_days !== undefined
          ? Math.max(0, Math.min(365, Math.round(Number(b.reminder_offset_days))))
          : existing.reminder_offset_days ?? 7;
      const nextProductId =
        b.product_id !== undefined ? sanitizeText(b.product_id, 60) : existing.product_id || '';
      const resolvedProd = nextProductId ? products.find((p) => p.product_id === nextProductId) : undefined;

      const updated: BillingRecord = {
        ...existing,
        email: b.email !== undefined ? sanitizeText(b.email, 120) : existing.email,
        nama_pelanggan: b.nama_pelanggan !== undefined ? sanitizeText(b.nama_pelanggan, 100) : existing.nama_pelanggan,
        nama_tagihan: sanitizeText(b.nama_tagihan, 160) || existing.nama_tagihan,
        jumlah_tagihan: b.jumlah_tagihan !== undefined ? Number(b.jumlah_tagihan) : existing.jumlah_tagihan,
        tanggal_jatuh_tempo: sanitizeText(b.tanggal_jatuh_tempo, 20) || existing.tanggal_jatuh_tempo,
        status_tagihan: b.status_tagihan || existing.status_tagihan,
        keterangan: b.keterangan !== undefined ? sanitizeText(b.keterangan, 500) : existing.keterangan,
        product_id: nextProductId || undefined,
        product_slug: resolvedProd?.slug || (nextProductId ? existing.product_slug : undefined),
        product_name: resolvedProd?.nama_produk || (nextProductId ? existing.product_name : undefined),
        waktu_jatuh_tempo: nextDueTime,
        reminder_offset_days: nextOffset,
        use_custom_schedule:
          b.use_custom_schedule !== undefined ? Boolean(b.use_custom_schedule) : existing.use_custom_schedule !== false,
      };
      await upsertSheetRow<BillingRecord>('Billing', 'billing_id', updated);
      await saveBillingMetadata(updated.billing_id, {
        product_id: updated.product_id,
        product_slug: updated.product_slug,
        product_name: updated.product_name,
        waktu_jatuh_tempo: updated.waktu_jatuh_tempo,
        reminder_offset_days: updated.reminder_offset_days,
        use_custom_schedule: updated.use_custom_schedule,
      });
      await recordAdminLog(req.userRecord!.firebase_uid, 'UPDATE_TAGIHAN', updated.billing_id);
      res.json({ bill: updated });
      return;
    }

    const emailInput = sanitizeText(b.email, 120);
    const users = await readSheet<UserRecord>('Users');
    const targetUser = users.find(
      (u) =>
        (b.user_id && u.user_id === b.user_id) ||
        (emailInput && u.email.toLowerCase() === emailInput.toLowerCase())
    );
    const finalEmail = emailInput || targetUser?.email || '';
    if (!finalEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(finalEmail)) {
      res.status(400).json({ error: 'Email penerima pengingat wajib diisi dengan format yang valid.' });
      return;
    }

    const fallbackName = finalEmail.split('@')[0] || 'Pelanggan';
    const defaultProdPrice = selectedProduct
      ? Number(
          selectedProduct.harga_perpanjangan ||
            (selectedProduct.harga_promo > 0 && selectedProduct.harga_promo < selectedProduct.harga_jual
              ? selectedProduct.harga_promo
              : selectedProduct.harga_jual)
        )
      : 0;

    const namaTagihan =
      sanitizeText(b.nama_tagihan, 160) ||
      (selectedProduct ? `Perpanjangan ${selectedProduct.nama_produk}` : 'Perpanjangan Langganan');

    const offsetDays =
      b.reminder_offset_days !== undefined && b.reminder_offset_days !== ''
        ? Math.max(0, Math.min(365, Math.round(Number(b.reminder_offset_days))))
        : 7;

    const bill = await createBillingRecord({
      userId: targetUser?.user_id || sanitizeText(b.user_id, 60) || 'MANUAL',
      subscriptionId: sanitizeText(b.subscription_id, 60),
      namaPelanggan: sanitizeText(b.nama_pelanggan, 100) || targetUser?.nama || fallbackName,
      email: finalEmail,
      namaTagihan,
      jumlahTagihan: Number(b.jumlah_tagihan || defaultProdPrice || 0),
      tanggalJatuhTempo: sanitizeText(b.tanggal_jatuh_tempo, 20) || formatWibDateOnly(),
      waktuJatuhTempo: normalizeTimeHhMm(b.waktu_jatuh_tempo),
      reminderOffsetDays: offsetDays,
      useCustomSchedule: b.use_custom_schedule !== false,
      productId: selectedProduct?.product_id || sanitizeText(b.product_id, 60) || undefined,
      productSlug: selectedProduct?.slug || sanitizeText(b.product_slug, 160) || undefined,
      productName: selectedProduct?.nama_produk || sanitizeText(b.product_name, 160) || undefined,
      sendImmediateEmail: Boolean(b.sendImmediateEmail),
      statusTagihan: b.status_tagihan || 'BELUM DIBAYAR',
      keterangan: sanitizeText(b.keterangan, 500),
    });
    await recordAdminLog(req.userRecord!.firebase_uid, 'BUAT_TAGIHAN', `${bill.billing_id} (H-${offsetDays})`);
    res.json({ bill });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal menyimpan tagihan' });
  }
});

adminRouter.post('/admin/billing/generate-from-subs', async (req: AuthedRequest, res) => {
  const result = await generateBillingFromSubscriptions();
  await recordAdminLog(req.userRecord!.firebase_uid, 'GENERATE_TAGIHAN_LANGGANAN', `${result.createdCount} tagihan dibuat`);
  res.json(result);
});

adminRouter.post('/admin/billing/:id/remind', async (req: AuthedRequest, res) => {
  const [rawBills, products] = await Promise.all([
    readSheet<BillingRecord>('Billing'),
    readSheet<ProductRecord>('Products'),
  ]);
  const bills = await enrichBillingWithMetadata(rawBills);
  const bill = bills.find((b) => b.billing_id === req.params.id);
  if (!bill) {
    res.status(404).json({ error: 'Tagihan tidak ditemukan.' });
    return;
  }
  const appUrl = getAppBaseUrl();
  const cta = resolveBillingEmailCta(bill, appUrl, products);
  const dueDisplay = `${bill.tanggal_jatuh_tempo} pukul ${bill.waktu_jatuh_tempo || '08:00'} WIB`;
  const result = await dispatchEmail({
    recipient: bill.email,
    recipientType: 'CUSTOMER',
    emailType: 'BILLING_REMINDER',
    relatedId: bill.billing_id,
    subject: `Jalenku Indonesia — Pengingat Perpanjangan ${bill.billing_id} — ${bill.nama_tagihan}`,
    title: 'Pengingat Perpanjangan Langganan',
    recipientName: bill.nama_pelanggan,
    bodyLines: [
      `Ini adalah pengingat perpanjangan untuk ${bill.nama_tagihan} yang jatuh tempo pada ${dueDisplay}.`,
      bill.product_name || bill.product_id
        ? `Klik tombol PERPANJANG SEKARANG di bawah ini untuk langsung diarahkan ke halaman produk ${bill.product_name || bill.nama_tagihan}.`
        : 'Silakan selesaikan pembayaran tepat waktu agar layanan Anda tetap aktif.',
    ],
    details: [
      { label: 'Nomor Tagihan', value: bill.billing_id },
      { label: 'Produk / Layanan', value: bill.product_name || bill.nama_tagihan },
      { label: 'Nominal', value: `Rp ${bill.jumlah_tagihan.toLocaleString('id-ID')}` },
      { label: 'Jatuh Tempo', value: dueDisplay },
      { label: 'Status', value: bill.status_tagihan },
    ],
    ctaLabel: cta.ctaLabel,
    ctaUrl: cta.ctaUrl,
    uniqueKey: `MANUAL_REMIND:${bill.billing_id}:${Date.now()}`,
    forceResend: true,
  });
  await recordAdminLog(req.userRecord!.firebase_uid, 'KIRIM_PENGINGAT_MANUAL', bill.billing_id);
  res.json(result);
});

adminRouter.post('/admin/billing/run-scheduler', async (req: AuthedRequest, res) => {
  const forceIgnoreTimeWindow = Boolean(req.body.ignoreTimeWindow);
  const result = await runBillingReminderScheduler(forceIgnoreTimeWindow);
  await recordAdminLog(
    req.userRecord!.firebase_uid,
    'JALANKAN_SCHEDULER_TAGIHAN',
    `Checked=${result.checkedBills}, Sent=${result.sentCount}, Overdue=${result.overdueMarked}`
  );
  res.json(result);
});

adminRouter.delete('/admin/billing/:id', async (req: AuthedRequest, res) => {
  const id = sanitizeText(req.params.id, 80);
  if (!id) {
    res.status(400).json({ error: 'ID tagihan tidak valid.' });
    return;
  }
  const ok = await deleteSheetRow<BillingRecord>('Billing', 'billing_id', id);
  if (!ok) {
    res.status(404).json({ error: 'Tagihan tidak ditemukan.' });
    return;
  }
  await Promise.all([
    deleteBillingMetadata(id),
    deleteSheetRowsWhere<BillingReminderRecord>('Billing_Reminders', (r) => r.billing_id === id),
  ]);
  await recordAdminLog(req.userRecord!.firebase_uid, 'HAPUS_TAGIHAN', id);
  res.json({ ok: true });
});

// 9. Email Settings, Logs & Queue
adminRouter.get('/admin/email-settings', async (_req, res) => {
  const config = await getEmailConfig();
  res.json({ config });
});

adminRouter.put('/admin/email-settings', async (req: AuthedRequest, res) => {
  const prevCfg = await getEmailConfig();
  const saved = await saveEmailConfig(req.body.config);
  if (prevCfg.emailLogoUrl && prevCfg.emailLogoUrl !== saved.emailLogoUrl) {
    await cleanupUnusedDriveFile(prevCfg.emailLogoUrl);
  }
  const cleanAdmin = String(saved?.adminEmail || '').trim();
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanAdmin) && cleanAdmin.toLowerCase() !== 'admin@jalenku.id') {
    await upsertSheetRow<SettingRecord>('Settings', 'setting_key', {
      setting_key: 'email_admin',
      setting_value: cleanAdmin,
      deskripsi: 'Email resmi Admin toko (tersinkron dengan Email_Settings)',
    }).catch(() => {});
  }
  await recordAdminLog(req.userRecord!.firebase_uid, 'UPDATE_EMAIL_SETTINGS', 'Pembaruan konfigurasi & jadwal jatuh tempo email');
  res.json({ config: saved });
});

adminRouter.get('/admin/email-logs', async (_req, res) => {
  await prefetchSheets(['Email_Logs', 'Email_Queue']);
  const [logs, queue, diagnostics] = await Promise.all([
    readSheet<EmailLogRecord>('Email_Logs'),
    readSheet<EmailQueueRecord>('Email_Queue'),
    getEmailDiagnostics(),
  ]);
  res.json({
    logs: logs.sort((a, b) => b.sent_at.localeCompare(a.sent_at)),
    queue: queue.sort((a, b) => b.scheduled_at.localeCompare(a.scheduled_at)),
    diagnostics,
  });
});

adminRouter.post('/admin/email-queue/process', async (req: AuthedRequest, res) => {
  const result = await processPendingEmailQueue();
  await recordAdminLog(
    req.userRecord!.firebase_uid,
    'PROCESS_EMAIL_QUEUE',
    `Pending=${result.totalPending}, Sent=${result.sentCount}, Failed=${result.failedCount}`
  ).catch(() => {});
  res.json(result);
});

adminRouter.post('/admin/email-queue/:id/retry', async (req: AuthedRequest, res) => {
  const result = await retryEmailQueueItem(String(req.params.id));
  await recordAdminLog(req.userRecord!.firebase_uid, 'RETRY_EMAIL', String(req.params.id));
  res.json(result);
});

adminRouter.delete('/admin/email-logs/:id', async (req: AuthedRequest, res) => {
  const id = sanitizeText(req.params.id, 80);
  if (!id) {
    res.status(400).json({ error: 'ID riwayat email tidak valid.' });
    return;
  }
  const ok = await deleteSheetRow<EmailLogRecord>('Email_Logs', 'email_id', id);
  if (!ok) {
    res.status(404).json({ error: 'Riwayat email tidak ditemukan.' });
    return;
  }
  await recordAdminLog(req.userRecord!.firebase_uid, 'HAPUS_EMAIL_LOG', id);
  res.json({ ok: true });
});

adminRouter.delete('/admin/email-logs', async (req: AuthedRequest, res) => {
  const clearedCount = await clearSheetRows('Email_Logs');
  await recordAdminLog(req.userRecord!.firebase_uid, 'BERSIHKAN_EMAIL_LOGS', `${clearedCount} baris dihapus`);
  res.json({ ok: true, clearedCount });
});

adminRouter.delete('/admin/email-queue/:id', async (req: AuthedRequest, res) => {
  const id = sanitizeText(req.params.id, 80);
  if (!id) {
    res.status(400).json({ error: 'ID antrean email tidak valid.' });
    return;
  }
  const ok = await deleteSheetRow<EmailQueueRecord>('Email_Queue', 'queue_id', id);
  if (!ok) {
    res.status(404).json({ error: 'Antrean email tidak ditemukan.' });
    return;
  }
  await recordAdminLog(req.userRecord!.firebase_uid, 'HAPUS_EMAIL_QUEUE', id);
  res.json({ ok: true });
});

// 10. Vouchers & Points Rules
adminRouter.get('/admin/vouchers', async (_req, res) => {
  await prefetchSheets(['Vouchers', 'Points']);
  const [vouchers, points] = await Promise.all([
    readSheet<VoucherRecord>('Vouchers'),
    readSheet<PointRecord>('Points'),
  ]);
  res.json({ vouchers, points });
});

adminRouter.post('/admin/vouchers', async (req: AuthedRequest, res) => {
  const b = req.body;
  const isNewVoucher = !sanitizeText(b.voucher_id, 60);
  const v: VoucherRecord = {
    voucher_id: sanitizeText(b.voucher_id, 60) || generateId('VCR'),
    kode_voucher: sanitizeText(b.kode_voucher, 40).toUpperCase(),
    nama_voucher: sanitizeText(b.nama_voucher, 120),
    jenis_diskon: b.jenis_diskon === 'PERSENTASE' ? 'PERSENTASE' : 'NOMINAL',
    nilai_diskon: Number(b.nilai_diskon || 0),
    minimal_pembelian: Number(b.minimal_pembelian || 0),
    maksimal_diskon: Number(b.maksimal_diskon || 0),
    biaya_poin: Number(b.biaya_poin || 0),
    masa_berlaku: sanitizeText(b.masa_berlaku, 20),
    kuota: Number(b.kuota || 100),
    kuota_terpakai: Number(b.kuota_terpakai || 0),
    status: b.status === 'NONAKTIF' ? 'NONAKTIF' : 'AKTIF',
  };
  await upsertSheetRow<VoucherRecord>('Vouchers', 'voucher_id', v);
  if (isNewVoucher && v.status === 'AKTIF' && v.biaya_poin === 0 && v.kode_voucher) {
    const discLabel =
      v.jenis_diskon === 'PERSENTASE'
        ? `${v.nilai_diskon}%`
        : `Rp ${v.nilai_diskon.toLocaleString('id-ID')}`;
    void broadcastStoreInfoPush({
      kind: 'PROMO',
      title: `Promo Voucher Baru: ${v.kode_voucher}`,
      body: `Gunakan kode ${v.kode_voucher} (${v.nama_voucher || 'Promo Spesial'}) untuk potongan ${discLabel} saat checkout!`,
      url: '/products',
      audience: 'customers',
    }).catch(() => {});
  }
  await recordAdminLog(req.userRecord!.firebase_uid, 'SIMPAN_VOUCHER', v.kode_voucher);
  res.json({ voucher: v });
});

adminRouter.delete('/admin/vouchers/:id', async (req: AuthedRequest, res) => {
  const id = sanitizeText(req.params.id, 80);
  const ok = await deleteSheetRow<VoucherRecord>('Vouchers', 'voucher_id', id);
  if (!ok) {
    res.status(404).json({ error: 'Voucher tidak ditemukan.' });
    return;
  }
  await recordAdminLog(req.userRecord!.firebase_uid, 'HAPUS_VOUCHER', id);
  res.json({ ok });
});

adminRouter.delete('/admin/points/:id', async (req: AuthedRequest, res) => {
  const id = sanitizeText(req.params.id, 80);
  if (!id) {
    res.status(400).json({ error: 'ID riwayat poin tidak valid.' });
    return;
  }
  const ok = await deleteSheetRow<PointRecord>('Points', 'point_id', id);
  if (!ok) {
    res.status(404).json({ error: 'Riwayat poin tidak ditemukan.' });
    return;
  }
  await recordAdminLog(req.userRecord!.firebase_uid, 'HAPUS_POIN', id);
  res.json({ ok: true });
});

// 11. Settings & Admin Logs
const PROTECTED_SETTING_KEYS = new Set([
  'preview_admin_password_hash',
  'midtrans_sandbox_server_key',
  'midtrans_production_server_key',
  'gas_shared_secret',
  'vapid_private_key',
]);

function filterPublicAdminSettings(settings: Record<string, string>): Record<string, string> {
  const safe: Record<string, string> = {};
  for (const [k, v] of Object.entries(settings)) {
    if (!PROTECTED_SETTING_KEYS.has(k)) {
      safe[k] = v;
    }
  }
  return safe;
}

adminRouter.get('/admin/settings', async (_req, res) => {
  await prefetchSheets(['Settings', 'Admin_Logs']);
  const [rawSettings, logs] = await Promise.all([
    getSettingsMap(),
    readSheet<AdminLogRecord>('Admin_Logs'),
  ]);
  const settings = filterPublicAdminSettings(rawSettings);
  res.json({ settings, logs: logs.sort((a, b) => b.waktu.localeCompare(a.waktu)).slice(0, 100) });
});

adminRouter.delete('/admin/logs/:id', async (req, res) => {
  const id = sanitizeText(req.params.id, 80);
  if (!id) {
    res.status(400).json({ error: 'ID log tidak valid.' });
    return;
  }
  const ok = await deleteSheetRow<AdminLogRecord>('Admin_Logs', 'log_id', id);
  if (!ok) {
    res.status(404).json({ error: 'Log aktivitas tidak ditemukan.' });
    return;
  }
  res.json({ ok: true });
});

adminRouter.delete('/admin/logs', async (_req, res) => {
  const clearedCount = await clearSheetRows('Admin_Logs');
  res.json({ ok: true, clearedCount });
});

adminRouter.put('/admin/settings', async (req: AuthedRequest, res) => {
  const updates = req.body.settings as Record<string, string>;
  if (!updates || typeof updates !== 'object') {
    res.status(400).json({ error: 'Payload settings tidak valid.' });
    return;
  }
  if (updates.admin_fee_percent !== undefined) {
    const rawFeeStr = String(updates.admin_fee_percent ?? '').replace(',', '.').trim();
    const parsedFee = rawFeeStr === '' ? 0 : Number(rawFeeStr);
    if (!Number.isFinite(parsedFee) || parsedFee < 0 || parsedFee > 100) {
      res.status(400).json({ error: 'Persentase biaya admin harus bernilai antara 0% sampai 100%.' });
      return;
    }
    updates.admin_fee_percent = String(Math.round(parsedFee * 100) / 100);
  }
  for (const pctKey of ['midtrans_fee_qris_percent', 'midtrans_fee_ewallet_percent', 'midtrans_fee_cc_percent']) {
    if (updates[pctKey] !== undefined) {
      const parsed = Number(String(updates[pctKey] ?? '').replace(',', '.').trim());
      if (!Number.isFinite(parsed) || parsed < 0 || parsed > 50) {
        res.status(400).json({ error: `Tarif persentase ${pctKey} harus antara 0% sampai 50%.` });
        return;
      }
      updates[pctKey] = String(Math.round(parsed * 1000) / 1000);
    }
  }
  for (const flatKey of ['midtrans_fee_va_flat', 'midtrans_fee_cstore_flat', 'midtrans_fee_cc_flat']) {
    if (updates[flatKey] !== undefined) {
      const parsed = Number(String(updates[flatKey] ?? '').trim());
      if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100000) {
        res.status(400).json({ error: `Nominal tarif ${flatKey} harus antara Rp 0 sampai Rp 100.000.` });
        return;
      }
      updates[flatKey] = String(Math.round(parsed));
    }
  }
  const existing = await readSheet<SettingRecord>('Settings');
  const prevMaint = existing.find((s) => s.setting_key === 'maintenance_mode')?.setting_value === 'true';
  const prevStatus = String(existing.find((s) => s.setting_key === 'store_status')?.setting_value || 'BUKA');
  const prevHours = String(existing.find((s) => s.setting_key === 'operational_hours')?.setting_value || '').trim();
  const prevAnnouncement = String(existing.find((s) => s.setting_key === 'announcement')?.setting_value || '').trim();
  const prevLogoUrl = String(existing.find((s) => s.setting_key === 'logo_url')?.setting_value || '').trim();
  const updatedKeys: string[] = [];
  for (const [key, val] of Object.entries(updates)) {
    if (PROTECTED_SETTING_KEYS.has(key)) continue;
    updatedKeys.push(key);
    const found = existing.find((s) => s.setting_key === key);
    await upsertSheetRow<SettingRecord>('Settings', 'setting_key', {
      setting_key: key,
      setting_value: String(val ?? ''),
      deskripsi: found?.deskripsi || '',
    });
  }
  if (updates.logo_url !== undefined && prevLogoUrl && prevLogoUrl !== String(updates.logo_url || '').trim()) {
    await cleanupUnusedDriveFile(prevLogoUrl);
  }

  // Keep Email_Settings.adminEmail synchronized with Settings.email_admin
  const nextAdminEmail = String(updates.email_admin || '').trim();
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextAdminEmail) && nextAdminEmail.toLowerCase() !== 'admin@jalenku.id') {
    try {
      const currentEmailCfg = await getEmailConfig();
      if (currentEmailCfg.adminEmail.trim().toLowerCase() !== nextAdminEmail.toLowerCase()) {
        await saveEmailConfig({ ...currentEmailCfg, adminEmail: nextAdminEmail });
      }
    } catch {
      // ignore non-fatal sync error
    }
  }

  const nextMaint = updates.maintenance_mode === 'true';
  if (updates.maintenance_mode !== undefined && nextMaint !== prevMaint) {
    const syncedStatus: StoreStatus = nextMaint ? 'MAINTENANCE' : 'BUKA';
    await Promise.all([
      upsertSheetRow<SettingRecord>('Settings', 'setting_key', {
        setting_key: 'store_status',
        setting_value: syncedStatus,
        deskripsi: 'Status operasional toko (BUKA/SIBUK/TUTUP/MAINTENANCE)',
      }),
      upsertSheetRow<SettingRecord>('Settings', 'setting_key', {
        setting_key: 'store_status_updated_at',
        setting_value: nowWibIso(),
        deskripsi: 'Waktu terakhir pembaruan status toko',
      }),
      upsertSheetRow<SettingRecord>('Settings', 'setting_key', {
        setting_key: 'auto_last_effective_store_status',
        setting_value: syncedStatus,
        deskripsi: 'Cache status operasional efektif terakhir untuk auto-push jadwal buka/tutup',
      }),
    ]);
    await broadcastStoreStatusNotification({
      storeStatus: syncedStatus,
      note: updates.store_status_note,
    }).catch(() => {});
  } else if (updates.store_status && updates.store_status !== prevStatus) {
    const normalizedStatus = (['BUKA', 'TUTUP', 'MAINTENANCE', 'SIBUK'].includes(updates.store_status)
      ? updates.store_status
      : 'BUKA') as StoreStatus;
    await Promise.all([
      upsertSheetRow<SettingRecord>('Settings', 'setting_key', {
        setting_key: 'store_status_updated_at',
        setting_value: nowWibIso(),
        deskripsi: 'Waktu terakhir pembaruan status toko',
      }),
      upsertSheetRow<SettingRecord>('Settings', 'setting_key', {
        setting_key: 'auto_last_effective_store_status',
        setting_value: normalizedStatus,
        deskripsi: 'Cache status operasional efektif terakhir untuk auto-push jadwal buka/tutup',
      }),
    ]);
    await broadcastStoreStatusNotification({
      storeStatus: normalizedStatus,
      note: updates.store_status_note,
    }).catch(() => {});
  }

  // Trigger Web Push popup when Jam Buka Toko (operational_hours) changes
  const nextHours = String(updates.operational_hours ?? '').trim();
  if (updates.operational_hours !== undefined && nextHours && nextHours !== prevHours) {
    await broadcastStoreInfoPush({
      kind: 'HOURS',
      title: 'JALENKU INDONESIA — Info Jam Buka Toko',
      body: `Jam operasional layanan toko kini: ${nextHours}`,
      url: '/',
    }).catch(() => {});
  }

  // Trigger Web Push popup when Pengumuman / Info Pembaruan Toko changes
  const nextAnnouncement = String(updates.announcement ?? '').trim();
  if (updates.announcement !== undefined && nextAnnouncement && nextAnnouncement !== prevAnnouncement) {
    await broadcastStoreInfoPush({
      kind: 'UPDATE',
      title: 'JALENKU INDONESIA — Info Pembaruan Toko',
      body: nextAnnouncement,
      url: '/',
    }).catch(() => {});
  }

  await recordAdminLog(req.userRecord!.firebase_uid, 'UPDATE_SETTINGS', updatedKeys.join(', '));
  res.json({ settings: filterPublicAdminSettings(await getSettingsMap()) });
});

// Store Status & Web Push Device Notification Management
adminRouter.put('/admin/store-status', async (req: AuthedRequest, res) => {
  try {
    const rawStatus = String(req.body?.status || '').trim().toUpperCase();
    const status: StoreStatus =
      rawStatus === 'TUTUP' || rawStatus === 'MAINTENANCE' || rawStatus === 'SIBUK'
        ? (rawStatus as StoreStatus)
        : 'BUKA';
    const note = sanitizeText(req.body?.note, 260);
    const customTitle = sanitizeText(req.body?.customTitle, 120);
    const operationalHours = sanitizeText(req.body?.operationalHours, 160);
    const notifyDevices = req.body?.notifyDevices !== false;
    const audience =
      req.body?.audience === 'customers' || req.body?.audience === 'admins' ? req.body.audience : 'all';
    const updatedAt = nowWibIso();

    const settingWrites: Array<Promise<unknown>> = [
      upsertSheetRow<SettingRecord>('Settings', 'setting_key', {
        setting_key: 'store_status',
        setting_value: status,
        deskripsi: 'Status operasional toko (BUKA/SIBUK/TUTUP/MAINTENANCE)',
      }),
      upsertSheetRow<SettingRecord>('Settings', 'setting_key', {
        setting_key: 'store_status_note',
        setting_value: note,
        deskripsi: 'Pesan singkat status operasional toko',
      }),
      upsertSheetRow<SettingRecord>('Settings', 'setting_key', {
        setting_key: 'maintenance_mode',
        setting_value: status === 'MAINTENANCE' ? 'true' : 'false',
        deskripsi: 'Mode pemeliharaan',
      }),
      upsertSheetRow<SettingRecord>('Settings', 'setting_key', {
        setting_key: 'store_status_updated_at',
        setting_value: updatedAt,
        deskripsi: 'Waktu terakhir pembaruan status toko',
      }),
    ];

    if (operationalHours) {
      settingWrites.push(
        upsertSheetRow<SettingRecord>('Settings', 'setting_key', {
          setting_key: 'operational_hours',
          setting_value: operationalHours,
          deskripsi: 'Jam operasional toko',
        })
      );
    }

    const currentSettings = !operationalHours ? await getSettingsMap().catch(() => ({} as Record<string, string>)) : {};
    const effectiveHours = operationalHours || currentSettings.operational_hours || undefined;
    const effectiveState = resolveEffectiveStoreState({
      operationalHours: effectiveHours,
      manualStoreStatus: status,
      maintenanceMode: status === 'MAINTENANCE',
      rawStatusNote: note,
    });
    settingWrites.push(
      upsertSheetRow<SettingRecord>('Settings', 'setting_key', {
        setting_key: 'auto_last_effective_store_status',
        setting_value: effectiveState.storeStatus,
        deskripsi: 'Cache status operasional efektif terakhir untuk auto-push jadwal buka/tutup',
      })
    );

    await Promise.all(settingWrites);

    const effectiveNote =
      note || (operationalHours && status === 'BUKA' ? `Jam buka toko: ${operationalHours}` : '');

    const pushResult = await broadcastStoreStatusNotification({
      storeStatus: status,
      note: effectiveNote,
      customTitle,
      audience,
      sendPush: notifyDevices,
      recordInApp: true,
    });

    await recordAdminLog(
      req.userRecord!.firebase_uid,
      'UPDATE_STORE_STATUS',
      `${status}${note ? ` (${note})` : ''} · Push ${pushResult.sent}/${pushResult.targeted} perangkat`
    );

    res.json({
      ok: true,
      storeStatus: status,
      storeStatusNote: note,
      storeStatusUpdatedAt: updatedAt,
      maintenanceMode: status === 'MAINTENANCE',
      pushResult,
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memperbarui status toko' });
  }
});

adminRouter.post('/admin/push/broadcast', async (req: AuthedRequest, res) => {
  try {
    const title = sanitizeText(req.body?.title, 120);
    const body = sanitizeText(req.body?.body, 320);
    const url = sanitizeText(req.body?.url, 200) || '/';
    const statusType = sanitizeText(req.body?.statusType, 40) || 'INFO';
    const audience =
      req.body?.audience === 'customers' || req.body?.audience === 'admins' ? req.body.audience : 'all';

    if (!title || !body) {
      res.status(400).json({ error: 'Judul dan isi notifikasi wajib diisi.' });
      return;
    }

    const [, pushResult] = await Promise.all([
      createNotification({
        userId: 'ALL',
        judul: title,
        pesan: body,
        jenis: 'SISTEM',
      }),
      sendPushToTarget({
        audience,
        title,
        body,
        url,
        tag: `jalenku-broadcast-${statusType.toLowerCase()}`,
        statusType,
      }),
    ]);

    await recordAdminLog(
      req.userRecord!.firebase_uid,
      'PUSH_BROADCAST',
      `${title} -> ${pushResult.sent}/${pushResult.targeted} perangkat`
    );

    res.json({ ok: true, pushResult });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal mengirim push broadcast' });
  }
});

adminRouter.post('/admin/push/test', async (req: AuthedRequest, res) => {
  try {
    const subPayload = req.body?.subscription as
      | { endpoint?: string; keys?: { p256dh?: string; auth?: string } }
      | undefined;
    if (subPayload?.endpoint && subPayload.keys?.p256dh && subPayload.keys?.auth) {
      await registerDevicePushSubscription({
        userId: req.userRecord!.user_id,
        role: req.userRecord!.role,
        endpoint: subPayload.endpoint,
        p256dh: subPayload.keys.p256dh,
        auth: subPayload.keys.auth,
        userAgent: req.headers['user-agent'],
      });
    }

    const title = 'JALENKU INDONESIA — Uji Notifikasi Bilah Status';
    const body = 'Berhasil! Perangkat ini siap menerima popup status toko buka, tutup, maintenance & pesanan.';
    let result = await sendPushToTarget({
      audience: 'user',
      userId: req.userRecord!.user_id,
      title,
      body,
      url: '/admin?tab=app-settings',
      tag: 'jalenku-push-test',
      statusType: 'TEST',
    });

    if (result.targeted === 0) {
      result = await sendPushToTarget({
        audience: 'admins',
        title,
        body,
        url: '/admin?tab=app-settings',
        tag: 'jalenku-push-test',
        statusType: 'TEST',
      });
    }

    res.json({ ok: result.sent > 0, pushResult: result });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal menguji notifikasi perangkat' });
  }
});

adminRouter.get('/admin/push/subscriptions', async (_req, res) => {
  try {
    const subs = await readSheet<PushSubscriptionRecord>('Push_Subscriptions');
    const safeList = subs
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
      .map((s) => {
        let endpointHost = '-';
        try {
          endpointHost = new URL(s.endpoint).hostname;
        } catch {
          endpointHost = '-';
        }
        return {
          sub_id: s.sub_id,
          user_id: s.user_id,
          role: s.role,
          device_label: s.device_label,
          endpoint_host: endpointHost,
          status: s.status,
          created_at: s.created_at,
          updated_at: s.updated_at,
        };
      });
    res.json({ subscriptions: safeList });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memuat daftar perangkat push' });
  }
});

adminRouter.delete('/admin/push/subscriptions/:id', async (req: AuthedRequest, res) => {
  const id = sanitizeText(req.params.id, 80);
  if (!id) {
    res.status(400).json({ error: 'ID perangkat tidak valid.' });
    return;
  }
  const ok = await deleteSheetRow<PushSubscriptionRecord>('Push_Subscriptions', 'sub_id', id);
  if (!ok) {
    res.status(404).json({ error: 'Perangkat tidak ditemukan.' });
    return;
  }
  await recordAdminLog(req.userRecord!.firebase_uid, 'HAPUS_PUSH_DEVICE', id);
  res.json({ ok: true });
});

adminRouter.get('/admin/push/vapid', async (_req, res) => {
  try {
    const vapid = await getVapidStatusForAdmin();
    res.json({ vapid });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memuat kunci VAPID Web Push' });
  }
});

adminRouter.post('/admin/push/vapid/sync', async (req: AuthedRequest, res) => {
  try {
    const regenerate = Boolean(req.body?.regenerate);
    const subject = sanitizeText(req.body?.subject, 160);
    const result = await syncOrRegenerateVapidForAdmin({
      regenerate,
      subject: subject || undefined,
    });
    await recordAdminLog(
      req.userRecord!.firebase_uid,
      regenerate ? 'REGENERATE_VAPID_GAS' : 'SYNC_VAPID_GAS',
      `gasSynced=${result.gasSynced} subject=${result.subject}`
    );
    res.json({ ok: true, vapid: result });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal menyinkronkan kunci VAPID ke GAS' });
  }
});

adminRouter.get('/admin/integrations/midtrans', async (_req, res) => {
  try {
    const midtrans = await getMidtransAdminView();
    res.json({ midtrans });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memuat pengaturan Midtrans' });
  }
});

adminRouter.put('/admin/integrations/midtrans', async (req: AuthedRequest, res) => {
  try {
    const body = req.body as {
      mode?: string;
      sandbox?: {
        merchantId?: string;
        clientKey?: string;
        serverKey?: string;
        clearServerKey?: boolean;
      };
      production?: {
        merchantId?: string;
        clientKey?: string;
        serverKey?: string;
        clearServerKey?: boolean;
      };
    };
    const midtrans = await saveMidtransAdminConfig({
      mode: body.mode,
      sandbox: body.sandbox,
      production: body.production,
    });
    await recordAdminLog(
      req.userRecord!.firebase_uid,
      'UPDATE_MIDTRANS_CONFIG',
      `Mode=${midtrans.mode.toUpperCase()}, Configured=${midtrans.activeConfigured}`
    );
    res.json({ ok: true, midtrans });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal menyimpan pengaturan Midtrans' });
  }
});

adminRouter.post('/admin/integrations/midtrans/test', async (req, res) => {
  try {
    const mode = req.body?.mode === 'production' ? 'production' : req.body?.mode === 'sandbox' ? 'sandbox' : undefined;
    const result = await testMidtransCredentials(mode);
    res.json(result);
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Gagal menguji koneksi Midtrans' });
  }
});

adminRouter.get('/admin/integrations/gas', async (_req, res) => {
  try {
    const gas = await getGasAdminView();
    res.json({ gas });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memuat konfigurasi GAS Email' });
  }
});

adminRouter.put('/admin/integrations/gas', async (req: AuthedRequest, res) => {
  try {
    const body = req.body as {
      webAppUrl?: string;
      sharedSecret?: string;
      clearSharedSecret?: boolean;
    };
    let gas = await saveGasAdminConfig({
      webAppUrl: body.webAppUrl,
      sharedSecret: body.sharedSecret,
      clearSharedSecret: body.clearSharedSecret,
    });
    let wsCfg = getWorkspaceResourceConfig();
    let restoredFromCloud = false;

    if (gas.configured) {
      if (!wsCfg.spreadsheetId || !wsCfg.rootFolderId) {
        try {
          const cloudWs = await callGasWebApp<{
            ok?: boolean;
            spreadsheetId?: string;
            rootFolderId?: string;
            spreadsheetCleared?: boolean;
            rootFolderCleared?: boolean;
            updatedAt?: string;
          }>('getWorkspaceConfig');
          const pullSheet =
            !wsCfg.spreadsheetId && !cloudWs.spreadsheetCleared && cloudWs.spreadsheetId
              ? cloudWs.spreadsheetId
              : undefined;
          const pullFolder =
            !wsCfg.rootFolderId && !cloudWs.rootFolderCleared && cloudWs.rootFolderId
              ? cloudWs.rootFolderId
              : undefined;

          if (pullSheet || pullFolder) {
            applyCloudHydratedWorkspaceConfig({
              spreadsheetId: pullSheet,
              rootFolderId: pullFolder,
              updatedAt: cloudWs.updatedAt,
            });
            invalidateSheetCache();
            invalidateCloudHydrationCache();
            restoredFromCloud = true;
            wsCfg = getWorkspaceResourceConfig();
            if (pullSheet) {
              try {
                gas = await saveGasAdminConfig({
                  webAppUrl: body.webAppUrl,
                  sharedSecret: body.sharedSecret,
                  clearSharedSecret: body.clearSharedSecret,
                });
              } catch {
                // Non-fatal
              }
            }
          }
        } catch {
          // Non-fatal if GAS getWorkspaceConfig is temporarily unreachable
        }
      }

      if (wsCfg.spreadsheetId || wsCfg.rootFolderId) {
        try {
          await persistWorkspaceConfigToCloud({
            spreadsheetId: wsCfg.spreadsheetId,
            rootFolderId: wsCfg.rootFolderId,
          });
        } catch {
          // Non-fatal
        }
      }
    }

    try {
      await recordAdminLog(
        req.userRecord!.firebase_uid,
        'UPDATE_GAS_CONFIG',
        `Configured=${gas.configured}, RestoredFromGas=${restoredFromCloud}`
      );
    } catch {
      // Do not fail if Spreadsheet ID not configured yet
    }
    res.json({
      ok: true,
      gas,
      restoredFromCloud,
      workspace: {
        spreadsheetId: wsCfg.spreadsheetId,
        rootFolderId: wsCfg.rootFolderId,
        sheetsConfigured: isSheetsConfigured(),
        driveConfigured: isDriveConfigured(),
      },
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menyimpan konfigurasi GAS' });
  }
});

adminRouter.post('/admin/integrations/gas/test', async (_req, res) => {
  try {
    const result = await testGasConnection();
    const quotaText =
      result.connected && typeof result.remainingDailyEmailQuota === 'number'
        ? ` Sisa kuota email hari ini: ${result.remainingDailyEmailQuota}.`
        : '';
    res.json({
      ok: result.connected,
      connected: result.connected,
      message: result.connected
        ? `Google Apps Script (GAS) Web App terhubung dan terverifikasi.${quotaText}`
        : result.error || 'Gagal menghubungi GAS Web App.',
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Gagal menguji koneksi GAS' });
  }
});

// 12. Google Drive File Management
adminRouter.get('/admin/drive/files', async (_req, res) => {
  try {
    const files = await listDriveFiles();
    res.json({ files });
  } catch (err) {
    const formatted = formatGoogleWorkspaceError(err);
    res.status(formatted.status).json({
      error: formatted.message,
      ...(formatted.code ? { code: formatted.code } : {}),
    });
  }
});

adminRouter.post('/admin/drive/init-folders', async (req: AuthedRequest, res) => {
  try {
    const result = await createFolderStructure();
    await recordAdminLog(req.userRecord!.firebase_uid, 'INIT_DRIVE_FOLDERS', result.rootFolderId);
    res.json(result);
  } catch (err) {
    const formatted = formatGoogleWorkspaceError(err);
    res.status(formatted.status).json({
      error: formatted.message,
      ...(formatted.code ? { code: formatted.code } : {}),
    });
  }
});

adminRouter.post('/admin/upload-image', handleSingleUpload, async (req: AuthedRequest, res) => {
  try {
    if (!req.file) {
      res.status(400).json({ error: 'File gambar wajib dipilih.' });
      return;
    }

    const kind = sanitizeText(req.body?.kind || req.query?.kind, 30) || 'product';
    const previousUrl = sanitizeText(req.body?.previousUrl, 500);
    const detected = detectImageAsset(req.file.buffer, req.file.mimetype, req.file.originalname);

    if (!detected) {
      res.status(400).json({
        error:
          'Format file tidak didukung atau terindikasi tidak aman. Gunakan file gambar valid (JPG/JPEG, PNG, WEBP, GIF, BMP, AVIF, HEIC, ICO, TIFF, atau SVG aman, maks. 5 MB).',
      });
      return;
    }

    const folderMap: Record<string, DriveFolderName> = {
      banner: 'Application Assets',
      product: 'Product Images',
      category: 'Category Images',
      logo: 'Application Assets',
      'email-logo': 'Email Assets',
    };
    const folderName: DriveFolderName = folderMap[kind] || 'Application Assets';
    const safeStem = (req.file.originalname || kind)
      .replace(/\.[^/.]+$/, '')
      .replace(/[^a-zA-Z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || kind;
    const fileName = `${kind}-${safeStem}-${Date.now().toString(36)}.${detected.ext}`;

    const meta = await uploadFile({
      buffer: req.file.buffer,
      fileName,
      mimeType: detected.mimeType,
      folderName,
    });

    if (previousUrl && previousUrl !== meta.url) {
      await cleanupUnusedDriveFile(previousUrl);
    }

    await recordAdminLog(req.userRecord!.firebase_uid, 'UPLOAD_IMAGE_DRIVE', `${kind}: ${meta.name} (${meta.id})`);
    res.json({ file: meta });
  } catch (err) {
    const formatted = formatGoogleWorkspaceError(err);
    res.status(formatted.status).json({
      error: formatted.message,
      ...(formatted.code ? { code: formatted.code } : {}),
    });
  }
});

adminRouter.post('/admin/drive/upload', handleSingleUpload, async (req: AuthedRequest, res) => {
  try {
    if (!req.file) {
      res.status(400).json({ error: 'File wajib diunggah.' });
      return;
    }
    const allowedFolders: DriveFolderName[] = [
      'Product Images',
      'Category Images',
      'Digital Products',
      'Transaction Documents',
      'Email Assets',
      'Application Assets',
    ];
    const requestedFolder = String(req.body.folder || 'Product Images') as DriveFolderName;
    const folder: DriveFolderName = allowedFolders.includes(requestedFolder)
      ? requestedFolder
      : 'Product Images';

    const imageAsset = detectImageAsset(req.file.buffer, req.file.mimetype, req.file.originalname);
    const isSvgAttempt =
      req.file.mimetype?.toLowerCase() === 'image/svg+xml' ||
      /\.svg$/i.test(req.file.originalname || '');
    if (isSvgAttempt && !imageAsset) {
      res.status(400).json({
        error: 'File SVG mengandung elemen skrip yang tidak diperbolehkan.',
      });
      return;
    }

    const safeName = (req.file.originalname || 'upload.bin').replace(/[^a-zA-Z0-9._-]+/g, '_');
    const meta = await uploadFile({
      buffer: req.file.buffer,
      fileName: safeName,
      mimeType: imageAsset?.mimeType || req.file.mimetype || 'application/octet-stream',
      folderName: folder,
    });
    await recordAdminLog(req.userRecord!.firebase_uid, 'UPLOAD_DRIVE', `${meta.name} (${folder})`);
    res.json({ file: meta });
  } catch (err) {
    const formatted = formatGoogleWorkspaceError(err);
    res.status(formatted.status).json({
      error: formatted.message,
      ...(formatted.code ? { code: formatted.code } : {}),
    });
  }
});

adminRouter.delete('/admin/drive/files/:id', async (req: AuthedRequest, res) => {
  try {
    const fileId = sanitizeText(req.params.id, 120);
    const ok = await deleteFile(fileId);
    await recordAdminLog(req.userRecord!.firebase_uid, 'DELETE_DRIVE', fileId);
    res.json({ ok });
  } catch (err) {
    const formatted = formatGoogleWorkspaceError(err);
    res.status(formatted.status).json({
      error: formatted.message,
      ...(formatted.code ? { code: formatted.code } : {}),
    });
  }
});

adminRouter.get('/admin/drive/file/:id', async (req: AuthedRequest, res) => {
  try {
    const fileId = sanitizeText(req.params.id, 120);
    if (!fileId) {
      res.status(400).json({ error: 'ID file tidak valid.' });
      return;
    }
    const downloaded = await downloadDriveFile(fileId);
    res.setHeader('Content-Type', downloaded.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${downloaded.name.replace(/"/g, '')}"`);
    res.send(downloaded.data);
  } catch (err) {
    const formatted = formatGoogleWorkspaceError(err);
    res.status(formatted.status).json({
      error: formatted.message,
      ...(formatted.code ? { code: formatted.code } : {}),
    });
  }
});

// 13. Integration Diagnostics & Google Workspace Provisioning
adminRouter.get('/admin/integrations/status', async (req, res) => {
  const cfg = getWorkspaceResourceConfig();
  const shouldVerify = req.query.verify === '1' || req.query.verify === 'true';

  let sheetsConnected: boolean | undefined;
  let driveConnected: boolean | undefined;
  let sheetsError: string | undefined;
  let driveError: string | undefined;
  let sheetsCode: string | undefined;
  let driveCode: string | undefined;
  let spreadsheetTitle: string | undefined;
  let sheetCount: number | undefined;
  let rootFolderName: string | undefined;

  if (shouldVerify) {
    const [rawSheets, rawDrive] = await Promise.all([
      cfg.spreadsheetId && isSheetsConfigured() ? testSheetsConnection() : Promise.resolve(null),
      cfg.rootFolderId && isDriveConfigured() ? testDriveConnection() : Promise.resolve(null),
    ]);
    if (rawSheets) {
      sheetsConnected = rawSheets.connected;
      spreadsheetTitle = rawSheets.spreadsheetTitle;
      sheetCount = rawSheets.sheetCount;
      if (!rawSheets.connected && rawSheets.rawError) {
        const fmt = formatGoogleWorkspaceError(rawSheets.rawError);
        sheetsError = fmt.message;
        sheetsCode = fmt.code;
      } else if (!rawSheets.connected) {
        sheetsError = rawSheets.error;
      }
    }
    if (rawDrive) {
      driveConnected = rawDrive.connected;
      rootFolderName = rawDrive.rootFolderName;
      if (!rawDrive.connected && rawDrive.rawError) {
        const fmt = formatGoogleWorkspaceError(rawDrive.rawError);
        driveError = fmt.message;
        driveCode = fmt.code;
      } else if (!rawDrive.connected) {
        driveError = rawDrive.error;
      }
    }
  }

  const overrideState = getWorkspaceResourceOverrideState();

  res.json({
    spreadsheetId: cfg.spreadsheetId,
    rootFolderId: cfg.rootFolderId,
    spreadsheetOverridden: overrideState.spreadsheetOverridden,
    rootFolderOverridden: overrideState.rootFolderOverridden,
    updatedAt: cfg.updatedAt || null,
    hasWorkspaceToken: Boolean(getRequestGoogleAccessToken()),
    gasBridgeConfigured: isGasBridgeConfigured(),
    sheetsConfigured: isSheetsConfigured(),
    driveConfigured: isDriveConfigured(),
    ...(sheetsConnected !== undefined ? { sheetsConnected } : {}),
    ...(driveConnected !== undefined ? { driveConnected } : {}),
    ...(sheetsError ? { sheetsError } : {}),
    ...(driveError ? { driveError } : {}),
    ...(sheetsCode ? { sheetsCode } : {}),
    ...(driveCode ? { driveCode } : {}),
    ...(spreadsheetTitle ? { spreadsheetTitle } : {}),
    ...(sheetCount !== undefined ? { sheetCount } : {}),
    ...(rootFolderName ? { rootFolderName } : {}),
    sheetsServiceAccount: hasServiceAccountSheets(),
    driveServiceAccount: hasServiceAccountDrive(),
    envSpreadsheetIdSet: Boolean((process.env.GOOGLE_SPREADSHEET_ID || '').trim()),
    envRootFolderIdSet: Boolean((process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID || '').trim()),
    spreadsheetUrl: cfg.spreadsheetId ? `https://docs.google.com/spreadsheets/d/${cfg.spreadsheetId}/edit` : null,
    rootFolderUrl: cfg.rootFolderId ? `https://drive.google.com/drive/folders/${cfg.rootFolderId}` : null,
  });
});

adminRouter.put('/admin/integrations/workspace-config', async (req: AuthedRequest, res) => {
  try {
    if (req.body?.resetToEnv === true) {
      const resetCfg = clearWorkspaceResourceConfig();
      invalidateSheetCache();
      try {
        await recordAdminLog(
          req.userRecord!.firebase_uid,
          'RESET_WORKSPACE_CONFIG',
          `Sheets=${resetCfg.spreadsheetId || '-'}, Drive=${resetCfg.rootFolderId || '-'}`
        );
      } catch {
        // ignore if sheets not yet accessible
      }
      res.json({
        spreadsheetId: resetCfg.spreadsheetId,
        rootFolderId: resetCfg.rootFolderId,
        spreadsheetOverridden: false,
        rootFolderOverridden: false,
        hasWorkspaceToken: Boolean(getRequestGoogleAccessToken()),
        sheetsConfigured: isSheetsConfigured(),
        driveConfigured: isDriveConfigured(),
        sheetsServiceAccount: hasServiceAccountSheets(),
        driveServiceAccount: hasServiceAccountDrive(),
        envSpreadsheetIdSet: Boolean((process.env.GOOGLE_SPREADSHEET_ID || '').trim()),
        envRootFolderIdSet: Boolean((process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID || '').trim()),
        spreadsheetUrl: resetCfg.spreadsheetId
          ? `https://docs.google.com/spreadsheets/d/${resetCfg.spreadsheetId}/edit`
          : null,
        rootFolderUrl: resetCfg.rootFolderId
          ? `https://drive.google.com/drive/folders/${resetCfg.rootFolderId}`
          : null,
      });
      return;
    }

    const rawSheet = req.body.spreadsheetId !== undefined ? String(req.body.spreadsheetId) : undefined;
    const rawFolder = req.body.rootFolderId !== undefined ? String(req.body.rootFolderId) : undefined;

    const extractedSheet =
      rawSheet !== undefined ? extractGoogleResourceId(rawSheet, 'spreadsheet') : undefined;
    const extractedFolder =
      rawFolder !== undefined ? extractGoogleResourceId(rawFolder, 'folder') : undefined;

    const idPattern = /^[a-zA-Z0-9-_]{10,120}$/;
    if (extractedSheet && !idPattern.test(extractedSheet)) {
      res.status(400).json({
        error:
          'ID atau URL Google Spreadsheet tidak valid. Tempelkan ID atau link https://docs.google.com/spreadsheets/d/... yang benar.',
      });
      return;
    }
    if (extractedFolder && !idPattern.test(extractedFolder)) {
      res.status(400).json({
        error:
          'ID atau URL Folder Google Drive tidak valid. Tempelkan ID atau link https://drive.google.com/drive/folders/... yang benar.',
      });
      return;
    }

    const prevCfg = getWorkspaceResourceConfig();
    const prevSheetOverride = getWorkspaceResourceOverrideState();

    const saved = saveWorkspaceResourceConfig({
      spreadsheetId: extractedSheet,
      rootFolderId: extractedFolder,
    });
    invalidateSheetCache();
    invalidateCloudHydrationCache();

    let sheetsConnected = false;
    let driveConnected = false;
    let sheetsError: string | undefined;
    let driveError: string | undefined;
    let sheetsCode: string | undefined;
    let driveCode: string | undefined;
    let spreadsheetTitle: string | undefined;
    let sheetCount: number | undefined;
    let rootFolderName: string | undefined;

    if (saved.spreadsheetId) {
      if (isSheetsConfigured()) {
        try {
          await initializeDatabase();
          const st = await testSheetsConnection();
          sheetsConnected = st.connected;
          spreadsheetTitle = st.spreadsheetTitle;
          sheetCount = st.sheetCount;
          if (!st.connected && st.rawError) {
            const fmt = formatGoogleWorkspaceError(st.rawError);
            sheetsError = fmt.message;
            sheetsCode = fmt.code;
          } else if (!st.connected) {
            sheetsError = st.error;
          }
        } catch (err) {
          const fmt = formatGoogleWorkspaceError(err);
          sheetsError = fmt.message;
          sheetsCode = fmt.code;
        }
      } else {
        sheetsError =
          'ID Spreadsheet tersimpan. Atur URL Web App GAS & Shared Secret di bawah agar koneksi Google Sheets otomatis aktif.';
      }
    }

    if (saved.rootFolderId) {
      if (isDriveConfigured()) {
        try {
          const dt = await testDriveConnection();
          driveConnected = dt.connected;
          rootFolderName = dt.rootFolderName;
          if (dt.connected) {
            await createFolderStructure();
          } else if (dt.rawError) {
            const fmt = formatGoogleWorkspaceError(dt.rawError);
            driveError = fmt.message;
            driveCode = fmt.code;
          } else {
            driveError = dt.error;
          }
        } catch (err) {
          const fmt = formatGoogleWorkspaceError(err);
          driveError = fmt.message;
          driveCode = fmt.code;
        }
      } else {
        driveError =
          'ID Folder Drive tersimpan. Atur URL Web App GAS & Shared Secret di bawah agar koneksi Google Drive otomatis aktif.';
      }
    }

    if (sheetsConnected) {
      const runtimeGas = getRuntimeGasCredentials();
      if (runtimeGas.configured) {
        try {
          await saveGasAdminConfig({
            webAppUrl: runtimeGas.webAppUrl,
            sharedSecret: runtimeGas.sharedSecret,
          });
        } catch {
          // Non-fatal if Settings sheet mirror skipped
        }
      }
    }

    const clearedSheet =
      (rawSheet !== undefined && !saved.spreadsheetId) ||
      (!saved.spreadsheetId && prevSheetOverride.spreadsheetOverridden);
    const clearedFolder =
      (rawFolder !== undefined && !saved.rootFolderId) ||
      (!saved.rootFolderId && prevSheetOverride.rootFolderOverridden);

    try {
      await persistWorkspaceConfigToCloud({
        prevSpreadsheetId: prevCfg.spreadsheetId,
        prevRootFolderId: prevCfg.rootFolderId,
        spreadsheetId: saved.spreadsheetId,
        rootFolderId: saved.rootFolderId,
        clearedSheet,
        clearedFolder,
      });
    } catch {
      // Non-fatal if cloud metadata sync is skipped
    }

    try {
      await recordAdminLog(
        req.userRecord!.firebase_uid,
        'UPDATE_WORKSPACE_CONFIG',
        `Sheets=${saved.spreadsheetId || '-'}, Drive=${saved.rootFolderId || '-'}`
      );
    } catch {
      // Do not fail saving workspace IDs if Sheets log write is unavailable yet
    }

    const overrideState = getWorkspaceResourceOverrideState();

    res.json({
      spreadsheetId: saved.spreadsheetId,
      rootFolderId: saved.rootFolderId,
      spreadsheetOverridden: overrideState.spreadsheetOverridden,
      rootFolderOverridden: overrideState.rootFolderOverridden,
      hasWorkspaceToken: Boolean(getRequestGoogleAccessToken()),
      gasBridgeConfigured: isGasBridgeConfigured(),
      sheetsConfigured: isSheetsConfigured(),
      driveConfigured: isDriveConfigured(),
      sheetsConnected,
      driveConnected,
      sheetsError,
      driveError,
      sheetsCode,
      driveCode,
      ...(spreadsheetTitle ? { spreadsheetTitle } : {}),
      ...(sheetCount !== undefined ? { sheetCount } : {}),
      ...(rootFolderName ? { rootFolderName } : {}),
      sheetsServiceAccount: hasServiceAccountSheets(),
      driveServiceAccount: hasServiceAccountDrive(),
      envSpreadsheetIdSet: Boolean((process.env.GOOGLE_SPREADSHEET_ID || '').trim()),
      envRootFolderIdSet: Boolean((process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID || '').trim()),
      spreadsheetUrl: saved.spreadsheetId ? `https://docs.google.com/spreadsheets/d/${saved.spreadsheetId}/edit` : null,
      rootFolderUrl: saved.rootFolderId ? `https://drive.google.com/drive/folders/${saved.rootFolderId}` : null,
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal menyimpan ID Google Workspace' });
  }
});

adminRouter.post('/admin/integrations/sync-bundle/export', async (req: AuthedRequest, res) => {
  try {
    const gas = getRuntimeGasCredentials();
    const ws = getWorkspaceResourceConfig();
    if (!gas.webAppUrl && !gas.sharedSecret && !ws.spreadsheetId && !ws.rootFolderId) {
      res.status(400).json({
        error: 'Belum ada konfigurasi GAS, Spreadsheet, atau Drive yang tersimpan untuk dibuatkan kunci sinkronisasi.',
      });
      return;
    }

    const bundle = {
      v: 1,
      app: 'jalenku-indonesia',
      gasWebAppUrl: gas.webAppUrl || '',
      gasSharedSecret: gas.sharedSecret || '',
      spreadsheetId: ws.spreadsheetId || '',
      rootFolderId: ws.rootFolderId || '',
      exportedAt: nowWibIso(),
    };
    const syncKey = `JLK1.${Buffer.from(JSON.stringify(bundle), 'utf8').toString('base64url')}`;

    try {
      await recordAdminLog(
        req.userRecord!.firebase_uid,
        'EXPORT_SYNC_BUNDLE',
        `GAS=${gas.configured}, Sheet=${ws.spreadsheetId ? 'SET' : 'EMPTY'}, Drive=${ws.rootFolderId ? 'SET' : 'EMPTY'}`
      );
    } catch {
      // Non-fatal if Sheets not yet connected
    }

    res.json({
      ok: true,
      syncKey,
      summary: {
        hasGas: gas.configured,
        hasSpreadsheet: Boolean(ws.spreadsheetId),
        hasRootFolder: Boolean(ws.rootFolderId),
      },
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal membuat kunci sinkronisasi' });
  }
});

adminRouter.post('/admin/integrations/sync-bundle/import', async (req: AuthedRequest, res) => {
  try {
    const rawInput = typeof req.body?.syncKey === 'string' ? req.body.syncKey.trim() : '';
    if (!rawInput || rawInput.length > 4000) {
      res.status(400).json({ error: 'Kunci sinkronisasi kosong atau tidak valid.' });
      return;
    }

    let jsonText = rawInput;
    if (rawInput.startsWith('JLK1.')) {
      try {
        jsonText = Buffer.from(rawInput.slice(5), 'base64url').toString('utf8');
      } catch {
        res.status(400).json({ error: 'Format kunci sinkronisasi JLK1 tidak valid.' });
        return;
      }
    }

    let parsed: Record<string, unknown>;
    try {
      const dec = JSON.parse(jsonText) as unknown;
      if (!dec || typeof dec !== 'object' || Array.isArray(dec)) {
        res.status(400).json({ error: 'Isi kunci sinkronisasi tidak sesuai format.' });
        return;
      }
      parsed = dec as Record<string, unknown>;
    } catch {
      res.status(400).json({ error: 'Kunci sinkronisasi tidak dapat dibaca. Pastikan Anda menempelkan seluruh teks kunci tanpa terpotong.' });
      return;
    }

    if (parsed.app !== undefined && parsed.app !== 'jalenku-indonesia') {
      res.status(400).json({ error: 'Kunci sinkronisasi bukan milik aplikasi JALENKU INDONESIA.' });
      return;
    }

    const gasWebAppUrl = typeof parsed.gasWebAppUrl === 'string' ? parsed.gasWebAppUrl.replace(/[\r\n\t<>]/g, '').trim() : '';
    const gasSharedSecret = typeof parsed.gasSharedSecret === 'string' ? parsed.gasSharedSecret.replace(/[\r\n\t<>]/g, '').trim() : '';
    const spreadsheetId = typeof parsed.spreadsheetId === 'string' ? extractGoogleResourceId(parsed.spreadsheetId, 'spreadsheet') : '';
    const rootFolderId = typeof parsed.rootFolderId === 'string' ? extractGoogleResourceId(parsed.rootFolderId, 'folder') : '';

    if (gasWebAppUrl && (!isSafeHttpUrl(gasWebAppUrl) || gasWebAppUrl.length > 500)) {
      res.status(400).json({ error: 'URL Web App GAS di dalam kunci sinkronisasi tidak valid.' });
      return;
    }
    if (gasSharedSecret.length > 200) {
      res.status(400).json({ error: 'GAS Shared Secret di dalam kunci sinkronisasi melebihi batas panjang.' });
      return;
    }
    const idPattern = /^[a-zA-Z0-9-_]{10,120}$/;
    if (spreadsheetId && !idPattern.test(spreadsheetId)) {
      res.status(400).json({ error: 'ID Google Spreadsheet di dalam kunci sinkronisasi tidak valid.' });
      return;
    }
    if (rootFolderId && !idPattern.test(rootFolderId)) {
      res.status(400).json({ error: 'ID Folder Root Drive di dalam kunci sinkronisasi tidak valid.' });
      return;
    }

    if (!gasWebAppUrl && !gasSharedSecret && !spreadsheetId && !rootFolderId) {
      res.status(400).json({ error: 'Kunci sinkronisasi tidak berisi konfigurasi apa pun.' });
      return;
    }

    let gas = await saveGasAdminConfig({
      ...(gasWebAppUrl ? { webAppUrl: gasWebAppUrl } : {}),
      ...(gasSharedSecret ? { sharedSecret: gasSharedSecret } : {}),
    });

    if (spreadsheetId || rootFolderId) {
      saveWorkspaceResourceConfig({
        ...(spreadsheetId ? { spreadsheetId } : {}),
        ...(rootFolderId ? { rootFolderId } : {}),
      });
    }

    invalidateSheetCache();
    invalidateCloudHydrationCache();

    let wsCfg = getWorkspaceResourceConfig();
    if (gas.configured && (!wsCfg.spreadsheetId || !wsCfg.rootFolderId)) {
      try {
        const cloudWs = await callGasWebApp<{
          ok?: boolean;
          spreadsheetId?: string;
          rootFolderId?: string;
          spreadsheetCleared?: boolean;
          rootFolderCleared?: boolean;
          updatedAt?: string;
        }>('getWorkspaceConfig');
        const pullSheet =
          !wsCfg.spreadsheetId && !cloudWs.spreadsheetCleared && cloudWs.spreadsheetId
            ? cloudWs.spreadsheetId
            : undefined;
        const pullFolder =
          !wsCfg.rootFolderId && !cloudWs.rootFolderCleared && cloudWs.rootFolderId
            ? cloudWs.rootFolderId
            : undefined;
        if (pullSheet || pullFolder) {
          applyCloudHydratedWorkspaceConfig({
            spreadsheetId: pullSheet,
            rootFolderId: pullFolder,
            updatedAt: cloudWs.updatedAt,
          });
          invalidateSheetCache();
          wsCfg = getWorkspaceResourceConfig();
        }
      } catch {
        // Non-fatal
      }
    }

    let gasConnected = false;
    let sheetsConnected = false;
    let driveConnected = false;
    let sheetsError: string | undefined;
    let driveError: string | undefined;

    if (gas.configured) {
      const gTest = await testGasConnection();
      gasConnected = gTest.connected;
    }

    if (wsCfg.spreadsheetId && isSheetsConfigured()) {
      try {
        await initializeDatabase();
        const st = await testSheetsConnection();
        sheetsConnected = st.connected;
        if (!st.connected) sheetsError = st.error;
        if (sheetsConnected && gas.configured) {
          gas = await saveGasAdminConfig({
            ...(gasWebAppUrl ? { webAppUrl: gasWebAppUrl } : {}),
            ...(gasSharedSecret ? { sharedSecret: gasSharedSecret } : {}),
          });
        }
      } catch (err) {
        sheetsError = err instanceof Error ? err.message : 'Gagal menghubungkan Google Sheets';
      }
    }

    if (wsCfg.rootFolderId && isDriveConfigured()) {
      try {
        const dt = await testDriveConnection();
        driveConnected = dt.connected;
        if (dt.connected) {
          await createFolderStructure();
        } else {
          driveError = dt.error;
        }
      } catch (err) {
        driveError = err instanceof Error ? err.message : 'Gagal menghubungkan Google Drive';
      }
    }

    if (gas.configured && (wsCfg.spreadsheetId || wsCfg.rootFolderId)) {
      try {
        await persistWorkspaceConfigToCloud({
          spreadsheetId: wsCfg.spreadsheetId,
          rootFolderId: wsCfg.rootFolderId,
        });
      } catch {
        // Non-fatal
      }
    }

    try {
      await recordAdminLog(
        req.userRecord!.firebase_uid,
        'IMPORT_SYNC_BUNDLE',
        `GAS=${gasConnected}, Sheets=${sheetsConnected}, Drive=${driveConnected}`
      );
    } catch {
      // Non-fatal
    }

    res.json({
      ok: true,
      gas,
      gasConnected,
      sheetsConnected,
      driveConnected,
      ...(sheetsError ? { sheetsError } : {}),
      ...(driveError ? { driveError } : {}),
      restoredHints: {
        gasWebAppUrl: gas.webAppUrl,
        spreadsheetId: wsCfg.spreadsheetId,
        rootFolderId: wsCfg.rootFolderId,
      },
      workspace: {
        spreadsheetId: wsCfg.spreadsheetId,
        rootFolderId: wsCfg.rootFolderId,
        spreadsheetUrl: wsCfg.spreadsheetId ? `https://docs.google.com/spreadsheets/d/${wsCfg.spreadsheetId}/edit` : null,
        rootFolderUrl: wsCfg.rootFolderId ? `https://drive.google.com/drive/folders/${wsCfg.rootFolderId}` : null,
        sheetsConfigured: isSheetsConfigured(),
        driveConfigured: isDriveConfigured(),
      },
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memulihkan kunci sinkronisasi' });
  }
});

function formatGoogleWorkspaceError(err: unknown): {
  status: number;
  message: string;
  code?: string;
} {
  const anyErr = err as {
    status?: number;
    code?: number | string;
    message?: string;
    response?: {
      status?: number;
      data?: { error?: { message?: string; status?: string; errors?: Array<{ reason?: string; message?: string }> } };
    };
    errors?: Array<{ reason?: string; message?: string }>;
  };

  const httpStatus = Number(anyErr?.response?.status || anyErr?.status || (typeof anyErr?.code === 'number' ? anyErr.code : 0));
  const rawMsg =
    anyErr?.response?.data?.error?.message ||
    anyErr?.errors?.[0]?.message ||
    (err instanceof Error ? err.message : '') ||
    'Gagal terhubung ke Google Workspace.';
  const reason =
    anyErr?.response?.data?.error?.errors?.[0]?.reason ||
    anyErr?.errors?.[0]?.reason ||
    '';

  const lower = `${rawMsg} ${reason}`.toLowerCase();

  if (
    httpStatus === 401 ||
    lower.includes('invalid credentials') ||
    lower.includes('invalid_token') ||
    lower.includes('unauthenticated') ||
    lower.includes('unauthorized')
  ) {
    return {
      status: 401,
      code: 'GOOGLE_AUTH_INVALID',
      message:
        'Autentikasi GAS atau Google gagal. Pastikan GAS Shared Secret di Panel Admin sama persis dengan SHARED_SECRET pada Script Properties Google Apps Script Anda.',
    };
  }

  if (
    lower.includes('access denied: driveapp') ||
    (lower.includes('access denied') && lower.includes('driveapp'))
  ) {
    return {
      status: 403,
      code: 'GAS_DRIVEAPP_ACCESS_DENIED',
      message:
        'Akses Google Drive di Google Apps Script ditolak (Access denied: DriveApp). Buka script.google.com → jalankan fungsi setupDatabase() di Code.gs dan klik Izinkan/Allow akses Google Drive → kemudian klik Deploy → Manage deployments → Edit → Version: New version → Deploy (pastikan Execute as: Me dan Who has access: Anyone).',
    };
  }

  if (
    lower.includes('insufficient authentication scopes') ||
    lower.includes('insufficientpermissions') ||
    lower.includes('insufficient permission') ||
    reason === 'insufficientPermissions'
  ) {
    return {
      status: 403,
      code: 'GOOGLE_PERMISSION_DENIED',
      message:
        'Izin akses ke Spreadsheet atau Folder Drive ditolak. Jalankan fungsi setupDatabase() di editor Google Apps Script dan pastikan akun pemilik GAS memiliki akses Edit ke file tersebut.',
    };
  }

  if (
    lower.includes('has not been used in project') ||
    lower.includes('it is disabled') ||
    reason === 'accessNotConfigured'
  ) {
    const isSheets = lower.includes('sheets.googleapis.com') || lower.includes('google sheets api');
    const isDrive = lower.includes('drive.googleapis.com') || lower.includes('google drive api');
    const apiLabel =
      isSheets && isDrive
        ? 'Google Sheets API & Google Drive API'
        : isSheets
          ? 'Google Sheets API'
          : isDrive
            ? 'Google Drive API'
            : 'Google Sheets & Drive API';
    return {
      status: 403,
      code: 'GOOGLE_API_DISABLED',
      message: `${apiLabel} belum diaktifkan di Google Cloud Console project Anda. Aktifkan di APIs & Services → Library pada Google Cloud Console lalu coba lagi.`,
    };
  }

  if (httpStatus === 429 || lower.includes('quota exceeded') || lower.includes('rate limit')) {
    return {
      status: 429,
      code: 'GOOGLE_QUOTA_EXCEEDED',
      message: 'Batas permintaan Google Sheets/Drive API sementara penuh. Tunggu 10-15 detik lalu coba lagi.',
    };
  }

  if (httpStatus === 404 || lower.includes('requested entity was not found') || lower.includes('file not found')) {
    return {
      status: 404,
      code: 'GOOGLE_RESOURCE_NOT_FOUND',
      message:
        'ID Google Spreadsheet atau Folder Google Drive tidak ditemukan, atau akun Google yang terhubung belum memiliki akses ke ID tersebut.',
    };
  }

  if (httpStatus === 403) {
    return {
      status: 403,
      message: `Akses Google Workspace ditolak: ${rawMsg}`,
    };
  }

  return {
    status: httpStatus >= 400 && httpStatus < 600 ? httpStatus : 500,
    message: rawMsg,
  };
}

adminRouter.post('/admin/integrations/sync-sheets', async (req: AuthedRequest, res) => {
  try {
    const direction = req.body.direction === 'pull' ? 'pull' : 'push';
    const result = await syncSheetsBidirectional(direction);
    try {
      await recordAdminLog(
        req.userRecord!.firebase_uid,
        'SYNC_GOOGLE_SHEETS',
        `Direction=${result.direction}, Sheets=${result.syncedSheets}`
      );
    } catch {
      // ignore
    }
    res.json(result);
  } catch (err) {
    const formatted = formatGoogleWorkspaceError(err);
    res.status(formatted.status).json({
      error: formatted.message,
      ...(formatted.code ? { code: formatted.code } : {}),
    });
  }
});

adminRouter.post('/admin/integrations/test', async (_req, res) => {
  const [rawSheets, rawDrive] = await Promise.all([testSheetsConnection(), testDriveConnection()]);

  const sheetsFmt = !rawSheets.connected && rawSheets.rawError ? formatGoogleWorkspaceError(rawSheets.rawError) : null;
  const driveFmt = !rawDrive.connected && rawDrive.rawError ? formatGoogleWorkspaceError(rawDrive.rawError) : null;

  const { rawError: _sr, ...sheetsRest } = rawSheets;
  const { rawError: _dr, ...driveRest } = rawDrive;

  const sheets = sheetsFmt
    ? { ...sheetsRest, error: sheetsFmt.message, ...(sheetsFmt.code ? { code: sheetsFmt.code } : {}) }
    : sheetsRest;
  const drive = driveFmt
    ? { ...driveRest, error: driveFmt.message, ...(driveFmt.code ? { code: driveFmt.code } : {}) }
    : driveRest;

  const gasStatus = await testGasConnection();
  res.json({ sheets, drive, gas: gasStatus });
});

adminRouter.post('/admin/integrations/init-db', async (req: AuthedRequest, res) => {
  try {
    const result = await initializeDatabase();
    try {
      await recordAdminLog(req.userRecord!.firebase_uid, 'INIT_DATABASE', `Mode: ${result.mode}`);
    } catch {
      // ignore
    }
    res.json(result);
  } catch (err) {
    const formatted = formatGoogleWorkspaceError(err);
    res.status(formatted.status).json({
      error: formatted.message,
      ...(formatted.code ? { code: formatted.code } : {}),
    });
  }
});

adminRouter.post('/admin/integrations/test-email', async (req: AuthedRequest, res) => {
  const diagnostics = await getEmailDiagnostics();
  const recipientType = req.body?.recipientType === 'ADMIN' ? 'ADMIN' : 'CUSTOMER';
  const explicitTarget = sanitizeText(req.body?.recipient, 120);
  const fallbackTarget =
    recipientType === 'ADMIN'
      ? !diagnostics.isPlaceholderAdminEmail && diagnostics.resolvedAdminEmail
        ? diagnostics.resolvedAdminEmail
        : req.userRecord!.email
      : req.userRecord!.email;
  const target = explicitTarget || fallbackTarget;
  const result = await dispatchEmail({
    recipient: target,
    recipientType,
    emailType: recipientType === 'ADMIN' ? 'NEW_ORDER' : 'TEST_EMAIL',
    relatedId: 'TEST-SYSTEM',
    subject:
      recipientType === 'ADMIN'
        ? 'Admin Jalenku Indonesia - Notifikasi Email Admin Aktif'
        : 'Jalenku Indonesia - Konfirmasi Pengaturan Email Akun',
    title:
      recipientType === 'ADMIN'
        ? 'Notifikasi Email Admin Sudah Aktif'
        : 'Pengiriman Email Otomatis Sudah Aktif',
    recipientName: recipientType === 'ADMIN' ? 'Admin Jalenku' : req.userRecord!.nama,
    bodyLines: [
      recipientType === 'ADMIN'
        ? `Pengaturan notifikasi Admin Jalenku Indonesia telah aktif dan terhubung ke kotak masuk ${target}.`
        : 'Pengaturan pengiriman email otomatis untuk akun Anda di Jalenku Indonesia telah aktif dan berjalan normal.',
    ],
    uniqueKey: `TEST_EMAIL:${recipientType}:${Date.now()}`,
    forceResend: true,
  });
  res.json({ ...result, targetRecipient: target, diagnostics });
});
