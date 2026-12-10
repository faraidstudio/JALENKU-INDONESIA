import { Router } from 'express';
import {
  enrichProductsWithMetadata,
  getActiveSpreadsheetId,
  getBannersConfig,
  getEmailConfig,
  getSettingsMap,
  hasServiceAccountSheets,
  isSheetsConfigured,
  prefetchSheets,
  readSheet,
  upsertSheetRow,
} from '../services/googleSheets.js';
import {
  getActiveRootFolderId,
  hasServiceAccountDrive,
  isDriveConfigured,
} from '../services/googleDrive.js';
import {
  buildFallbackUserRecord,
  claimPreviewAdminPassword,
  getFirebaseConfigSource,
  getFirebaseWebConfig,
  getStoredPreviewAdminHash,
  isFirebaseAdminConfigured,
  isFirebaseWebConfigured,
  syncUserRecord,
  verifyPreviewAdminPassword,
  verifyRequestAuth,
  verifyRequestAuthDetailed,
} from '../services/firebaseAdmin.js';
import crypto from 'node:crypto';
import { getMidtransPublicConfig } from '../services/midtrans.js';
import { dispatchEmail, isGasConfigured } from '../services/gasEmail.js';
import { getRuntimeGasCredentials } from '../services/workspaceContext.js';
import {
  broadcastStoreStatusNotification,
  getVapidConfig,
  registerDevicePushSubscription,
  sendAdminPushNotification,
  sendPushToTarget,
  unregisterDevicePushSubscription,
} from '../services/webPush.js';
import { maybeTriggerLightweightAutomationTick } from '../services/autoScheduler.js';
import type { CategoryRecord, ProductRecord, StoreStatus, UserRecord, VoucherRecord, VoucherUsageRecord } from '../../src/types/index.js';
import { formatWibDateOnly, generateId, nowWibIso, sanitizeText, signSessionToken } from '../utils/crypto.js';
import { resolveCheckoutFormType } from '../../src/utils/checkoutForm.js';
import { resolveEffectiveStoreState } from '../../src/utils/storeHours.js';
import {
  getMidtransFeeConfigFromSettings,
  normalizeAdminFeePercent,
} from '../../src/utils/pricing.js';

export const publicRouter = Router();

