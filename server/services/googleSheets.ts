import { google, sheets_v4 } from 'googleapis';
import {
  createOAuthClientFromToken,
  getRequestGoogleAccessToken,
  getWorkspaceResourceConfig,
  isGasBridgeConfigured,
  saveWorkspaceResourceConfig,
} from './workspaceContext.js';
import { callGasWebApp } from './gasBridge.js';
import type {
  AdminLogRecord,
  BannerSlideRecord,
  BillingRecord,
  BillingReminderRecord,
  CategoryRecord,
  DigitalStockRecord,
  EmailConfigPayload,
  EmailLogRecord,
  EmailQueueRecord,
  EmailSettingRecord,
  NotificationRecord,
  OrderItemRecord,
  OrderPaymentDetails,
  OrderRecord,
  PaymentRecord,
  PointRecord,
  ProductRecord,
  PushSubscriptionRecord,
  SettingRecord,
  SubscriptionRecord,
  UserRecord,
  VoucherRecord,
  VoucherUsageRecord,
} from '../../src/types/index.js';
import { nowWibIso, formatWibDateOnly, addDaysWib } from '../utils/crypto.js';
import { formatPaymentMethodLabel } from '../../src/utils/orderStatus.js';

export const SHEETS_SCHEMA: Record<string, string[]> = {
  Users: [
    'user_id', 'firebase_uid', 'nama', 'email', 'whatsapp', 'foto_profil',
    'role', 'status', 'total_transaksi', 'total_pembelian', 'total_poin',
    'tanggal_daftar', 'last_login',
  ],
  Products: [
    'product_id', 'nama_produk', 'slug', 'kategori_id', 'deskripsi', 'gambar',
    'harga_normal', 'harga_jual', 'harga_promo', 'tipe_produk', 'sistem_pengiriman',
    'masa_aktif', 'stok', 'status', 'produk_unggulan', 'poin_reward',
    'tanggal_dibuat', 'tanggal_update',
  ],
  Categories: [
    'kategori_id', 'nama_kategori', 'slug', 'gambar', 'deskripsi', 'status', 'urutan', 'checkout_form_type',
  ],
  Orders: [
    'order_id', 'user_id', 'nama_pelanggan', 'email', 'whatsapp', 'tanggal_order',
    'subtotal', 'diskon', 'poin_digunakan', 'total_bayar', 'payment_method',
    'payment_status', 'fulfillment_status', 'midtrans_transaction_id', 'snap_token',
    'tanggal_pembayaran', 'tanggal_selesai', 'catatan',
  ],
  Order_Items: [
    'item_id', 'order_id', 'product_id', 'nama_produk', 'variasi', 'harga', 'jumlah', 'subtotal',
  ],
  Payments: [
    'payment_id', 'order_id', 'transaction_id', 'payment_type', 'gross_amount',
    'transaction_status', 'fraud_status', 'signature_valid', 'waktu_notifikasi', 'tanggal_update',
  ],
  Digital_Stock: [
    'kode_id', 'product_id', 'kode_digital', 'status_stok', 'order_id', 'tanggal_penggunaan',
  ],
  Subscriptions: [
    'subscription_id', 'user_id', 'product_id', 'order_id', 'nama_produk',
    'tanggal_mulai', 'tanggal_berakhir', 'periode', 'harga_perpanjangan',
    'status_langganan', 'pengingat_terakhir', 'tanggal_perpanjangan',
  ],
  Points: [
    'point_id', 'user_id', 'order_id', 'tipe', 'jumlah_poin', 'keterangan', 'tanggal',
  ],
  Vouchers: [
    'voucher_id', 'kode_voucher', 'nama_voucher', 'jenis_diskon', 'nilai_diskon',
    'minimal_pembelian', 'maksimal_diskon', 'biaya_poin', 'masa_berlaku',
    'kuota', 'kuota_terpakai', 'status',
  ],
  Voucher_Usage: [
    'usage_id', 'voucher_id', 'user_id', 'order_id', 'jumlah_diskon', 'tanggal',
  ],
  Settings: ['setting_key', 'setting_value', 'deskripsi'],
  Admin_Logs: ['log_id', 'admin_uid', 'aktivitas', 'detail', 'waktu'],
  Notifications: ['notification_id', 'user_id', 'judul', 'pesan', 'jenis', 'status_baca', 'tanggal'],
  Billing: [
    'billing_id', 'user_id', 'subscription_id', 'order_id', 'nama_pelanggan', 'email',
    'nama_tagihan', 'jumlah_tagihan', 'tanggal_dibuat', 'tanggal_jatuh_tempo',
    'status_tagihan', 'tanggal_pembayaran', 'keterangan',
  ],
  Email_Logs: [
    'email_id', 'recipient', 'recipient_type', 'email_type', 'related_id', 'subject',
    'scheduled_date', 'sent_at', 'status', 'error_message', 'unique_key',
  ],
  Email_Queue: [
    'queue_id', 'recipient', 'recipient_type', 'email_type', 'related_id', 'subject',
    'email_data', 'scheduled_at', 'status', 'attempt_count', 'sent_at', 'unique_key',
  ],
  Billing_Reminders: [
    'reminder_id', 'billing_id', 'user_id', 'days_before_due', 'scheduled_date',
    'scheduled_time', 'status', 'email_log_id', 'unique_key',
  ],
  Email_Settings: ['setting_key', 'setting_value', 'description'],
  Push_Subscriptions: [
    'sub_id', 'user_id', 'role', 'endpoint', 'p256dh', 'auth',
    'device_label', 'status', 'created_at', 'updated_at',
  ],
};

export const DEFAULT_EMAIL_CONFIG: EmailConfigPayload = {
  autoEmailEnabled: true,
  customerEmailEnabled: true,
  adminEmailEnabled: true,
  adminEmail: 'admin@jalenku.id',
  senderName: 'Jalenku Indonesia',
  replyToEmail: '',
  emailLogoUrl: '/assets/aistudio/Jalenku_Chat_Bubble_Logo_fa183cd9.png',
  primaryColor: '#033EDD',
  footerText: 'JALENKU INDONESIA — Pusat Pembelian Produk Digital Murah, Mudah, Cepat, dan Terpercaya.',
  timezone: 'Asia/Jakarta',
  maxRetries: 3,
  enabledCustomerTypes: [
    'WELCOME', 'ORDER_CREATED', 'PAYMENT_SUCCESS', 'PAYMENT_PENDING', 'PAYMENT_EXPIRED',
    'PRODUCT_DELIVERED', 'ORDER_COMPLETED', 'ORDER_REFUNDED', 'ORDER_CANCELLED',
    'SUBSCRIPTION_REMINDER', 'RENEWAL_CONFIRMED', 'BILLING_NEW', 'BILLING_REMINDER',
    'BILLING_OVERDUE', 'BILLING_PAID', 'VOUCHER_REDEEMED', 'POINTS_AWARDED',
    'ADMIN_MESSAGE', 'TEST_EMAIL',
  ],
  enabledAdminTypes: [
    'NEW_CUSTOMER', 'NEW_ORDER', 'PAYMENT_SUCCESS', 'PAYMENT_FAILED', 'MANUAL_ORDER_REQUIRED',
    'NEW_SUBSCRIPTION', 'SUBSCRIPTION_RENEWED', 'BILLING_NEW', 'BILLING_UPCOMING',
    'BILLING_OVERDUE', 'BILLING_PAID', 'EMAIL_ERROR',
  ],
  billingScheduleRules: [
    { id: 'rule-h14', label: 'H-14', offsetDays: -14, hour: 8, minute: 0, active: false },
    { id: 'rule-h7', label: 'H-7', offsetDays: -7, hour: 8, minute: 0, active: true },
    { id: 'rule-h3', label: 'H-3', offsetDays: -3, hour: 8, minute: 0, active: true },
    { id: 'rule-h1', label: 'H-1', offsetDays: -1, hour: 8, minute: 0, active: true },
    { id: 'rule-h0', label: 'Hari H', offsetDays: 0, hour: 8, minute: 0, active: true },
    { id: 'rule-hp1', label: 'H+1', offsetDays: 1, hour: 9, minute: 0, active: true },
    { id: 'rule-hp3', label: 'H+3', offsetDays: 3, hour: 9, minute: 0, active: false },
    { id: 'rule-hp7', label: 'H+7', offsetDays: 7, hour: 9, minute: 0, active: false },
  ],
  adminBillingEvents: {
    onCreated: true,
    onUpcoming: true,
    onOverdue: true,
    onPaid: true,
    onCancelled: true,
  },
  customTemplates: {},
};

const INITIAL_CATEGORIES: CategoryRecord[] = [
  {
    kategori_id: 'CAT-01',
    nama_kategori: 'Top Up Game',
    slug: 'top-up-game',
    gambar: '/src/assets/images/cat_game_topup_1795968734779.jpg',
    deskripsi: 'Diamond, UC, Genesis Crystal, dan koin game populer proses kilat.',
    status: 'AKTIF',
    urutan: 1,
    checkout_form_type: 'GAME_USER_SERVER',
  },
  {
    kategori_id: 'CAT-02',
    nama_kategori: 'Voucher Game',
    slug: 'voucher-game',
    gambar: '/src/assets/images/cat_game_topup_1795968734779.jpg',
    deskripsi: 'Steam Wallet, PlayStation Store, Nintendo eShop, dan Google Play.',
    status: 'AKTIF',
    urutan: 2,
    checkout_form_type: 'NOTES_ONLY',
  },
  {
    kategori_id: 'CAT-03',
    nama_kategori: 'Aplikasi Premium',
    slug: 'aplikasi-premium',
    gambar: '/src/assets/images/cat_premium_apps_1795968735715.jpg',
    deskripsi: 'Akses legal Canva Pro, CapCut Pro, Adobe Creative, dan produktivitas.',
    status: 'AKTIF',
    urutan: 3,
    checkout_form_type: 'CHOICE_EMAIL_OR_NOTES',
  },
  {
    kategori_id: 'CAT-04',
    nama_kategori: 'Streaming',
    slug: 'streaming',
    gambar: '/src/assets/images/cat_streaming_media_1795968734929.jpg',
    deskripsi: 'Langganan hiburan musik, film, dan olahraga kualitas Ultra HD.',
    status: 'AKTIF',
    urutan: 4,
    checkout_form_type: 'CHOICE_EMAIL_OR_NOTES',
  },
  {
    kategori_id: 'CAT-05',
    nama_kategori: 'Pulsa dan Paket Data',
    slug: 'pulsa-dan-paket-data',
    gambar: '/src/assets/images/hero_digital_marketplace_1795968735786.jpg',
    deskripsi: 'Isi ulang pulsa reguler dan kuota internet semua operator nasional.',
    status: 'AKTIF',
    urutan: 5,
    checkout_form_type: 'PHONE_NUMBER',
  },
  {
    kategori_id: 'CAT-06',
    nama_kategori: 'Voucher Digital',
    slug: 'voucher-digital',
    gambar: '/src/assets/images/cat_premium_apps_1795968735715.jpg',
    deskripsi: 'Voucher belanja digital, e-wallet gift card, dan F&B.',
    status: 'AKTIF',
    urutan: 6,
    checkout_form_type: 'NOTES_ONLY',
  },
  {
    kategori_id: 'CAT-07',
    nama_kategori: 'Lisensi Software',
    slug: 'lisensi-software',
    gambar: '/src/assets/images/cat_software_cloud_1795968734635.jpg',
    deskripsi: 'Kunci aktivasi original Windows, Office, Antivirus, dan utilitas developer.',
    status: 'AKTIF',
    urutan: 7,
    checkout_form_type: 'EMAIL_AND_NOTES',
  },
  {
    kategori_id: 'CAT-08',
    nama_kategori: 'Produk Digital Lainnya',
    slug: 'produk-digital-lainnya',
    gambar: '/src/assets/images/cat_software_cloud_1795968734635.jpg',
    deskripsi: 'Template bisnis, e-book eksklusif, dan layanan digital kustom.',
    status: 'AKTIF',
    urutan: 8,
    checkout_form_type: 'NOTES_ONLY',
  },
];

