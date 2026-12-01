import { Router } from 'express';
import { enrichProductsWithMetadata, getActiveSpreadsheetId, getEmailConfig, getSettingsMap, hasServiceAccountSheets, isSheetsConfigured, readSheet, upsertSheetRow, } from '../services/googleSheets.js';
import { getActiveRootFolderId, hasServiceAccountDrive, isDriveConfigured, } from '../services/googleDrive.js';
import { claimPreviewAdminPassword, getFirebaseConfigSource, getFirebaseWebConfig, getStoredPreviewAdminHash, isFirebaseAdminConfigured, isFirebaseWebConfigured, syncUserRecord, verifyPreviewAdminPassword, verifyRequestAuth, } from '../services/firebaseAdmin.js';
import { getMidtransPublicConfig } from '../services/midtrans.js';
import { dispatchEmail, isGasConfigured } from '../services/gasEmail.js';
import { formatWibDateOnly, generateId, nowWibIso, sanitizeText, signSessionToken } from '../utils/crypto.js';
import { resolveCheckoutFormType } from '../../src/utils/checkoutForm.js';
export const publicRouter = Router();
publicRouter.get('/public/config', async (_req, res) => {
    try {
        const settings = await getSettingsMap();
        const adminHash = await getStoredPreviewAdminHash();
        const firebaseWeb = getFirebaseWebConfig();
        const midtransPublic = await getMidtransPublicConfig();
        res.json({
            appName: settings.app_name || 'JALENKU INDONESIA',
            tagline: settings.tagline || 'Pusat Pembelian Produk Digital Murah, Mudah, Cepat, dan Terpercaya.',
            logoUrl: settings.logo_url || '/assets/aistudio/Jalenku_Chat_Bubble_Logo_fa183cd9.png',
            whatsappAdmin: settings.whatsapp_admin || '6281234567890',
            emailAdmin: settings.email_admin || 'admin@jalenku.id',
            announcement: settings.announcement ??
                'Selamat datang di JALENKU INDONESIA! Belanja produk digital favoritmu dengan harga terjangkau, proses terverifikasi, dan konfirmasi admin cepat.',
            operationalHours: settings.operational_hours ||
                'Senin – Minggu, 08:00 – 22:00 WIB',
            maintenanceMode: settings.maintenance_mode === 'true',
            primaryColor: settings.primary_color || '#033EDD',
            pointValueRupiah: Number(settings.point_value_rupiah || 100),
            firebaseWeb,
            midtransClientKey: midtransPublic.clientKey,
            midtransIsProduction: midtransPublic.isProduction,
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
                gasConfigured: isGasConfigured(),
                storageMode: isSheetsConfigured() ? 'google_sheets' : 'memory_preview',
                adminClaimed: Boolean(adminHash),
                adminEnvConfigured: Boolean(process.env.ADMIN_PREVIEW_PASSCODE || process.env.ADMIN_FIREBASE_UIDS),
            },
        });
    }
    catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memuat konfigurasi' });
    }
});
publicRouter.get('/categories', async (_req, res) => {
    try {
        const categories = await readSheet('Categories');
        const active = categories
            .filter((c) => c.status === 'AKTIF')
            .map((c) => ({ ...c, checkout_form_type: resolveCheckoutFormType(c) }))
            .sort((a, b) => Number(a.urutan) - Number(b.urutan));
        res.json({ categories: active });
    }
    catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memuat kategori' });
    }
});
publicRouter.get('/products', async (req, res) => {
    try {
        const rawProducts = await readSheet('Products');
        const enriched = await enrichProductsWithMetadata(rawProducts);
        let list = enriched.filter((p) => p.status === 'AKTIF');
        const q = sanitizeText(req.query.q, 100).toLowerCase();
        const category = sanitizeText(req.query.category, 60);
        const sort = sanitizeText(req.query.sort, 30);
        if (q) {
            list = list.filter((p) => p.nama_produk.toLowerCase().includes(q) ||
                p.deskripsi.toLowerCase().includes(q));
        }
        if (category && category !== 'ALL') {
            list = list.filter((p) => p.kategori_id === category);
        }
        const effectivePrice = (p) => p.harga_promo > 0 && p.harga_promo < p.harga_jual ? p.harga_promo : p.harga_jual;
        if (sort === 'price_asc') {
            list.sort((a, b) => effectivePrice(a) - effectivePrice(b));
        }
        else if (sort === 'price_desc') {
            list.sort((a, b) => effectivePrice(b) - effectivePrice(a));
        }
        else if (sort === 'bestseller') {
            list.sort((a, b) => (b.terlaris_count || 0) - (a.terlaris_count || 0));
        }
        else if (sort === 'featured') {
            list.sort((a, b) => Number(b.produk_unggulan) - Number(a.produk_unggulan));
        }
        else {
            list.sort((a, b) => b.tanggal_dibuat.localeCompare(a.tanggal_dibuat));
        }
        res.json({ products: list });
    }
    catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memuat produk' });
    }
});
publicRouter.get('/products/:id', async (req, res) => {
    try {
        const raw = await readSheet('Products');
        const enriched = await enrichProductsWithMetadata(raw);
        const product = enriched.find((p) => p.product_id === req.params.id || p.slug === req.params.id);
        if (!product) {
            res.status(404).json({ error: 'Produk tidak ditemukan' });
            return;
        }
        res.json({ product });
    }
    catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memuat detail produk' });
    }
});
publicRouter.post('/vouchers/validate', async (req, res) => {
    try {
        const code = sanitizeText(req.body.code, 40).toUpperCase();
        const subtotal = Number(req.body.subtotal || 0);
        const principal = await verifyRequestAuth(req.headers.authorization);
        const vouchers = await readSheet('Vouchers');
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
            const users = await readSheet('Users');
            const user = users.find((u) => u.firebase_uid === principal.uid);
            if (user) {
                const usages = await readSheet('Voucher_Usage');
                const usedByUser = usages.some((u) => u.voucher_id === voucher.voucher_id && u.user_id === user.user_id);
                if (usedByUser) {
                    res.status(400).json({ error: 'Anda sudah pernah menggunakan voucher ini.' });
                    return;
                }
            }
        }
        let discount = voucher.jenis_diskon === 'PERSENTASE'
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
    }
    catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memvalidasi voucher' });
    }
});
// Auth Sync (Firebase ID Token or Preview Bearer Session)
publicRouter.post('/auth/sync', async (req, res) => {
    try {
        const principal = await verifyRequestAuth(req.headers.authorization);
        if (!principal) {
            res.status(401).json({ error: 'Token tidak valid atau kedaluwarsa.' });
            return;
        }
        const { user, isNew } = await syncUserRecord(principal);
        if (isNew && user.email) {
            const emailConfig = await getEmailConfig();
            await dispatchEmail({
                recipient: user.email,
                recipientType: 'CUSTOMER',
                emailType: 'WELCOME',
                relatedId: user.user_id,
                subject: 'Selamat Datang di JALENKU INDONESIA!',
                title: 'Akun Anda Berhasil Terdaftar',
                recipientName: user.nama,
                bodyLines: [
                    'Terima kasih telah bergabung di JALENKU INDONESIA — Pusat Pembelian Produk Digital Murah, Mudah, Cepat, dan Terpercaya.',
                ],
                uniqueKey: `WELCOME:${user.user_id}`,
            });
            if (emailConfig.adminEmail) {
                await dispatchEmail({
                    recipient: emailConfig.adminEmail,
                    recipientType: 'ADMIN',
                    emailType: 'NEW_CUSTOMER',
                    relatedId: user.user_id,
                    subject: `[ADMIN JALENKU] Pelanggan Baru: ${user.nama}`,
                    title: 'Registrasi Pelanggan Baru',
                    recipientName: 'Admin JALENKU',
                    bodyLines: [`Pelanggan baru mendaftar: ${user.nama} (${user.email}).`],
                    uniqueKey: `ADMIN_NEW_CUST:${user.user_id}`,
                });
            }
        }
        res.json({ user, isNew });
    }
    catch (err) {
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
        const adminUser = {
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
        await upsertSheetRow('Users', 'user_id', adminUser);
        const token = signSessionToken({ uid, email, nama, role: 'admin' });
        res.json({ token, user: adminUser });
    }
    catch (err) {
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
            const users = await readSheet('Users');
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
                await upsertSheetRow('Users', 'user_id', adminUser);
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
        const users = await readSheet('Users');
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
            await upsertSheetRow('Users', 'user_id', customer);
        }
        else {
            customer = {
                ...customer,
                nama: nama || customer.nama,
                whatsapp: whatsapp || customer.whatsapp,
                last_login: nowWibIso(),
            };
            await upsertSheetRow('Users', 'user_id', customer);
        }
        const token = signSessionToken({
            uid: customer.firebase_uid,
            email: customer.email,
            nama: customer.nama,
            role: customer.role,
        });
        res.json({ token, user: customer });
    }
    catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal login preview' });
    }
});