async function buildPublicConfigPayload() {
  const [settings, adminHash, midtransPublic, gasConfigured, vapid] = await Promise.all([
    getSettingsMap(),
    getStoredPreviewAdminHash(),
    getMidtransPublicConfig(),
    isGasConfigured(),
    getVapidConfig().catch(() => null),
  ]);
  const firebaseWeb = getFirebaseWebConfig();
  const maintenanceMode = settings.maintenance_mode === 'true';
  const operationalHours =
    settings.operational_hours ||
    'Senin – Minggu, 08:00 – 22:00 WIB';
  const rawManual = String(settings.store_status || '').trim().toUpperCase();
  const manualStoreStatus: StoreStatus = maintenanceMode
    ? 'MAINTENANCE'
    : rawManual === 'TUTUP' || rawManual === 'MAINTENANCE' || rawManual === 'SIBUK'
      ? (rawManual as StoreStatus)
      : 'BUKA';
  const { storeStatus, storeStatusNote } = resolveEffectiveStoreState({
    operationalHours,
    manualStoreStatus,
    maintenanceMode,
    rawStatusNote: settings.store_status_note,
  });

  return {
    appName: settings.app_name || 'JALENKU INDONESIA',
    tagline: settings.tagline || 'Pusat Pembelian Produk Digital Murah, Mudah, Cepat, dan Terpercaya.',
    logoUrl: settings.logo_url || '/assets/aistudio/Jalenku_Chat_Bubble_Logo_fa183cd9.png',
    whatsappAdmin: settings.whatsapp_admin || '6281234567890',
    emailAdmin: settings.email_admin || 'admin@jalenku.id',
    announcement:
      settings.announcement ??
      'Selamat datang di JALENKU INDONESIA! Belanja produk digital favoritmu dengan harga terjangkau, proses terverifikasi, dan konfirmasi admin cepat.',
    operationalHours,
    maintenanceMode,
    storeStatus,
    manualStoreStatus,
    storeStatusNote,
    storeStatusUpdatedAt: settings.store_status_updated_at || '',
    vapidPublicKey: vapid?.publicKey || '',
    primaryColor: settings.primary_color || '#033EDD',
    pointValueRupiah: Number(settings.point_value_rupiah || 100),
    adminFeePercent: normalizeAdminFeePercent(settings.admin_fee_percent),
    firebaseWeb,
    midtransClientKey: midtransPublic.clientKey,
    midtransIsProduction: midtransPublic.isProduction,
    midtransFeeConfig: getMidtransFeeConfigFromSettings(settings),
    integrations: {
      sheetsConfigured: isSheetsConfigured(),
      driveConfigured: isDriveConfigured(),
      spreadsheetIdSet: Boolean(getActiveSpreadsheetId()),
      driveFolderIdSet: Boolean(getActiveRootFolderId()),
      sheetsEnvConfigured: hasServiceAccountSheets(),
      driveEnvConfigured: hasServiceAccountDrive(),
      firebaseAdminConfigured: isFirebaseAdminConfigured(),
      firebaseWebConfigured: isFirebaseWebConfigured(),
      firebaseProjectId: firebaseWeb?.projectId || process.env.FIREBASE_PROJECT_ID || '',
      firebaseConfigSource: getFirebaseConfigSource(),
      midtransConfigured: midtransPublic.configured,
      midtransIsProduction: midtransPublic.isProduction,
      gasConfigured,
      storageMode: isSheetsConfigured() ? 'google_sheets' : 'memory_preview',
      adminClaimed: Boolean(adminHash),
      adminEnvConfigured: Boolean(process.env.ADMIN_PREVIEW_PASSCODE || process.env.ADMIN_FIREBASE_UIDS),
    },
  };
}

async function loadActiveCategories(): Promise<CategoryRecord[]> {
  const categories = await readSheet<CategoryRecord>('Categories');
  return categories
    .filter((c) => c.status === 'AKTIF')
    .map((c) => ({ ...c, checkout_form_type: resolveCheckoutFormType(c) }))
    .sort((a, b) => Number(a.urutan) - Number(b.urutan));
}

function setNoStoreHeaders(res: { setHeader: (name: string, value: string) => void }) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
}

publicRouter.get('/public/bootstrap', async (_req, res) => {
  try {
    setNoStoreHeaders(res);
    maybeTriggerLightweightAutomationTick();
    await prefetchSheets(['Settings', 'Categories', 'Products', 'Digital_Stock', 'Orders', 'Order_Items']);
    const [config, categories, rawProducts, banners] = await Promise.all([
      buildPublicConfigPayload(),
      loadActiveCategories(),
      readSheet<ProductRecord>('Products'),
      getBannersConfig(false),
    ]);
    const enriched = await enrichProductsWithMetadata(rawProducts);
    const products = enriched
      .filter((p) => p.status === 'AKTIF')
      .sort((a, b) => b.tanggal_dibuat.localeCompare(a.tanggal_dibuat));
    res.json({ config, categories, products, banners });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memuat data toko' });
  }
});

publicRouter.get('/banners', async (_req, res) => {
  try {
    setNoStoreHeaders(res);
    const banners = await getBannersConfig(false);
    res.json({ banners });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memuat banner' });
  }
});

publicRouter.get('/public/config', async (_req, res) => {
  try {
    setNoStoreHeaders(res);
    maybeTriggerLightweightAutomationTick();
    res.json(await buildPublicConfigPayload());
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memuat konfigurasi' });
  }
});

publicRouter.get('/categories', async (_req, res) => {
  try {
    setNoStoreHeaders(res);
    res.json({ categories: await loadActiveCategories() });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memuat kategori' });
  }
});