const nowStr = nowWibIso();
const INITIAL_PRODUCTS: ProductRecord[] = [
  {
    product_id: 'PRD-MLBB-275',
    nama_produk: 'Mobile Legends 275 Diamonds (Official ID)',
    slug: 'mobile-legends-275-diamonds',
    kategori_id: 'CAT-01',
    deskripsi: 'Pengisian resmi diamond Mobile Legends via User ID & Zone ID dengan konfirmasi cepat.',
    gambar: '/src/assets/images/cat_game_topup_1795968734779.jpg',
    harga_normal: 85000,
    harga_jual: 76000,
    harga_promo: 72500,
    tipe_produk: 'MANUAL',
    sistem_pengiriman: 'MANUAL',
    masa_aktif: 0,
    stok: 150,
    status: 'AKTIF',
    produk_unggulan: true,
    poin_reward: 72,
    tanggal_dibuat: nowStr,
    tanggal_update: nowStr,
    ketentuan: 'Pastikan User ID dan Server ID sudah benar sebelum checkout. Kesalahan ID bukan tanggung jawab toko.',
    cara_penggunaan: 'Masukkan User ID + Zone ID di kolom catatan checkout. Diamond masuk 1-5 menit setelah pembayaran.',
    variasi: [
      { id: 'v1', nama: '86 Diamonds', harga_normal: 25000, harga_jual: 22500, harga_promo: 21000, masa_aktif: 0, harga_perpanjangan: 0, stok: 200 },
      { id: 'v2', nama: '275 Diamonds', harga_normal: 85000, harga_jual: 76000, harga_promo: 72500, masa_aktif: 0, harga_perpanjangan: 0, stok: 150 },
      { id: 'v3', nama: '706 Diamonds', harga_normal: 215000, harga_jual: 192000, harga_promo: 185000, masa_aktif: 0, harga_perpanjangan: 0, stok: 80 },
    ],
  },
  {
    product_id: 'PRD-STEAM-120',
    nama_produk: 'Steam Wallet Code IDR 120.000',
    slug: 'steam-wallet-code-idr-120k',
    kategori_id: 'CAT-02',
    deskripsi: 'Kode voucher Steam Wallet region Indonesia. Dikirim otomatis langsung ke dashboard dan email.',
    gambar: '/src/assets/images/cat_game_topup_1795968734779.jpg',
    harga_normal: 132000,
    harga_jual: 124000,
    harga_promo: 119500,
    tipe_produk: 'OTOMATIS',
    sistem_pengiriman: 'OTOMATIS',
    masa_aktif: 0,
    stok: 5,
    status: 'AKTIF',
    produk_unggulan: true,
    poin_reward: 120,
    tanggal_dibuat: nowStr,
    tanggal_update: nowStr,
    ketentuan: 'Hanya berlaku untuk akun Steam dengan mata uang Rupiah (IDR).',
    cara_penggunaan: 'Buka aplikasi Steam -> Games -> Redeem a Steam Wallet Code -> masukkan kode yang dikirim.',
  },
  {
    product_id: 'PRD-CANVA-PRO',
    nama_produk: 'Canva Pro Team Education & Business (30 Hari)',
    slug: 'canva-pro-30-hari',
    kategori_id: 'CAT-03',
    deskripsi: 'Akses penuh seluruh fitur desain pro, background remover, brand kit, dan ekspor transparan.',
    gambar: '/src/assets/images/cat_premium_apps_1795968735715.jpg',
    harga_normal: 95000,
    harga_jual: 45000,
    harga_promo: 35000,
    tipe_produk: 'LANGGANAN',
    sistem_pengiriman: 'MANUAL',
    masa_aktif: 30,
    harga_perpanjangan: 35000,
    stok: 100,
    status: 'AKTIF',
    produk_unggulan: true,
    poin_reward: 45,
    tanggal_dibuat: nowStr,
    tanggal_update: nowStr,
    ketentuan: 'Aktivasi menggunakan email akun Canva Anda. Garansi penuh selama masa aktif.',
    cara_penggunaan: 'Cantumkan email Canva di catatan checkout. Undangan tim akan dikirim ke email Anda.',
    variasi: [
      { id: 'cp-30', nama: '30 Hari', harga_normal: 95000, harga_jual: 45000, harga_promo: 35000, masa_aktif: 30, harga_perpanjangan: 35000, stok: 100 },
      { id: 'cp-90', nama: '90 Hari', harga_normal: 270000, harga_jual: 120000, harga_promo: 95000, masa_aktif: 90, harga_perpanjangan: 95000, stok: 60 },
      { id: 'cp-365', nama: '365 Hari', harga_normal: 950000, harga_jual: 360000, harga_promo: 299000, masa_aktif: 365, harga_perpanjangan: 299000, stok: 30 },
    ],
  },
  {
    product_id: 'PRD-STREAM-4K',
    nama_produk: 'StreamFlix Ultra HD Private Profile (30 Hari)',
    slug: 'streamflix-uhd-30-hari',
    kategori_id: 'CAT-04',
    deskripsi: 'Streaming film dan serial 4K HDR tanpa iklan, lengkap dengan pengingat perpanjangan otomatis.',
    gambar: '/src/assets/images/cat_streaming_media_1795968734929.jpg',
    harga_normal: 65000,
    harga_jual: 49000,
    harga_promo: 42000,
    tipe_produk: 'LANGGANAN',
    sistem_pengiriman: 'OTOMATIS',
    masa_aktif: 30,
    harga_perpanjangan: 42000,
    stok: 4,
    status: 'AKTIF',
    produk_unggulan: true,
    poin_reward: 50,
    tanggal_dibuat: nowStr,
    tanggal_update: nowStr,
    ketentuan: '1 profil untuk 1 perangkat aktif secara bersamaan. Dilarang mengubah password utama.',
    cara_penggunaan: 'Gunakan email, password, dan nomor PIN profil yang dikirim otomatis setelah pembayaran.',
  },
  {
    product_id: 'PRD-WIN11-PRO',
    nama_produk: 'Windows 11 Pro Original Retail License Key',
    slug: 'windows-11-pro-retail-key',
    kategori_id: 'CAT-07',
    deskripsi: 'Product key 25-digit original untuk aktivasi permanen Windows 11 Pro (1 PC). Pengiriman instan.',
    gambar: '/src/assets/images/cat_software_cloud_1795968734635.jpg',
    harga_normal: 350000,
    harga_jual: 185000,
    harga_promo: 149000,
    tipe_produk: 'OTOMATIS',
    sistem_pengiriman: 'OTOMATIS',
    masa_aktif: 0,
    stok: 5,
    status: 'AKTIF',
    produk_unggulan: true,
    poin_reward: 150,
    tanggal_dibuat: nowStr,
    tanggal_update: nowStr,
    ketentuan: 'Lisensi retail resmi untuk 1 perangkat Windows 11 Pro. Tidak berlaku untuk versi Home tanpa upgrade.',
    cara_penggunaan: 'Buka Settings -> System -> Activation -> Change product key -> masukkan 25-digit kunci.',
  },
  {
    product_id: 'PRD-PULSA-100',
    nama_produk: 'Pulsa All Operator Rp 100.000',
    slug: 'pulsa-all-operator-100k',
    kategori_id: 'CAT-05',
    deskripsi: 'Pengisian pulsa reguler menambah masa aktif untuk Telkomsel, Indosat, XL, Axis, Tri, Smartfren.',
    gambar: '/src/assets/images/hero_digital_marketplace_1795968735786.jpg',
    harga_normal: 103000,
    harga_jual: 99500,
    harga_promo: 98500,
    tipe_produk: 'MANUAL',
    sistem_pengiriman: 'MANUAL',
    masa_aktif: 0,
    stok: 300,
    status: 'AKTIF',
    produk_unggulan: false,
    poin_reward: 35,
    tanggal_dibuat: nowStr,
    tanggal_update: nowStr,
    ketentuan: 'Cantumkan nomor HP tujuan aktif pada kolom WhatsApp/catatan.',
    cara_penggunaan: 'Pulsa masuk otomatis dalam 1-3 menit setelah pembayaran berhasil.',
  },
  {
    product_id: 'PRD-CLOUD-1TB',
    nama_produk: 'CloudDrive Pro Storage 1TB (180 Hari)',
    slug: 'clouddrive-pro-1tb-180-hari',
    kategori_id: 'CAT-08',
    deskripsi: 'Penyimpanan awan terenkripsi 1TB untuk backup file kerja dan sinkronisasi lintas perangkat.',
    gambar: '/src/assets/images/cat_software_cloud_1795968734635.jpg',
    harga_normal: 420000,
    harga_jual: 290000,
    harga_promo: 249000,
    tipe_produk: 'LANGGANAN',
    sistem_pengiriman: 'OTOMATIS',
    masa_aktif: 180,
    harga_perpanjangan: 249000,
    stok: 3,
    status: 'AKTIF',
    produk_unggulan: false,
    poin_reward: 250,
    tanggal_dibuat: nowStr,
    tanggal_update: nowStr,
    ketentuan: 'Berlaku 180 hari dengan opsi perpanjangan otomatis dan pengingat jatuh tempo via email.',
    cara_penggunaan: 'Aktivasi kupon akun pada portal CloudDrive dengan kode voucher yang diberikan.',
  },
];

