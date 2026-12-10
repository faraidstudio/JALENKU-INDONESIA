export type UserRole = 'customer' | 'admin';
export type AccountStatus = 'AKTIF' | 'NONAKTIF' | 'DIBEKUKAN';
export type StoreStatus = 'BUKA' | 'TUTUP' | 'MAINTENANCE' | 'SIBUK';

export interface UserRecord {
  user_id: string;
  firebase_uid: string;
  nama: string;
  email: string;
  whatsapp: string;
  foto_profil: string;
  role: UserRole;
  status: AccountStatus;
  total_transaksi: number;
  total_pembelian: number;
  total_poin: number;
  tanggal_daftar: string;
  last_login: string;
}

export type CheckoutFormType =
  | 'GAME_USER_SERVER'
  | 'NOTES_ONLY'
  | 'EMAIL_AND_NOTES'
  | 'CHOICE_EMAIL_OR_NOTES'
  | 'PHONE_NUMBER';

export interface CategoryRecord {
  kategori_id: string;
  nama_kategori: string;
  slug: string;
  gambar: string;
  deskripsi: string;
  status: 'AKTIF' | 'NONAKTIF';
  urutan: number;
  checkout_form_type?: CheckoutFormType;
}

export interface ProductVariation {
  id: string;
  nama: string;
  harga_normal: number;
  harga_jual: number;
  harga_promo: number;
  masa_aktif: number;
  harga_perpanjangan: number;
  stok: number;
}

export type ProductType = 'OTOMATIS' | 'MANUAL' | 'LANGGANAN';
export type DeliverySystem = 'OTOMATIS' | 'MANUAL';

export interface ProductRecord {
  product_id: string;
  nama_produk: string;
  slug: string;
  kategori_id: string;
  deskripsi: string;
  gambar: string;
  harga_normal: number;
  harga_jual: number;
  harga_promo: number;
  tipe_produk: ProductType;
  sistem_pengiriman: DeliverySystem;
  masa_aktif: number;
  stok: number;
  status: 'AKTIF' | 'NONAKTIF';
  produk_unggulan: boolean;
  poin_reward: number;
  tanggal_dibuat: string;
  tanggal_update: string;
  // Extended parsed metadata stored safely in JSON settings/metadata or product payload
  variasi?: ProductVariation[];
  ketentuan?: string;
  cara_penggunaan?: string;
  harga_perpanjangan?: number;
  terlaris_count?: number;
}

export type PaymentStatus =
  | 'PENDING'
  | 'BERHASIL'
  | 'GAGAL'
  | 'DIBATALKAN'
  | 'KEDALUWARSA'
  | 'REFUND';

export type FulfillmentStatus =
  | 'MENUNGGU_PEMBAYARAN'
  | 'MENUNGGU_PROSES'
  | 'DIPROSES'
  | 'SELESAI'
  | 'DIBATALKAN';

export type UnifiedOrderStatus = 'MENUNGGU' | 'DIPROSES' | 'SELESAI' | 'GAGAL';

export interface OrderPaymentDetails {
  raw_type?: string;
  label?: string;
  bank?: string;
  va_number?: string;
  permata_va_number?: string;
  biller_code?: string;
  bill_key?: string;
  payment_code?: string;
  store?: string;
  acquirer?: string;
  masked_card?: string;
  expiry_time?: string;
  pdf_url?: string;
  updated_at?: string;
  channel_id?: MidtransChannelId | string;
  gateway_fee?: number;
  store_fee?: number;
  fee_formula?: string;
  enabled_payments?: string[];
}

export type MidtransChannelId = 'qris' | 'bank_transfer' | 'ewallet' | 'cstore' | 'credit_card';

export interface MidtransFeeOverrides {
  passThroughEnabled: boolean;
  qrisPercent?: number;
  vaFlatFee?: number;
  ewalletPercent?: number;
  cstoreFlatFee?: number;
  creditCardPercent?: number;
  creditCardFlatFee?: number;
}