publicRouter.get('/products', async (req, res) => {
  try {
    setNoStoreHeaders(res);
    await prefetchSheets(['Products', 'Settings', 'Digital_Stock', 'Orders', 'Order_Items']);
    const rawProducts = await readSheet<ProductRecord>('Products');
    const enriched = await enrichProductsWithMetadata(rawProducts);
    let list = enriched.filter((p) => p.status === 'AKTIF');

    const q = sanitizeText(req.query.q, 100).toLowerCase();
    const category = sanitizeText(req.query.category, 60);
    const sort = sanitizeText(req.query.sort, 30);

    if (q) {
      list = list.filter(
        (p) =>
          p.nama_produk.toLowerCase().includes(q) ||
          p.deskripsi.toLowerCase().includes(q)
      );
    }
    if (category && category !== 'ALL') {
      list = list.filter((p) => p.kategori_id === category);
    }

    const effectivePrice = (p: ProductRecord) =>
      p.harga_promo > 0 && p.harga_promo < p.harga_jual ? p.harga_promo : p.harga_jual;

    if (sort === 'price_asc') {
      list.sort((a, b) => effectivePrice(a) - effectivePrice(b));
    } else if (sort === 'price_desc') {
      list.sort((a, b) => effectivePrice(b) - effectivePrice(a));
    } else if (sort === 'bestseller') {
      list.sort((a, b) => (b.terlaris_count || 0) - (a.terlaris_count || 0));
    } else if (sort === 'featured') {
      list.sort((a, b) => Number(b.produk_unggulan) - Number(a.produk_unggulan));
    } else {
      list.sort((a, b) => b.tanggal_dibuat.localeCompare(a.tanggal_dibuat));
    }

    res.json({ products: list });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memuat produk' });
  }
});

publicRouter.get('/products/:id', async (req, res) => {
  try {
    setNoStoreHeaders(res);
    await prefetchSheets(['Products', 'Settings', 'Digital_Stock', 'Orders', 'Order_Items']);
    const raw = await readSheet<ProductRecord>('Products');
    const enriched = await enrichProductsWithMetadata(raw);
    const param = String(req.params.id || '').trim();
    const compactParam = param.toLowerCase().replace(/[^a-z0-9]+/g, '');
    const product =
      enriched.find((p) => p.product_id === param || p.slug === param) ||
      (compactParam
        ? enriched.find(
            (p) =>
              p.slug.toLowerCase().replace(/[^a-z0-9]+/g, '') === compactParam ||
              p.nama_produk.toLowerCase().replace(/[^a-z0-9]+/g, '') === compactParam
          ) ||
          enriched.find(
            (p) =>
              p.slug.toLowerCase().replace(/[^a-z0-9]+/g, '').startsWith(compactParam) ||
              p.nama_produk.toLowerCase().replace(/[^a-z0-9]+/g, '').startsWith(compactParam)
          )
        : undefined);
    if (!product) {
      res.status(404).json({ error: 'Produk tidak ditemukan' });
      return;
    }
    res.json({ product });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memuat detail produk' });
  }
});