const INITIAL_DIGITAL_STOCK: DigitalStockRecord[] = [
  { kode_id: 'STK-001', product_id: 'PRD-STEAM-120', kode_digital: 'STM-IDR-9X4K-8821-LP90', status_stok: 'TERSEDIA', order_id: '', tanggal_penggunaan: '' },
  { kode_id: 'STK-002', product_id: 'PRD-STEAM-120', kode_digital: 'STM-IDR-3B7M-1104-WQ22', status_stok: 'TERSEDIA', order_id: '', tanggal_penggunaan: '' },
  { kode_id: 'STK-003', product_id: 'PRD-STEAM-120', kode_digital: 'STM-IDR-6V2N-5591-RT71', status_stok: 'TERSEDIA', order_id: '', tanggal_penggunaan: '' },
  { kode_id: 'STK-004', product_id: 'PRD-STEAM-120', kode_digital: 'STM-IDR-7C8P-4410-ZX19', status_stok: 'TERSEDIA', order_id: '', tanggal_penggunaan: '' },
  { kode_id: 'STK-005', product_id: 'PRD-STEAM-120', kode_digital: 'STM-IDR-2D5Q-9920-MK44', status_stok: 'TERSEDIA', order_id: '', tanggal_penggunaan: '' },
  { kode_id: 'STK-006', product_id: 'PRD-STREAM-4K', kode_digital: 'akun1@streamflix.id | Pass: Jalenku#4K1 | PIN: 1029', status_stok: 'TERSEDIA', order_id: '', tanggal_penggunaan: '' },
  { kode_id: 'STK-007', product_id: 'PRD-STREAM-4K', kode_digital: 'akun2@streamflix.id | Pass: Jalenku#4K2 | PIN: 2048', status_stok: 'TERSEDIA', order_id: '', tanggal_penggunaan: '' },
  { kode_id: 'STK-008', product_id: 'PRD-STREAM-4K', kode_digital: 'akun3@streamflix.id | Pass: Jalenku#4K3 | PIN: 3091', status_stok: 'TERSEDIA', order_id: '', tanggal_penggunaan: '' },
  { kode_id: 'STK-009', product_id: 'PRD-STREAM-4K', kode_digital: 'akun4@streamflix.id | Pass: Jalenku#4K4 | PIN: 4077', status_stok: 'TERSEDIA', order_id: '', tanggal_penggunaan: '' },
  { kode_id: 'STK-010', product_id: 'PRD-WIN11-PRO', kode_digital: 'W11P-8839K-M92LP-7721Q-VV82B', status_stok: 'TERSEDIA', order_id: '', tanggal_penggunaan: '' },
  { kode_id: 'STK-011', product_id: 'PRD-WIN11-PRO', kode_digital: 'W11P-4412J-K33MN-6182W-CC94D', status_stok: 'TERSEDIA', order_id: '', tanggal_penggunaan: '' },
  { kode_id: 'STK-012', product_id: 'PRD-WIN11-PRO', kode_digital: 'W11P-7731P-R11XZ-2290E-NN55F', status_stok: 'TERSEDIA', order_id: '', tanggal_penggunaan: '' },
  { kode_id: 'STK-013', product_id: 'PRD-WIN11-PRO', kode_digital: 'W11P-9920L-B55TY-1102A-MM31G', status_stok: 'TERSEDIA', order_id: '', tanggal_penggunaan: '' },
  { kode_id: 'STK-014', product_id: 'PRD-WIN11-PRO', kode_digital: 'W11P-5501H-N88DF-3349S-PP67H', status_stok: 'TERSEDIA', order_id: '', tanggal_penggunaan: '' },
  { kode_id: 'STK-015', product_id: 'PRD-CLOUD-1TB', kode_digital: 'CLD1TB-9981-AKTV-1102', status_stok: 'TERSEDIA', order_id: '', tanggal_penggunaan: '' },
  { kode_id: 'STK-016', product_id: 'PRD-CLOUD-1TB', kode_digital: 'CLD1TB-7732-AKTV-5581', status_stok: 'TERSEDIA', order_id: '', tanggal_penggunaan: '' },
  { kode_id: 'STK-017', product_id: 'PRD-CLOUD-1TB', kode_digital: 'CLD1TB-6620-AKTV-8834', status_stok: 'TERSEDIA', order_id: '', tanggal_penggunaan: '' },
];

const INITIAL_VOUCHERS: VoucherRecord[] = [
  {
    voucher_id: 'VCR-WELCOME10',
    kode_voucher: 'JALENKU10',
    nama_voucher: 'Diskon 10% Pengguna Baru',
    jenis_diskon: 'PERSENTASE',
    nilai_diskon: 10,
    minimal_pembelian: 30000,
    maksimal_diskon: 25000,
    biaya_poin: 0,
    masa_berlaku: addDaysWib(formatWibDateOnly(), 180),
    kuota: 500,
    kuota_terpakai: 0,
    status: 'AKTIF',
  },
  {
    voucher_id: 'VCR-POIN15K',
    kode_voucher: 'HEMAT15K',
    nama_voucher: 'Potongan Rp 15.000 (Tukar Poin)',
    jenis_diskon: 'NOMINAL',
    nilai_diskon: 15000,
    minimal_pembelian: 50000,
    maksimal_diskon: 15000,
    biaya_poin: 150,
    masa_berlaku: addDaysWib(formatWibDateOnly(), 180),
    kuota: 300,
    kuota_terpakai: 0,
    status: 'AKTIF',
  },
];

const INITIAL_SETTINGS: SettingRecord[] = [
  { setting_key: 'app_name', setting_value: 'JALENKU INDONESIA', deskripsi: 'Nama aplikasi marketplace' },
  { setting_key: 'tagline', setting_value: 'Pusat Pembelian Produk Digital Murah, Mudah, Cepat, dan Terpercaya.', deskripsi: 'Tagline utama' },
  { setting_key: 'logo_url', setting_value: '/assets/aistudio/Jalenku_Chat_Bubble_Logo_fa183cd9.png', deskripsi: 'URL Logo (Assets / Google Drive)' },
  { setting_key: 'whatsapp_admin', setting_value: '6281234567890', deskripsi: 'Nomor WhatsApp Admin' },
  { setting_key: 'email_admin', setting_value: 'admin@jalenku.id', deskripsi: 'Email Admin Utama' },
  { setting_key: 'announcement', setting_value: 'Selamat datang di JALENKU INDONESIA! Belanja produk digital favoritmu dengan harga terjangkau, proses terverifikasi, dan konfirmasi admin cepat.', deskripsi: 'Pengumuman toko' },
  { setting_key: 'maintenance_mode', setting_value: 'false', deskripsi: 'Mode pemeliharaan' },
  { setting_key: 'store_status', setting_value: 'BUKA', deskripsi: 'Status operasional toko (BUKA/SIBUK/TUTUP/MAINTENANCE)' },
  { setting_key: 'store_status_note', setting_value: 'Toko buka normal. Pesanan diproses otomatis & manual dengan cepat.', deskripsi: 'Pesan singkat status operasional toko' },
  { setting_key: 'store_status_updated_at', setting_value: '', deskripsi: 'Waktu terakhir pembaruan status toko' },
  { setting_key: 'primary_color', setting_value: '#033EDD', deskripsi: 'Warna utama tema' },
  { setting_key: 'point_rate_percent', setting_value: '1', deskripsi: 'Persentase poin setiap transaksi berhasil (%)' },
  { setting_key: 'point_fixed_bonus', setting_value: '0', deskripsi: 'Bonus poin tetap per transaksi' },
  { setting_key: 'point_min_transaction', setting_value: '10000', deskripsi: 'Minimal transaksi mendapat poin (Rp)' },
  { setting_key: 'point_value_rupiah', setting_value: '100', deskripsi: 'Nilai tukar 1 poin saat checkout (Rp)' },
  { setting_key: 'point_cancel_on_refund', setting_value: 'true', deskripsi: 'Batalkan poin otomatis saat refund' },
  { setting_key: 'admin_fee_percent', setting_value: '0', deskripsi: 'Persentase biaya admin/layanan dari harga produk (%)' },
  { setting_key: 'social_instagram', setting_value: 'https://instagram.com/jalenku.id', deskripsi: 'Instagram URL' },
  { setting_key: 'social_tiktok', setting_value: 'https://tiktok.com/@jalenku.id', deskripsi: 'TikTok URL' },
  { setting_key: 'product_metadata_json', setting_value: '{}', deskripsi: 'Metadata variasi, ketentuan & cara penggunaan produk' },
];

export interface MemoryDatabase {
  Users: UserRecord[];
  Products: ProductRecord[];
  Categories: CategoryRecord[];
  Orders: OrderRecord[];
  Order_Items: OrderItemRecord[];
  Payments: PaymentRecord[];
  Digital_Stock: DigitalStockRecord[];
  Subscriptions: SubscriptionRecord[];
  Points: PointRecord[];
  Vouchers: VoucherRecord[];
  Voucher_Usage: VoucherUsageRecord[];
  Settings: SettingRecord[];
  Admin_Logs: AdminLogRecord[];
  Notifications: NotificationRecord[];
  Billing: BillingRecord[];
  Email_Logs: EmailLogRecord[];
  Email_Queue: EmailQueueRecord[];
  Billing_Reminders: BillingReminderRecord[];
  Email_Settings: EmailSettingRecord[];
  Push_Subscriptions: PushSubscriptionRecord[];
  _adminPasswordHash?: string;
}

const memoryDb: MemoryDatabase = {
  Users: [],
  Products: structuredClone(INITIAL_PRODUCTS),
  Categories: structuredClone(INITIAL_CATEGORIES),
  Orders: [],
  Order_Items: [],
  Payments: [],
  Digital_Stock: structuredClone(INITIAL_DIGITAL_STOCK),
  Subscriptions: [],
  Points: [],
  Vouchers: structuredClone(INITIAL_VOUCHERS),
  Voucher_Usage: [],
  Settings: structuredClone(INITIAL_SETTINGS),
  Admin_Logs: [],
  Notifications: [],
  Billing: [],
  Email_Logs: [],
  Email_Queue: [],
  Billing_Reminders: [],
  Email_Settings: [
    {
      setting_key: 'email_config_json',
      setting_value: JSON.stringify(DEFAULT_EMAIL_CONFIG),
      description: 'Konfigurasi utama email otomatis dan jadwal pengingat tagihan H-/H+',
    },
  ],
  Push_Subscriptions: [],
};

// Seed product metadata JSON in INITIAL_SETTINGS
const initialMetaMap: Record<string, { variasi?: unknown; ketentuan?: string; cara_penggunaan?: string; harga_perpanjangan?: number }> = {};
for (const p of INITIAL_PRODUCTS) {
  initialMetaMap[p.product_id] = {
    variasi: p.variasi,
    ketentuan: p.ketentuan,
    cara_penggunaan: p.cara_penggunaan,
    harga_perpanjangan: p.harga_perpanjangan,
  };
}
const metaSetting = memoryDb.Settings.find((s) => s.setting_key === 'product_metadata_json');
if (metaSetting) metaSetting.setting_value = JSON.stringify(initialMetaMap);

// Async mutex lock for critical operations (stock allocation, payment idempotency, voucher quota)
const lockQueues = new Map<string, Promise<unknown>>();
export async function withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = lockQueues.get(key) || Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  lockQueues.set(key, prev.then(() => current));
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (lockQueues.get(key) === current) {
      lockQueues.delete(key);
    }
  }
}

export function getActiveSpreadsheetId(): string {
  return getWorkspaceResourceConfig().spreadsheetId;
}

export function hasServiceAccountSheets(): boolean {
  return Boolean(
    getActiveSpreadsheetId() &&
      process.env.GOOGLE_CLIENT_EMAIL &&
      process.env.GOOGLE_PRIVATE_KEY
  );
}

function shouldUseGasSheetsBridge(): boolean {
  if (getRequestGoogleAccessToken()) return false;
  if (process.env.GOOGLE_CLIENT_EMAIL && process.env.GOOGLE_PRIVATE_KEY) return false;
  return isGasBridgeConfigured();
}

export function isSheetsConfigured(): boolean {
  const spreadsheetId = getActiveSpreadsheetId();
  if (!spreadsheetId) return false;
  if (getRequestGoogleAccessToken()) return true;
  if (process.env.GOOGLE_CLIENT_EMAIL && process.env.GOOGLE_PRIVATE_KEY) return true;
  return isGasBridgeConfigured();
}

let cachedServiceAccountSheetsClient: sheets_v4.Sheets | null = null;
function getSheetsClient(): sheets_v4.Sheets {
  const oauthToken = getRequestGoogleAccessToken();
  if (oauthToken) {
    return google.sheets({
      version: 'v4',
      auth: createOAuthClientFromToken(oauthToken),
    });
  }
  if (cachedServiceAccountSheetsClient) return cachedServiceAccountSheetsClient;
  const privateKey = (process.env.GOOGLE_PRIVATE_KEY || '').replace(/\\n/g, '\n');
  const auth = new google.auth.JWT({
    email: process.env.GOOGLE_CLIENT_EMAIL,
    key: privateKey,
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });
  cachedServiceAccountSheetsClient = google.sheets({ version: 'v4', auth });
  return cachedServiceAccountSheetsClient;
}