export interface OrderRecord {
  order_id: string;
  user_id: string;
  nama_pelanggan: string;
  email: string;
  whatsapp: string;
  tanggal_order: string;
  subtotal: number;
  diskon: number;
  poin_digunakan: number;
  total_bayar: number;
  payment_method: string;
  payment_status: PaymentStatus;
  fulfillment_status: FulfillmentStatus;
  midtrans_transaction_id: string;
  snap_token: string;
  tanggal_pembayaran: string;
  tanggal_selesai: string;
  catatan: string;
  biaya_admin?: number;
  persen_biaya_admin?: number;
  payment_details?: OrderPaymentDetails;
}

export interface OrderItemRecord {
  item_id: string;
  order_id: string;
  product_id: string;
  nama_produk: string;
  variasi: string;
  harga: number;
  jumlah: number;
  subtotal: number;
}

export interface PaymentRecord {
  payment_id: string;
  order_id: string;
  transaction_id: string;
  payment_type: string;
  gross_amount: number;
  transaction_status: string;
  fraud_status: string;
  signature_valid: boolean;
  waktu_notifikasi: string;
  tanggal_update: string;
}

export interface DigitalStockRecord {
  kode_id: string;
  product_id: string;
  kode_digital: string;
  status_stok: 'TERSEDIA' | 'TERKUNCI' | 'TERPAKAI';
  order_id: string;
  tanggal_penggunaan: string;
}

export type SubscriptionStatus = 'AKTIF' | 'AKAN_BERAKHIR' | 'KEDALUWARSA' | 'DIBATALKAN';

export interface SubscriptionRecord {
  subscription_id: string;
  user_id: string;
  product_id: string;
  order_id: string;
  nama_produk: string;
  tanggal_mulai: string;
  tanggal_berakhir: string;
  periode: number;
  harga_perpanjangan: number;
  status_langganan: SubscriptionStatus;
  pengingat_terakhir: string;
  tanggal_perpanjangan: string;
}

export interface PointRecord {
  point_id: string;
  user_id: string;
  order_id: string;
  tipe: 'MASUK' | 'KELUAR' | 'KEDALUWARSA' | 'PEMBATALAN_REFUND';
  jumlah_poin: number;
  keterangan: string;
  tanggal: string;
}

export interface VoucherRecord {
  voucher_id: string;
  kode_voucher: string;
  nama_voucher: string;
  jenis_diskon: 'NOMINAL' | 'PERSENTASE';
  nilai_diskon: number;
  minimal_pembelian: number;
  maksimal_diskon: number;
  biaya_poin: number;
  masa_berlaku: string;
  kuota: number;
  kuota_terpakai: number;
  status: 'AKTIF' | 'NONAKTIF';
}

export interface VoucherUsageRecord {
  usage_id: string;
  voucher_id: string;
  user_id: string;
  order_id: string;
  jumlah_diskon: number;
  tanggal: string;
}

export interface SettingRecord {
  setting_key: string;
  setting_value: string;
  deskripsi: string;
}

export interface AdminLogRecord {
  log_id: string;
  admin_uid: string;
  aktivitas: string;
  detail: string;
  waktu: string;
}

export interface NotificationRecord {
  notification_id: string;
  user_id: string;
  judul: string;
  pesan: string;
  jenis: 'TRANSAKSI' | 'TAGIHAN' | 'LANGGANAN' | 'POIN' | 'SISTEM';
  status_baca: 'BELUM' | 'DIBACA';
  tanggal: string;
}

export interface PushSubscriptionRecord {
  sub_id: string;
  user_id: string;
  role: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  device_label: string;
  status: 'AKTIF' | 'NONAKTIF' | 'KEDALUWARSA';
  created_at: string;
  updated_at: string;
}

export type BillingStatus =
  | 'DRAFT'
  | 'BELUM DIBAYAR'
  | 'MENUNGGU PEMBAYARAN'
  | 'LUNAS'
  | 'TERLAMBAT'
  | 'DIBATALKAN';

export interface BannerSlideRecord {
  banner_id: string;
  eyebrow: string;
  title: string;
  subtitle: string;
  alt: string;
  gambar: string;
  drive_file_id?: string;
  urutan: number;
  status: 'AKTIF' | 'NONAKTIF';
  updated_at: string;
}