publicRouter.post('/vouchers/validate', async (req, res) => {
  try {
    const code = sanitizeText(req.body.code, 40).toUpperCase();
    const subtotal = Number(req.body.subtotal || 0);
    const principal = await verifyRequestAuth(req.headers.authorization);

    const vouchers = await readSheet<VoucherRecord>('Vouchers');
    const voucher = vouchers.find((v) => v.kode_voucher.toUpperCase() === code && v.status === 'AKTIF');
    if (!voucher) {
      res.status(404).json({ error: 'Kode voucher tidak ditemukan atau tidak aktif.' });
      return;
    }
    const today = formatWibDateOnly();
    if (voucher.masa_berlaku && voucher.masa_berlaku < today) {
      res.status(400).json({ error: 'Voucher sudah kedaluwarsa.' });
      return;
    }
    if (voucher.kuota > 0 && voucher.kuota_terpakai >= voucher.kuota) {
      res.status(400).json({ error: 'Kuota voucher telah habis.' });
      return;
    }
    if (subtotal < voucher.minimal_pembelian) {
      res.status(400).json({
        error: `Minimal pembelian untuk voucher ini adalah Rp ${voucher.minimal_pembelian.toLocaleString('id-ID')}.`,
      });
      return;
    }

    if (principal) {
      const users = await readSheet<UserRecord>('Users');
      const user = users.find((u) => u.firebase_uid === principal.uid);
      if (user) {
        const usages = await readSheet<VoucherUsageRecord>('Voucher_Usage');
        const usedByUser = usages.some((u) => u.voucher_id === voucher.voucher_id && u.user_id === user.user_id);
        if (usedByUser) {
          res.status(400).json({ error: 'Anda sudah pernah menggunakan voucher ini.' });
          return;
        }
      }
    }

    let discount =
      voucher.jenis_diskon === 'PERSENTASE'
        ? Math.floor((subtotal * voucher.nilai_diskon) / 100)
        : voucher.nilai_diskon;

    if (voucher.maksimal_diskon > 0) {
      discount = Math.min(discount, voucher.maksimal_diskon);
    }
    discount = Math.min(discount, subtotal);

    res.json({
      valid: true,
      voucher,
      discount,
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memvalidasi voucher' });
  }
});

// Auth Sync (Firebase ID Token or Preview Bearer Session)
publicRouter.post('/auth/sync', async (req, res) => {
  try {
    const authResult = await verifyRequestAuthDetailed(req.headers.authorization);
    if (!authResult.principal) {
      res.status(401).json({
        error: authResult.reason || 'Token tidak valid atau kedaluwarsa.',
        code: authResult.code || 'TOKEN_INVALID',
      });
      return;
    }
    const principal = authResult.principal;
    let user;
    let isNew = false;
    let sheetsWarning: string | undefined;
    try {
      const synced = await syncUserRecord(principal);
      user = synced.user;
      isNew = synced.isNew;
    } catch (syncErr) {
      user = buildFallbackUserRecord(principal);
      sheetsWarning =
        syncErr instanceof Error
          ? syncErr.message
          : 'Google Sheets belum siap atau belum dapat diakses.';
    }

    if (isNew && user.email && user.role !== 'admin') {
      const emailConfig = await getEmailConfig();
      await dispatchEmail({
        recipient: user.email,
        recipientType: 'CUSTOMER',
        emailType: 'WELCOME',
        relatedId: user.user_id,
        subject: 'Selamat Datang di Jalenku Indonesia',
        title: 'Akun Anda Berhasil Terdaftar',
        recipientName: user.nama,
        bodyLines: [
          'Terima kasih telah bergabung di Jalenku Indonesia, pusat pembelian produk digital yang mudah, cepat, dan terpercaya.',
        ],
        uniqueKey: `WELCOME:${user.user_id}`,
      });
      await dispatchEmail({
        recipient: emailConfig.adminEmail || '',
        recipientType: 'ADMIN',
        emailType: 'NEW_CUSTOMER',
        relatedId: user.user_id,
        subject: `Admin Jalenku Indonesia — Pelanggan Baru: ${user.nama}`,
        title: 'Registrasi Pelanggan Baru',
        recipientName: 'Admin JALENKU',
        bodyLines: [`Pelanggan baru mendaftar: ${user.nama} (${user.email}).`],
        uniqueKey: `ADMIN_NEW_CUST:${user.user_id}`,
      });
      void sendAdminPushNotification({
        title: 'Pelanggan Baru Terdaftar',
        body: `${user.nama} (${user.email}) baru saja bergabung di JALENKU INDONESIA.`,
        url: '/admin?tab=customers',
        tag: `admin-new-cust-${user.user_id}`,
        statusType: 'NEW_CUSTOMER',
      });
    }
    res.json({ user, isNew, ...(sheetsWarning ? { sheetsWarning } : {}) });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal menyinkronkan akun' });
  }
});

// Preview Auth: Claim first-run admin password (when Firebase keys not yet configured)
publicRouter.post('/auth/claim-admin', async (req, res) => {
  try {
    const password = String(req.body.password || '');
    const email = sanitizeText(req.body.email, 120) || 'fara.idstudio@gmail.com';
    const nama = sanitizeText(req.body.nama, 80) || 'Admin Jalenku';

    const result = await claimPreviewAdminPassword(password);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }

    const uid = `ADMIN-PREVIEW-${generateId('UID')}`;
    const adminUser: UserRecord = {
      user_id: generateId('USR'),
      firebase_uid: uid,
      nama,
      email,
      whatsapp: '',
      foto_profil: '',
      role: 'admin',
      status: 'AKTIF',
      total_transaksi: 0,
      total_pembelian: 0,
      total_poin: 0,
      tanggal_daftar: nowWibIso(),
      last_login: nowWibIso(),
    };
    await upsertSheetRow<UserRecord>('Users', 'user_id', adminUser);
    const token = signSessionToken({ uid, email, nama, role: 'admin' });
    res.json({ token, user: adminUser });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal mengklaim akses admin' });
  }
});

// Preview Auth: Login for customer or claimed admin when Firebase Web SDK is not yet configured
publicRouter.post('/auth/preview-login', async (req, res) => {
  try {
    const mode = req.body.mode === 'admin' ? 'admin' : 'customer';
    const email = sanitizeText(req.body.email, 120).toLowerCase();
    const nama = sanitizeText(req.body.nama, 80) || 'Pelanggan Preview';
    const whatsapp = sanitizeText(req.body.whatsapp, 30);

    if (mode === 'admin') {
      const password = String(req.body.password || '');
      const ok = await verifyPreviewAdminPassword(password);
      if (!ok) {
        res.status(401).json({ error: 'Password admin salah.' });
        return;
      }
      const users = await readSheet<UserRecord>('Users');
      let adminUser = users.find((u) => u.role === 'admin');
      if (!adminUser) {
        adminUser = {
          user_id: generateId('USR'),
          firebase_uid: 'ADMIN-PREVIEW',
          nama: 'Admin JALENKU',
          email: email || 'fara.idstudio@gmail.com',
          whatsapp: '',
          foto_profil: '',
          role: 'admin',
          status: 'AKTIF',
          total_transaksi: 0,
          total_pembelian: 0,
          total_poin: 0,
          tanggal_daftar: nowWibIso(),
          last_login: nowWibIso(),
        };
        await upsertSheetRow<UserRecord>('Users', 'user_id', adminUser);
      }
      const token = signSessionToken({
        uid: adminUser.firebase_uid,
        email: adminUser.email,
        nama: adminUser.nama,
        role: 'admin',
      });
      res.json({ token, user: adminUser });
      return;
    }

    if (!email || !email.includes('@')) {
      res.status(400).json({ error: 'Masukkan alamat email yang valid.' });
      return;
    }
    const users = await readSheet<UserRecord>('Users');
    let customer = users.find((u) => u.email.toLowerCase() === email);
    if (!customer) {
      customer = {
        user_id: generateId('USR'),
        firebase_uid: `PRV-${generateId('UID')}`,
        nama,
        email,
        whatsapp,
        foto_profil: '',
        role: 'customer',
        status: 'AKTIF',
        total_transaksi: 0,
        total_pembelian: 0,
        total_poin: 0,
        tanggal_daftar: nowWibIso(),
        last_login: nowWibIso(),
      };
      await upsertSheetRow<UserRecord>('Users', 'user_id', customer);
    } else {
      customer = {
        ...customer,
        nama: nama || customer.nama,
        whatsapp: whatsapp || customer.whatsapp,
        last_login: nowWibIso(),
      };
      await upsertSheetRow<UserRecord>('Users', 'user_id', customer);
    }
    const token = signSessionToken({
      uid: customer.firebase_uid,
      email: customer.email,
      nama: customer.nama,
      role: customer.role,
    });
    res.json({ token, user: customer });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal login preview' });
  }
});

// Device Web Push Subscription (Persisted to Google Sheets via GAS)
publicRouter.post('/push/subscribe', async (req, res) => {
  try {
    const subscription = req.body?.subscription as
      | { endpoint?: string; keys?: { p256dh?: string; auth?: string } }
      | undefined;
    const endpoint = String(subscription?.endpoint || req.body?.endpoint || '').trim();
    const previousEndpoint = String(req.body?.previousEndpoint || '').trim();
    const p256dh = String(subscription?.keys?.p256dh || req.body?.p256dh || '').trim();
    const auth = String(subscription?.keys?.auth || req.body?.auth || '').trim();
    const deviceLabel = sanitizeText(req.body?.deviceLabel, 80);

    let userId = 'VISITOR';
    let role = 'guest';
    let isAuthenticated = false;
    const principal = await verifyRequestAuth(req.headers.authorization);
    if (principal) {
      isAuthenticated = true;
      const users = await readSheet<UserRecord>('Users');
      const found = users.find(
        (u) =>
          u.firebase_uid === principal.uid ||
          (principal.email && u.email.toLowerCase() === principal.email.toLowerCase())
      );
      userId = found?.user_id || principal.uid;
      role = found?.role || principal.role || 'customer';
    }

    const saved = await registerDevicePushSubscription({
      userId,
      role,
      isAuthenticated,
      previousEndpoint: previousEndpoint || undefined,
      endpoint,
      p256dh,
      auth,
      userAgent: req.headers['user-agent'],
      deviceLabel,
    });
    res.json({ ok: true, subscription: saved });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal mendaftarkan notifikasi perangkat' });
  }
});

publicRouter.post('/push/unsubscribe', async (req, res) => {
  try {
    const endpoint = String(req.body?.endpoint || '').trim();
    const removed = await unregisterDevicePushSubscription(endpoint);
    res.json({ ok: true, removed });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menonaktifkan notifikasi perangkat' });
  }
});

// GAS -> Backend Webhook for Device Status-Bar Push Notifications
publicRouter.post('/webhooks/gas-push', async (req, res) => {
  try {
    const gasCreds = await getRuntimeGasCredentials();
    const expectedSecret = String(gasCreds.sharedSecret || '').trim();
    const providedSecret = String(req.headers['x-gas-secret'] || req.body?.secret || '').trim();
    if (!expectedSecret || !providedSecret) {
      res.status(401).json({ error: 'Unauthorized: GAS shared secret diperlukan.' });
      return;
    }
    const a = Buffer.from(expectedSecret);
    const b = Buffer.from(providedSecret);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      res.status(401).json({ error: 'Unauthorized: GAS shared secret tidak valid.' });
      return;
    }

    const storeStatus = String(req.body?.storeStatus || '').trim().toUpperCase();
    const title = sanitizeText(req.body?.title, 120);
    const body = sanitizeText(req.body?.body, 320);
    const url = sanitizeText(req.body?.url, 200) || '/';
    const userId = sanitizeText(req.body?.userId, 80);
    const audience =
      req.body?.audience === 'admins' || req.body?.audience === 'customers' || req.body?.audience === 'user'
        ? req.body.audience
        : 'all';

    if (storeStatus === 'BUKA' || storeStatus === 'TUTUP' || storeStatus === 'MAINTENANCE' || storeStatus === 'SIBUK') {
      const result = await broadcastStoreStatusNotification({
        storeStatus: storeStatus as StoreStatus,
        note: body,
        customTitle: title,
        audience: audience === 'user' ? 'all' : audience,
      });
      res.json({ ok: true, ...result });
      return;
    }

    if (!title || !body) {
      res.status(400).json({ error: 'Title dan body notifikasi wajib diisi.' });
      return;
    }

    const result = await sendPushToTarget({
      audience,
      userId,
      title,
      body,
      url,
      statusType: 'GAS',
    });
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memicu push notification GAS' });
  }
});