// TTL cache for Sheets reads (180 seconds — kept fresh via write-through updates on every write)
const sheetCache = new Map<string, { data: unknown[]; expiresAt: number }>();
const inFlightSheetReads = new Map<string, Promise<unknown[]>>();
const initializedSpreadsheets = new Set<string>();
let enrichedProductsCache: { spreadsheetId: string; data: ProductRecord[]; expiresAt: number } | null = null;
let gasBatchUnsupportedUntil = 0;
let gasBatchAppendUnsupportedUntil = 0;
let gasUpsertUnsupportedUntil = 0;
const CACHE_TTL_MS = 180_000;
const SETTINGS_CACHE_TTL_MS = 20_000;

function getCacheTtlForSheet(sheetName: string): number {
  return sheetName === 'Settings' ? SETTINGS_CACHE_TTL_MS : CACHE_TTL_MS;
}

const PRODUCT_ENRICHMENT_DEPS = new Set(['Products', 'Settings', 'Digital_Stock', 'Orders', 'Order_Items']);

function getSheetCacheKey(spreadsheetId: string, sheetName: string): string {
  return `${spreadsheetId || 'memory'}:${sheetName}`;
}

function invalidateEnrichedProductsIfDep(sheetName: string): void {
  if (PRODUCT_ENRICHMENT_DEPS.has(sheetName)) {
    enrichedProductsCache = null;
  }
}

function writeThroughReplace<T extends object>(
  spreadsheetId: string,
  sheetName: string,
  records: T[]
): void {
  const key = getSheetCacheKey(spreadsheetId, sheetName);
  sheetCache.set(key, {
    data: structuredClone(records),
    expiresAt: Date.now() + getCacheTtlForSheet(sheetName),
  });
  invalidateEnrichedProductsIfDep(sheetName);
}

function writeThroughAppend<T extends object>(
  spreadsheetId: string,
  sheetName: string,
  added: T[]
): void {
  const key = getSheetCacheKey(spreadsheetId, sheetName);
  const existing = sheetCache.get(key);
  if (existing) {
    existing.data.push(...structuredClone(added));
    existing.expiresAt = Date.now() + getCacheTtlForSheet(sheetName);
  }
  invalidateEnrichedProductsIfDep(sheetName);
}

function writeThroughUpsert<T extends object>(
  spreadsheetId: string,
  sheetName: string,
  idKey: keyof T & string,
  record: T
): void {
  const key = getSheetCacheKey(spreadsheetId, sheetName);
  const existing = sheetCache.get(key);
  if (existing) {
    const list = existing.data as T[];
    const targetId = String(record[idKey]);
    const idx = list.findIndex((r) => String(r[idKey]) === targetId);
    if (idx >= 0) {
      const cloned = structuredClone(record);
      const deduplicated: T[] = [];
      let replaced = false;
      for (let i = 0; i < list.length; i++) {
        if (String(list[i][idKey]) === targetId) {
          if (!replaced) {
            deduplicated.push(cloned);
            replaced = true;
          }
        } else {
          deduplicated.push(list[i]);
        }
      }
      existing.data = deduplicated;
    } else {
      list.push(structuredClone(record));
    }
    existing.expiresAt = Date.now() + getCacheTtlForSheet(sheetName);
  }
  invalidateEnrichedProductsIfDep(sheetName);
}

export function invalidateSheetCache(sheetName?: string): void {
  if (sheetName) {
    const suffix = `:${sheetName}`;
    for (const key of sheetCache.keys()) {
      if (key.endsWith(suffix)) {
        sheetCache.delete(key);
      }
    }
    invalidateEnrichedProductsIfDep(sheetName);
  } else {
    sheetCache.clear();
    initializedSpreadsheets.clear();
    enrichedProductsCache = null;
  }
}

function castField(key: string, raw: string | undefined): unknown {
  const val = raw ?? '';
  const numFields = new Set([
    'total_transaksi', 'total_pembelian', 'total_poin', 'harga_normal', 'harga_jual',
    'harga_promo', 'masa_aktif', 'stok', 'poin_reward', 'urutan', 'subtotal', 'diskon',
    'poin_digunakan', 'total_bayar', 'harga', 'jumlah', 'gross_amount', 'periode',
    'harga_perpanjangan', 'jumlah_poin', 'nilai_diskon', 'minimal_pembelian',
    'maksimal_diskon', 'biaya_poin', 'kuota', 'kuota_terpakai', 'jumlah_diskon',
    'jumlah_tagihan', 'attempt_count', 'days_before_due',
  ]);
  const boolFields = new Set(['produk_unggulan', 'signature_valid']);
  if (numFields.has(key)) {
    const n = Number(val);
    return Number.isFinite(n) ? n : 0;
  }
  if (boolFields.has(key)) {
    return val === 'true' || val === 'TRUE' || val === '1';
  }
  return val;
}

function serializeRow(headers: string[], record: Record<string, unknown>): string[] {
  return headers.map((h) => {
    const v = record[h];
    if (v === undefined || v === null) return '';
    if (typeof v === 'boolean') return v ? 'true' : 'false';
    return String(v);
  });
}

function isMissingSheetRangeError(err: unknown): boolean {
  const msg =
    (err instanceof Error ? err.message : '') +
    ' ' +
    String((err as { response?: { data?: { error?: { message?: string } } } })?.response?.data?.error?.message || '');
  return msg.toLowerCase().includes('unable to parse range');
}

function buildSeedSourcesMap(): Record<string, string[][]> {
  const sources: Partial<Record<keyof MemoryDatabase & string, Record<string, unknown>[]>> = {
    Categories: (memoryDb.Categories.length > 0 ? memoryDb.Categories : INITIAL_CATEGORIES) as unknown as Record<string, unknown>[],
    Products: (memoryDb.Products.length > 0 ? memoryDb.Products : INITIAL_PRODUCTS) as unknown as Record<string, unknown>[],
    Digital_Stock: (memoryDb.Digital_Stock.length > 0 ? memoryDb.Digital_Stock : INITIAL_DIGITAL_STOCK) as unknown as Record<string, unknown>[],
    Vouchers: (memoryDb.Vouchers.length > 0 ? memoryDb.Vouchers : INITIAL_VOUCHERS) as unknown as Record<string, unknown>[],
    Settings: memoryDb.Settings as unknown as Record<string, unknown>[],
    Email_Settings: memoryDb.Email_Settings as unknown as Record<string, unknown>[],
  };
  const out: Record<string, string[][]> = {};
  for (const [sheetName, records] of Object.entries(sources)) {
    const headers = SHEETS_SCHEMA[sheetName];
    if (!headers || !records) continue;
    out[sheetName] = records.map((rec) => serializeRow(headers, rec));
  }
  return out;
}

function mapRawRowsToObjects<T extends object>(headers: string[], rows: unknown[][]): T[] {
  if (rows.length <= 1) return [];
  const fileHeaders = rows[0].map((h) => String(h).trim());
  return rows.slice(1).map((row) => {
    const obj: Record<string, unknown> = {};
    headers.forEach((h, idx) => {
      const colIdx = fileHeaders.indexOf(h);
      const cellVal = colIdx >= 0 ? row[colIdx] : row[idx];
      obj[h] = castField(h, cellVal !== undefined ? String(cellVal) : '');
    });
    return obj as T;
  });
}

export async function prefetchSheets(
  sheetNames: Array<keyof MemoryDatabase & string>,
  allowAutoInit = true
): Promise<void> {
  if (!isSheetsConfigured()) return;
  const spreadsheetId = getActiveSpreadsheetId();
  const uniqueNames = Array.from(new Set(sheetNames));
  const now = Date.now();

  const missing = uniqueNames.filter((name) => {
    const key = getSheetCacheKey(spreadsheetId, name);
    const cached = sheetCache.get(key);
    if (cached && cached.expiresAt > now) return false;
    if (inFlightSheetReads.has(key)) return false;
    return true;
  });

  if (missing.length <= 1) {
    await Promise.all(uniqueNames.map((name) => readSheet(name, allowAutoInit)));
    return;
  }

  if (shouldUseGasSheetsBridge()) {
    if (Date.now() < gasBatchUnsupportedUntil) {
      await Promise.all(uniqueNames.map((name) => readSheet(name, allowAutoInit)));
      return;
    }

    const needSchemaPayload = allowAutoInit && !initializedSpreadsheets.has(spreadsheetId);
    const batchPromise = callGasWebApp<{
      ok?: boolean;
      needsInit?: boolean;
      sheetsData?: Record<string, unknown[][]>;
    }>('readSheetsBatch', {
      spreadsheetId,
      sheetNames: missing,
      requireInitIfMissing: allowAutoInit,
      ...(needSchemaPayload ? { schema: SHEETS_SCHEMA, seedSources: buildSeedSourcesMap() } : {}),
    }).then(async (firstRes) => {
      if (firstRes.needsInit && allowAutoInit) {
        await initializeDatabase();
        return callGasWebApp<{
          ok?: boolean;
          needsInit?: boolean;
          sheetsData?: Record<string, unknown[][]>;
        }>('readSheetsBatch', {
          spreadsheetId,
          sheetNames: missing,
        });
      }
      initializedSpreadsheets.add(spreadsheetId);
      return firstRes;
    });

    for (const name of missing) {
      const key = getSheetCacheKey(spreadsheetId, name);
      const itemPromise = batchPromise
        .then((gasRes) => {
          const headers = SHEETS_SCHEMA[name];
          const rows = gasRes.sheetsData?.[name] || [];
          const result = mapRawRowsToObjects<Record<string, unknown>>(headers, rows);
          sheetCache.set(key, { data: result, expiresAt: Date.now() + getCacheTtlForSheet(name) });
          (memoryDb[name] as unknown[]) = structuredClone(result);
          return result;
        })
        .finally(() => {
          if (inFlightSheetReads.get(key) === itemPromise) {
            inFlightSheetReads.delete(key);
          }
        });
      inFlightSheetReads.set(key, itemPromise);
    }

    try {
      await batchPromise;
      // Ensure any remaining sheets that were already in flight also settle
      await Promise.all(uniqueNames.map((name) => readSheet(name, allowAutoInit)));
      return;
    } catch (err) {
      const msg = err instanceof Error ? err.message.toLowerCase() : '';
      if (msg.includes('unknown action')) {
        gasBatchUnsupportedUntil = Date.now() + 5 * 60_000;
        await Promise.all(uniqueNames.map((name) => readSheet(name, allowAutoInit)));
        return;
      }
      throw err;
    }
  }

  // OAuth / Service Account single batchGet
  const client = getSheetsClient();
  const batchPromise = (async () => {
    let batchGet;
    try {
      batchGet = await client.spreadsheets.values.batchGet({
        spreadsheetId,
        ranges: missing.map((name) => `${name}!A1:Z10000`),
      });
    } catch (err) {
      if (allowAutoInit && isMissingSheetRangeError(err)) {
        await initializeDatabase();
        batchGet = await client.spreadsheets.values.batchGet({
          spreadsheetId,
          ranges: missing.map((name) => `${name}!A1:Z10000`),
        });
      } else {
        throw err;
      }
    }
    return batchGet;
  })();

  missing.forEach((name, idx) => {
    const key = getSheetCacheKey(spreadsheetId, name);
    const itemPromise = batchPromise
      .then((batchGet) => {
        const headers = SHEETS_SCHEMA[name];
        const rows = batchGet.data.valueRanges?.[idx]?.values || [];
        const result = rows.length <= 1 ? [] : mapRawRowsToObjects<Record<string, unknown>>(headers, rows);
        sheetCache.set(key, { data: result, expiresAt: Date.now() + getCacheTtlForSheet(name) });
        (memoryDb[name] as unknown[]) = structuredClone(result);
        return result;
      })
      .finally(() => {
        if (inFlightSheetReads.get(key) === itemPromise) {
          inFlightSheetReads.delete(key);
        }
      });
    inFlightSheetReads.set(key, itemPromise);
  });

  await Promise.all(uniqueNames.map((name) => readSheet(name, allowAutoInit)));
}