export interface BillingRecord {
  billing_id: string;
  user_id: string;
  subscription_id: string;
  order_id: string;
  nama_pelanggan: string;
  email: string;
  nama_tagihan: string;
  jumlah_tagihan: number;
  tanggal_dibuat: string;
  tanggal_jatuh_tempo: string;
  status_tagihan: BillingStatus;
  tanggal_pembayaran: string;
  keterangan: string;
  product_id?: string;
  product_slug?: string;
  product_name?: string;
  waktu_jatuh_tempo?: string;
  reminder_offset_days?: number;
  use_custom_schedule?: boolean;
}

export interface EmailLogRecord {
  email_id: string;
  recipient: string;
  recipient_type: 'CUSTOMER' | 'ADMIN';
  email_type: string;
  related_id: string;
  subject: string;
  scheduled_date: string;
  sent_at: string;
  status: 'SENT' | 'FAILED' | 'QUEUED_PREVIEW' | 'SKIPPED_DUPLICATE';
  error_message: string;
  unique_key: string;
}

export interface EmailQueueRecord {
  queue_id: string;
  recipient: string;
  recipient_type: 'CUSTOMER' | 'ADMIN';
  email_type: string;
  related_id: string;
  subject: string;
  email_data: string;
  scheduled_at: string;
  status: 'QUEUED' | 'PROCESSING' | 'SENT' | 'FAILED' | 'RETRY';
  attempt_count: number;
  sent_at: string;
  unique_key: string;
}

export interface BillingReminderRecord {
  reminder_id: string;
  billing_id: string;
  user_id: string;
  days_before_due: number;
  scheduled_date: string;
  scheduled_time: string;
  status: 'PENDING' | 'SENT' | 'FAILED' | 'SKIPPED';
  email_log_id: string;
  unique_key: string;
}

export interface EmailSettingRecord {
  setting_key: string;
  setting_value: string;
  description: string;
}

export interface BillingScheduleRule {
  id: string;
  label: string;
  offsetDays: number; // negative = H-7 (-7), 0 = Hari H, positive = H+1 (+1)
  hour: number;
  minute: number;
  active: boolean;
}

export interface EmailConfigPayload {
  autoEmailEnabled: boolean;
  customerEmailEnabled: boolean;
  adminEmailEnabled: boolean;
  adminEmail: string;
  senderName: string;
  replyToEmail: string;
  emailLogoUrl: string;
  primaryColor: string;
  footerText: string;
  timezone: string;
  maxRetries: number;
  enabledCustomerTypes: string[];
  enabledAdminTypes: string[];
  billingScheduleRules: BillingScheduleRule[];
  adminBillingEvents: {
    onCreated: boolean;
    onUpcoming: boolean;
    onOverdue: boolean;
    onPaid: boolean;
    onCancelled: boolean;
  };
  customTemplates: Record<string, { subject: string; bodyHtml: string }>;
}

export interface CartItem {
  product: ProductRecord;
  variation?: ProductVariation;
  quantity: number;
}

export interface IntegrationStatus {
  sheetsConfigured: boolean;
  driveConfigured: boolean;
  spreadsheetIdSet?: boolean;
  driveFolderIdSet?: boolean;
  sheetsEnvConfigured?: boolean;
  driveEnvConfigured?: boolean;
  firebaseAdminConfigured: boolean;
  firebaseWebConfigured: boolean;
  firebaseProjectId?: string;
  firebaseConfigSource?: 'env' | 'applet_config' | 'none';
  midtransConfigured: boolean;
  midtransIsProduction: boolean;
  gasConfigured: boolean;
  storageMode: 'google_sheets' | 'memory_preview';
  adminClaimed: boolean;
  adminEnvConfigured: boolean;
}

export interface PublicAppConfig {
  appName: string;
  tagline: string;
  logoUrl: string;
  whatsappAdmin: string;
  emailAdmin: string;
  announcement: string;
  operationalHours?: string;
  maintenanceMode: boolean;
  storeStatus: StoreStatus;
  manualStoreStatus?: StoreStatus;
  storeStatusNote: string;
  storeStatusUpdatedAt?: string;
  vapidPublicKey?: string;
  primaryColor: string;
  pointValueRupiah: number;
  adminFeePercent: number;
  firebaseWeb: {
    apiKey: string;
    authDomain: string;
    projectId: string;
    appId?: string;
  } | null;
  midtransClientKey: string;
  midtransIsProduction: boolean;
  midtransFeeConfig?: MidtransFeeOverrides;
  integrations: IntegrationStatus;
}