export async function readSheet<T extends object>(
  sheetName: keyof MemoryDatabase & string,
  allowAutoInit = true
): Promise<T[]> {
  if (!isSheetsConfigured()) {
    return structuredClone(memoryDb[sheetName] as unknown as T[]);
  }

  const spreadsheetId = getActiveSpreadsheetId();
  const cacheKey = getSheetCacheKey(spreadsheetId, sheetName);
  const cached = sheetCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return structuredClone(cached.data as T[]);
  }

  const existingInFlight = inFlightSheetReads.get(cacheKey);
  if (existingInFlight) {
    const resolved = await existingInFlight;
    return structuredClone(resolved as T[]);
  }

  const headers = SHEETS_SCHEMA[sheetName];
  if (!headers) throw new Error(`Unknown sheet schema: ${sheetName}`);

  const fetchPromise = (async (): Promise<unknown[]> => {
    if (shouldUseGasSheetsBridge()) {
      const needSchemaPayload = allowAutoInit && !initializedSpreadsheets.has(spreadsheetId);
      let gasRes = await callGasWebApp<{ ok?: boolean; needsInit?: boolean; values?: unknown[][] }>('readSheet', {
        spreadsheetId,
        sheetName,
        headers,
        requireInitIfMissing: allowAutoInit,
        ...(needSchemaPayload ? { schema: SHEETS_SCHEMA, seedSources: buildSeedSourcesMap() } : {}),
      });
      if (gasRes.needsInit && allowAutoInit) {
        await initializeDatabase();
        gasRes = await callGasWebApp<{ ok?: boolean; needsInit?: boolean; values?: unknown[][] }>('readSheet', {
          spreadsheetId,
          sheetName,
          headers,
        });
      }
      initializedSpreadsheets.add(spreadsheetId);
      const rows = gasRes.values || [];
      const result = mapRawRowsToObjects<T>(headers, rows);
      sheetCache.set(cacheKey, { data: result, expiresAt: Date.now() + getCacheTtlForSheet(sheetName) });
      (memoryDb[sheetName] as unknown as T[]) = structuredClone(result);
      return result;
    }

    const client = getSheetsClient();
    let res;
    try {
      res = await client.spreadsheets.values.get({
        spreadsheetId,
        range: `${sheetName}!A1:Z10000`,
      });
    } catch (err) {
      if (allowAutoInit && isMissingSheetRangeError(err)) {
        await initializeDatabase();
        res = await client.spreadsheets.values.get({
          spreadsheetId,
          range: `${sheetName}!A1:Z10000`,
        });
      } else {
        throw err;
      }
    }

    const rows = res.data.values || [];
    if (rows.length <= 1) {
      sheetCache.set(cacheKey, { data: [], expiresAt: Date.now() + getCacheTtlForSheet(sheetName) });
      (memoryDb[sheetName] as unknown as T[]) = [];
      return [];
    }

    const result = mapRawRowsToObjects<T>(headers, rows);
    sheetCache.set(cacheKey, { data: result, expiresAt: Date.now() + getCacheTtlForSheet(sheetName) });
    (memoryDb[sheetName] as unknown as T[]) = structuredClone(result);
    return result;
  })().finally(() => {
    if (inFlightSheetReads.get(cacheKey) === fetchPromise) {
      inFlightSheetReads.delete(cacheKey);
    }
  });

  inFlightSheetReads.set(cacheKey, fetchPromise);
  const result = await fetchPromise;
  return structuredClone(result as T[]);
}

export async function appendSheetRow<T extends object>(
  sheetName: keyof MemoryDatabase & string,
  record: T
): Promise<T> {
  await appendSheetRows(sheetName, [record]);
  return record;
}

export async function appendSheetRows<T extends object>(
  sheetName: keyof MemoryDatabase & string,
  records: T[]
): Promise<T[]> {
  if (records.length === 0) return records;

  if (!isSheetsConfigured()) {
    (memoryDb[sheetName] as unknown as T[]).push(...structuredClone(records));
    invalidateEnrichedProductsIfDep(sheetName);
    return records;
  }

  const spreadsheetId = getActiveSpreadsheetId();
  const headers = SHEETS_SCHEMA[sheetName];
  const serializedRows = records.map((rec) => serializeRow(headers, rec as Record<string, unknown>));

  if (shouldUseGasSheetsBridge()) {
    if (records.length > 1 && Date.now() >= gasBatchAppendUnsupportedUntil) {
      try {
        await callGasWebApp('appendRowsBatch', {
          spreadsheetId,
          sheetName,
          headers,
          rows: serializedRows,
        });
        (memoryDb[sheetName] as unknown as T[]).push(...structuredClone(records));
        writeThroughAppend(spreadsheetId, sheetName, records);
        return records;
      } catch (err) {
        const msg = err instanceof Error ? err.message.toLowerCase() : '';
        if (msg.includes('unknown action')) {
          gasBatchAppendUnsupportedUntil = Date.now() + 5 * 60_000;
        } else {
          throw err;
        }
      }
    }

    for (const row of serializedRows) {
      await callGasWebApp('appendRow', {
        spreadsheetId,
        sheetName,
        headers,
        row,
      });
    }
    (memoryDb[sheetName] as unknown as T[]).push(...structuredClone(records));
    writeThroughAppend(spreadsheetId, sheetName, records);
    return records;
  }

  const client = getSheetsClient();
  try {
    await client.spreadsheets.values.append({
      spreadsheetId,
      range: `${sheetName}!A1`,
      valueInputOption: 'RAW',
      requestBody: { values: serializedRows },
    });
  } catch (err) {
    if (isMissingSheetRangeError(err)) {
      await initializeDatabase();
      await client.spreadsheets.values.append({
        spreadsheetId,
        range: `${sheetName}!A1`,
        valueInputOption: 'RAW',
        requestBody: { values: serializedRows },
      });
    } else {
      throw err;
    }
  }

  (memoryDb[sheetName] as unknown as T[]).push(...structuredClone(records));
  writeThroughAppend(spreadsheetId, sheetName, records);
  return records;
}

export async function writeAllSheetRows<T extends object>(
  sheetName: keyof MemoryDatabase & string,
  records: T[]
): Promise<void> {
  if (!isSheetsConfigured()) {
    (memoryDb[sheetName] as unknown as T[]) = structuredClone(records);
    invalidateEnrichedProductsIfDep(sheetName);
    return;
  }

  const spreadsheetId = getActiveSpreadsheetId();
  const headers = SHEETS_SCHEMA[sheetName];
  const values: string[][] = [
    headers,
    ...records.map((rec) => serializeRow(headers, rec as Record<string, unknown>)),
  ];

  if (shouldUseGasSheetsBridge()) {
    await callGasWebApp('writeAllRows', {
      spreadsheetId,
      sheetName,
      values,
    });
    (memoryDb[sheetName] as unknown as T[]) = structuredClone(records);
    writeThroughReplace(spreadsheetId, sheetName, records);
    return;
  }

  const client = getSheetsClient();
  const performWrite = async () => {
    await client.spreadsheets.values.clear({
      spreadsheetId,
      range: `${sheetName}!A1:Z10000`,
    });

    await client.spreadsheets.values.update({
      spreadsheetId,
      range: `${sheetName}!A1`,
      valueInputOption: 'RAW',
      requestBody: { values },
    });
  };

  try {
    await performWrite();
  } catch (err) {
    if (isMissingSheetRangeError(err)) {
      await initializeDatabase();
      await performWrite();
    } else {
      throw err;
    }
  }

  (memoryDb[sheetName] as unknown as T[]) = structuredClone(records);
  writeThroughReplace(spreadsheetId, sheetName, records);
}

export async function upsertSheetRow<T extends object>(
  sheetName: keyof MemoryDatabase & string,
  idKey: keyof T & string,
  record: T
): Promise<T> {
  return withLock(`sheet:${sheetName}`, async () => {
    if (isSheetsConfigured() && shouldUseGasSheetsBridge() && Date.now() >= gasUpsertUnsupportedUntil) {
      const spreadsheetId = getActiveSpreadsheetId();
      const headers = SHEETS_SCHEMA[sheetName];
      const row = serializeRow(headers, record as Record<string, unknown>);
      try {
        await callGasWebApp('upsertRow', {
          spreadsheetId,
          sheetName,
          idKey,
          idValue: String(record[idKey] ?? ''),
          headers,
          row,
        });
        const memList = memoryDb[sheetName] as unknown as T[];
        const idx = memList.findIndex((r) => String(r[idKey]) === String(record[idKey]));
        if (idx >= 0) memList[idx] = structuredClone(record);
        else memList.push(structuredClone(record));
        writeThroughUpsert(spreadsheetId, sheetName, idKey, record);
        return record;
      } catch (err) {
        const msg = err instanceof Error ? err.message.toLowerCase() : '';
        if (msg.includes('unknown action')) {
          gasUpsertUnsupportedUntil = Date.now() + 5 * 60_000;
        } else {
          throw err;
        }
      }
    }

    const rows = await readSheet<T>(sheetName);
    const targetId = String(record[idKey]);
    const nextRows: T[] = [];
    let replaced = false;
    for (const r of rows) {
      if (String(r[idKey]) === targetId) {
        if (!replaced) {
          nextRows.push(record);
          replaced = true;
        }
        // Skip any duplicate rows with the same primary key
      } else {
        nextRows.push(r);
      }
    }
    if (!replaced) {
      nextRows.push(record);
    }
    await writeAllSheetRows(sheetName, nextRows);
    return record;
  });
}

export async function deleteSheetRow<T extends object>(
  sheetName: keyof MemoryDatabase & string,
  idKey: keyof T & string,
  idVal: string
): Promise<boolean> {
  return withLock(`sheet:${sheetName}`, async () => {
    const rows = await readSheet<T>(sheetName);
    const filtered = rows.filter((r) => String(r[idKey]) !== String(idVal));
    if (filtered.length === rows.length) return false;
    await writeAllSheetRows(sheetName, filtered);
    return true;
  });
}

export async function deleteSheetRowsWhere<T extends object>(
  sheetName: keyof MemoryDatabase & string,
  predicate: (row: T) => boolean
): Promise<number> {
  return withLock(`sheet:${sheetName}`, async () => {
    const rows = await readSheet<T>(sheetName);
    const remaining = rows.filter((r) => !predicate(r));
    const removed = rows.length - remaining.length;
    if (removed > 0) {
      await writeAllSheetRows(sheetName, remaining);
    }
    return removed;
  });
}

export async function clearSheetRows(
  sheetName: keyof MemoryDatabase & string
): Promise<number> {
  return withLock(`sheet:${sheetName}`, async () => {
    const rows = await readSheet(sheetName);
    if (rows.length > 0) {
      await writeAllSheetRows(sheetName, []);
    }
    return rows.length;
  });
}

export async function initializeDatabase(): Promise<{
  mode: 'google_sheets' | 'memory_preview';
  createdSheets: string[];
  existingSheets: string[];
  seededDefaults: string[];
}> {
  if (!isSheetsConfigured()) {
    return {
      mode: 'memory_preview',
      createdSheets: [],
      existingSheets: Object.keys(SHEETS_SCHEMA),
      seededDefaults: ['Categories', 'Products', 'Digital_Stock', 'Vouchers', 'Settings', 'Email_Settings'],
    };
  }

  const spreadsheetId = getActiveSpreadsheetId();
  return withLock(`init-db:${spreadsheetId}`, async () => {
    if (shouldUseGasSheetsBridge()) {
      const gasInit = await callGasWebApp<{
        ok?: boolean;
        createdSheets?: string[];
        existingSheets?: string[];
        seededDefaults?: string[];
      }>('initDatabase', {
        spreadsheetId,
        schema: SHEETS_SCHEMA,
        seedSources: buildSeedSourcesMap(),
      });
      invalidateSheetCache();
      initializedSpreadsheets.add(spreadsheetId);
      return {
        mode: 'google_sheets',
        createdSheets: gasInit.createdSheets || [],
        existingSheets: gasInit.existingSheets || [],
        seededDefaults: gasInit.seededDefaults || [],
      };
    }

    const client = getSheetsClient();
    const meta = await client.spreadsheets.get({ spreadsheetId });
    const existingTitles = new Set(
      (meta.data.sheets || []).map((s) => s.properties?.title || '').filter(Boolean)
    );

    const createdSheets: string[] = [];
    const requests: sheets_v4.Schema$Request[] = [];

    for (const sheetName of Object.keys(SHEETS_SCHEMA)) {
      if (!existingTitles.has(sheetName)) {
        requests.push({ addSheet: { properties: { title: sheetName } } });
        createdSheets.push(sheetName);
      }
    }

    if (requests.length > 0) {
      await client.spreadsheets.batchUpdate({
        spreadsheetId,
        requestBody: { requests },
      });
    }

    const sheetNames = Object.keys(SHEETS_SCHEMA) as Array<keyof MemoryDatabase & string>;
    const batchGet = await client.spreadsheets.values.batchGet({
      spreadsheetId,
      ranges: sheetNames.map((name) => `${name}!A1:Z2`),
    });

    const seededDefaults: string[] = [];
    const seedSources: Partial<Record<keyof MemoryDatabase & string, Record<string, unknown>[]>> = {
      Categories: (memoryDb.Categories.length > 0 ? memoryDb.Categories : INITIAL_CATEGORIES) as unknown as Record<string, unknown>[],
      Products: (memoryDb.Products.length > 0 ? memoryDb.Products : INITIAL_PRODUCTS) as unknown as Record<string, unknown>[],
      Digital_Stock: (memoryDb.Digital_Stock.length > 0 ? memoryDb.Digital_Stock : INITIAL_DIGITAL_STOCK) as unknown as Record<string, unknown>[],
      Vouchers: (memoryDb.Vouchers.length > 0 ? memoryDb.Vouchers : INITIAL_VOUCHERS) as unknown as Record<string, unknown>[],
      Settings: memoryDb.Settings as unknown as Record<string, unknown>[],
      Email_Settings: memoryDb.Email_Settings as unknown as Record<string, unknown>[],
    };

    const batchWriteData: sheets_v4.Schema$ValueRange[] = [];

    sheetNames.forEach((sheetName, idx) => {
      const headers = SHEETS_SCHEMA[sheetName];
      const rows = batchGet.data.valueRanges?.[idx]?.values || [];
      const seedRows = seedSources[sheetName];

      if (seedRows && rows.length <= 1) {
        if (seedRows.length > 0) {
          batchWriteData.push({
            range: `${sheetName}!A1`,
            values: [headers, ...seedRows.map((rec) => serializeRow(headers, rec))],
          });
          seededDefaults.push(sheetName);
        } else if (rows.length === 0) {
          batchWriteData.push({
            range: `${sheetName}!A1`,
            values: [headers],
          });
        }
        return;
      }

      if (rows.length === 0) {
        batchWriteData.push({
          range: `${sheetName}!A1`,
          values: [headers],
        });
      }
    });

    if (batchWriteData.length > 0) {
      await client.spreadsheets.values.batchUpdate({
        spreadsheetId,
        requestBody: {
          valueInputOption: 'RAW',
          data: batchWriteData,
        },
      });
    }

    invalidateSheetCache();

    return {
      mode: 'google_sheets',
      createdSheets,
      existingSheets: Array.from(existingTitles),
      seededDefaults,
    };
  });
}

export async function createStoreSpreadsheet(options?: {
  title?: string;
  moveToFolderId?: string;
}): Promise<{
  spreadsheetId: string;
  spreadsheetUrl: string;
  title: string;
  createdSheets: string[];
  seededDefaults: string[];
}> {
  const oauthToken = getRequestGoogleAccessToken();
  if (!oauthToken) {
    throw new Error('Hubungkan akun Google terlebih dahulu untuk membuat Spreadsheet baru.');
  }
  const title = options?.title?.trim() || 'JALENKU INDONESIA DATABASE';
  const auth = createOAuthClientFromToken(oauthToken);
  const sheetsClient = google.sheets({ version: 'v4', auth });

  const created = await sheetsClient.spreadsheets.create({
    requestBody: {
      properties: { title },
      sheets: Object.keys(SHEETS_SCHEMA).map((sheetTitle) => ({
        properties: { title: sheetTitle },
      })),
    },
  });

  const spreadsheetId = created.data.spreadsheetId;
  if (!spreadsheetId) {
    throw new Error('Gagal membuat Google Spreadsheet baru.');
  }

  if (options?.moveToFolderId) {
    try {
      const driveClient = google.drive({ version: 'v3', auth });
      const fileInfo = await driveClient.files.get({
        fileId: spreadsheetId,
        fields: 'parents',
      });
      const prevParents = (fileInfo.data.parents || []).join(',');
      await driveClient.files.update({
        fileId: spreadsheetId,
        addParents: options.moveToFolderId,
        removeParents: prevParents || undefined,
        fields: 'id, parents',
      });
    } catch (moveErr) {
      console.warn('Warning moving spreadsheet to Drive folder:', moveErr instanceof Error ? moveErr.message : moveErr);
    }
  }

  saveWorkspaceResourceConfig({ spreadsheetId });
  const initResult = await initializeDatabase();

  // Also push any preview transactional tables that already contain data in a single batch
  const extraSheets: Array<keyof MemoryDatabase & string> = [
    'Users',
    'Orders',
    'Order_Items',
    'Payments',
    'Subscriptions',
    'Points',
    'Voucher_Usage',
    'Admin_Logs',
    'Notifications',
    'Billing',
    'Email_Logs',
    'Email_Queue',
    'Billing_Reminders',
    'Push_Subscriptions',
  ];
  const extraBatchData: sheets_v4.Schema$ValueRange[] = [];
  for (const name of extraSheets) {
    const rows = memoryDb[name] as unknown[];
    if (Array.isArray(rows) && rows.length > 0) {
      const headers = SHEETS_SCHEMA[name];
      extraBatchData.push({
        range: `${name}!A1`,
        values: [
          headers,
          ...rows.map((rec) => serializeRow(headers, rec as Record<string, unknown>)),
        ],
      });
    }
  }
  if (extraBatchData.length > 0) {
    await sheetsClient.spreadsheets.values.batchUpdate({
      spreadsheetId,
      requestBody: {
        valueInputOption: 'RAW',
        data: extraBatchData,
      },
    });
  }

  return {
    spreadsheetId,
    spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
    title: created.data.properties?.title || title,
    createdSheets: Object.keys(SHEETS_SCHEMA),
    seededDefaults: initResult.seededDefaults,
  };
}

export async function syncSheetsBidirectional(direction: 'push' | 'pull'): Promise<{
  direction: 'push' | 'pull';
  spreadsheetId: string;
  syncedSheets: number;
}> {
  if (!isSheetsConfigured()) {
    throw new Error('Google Sheets belum terhubung atau ID Spreadsheet belum diatur.');
  }
  const spreadsheetId = getActiveSpreadsheetId();
  const sheetNames = Object.keys(SHEETS_SCHEMA) as Array<keyof MemoryDatabase & string>;
  invalidateSheetCache();

  if (shouldUseGasSheetsBridge()) {
    if (direction === 'pull') {
      const gasPull = await callGasWebApp<{
        ok?: boolean;
        sheetsData?: Record<string, unknown[][]>;
      }>('syncSheets', {
        spreadsheetId,
        direction: 'pull',
        schema: SHEETS_SCHEMA,
      });
      sheetNames.forEach((sheetName) => {
        const headers = SHEETS_SCHEMA[sheetName];
        const rows = gasPull.sheetsData?.[sheetName] || [];
        const cacheKey = getSheetCacheKey(spreadsheetId, sheetName);
        const result = mapRawRowsToObjects<Record<string, unknown>>(headers, rows);
        sheetCache.set(cacheKey, { data: result, expiresAt: Date.now() + getCacheTtlForSheet(sheetName) });
        (memoryDb[sheetName] as unknown[]) = structuredClone(result);
        invalidateEnrichedProductsIfDep(sheetName);
      });
      return { direction, spreadsheetId, syncedSheets: sheetNames.length };
    }

    const pushMap: Record<string, string[][]> = {};
    for (const name of sheetNames) {
      const headers = SHEETS_SCHEMA[name];
      const records = (memoryDb[name] as unknown as Record<string, unknown>[]) || [];
      pushMap[name] = [headers, ...records.map((rec) => serializeRow(headers, rec))];
    }
    await callGasWebApp('syncSheets', {
      spreadsheetId,
      direction: 'push',
      schema: SHEETS_SCHEMA,
      sheetsData: pushMap,
    });
    return { direction, spreadsheetId, syncedSheets: sheetNames.length };
  }

  if (direction === 'pull') {
    const client = getSheetsClient();
    let batchGet;
    try {
      batchGet = await client.spreadsheets.values.batchGet({
        spreadsheetId,
        ranges: sheetNames.map((name) => `${name}!A1:Z10000`),
      });
    } catch (err) {
      if (isMissingSheetRangeError(err)) {
        await initializeDatabase();
        batchGet = await client.spreadsheets.values.batchGet({
          spreadsheetId,
          ranges: sheetNames.map((name) => `${name}!A1:Z10000`),
        });
      } else {
        throw err;
      }
    }
    sheetNames.forEach((sheetName, idx) => {
      const headers = SHEETS_SCHEMA[sheetName];
      const rows = batchGet.data.valueRanges?.[idx]?.values || [];
      const cacheKey = getSheetCacheKey(spreadsheetId, sheetName);
      if (rows.length <= 1) {
        sheetCache.set(cacheKey, { data: [], expiresAt: Date.now() + getCacheTtlForSheet(sheetName) });
        (memoryDb[sheetName] as unknown[]) = [];
        invalidateEnrichedProductsIfDep(sheetName);
        return;
      }
      const fileHeaders = rows[0].map((h) => String(h).trim());
      const result = rows.slice(1).map((row) => {
        const obj: Record<string, unknown> = {};
        headers.forEach((h, col) => {
          const colIdx = fileHeaders.indexOf(h);
          const cellVal = colIdx >= 0 ? row[colIdx] : row[col];
          obj[h] = castField(h, cellVal !== undefined ? String(cellVal) : '');
        });
        return obj;
      });
      sheetCache.set(cacheKey, { data: result, expiresAt: Date.now() + getCacheTtlForSheet(sheetName) });
      (memoryDb[sheetName] as unknown[]) = structuredClone(result);
      invalidateEnrichedProductsIfDep(sheetName);
    });
    return { direction, spreadsheetId, syncedSheets: sheetNames.length };
  }

  // Push mode: ensure sheets exist first, then batch-clear & batch-write memoryDb
  const client = getSheetsClient();
  const meta = await client.spreadsheets.get({ spreadsheetId });
  const existingTitles = new Set(
    (meta.data.sheets || []).map((s) => s.properties?.title || '').filter(Boolean)
  );
  const requests: sheets_v4.Schema$Request[] = [];
  for (const name of sheetNames) {
    if (!existingTitles.has(name)) {
      requests.push({ addSheet: { properties: { title: name } } });
    }
  }
  if (requests.length > 0) {
    await client.spreadsheets.batchUpdate({ spreadsheetId, requestBody: { requests } });
  }

  await client.spreadsheets.values.batchClear({
    spreadsheetId,
    requestBody: {
      ranges: sheetNames.map((name) => `${name}!A1:Z10000`),
    },
  });

  const data: sheets_v4.Schema$ValueRange[] = sheetNames.map((name) => {
    const headers = SHEETS_SCHEMA[name];
    const records = (memoryDb[name] as unknown as Record<string, unknown>[]) || [];
    return {
      range: `${name}!A1`,
      values: [headers, ...records.map((rec) => serializeRow(headers, rec))],
    };
  });

  await client.spreadsheets.values.batchUpdate({
    spreadsheetId,
    requestBody: {
      valueInputOption: 'RAW',
      data,
    },
  });

  return { direction, spreadsheetId, syncedSheets: sheetNames.length };
}

export async function testSheetsConnection(): Promise<{
  connected: boolean;
  mode: 'google_sheets' | 'memory_preview';
  authSource?: 'workspace_oauth' | 'service_account' | 'gas_bridge' | 'none';
  spreadsheetId?: string;
  spreadsheetUrl?: string;
  spreadsheetTitle?: string;
  sheetCount?: number;
  sheets?: string[];
  rawError?: unknown;
  error?: string;
}> {
  const spreadsheetId = getActiveSpreadsheetId();
  const hasOAuth = Boolean(getRequestGoogleAccessToken());
  const hasSA = Boolean(process.env.GOOGLE_CLIENT_EMAIL && process.env.GOOGLE_PRIVATE_KEY);
  const hasGas = isGasBridgeConfigured();

  if (!isSheetsConfigured()) {
    return {
      connected: false,
      mode: 'memory_preview',
      authSource: hasOAuth ? 'workspace_oauth' : hasSA ? 'service_account' : hasGas ? 'gas_bridge' : 'none',
      spreadsheetId: spreadsheetId || undefined,
      error: !spreadsheetId
        ? 'ID Spreadsheet belum diisi. Masukkan ID atau URL Spreadsheet pada form di panel Admin.'
        : 'ID Spreadsheet sudah tersimpan. Lengkapi konfigurasi Google Apps Script (GAS Web App URL & Shared Secret) di bawah agar koneksi Google Sheets aktif.',
    };
  }

  if (shouldUseGasSheetsBridge()) {
    try {
      const res = await callGasWebApp<{
        ok?: boolean;
        connected?: boolean;
        spreadsheetId?: string;
        spreadsheetUrl?: string;
        spreadsheetTitle?: string;
        sheetCount?: number;
        sheets?: string[];
        error?: string;
      }>('testSheets', { spreadsheetId });

      return {
        connected: Boolean(res.connected),
        mode: 'google_sheets',
        authSource: 'gas_bridge',
        spreadsheetId: res.spreadsheetId || spreadsheetId,
        spreadsheetUrl: res.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
        spreadsheetTitle: res.spreadsheetTitle || 'JALENKU INDONESIA DATABASE',
        sheetCount: res.sheetCount || 0,
        sheets: res.sheets || [],
        error: res.error,
      };
    } catch (err) {
      return {
        connected: false,
        mode: 'google_sheets',
        authSource: 'gas_bridge',
        spreadsheetId,
        rawError: err,
        error: err instanceof Error ? err.message : 'Gagal terhubung ke Google Sheets via GAS Web App',
      };
    }
  }

  try {
    const client = getSheetsClient();
    const res = await client.spreadsheets.get({
      spreadsheetId,
    });
    const titles = (res.data.sheets || []).map((s) => s.properties?.title || '').filter(Boolean);
    return {
      connected: true,
      mode: 'google_sheets',
      authSource: hasOAuth ? 'workspace_oauth' : 'service_account',
      spreadsheetId,
      spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
      spreadsheetTitle: res.data.properties?.title || 'JALENKU INDONESIA DATABASE',
      sheetCount: titles.length,
      sheets: titles,
    };
  } catch (err) {
    return {
      connected: false,
      mode: 'google_sheets',
      authSource: hasOAuth ? 'workspace_oauth' : 'service_account',
      spreadsheetId,
      rawError: err,
      error: err instanceof Error ? err.message : 'Gagal terhubung ke Google Sheets API',
    };
  }
}

export function getPreviewAdminHash(): string | undefined {
  return memoryDb._adminPasswordHash;
}

export function setPreviewAdminHash(hash: string): void {
  memoryDb._adminPasswordHash = hash;
}

// Helper for reading/updating JSON-encoded Settings or Email_Settings
export async function getSettingsMap(): Promise<Record<string, string>> {
  const rows = await readSheet<SettingRecord>('Settings');
  const map: Record<string, string> = {};
  for (const r of rows) map[r.setting_key] = r.setting_value;
  if (
    map.announcement === undefined ||
    map.announcement.includes('24 jam') ||
    map.announcement.includes('pembayaran otomatis') ||
    map.announcement === 'Selamat datang di JALENKU INDONESIA!'
  ) {
    map.announcement =
      'Selamat datang di JALENKU INDONESIA! Belanja produk digital favoritmu dengan harga terjangkau, proses terverifikasi, dan konfirmasi admin cepat.';
  }
  return map;
}

export async function getEmailConfig(): Promise<EmailConfigPayload> {
  const rows = await readSheet<EmailSettingRecord>('Email_Settings');
  const jsonRow = rows.find((r) => r.setting_key === 'email_config_json');
  if (!jsonRow || !jsonRow.setting_value) return structuredClone(DEFAULT_EMAIL_CONFIG);
  try {
    const parsed = JSON.parse(jsonRow.setting_value) as Partial<EmailConfigPayload>;
    const mergedCustomerTypes = Array.isArray(parsed.enabledCustomerTypes)
      ? Array.from(
          new Set([
            ...parsed.enabledCustomerTypes,
            'ORDER_REFUNDED',
            'ORDER_CANCELLED',
            'ADMIN_MESSAGE',
            'TEST_EMAIL',
          ])
        )
      : DEFAULT_EMAIL_CONFIG.enabledCustomerTypes;
    return {
      ...DEFAULT_EMAIL_CONFIG,
      ...parsed,
      enabledCustomerTypes: mergedCustomerTypes,
      adminBillingEvents: {
        ...DEFAULT_EMAIL_CONFIG.adminBillingEvents,
        ...(parsed.adminBillingEvents || {}),
      },
      billingScheduleRules: parsed.billingScheduleRules?.length
        ? parsed.billingScheduleRules
        : DEFAULT_EMAIL_CONFIG.billingScheduleRules,
    };
  } catch {
    return structuredClone(DEFAULT_EMAIL_CONFIG);
  }
}

export async function saveEmailConfig(config: EmailConfigPayload): Promise<EmailConfigPayload> {
  await upsertSheetRow<EmailSettingRecord>('Email_Settings', 'setting_key', {
    setting_key: 'email_config_json',
    setting_value: JSON.stringify(config),
    description: 'Konfigurasi utama email otomatis dan jadwal pengingat tagihan H-/H+',
  });
  return config;
}

export async function enrichProductsWithMetadata(products: ProductRecord[]): Promise<ProductRecord[]> {
  const spreadsheetId = isSheetsConfigured() ? getActiveSpreadsheetId() : 'memory';
  if (
    enrichedProductsCache &&
    enrichedProductsCache.spreadsheetId === spreadsheetId &&
    enrichedProductsCache.expiresAt > Date.now() &&
    enrichedProductsCache.data.length === products.length
  ) {
    return structuredClone(enrichedProductsCache.data);
  }

  await prefetchSheets(['Settings', 'Digital_Stock', 'Orders', 'Order_Items']);
  const [settings, stocks, orders, orderItems] = await Promise.all([
    getSettingsMap(),
    readSheet<DigitalStockRecord>('Digital_Stock'),
    readSheet<OrderRecord>('Orders'),
    readSheet<OrderItemRecord>('Order_Items'),
  ]);

  let metaMap: Record<string, { variasi?: ProductRecord['variasi']; ketentuan?: string; cara_penggunaan?: string; harga_perpanjangan?: number }> = {};
  try {
    metaMap = JSON.parse(settings.product_metadata_json || '{}');
  } catch {
    metaMap = {};
  }

  const paidOrderIds = new Set(orders.filter((o) => o.payment_status === 'BERHASIL').map((o) => o.order_id));
  const salesCount = new Map<string, number>();
  for (const item of orderItems) {
    if (paidOrderIds.has(item.order_id)) {
      salesCount.set(item.product_id, (salesCount.get(item.product_id) || 0) + Number(item.jumlah || 1));
    }
  }

  const enriched = products.map((p) => {
    const meta = metaMap[p.product_id] || {};
    let realStock = Number(p.stok || 0);
    if (p.sistem_pengiriman === 'OTOMATIS') {
      realStock = stocks.filter((s) => s.product_id === p.product_id && s.status_stok === 'TERSEDIA').length;
    }
    return {
      ...p,
      stok: realStock,
      variasi: meta.variasi || p.variasi || [],
      ketentuan: meta.ketentuan || p.ketentuan || '',
      cara_penggunaan: meta.cara_penggunaan || p.cara_penggunaan || '',
      harga_perpanjangan: meta.harga_perpanjangan ?? p.harga_perpanjangan ?? p.harga_jual,
      terlaris_count: salesCount.get(p.product_id) || 0,
    };
  });

  enrichedProductsCache = {
    spreadsheetId,
    data: structuredClone(enriched),
    expiresAt: Date.now() + CACHE_TTL_MS,
  };
  return enriched;
}

export async function saveProductWithMetadata(product: ProductRecord): Promise<ProductRecord> {
  const settings = await getSettingsMap();
  let metaMap: Record<string, unknown> = {};
  try {
    metaMap = JSON.parse(settings.product_metadata_json || '{}');
  } catch {
    metaMap = {};
  }
  metaMap[product.product_id] = {
    variasi: product.variasi || [],
    ketentuan: product.ketentuan || '',
    cara_penggunaan: product.cara_penggunaan || '',
    harga_perpanjangan: product.harga_perpanjangan ?? product.harga_jual,
  };
  await upsertSheetRow<SettingRecord>('Settings', 'setting_key', {
    setting_key: 'product_metadata_json',
    setting_value: JSON.stringify(metaMap),
    deskripsi: 'Metadata variasi, ketentuan & cara penggunaan produk',
  });

  const sheetRecord: ProductRecord = {
    product_id: product.product_id,
    nama_produk: product.nama_produk,
    slug: product.slug,
    kategori_id: product.kategori_id,
    deskripsi: product.deskripsi,
    gambar: product.gambar,
    harga_normal: Number(product.harga_normal || 0),
    harga_jual: Number(product.harga_jual || 0),
    harga_promo: Number(product.harga_promo || 0),
    tipe_produk: product.tipe_produk,
    sistem_pengiriman: product.sistem_pengiriman,
    masa_aktif: Number(product.masa_aktif || 0),
    stok: Number(product.stok || 0),
    status: product.status,
    produk_unggulan: Boolean(product.produk_unggulan),
    poin_reward: Number(product.poin_reward || 0),
    tanggal_dibuat: product.tanggal_dibuat || nowWibIso(),
    tanggal_update: nowWibIso(),
  };

  await upsertSheetRow<ProductRecord>('Products', 'product_id', sheetRecord);
  return product;
}

export const DEFAULT_HERO_BANNERS: BannerSlideRecord[] = [
  {
    banner_id: 'BNR-DEFAULT-1',
    gambar: '/src/assets/images/banner_digital_hub_1796053576559.jpg',
    alt: 'JALENKU INDONESIA Marketplace Produk Digital',
    eyebrow: 'Marketplace Digital Resmi',
    title: 'Pusat Produk Digital Terlengkap',
    subtitle: 'Top up game, voucher digital, streaming & aplikasi produktivitas dalam satu platform aman.',
    urutan: 1,
    status: 'AKTIF',
    updated_at: '',
  },
  {
    banner_id: 'BNR-DEFAULT-2',
    gambar: '/src/assets/images/banner_gaming_topup_1796053577089.jpg',
    alt: 'Top Up Game & Voucher Resmi JALENKU',
    eyebrow: 'Top Up & Voucher Game',
    title: 'Proses Cepat & Terverifikasi Admin',
    subtitle: 'Masukkan User ID & server, bayar via QRIS atau Virtual Account, pesanan segera dikonfirmasi admin.',
    urutan: 2,
    status: 'AKTIF',
    updated_at: '',
  },
  {
    banner_id: 'BNR-DEFAULT-3',
    gambar: '/src/assets/images/banner_streaming_cinema_1796053578312.jpg',
    alt: 'Layanan Streaming & Hiburan Premium',
    eyebrow: 'Streaming & Hiburan',
    title: 'Langganan Hiburan Harga Bersahabat',
    subtitle: 'Kelola masa aktif langganan dan perpanjangan mudah langsung dari dashboard akun.',
    urutan: 3,
    status: 'AKTIF',
    updated_at: '',
  },
  {
    banner_id: 'BNR-DEFAULT-4',
    gambar: '/src/assets/images/banner_cloud_productivity_1796053578452.jpg',
    alt: 'Aplikasi Premium & Cloud Produktivitas',
    eyebrow: 'Aplikasi & Software Resmi',
    title: 'Produktivitas Maksimal Tanpa Ribet',
    subtitle: 'Lisensi resmi dan aktivasi akun diproses admin lalu dikirim ke riwayat pesanan & email.',
    urutan: 4,
    status: 'AKTIF',
    updated_at: '',
  },
  {
    banner_id: 'BNR-DEFAULT-5',
    gambar: '/src/assets/images/hero_digital_marketplace_1795968735786.jpg',
    alt: 'Poin Reward & Voucher Diskon JALENKU',
    eyebrow: 'Loyalitas Pelanggan',
    title: 'Kumpulkan Poin di Setiap Pembelian',
    subtitle: 'Tukarkan poin reward menjadi voucher diskon eksklusif untuk transaksi berikutnya.',
    urutan: 5,
    status: 'AKTIF',
    updated_at: '',
  },
];

export async function getBannersConfig(includeInactive = true): Promise<BannerSlideRecord[]> {
  const settings = await getSettingsMap();
  const hasExplicitKey = Object.prototype.hasOwnProperty.call(settings, 'hero_banners_json');
  const rawJson = settings.hero_banners_json;
  let list: BannerSlideRecord[] = [];
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson);
      if (Array.isArray(parsed)) {
        list = parsed
          .filter((item) => item && typeof item === 'object' && typeof item.gambar === 'string' && item.gambar.trim())
          .map((item, idx) => ({
            banner_id: String(item.banner_id || `BNR-${idx + 1}`),
            eyebrow: String(item.eyebrow || ''),
            title: String(item.title || 'Banner Promo'),
            subtitle: String(item.subtitle || ''),
            alt: String(item.alt || item.title || 'Banner JALENKU INDONESIA'),
            gambar: String(item.gambar).trim(),
            drive_file_id: item.drive_file_id ? String(item.drive_file_id) : undefined,
            urutan: Number(item.urutan || idx + 1),
            status: item.status === 'NONAKTIF' ? 'NONAKTIF' : 'AKTIF',
            updated_at: String(item.updated_at || ''),
          }));
      }
    } catch {
      list = [];
    }
  }
  if (!hasExplicitKey) {
    list = structuredClone(DEFAULT_HERO_BANNERS);
  }
  const sorted = list.sort((a, b) => Number(a.urutan || 0) - Number(b.urutan || 0));
  return includeInactive ? sorted : sorted.filter((b) => b.status === 'AKTIF');
}

export async function saveBannersConfig(banners: BannerSlideRecord[]): Promise<BannerSlideRecord[]> {
  const normalized = banners
    .map((b, idx) => ({
      ...b,
      urutan: Number(b.urutan || idx + 1),
      status: (b.status === 'NONAKTIF' ? 'NONAKTIF' : 'AKTIF') as 'AKTIF' | 'NONAKTIF',
      updated_at: b.updated_at || nowWibIso(),
    }))
    .sort((a, b) => a.urutan - b.urutan);

  await upsertSheetRow<SettingRecord>('Settings', 'setting_key', {
    setting_key: 'hero_banners_json',
    setting_value: JSON.stringify(normalized),
    deskripsi: 'Konfigurasi daftar banner slide halaman utama',
  });
  return normalized;
}

export interface BillingScheduleMeta {
  product_id?: string;
  product_slug?: string;
  product_name?: string;
  waktu_jatuh_tempo?: string;
  reminder_offset_days?: number;
  use_custom_schedule?: boolean;
}

export async function getBillingMetadataMap(): Promise<Record<string, BillingScheduleMeta>> {
  const settings = await getSettingsMap();
  try {
    const parsed = JSON.parse(settings.billing_metadata_json || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, BillingScheduleMeta>)
      : {};
  } catch {
    return {};
  }
}

export async function saveBillingMetadata(billingId: string, meta: BillingScheduleMeta): Promise<void> {
  const map = await getBillingMetadataMap();
  map[billingId] = {
    product_id: meta.product_id || '',
    product_slug: meta.product_slug || '',
    product_name: meta.product_name || '',
    waktu_jatuh_tempo: meta.waktu_jatuh_tempo || '08:00',
    reminder_offset_days:
      meta.reminder_offset_days !== undefined && Number.isFinite(Number(meta.reminder_offset_days))
        ? Math.max(0, Math.min(365, Math.round(Number(meta.reminder_offset_days))))
        : 7,
    use_custom_schedule: meta.use_custom_schedule !== false,
  };
  await upsertSheetRow<SettingRecord>('Settings', 'setting_key', {
    setting_key: 'billing_metadata_json',
    setting_value: JSON.stringify(map),
    deskripsi: 'Metadata produk perpanjangan, waktu jatuh tempo & tenggang waktu pengingat H-N tagihan',
  });
}

export async function deleteBillingMetadata(billingId: string): Promise<void> {
  const map = await getBillingMetadataMap();
  if (!(billingId in map)) return;
  delete map[billingId];
  await upsertSheetRow<SettingRecord>('Settings', 'setting_key', {
    setting_key: 'billing_metadata_json',
    setting_value: JSON.stringify(map),
    deskripsi: 'Metadata produk perpanjangan, waktu jatuh tempo & tenggang waktu pengingat H-N tagihan',
  });
}

export async function enrichBillingWithMetadata(bills: BillingRecord[]): Promise<BillingRecord[]> {
  const [metaMap, subscriptions, products] = await Promise.all([
    getBillingMetadataMap(),
    readSheet<SubscriptionRecord>('Subscriptions'),
    readSheet<ProductRecord>('Products'),
  ]);
  const subById = new Map(subscriptions.map((s) => [s.subscription_id, s]));
  const prodById = new Map(products.map((p) => [p.product_id, p]));

  return bills.map((b) => {
    const meta = metaMap[b.billing_id];
    const sub = b.subscription_id ? subById.get(b.subscription_id) : undefined;
    const productId = meta?.product_id || sub?.product_id || '';
    const product = productId ? prodById.get(productId) : undefined;
    return {
      ...b,
      product_id: productId || undefined,
      product_slug: meta?.product_slug || product?.slug || undefined,
      product_name: meta?.product_name || product?.nama_produk || sub?.nama_produk || undefined,
      waktu_jatuh_tempo: meta?.waktu_jatuh_tempo || '08:00',
      reminder_offset_days:
        meta?.reminder_offset_days !== undefined ? Number(meta.reminder_offset_days) : undefined,
      use_custom_schedule: meta?.use_custom_schedule ?? undefined,
    };
  });
}

export interface OrderFeeMeta {
  biaya_admin?: number;
  persen_biaya_admin?: number;
  payment_details?: OrderPaymentDetails;
}

export async function getOrderFeeMetadataMap(): Promise<Record<string, OrderFeeMeta>> {
  const settings = await getSettingsMap();
  try {
    const parsed = JSON.parse(settings.order_metadata_json || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, OrderFeeMeta>)
      : {};
  } catch {
    return {};
  }
}

export async function saveOrderMetadata(orderId: string, meta: OrderFeeMeta): Promise<void> {
  if (!orderId) return;
  const hasFee = Number(meta.biaya_admin || 0) > 0 || Number(meta.persen_biaya_admin || 0) > 0;
  const hasPaymentDetails = Boolean(meta.payment_details && Object.keys(meta.payment_details).length > 0);
  if (!hasFee && !hasPaymentDetails) return;

  const map = await getOrderFeeMetadataMap();
  const prev = map[orderId] || {};
  const next: OrderFeeMeta = {
    biaya_admin:
      meta.biaya_admin !== undefined
        ? Math.max(0, Math.round(Number(meta.biaya_admin || 0)))
        : Number(prev.biaya_admin || 0),
    persen_biaya_admin:
      meta.persen_biaya_admin !== undefined
        ? Math.max(0, Math.min(100, Number(meta.persen_biaya_admin || 0)))
        : Number(prev.persen_biaya_admin || 0),
  };

  if (hasPaymentDetails || prev.payment_details) {
    next.payment_details = {
      ...(prev.payment_details || {}),
      ...(meta.payment_details || {}),
    };
  }

  map[orderId] = next;
  await upsertSheetRow<SettingRecord>('Settings', 'setting_key', {
    setting_key: 'order_metadata_json',
    setting_value: JSON.stringify(map),
    deskripsi: 'Metadata biaya admin dan rincian metode pembayaran per transaksi',
  });
}

export async function saveOrderFeeMetadata(orderId: string, meta: OrderFeeMeta): Promise<void> {
  await saveOrderMetadata(orderId, meta);
}

export async function enrichOrdersWithMetadata(orders: OrderRecord[]): Promise<OrderRecord[]> {
  const map = await getOrderFeeMetadataMap();
  return orders.map((o) => {
    const meta = map[o.order_id];
    const details = meta?.payment_details;
    const formattedMethod = formatPaymentMethodLabel(o.payment_method, details);
    return {
      ...o,
      payment_method: formattedMethod,
      biaya_admin: meta ? Number(meta.biaya_admin || 0) : 0,
      persen_biaya_admin: meta ? Number(meta.persen_biaya_admin || 0) : 0,
      ...(details ? { payment_details: details } : {}),
    };
  });
}

