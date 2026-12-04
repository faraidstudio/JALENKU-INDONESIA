import {
  appendSheetRow,
  getEmailConfig,
  getSettingsMap,
  readSheet,
  upsertSheetRow,
  withLock,
} from './googleSheets.js';
import { dispatchEmail } from './gasEmail.js';
import { getAppBaseUrl } from './workspaceContext.js';
import { createNotification } from './notifications.js';
import { sendAdminPushNotification, sendUserPushNotification } from './webPush.js';
import { activateOrRenewSubscriptionForOrder } from './subscriptions.js';
import type {
  BillingRecord,
  DigitalStockRecord,
  OrderItemRecord,
  OrderRecord,
  PaymentRecord,
  PointRecord,
  ProductRecord,
  SettingRecord,
  UserRecord,
} from '../../src/types/index.js';
import { generateId, nowWibIso, safeCompareHex, sanitizeText, sha512 } from '../utils/crypto.js';

export type MidtransMode = 'sandbox' | 'production';

export interface MidtransAdminView {
  mode: MidtransMode;
  isProduction: boolean;
  activeConfigured: boolean;
  sandbox: {
    merchantId: string;
    clientKey: string;
    hasServerKey: boolean;
    serverKeyMask: string;
  };
  production: {
    merchantId: string;
    clientKey: string;
    hasServerKey: boolean;
    serverKeyMask: string;
  };
}

interface MidtransRuntimeConfig {
  mode: MidtransMode;
  isProduction: boolean;
  activeClientKey: string;
  activeServerKey: string;
  activeMerchantId: string;
  sandbox: {
    merchantId: string;
    clientKey: string;
    serverKey: string;
  };
  production: {
    merchantId: string;
    clientKey: string;
    serverKey: string;
  };
}

function sanitizeKeyValue(value: unknown, maxLen = 200): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\r\n\t<>]/g, '').trim().slice(0, maxLen);
}

function maskSecretKey(key: string): string {
  const clean = key.trim();
  if (!clean) return '';
  if (clean.length <= 6) return '••••••';
  return `${clean.slice(0, 4)}••••${clean.slice(-4)}`;
}

export async function getMidtransRuntimeConfig(): Promise<MidtransRuntimeConfig> {
  const settings = await getSettingsMap();
  const envIsProd = process.env.MIDTRANS_IS_PRODUCTION === 'true';
  const mode: MidtransMode =
    settings.midtrans_mode === 'production'
      ? 'production'
      : settings.midtrans_mode === 'sandbox'
        ? 'sandbox'
        : envIsProd
          ? 'production'
          : 'sandbox';

  const isProduction = mode === 'production';

  const sandboxMerchantId =
    settings.midtrans_sandbox_merchant_id ||
    (process.env.MIDTRANS_SANDBOX_MERCHANT_ID || '').trim() ||
    (!envIsProd ? (process.env.MIDTRANS_MERCHANT_ID || '').trim() : '');
  const sandboxClientKey =
    settings.midtrans_sandbox_client_key ||
    (process.env.MIDTRANS_SANDBOX_CLIENT_KEY || '').trim() ||
    (!envIsProd ? (process.env.MIDTRANS_CLIENT_KEY || '').trim() : '');
  const sandboxServerKey =
    settings.midtrans_sandbox_server_key ||
    (process.env.MIDTRANS_SANDBOX_SERVER_KEY || '').trim() ||
    (!envIsProd ? (process.env.MIDTRANS_SERVER_KEY || '').trim() : '');

  const productionMerchantId =
    settings.midtrans_production_merchant_id ||
    (process.env.MIDTRANS_PRODUCTION_MERCHANT_ID || '').trim() ||
    (envIsProd ? (process.env.MIDTRANS_MERCHANT_ID || '').trim() : '');
  const productionClientKey =
    settings.midtrans_production_client_key ||
    (process.env.MIDTRANS_PRODUCTION_CLIENT_KEY || '').trim() ||
    (envIsProd ? (process.env.MIDTRANS_CLIENT_KEY || '').trim() : '');
  const productionServerKey =
    settings.midtrans_production_server_key ||
    (process.env.MIDTRANS_PRODUCTION_SERVER_KEY || '').trim() ||
    (envIsProd ? (process.env.MIDTRANS_SERVER_KEY || '').trim() : '');

  return {
    mode,
    isProduction,
    activeMerchantId: isProduction ? productionMerchantId : sandboxMerchantId,
    activeClientKey: isProduction ? productionClientKey : sandboxClientKey,
    activeServerKey: isProduction ? productionServerKey : sandboxServerKey,
    sandbox: {
      merchantId: sandboxMerchantId,
      clientKey: sandboxClientKey,
      serverKey: sandboxServerKey,
    },
    production: {
      merchantId: productionMerchantId,
      clientKey: productionClientKey,
      serverKey: productionServerKey,
    },
  };
}

export async function getMidtransAdminView(): Promise<MidtransAdminView> {
  const cfg = await getMidtransRuntimeConfig();
  return {
    mode: cfg.mode,
    isProduction: cfg.isProduction,
    activeConfigured: Boolean(cfg.activeServerKey && cfg.activeClientKey),
    sandbox: {
      merchantId: cfg.sandbox.merchantId,
      clientKey: cfg.sandbox.clientKey,
      hasServerKey: Boolean(cfg.sandbox.serverKey),
      serverKeyMask: maskSecretKey(cfg.sandbox.serverKey),
    },
    production: {
      merchantId: cfg.production.merchantId,
      clientKey: cfg.production.clientKey,
      hasServerKey: Boolean(cfg.production.serverKey),
      serverKeyMask: maskSecretKey(cfg.production.serverKey),
    },
  };
}

export async function saveMidtransAdminConfig(payload: {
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
}): Promise<MidtransAdminView> {
  const current = await getMidtransRuntimeConfig();
  const mode: MidtransMode = payload.mode === 'production' ? 'production' : payload.mode === 'sandbox' ? 'sandbox' : current.mode;

  const updates: Array<{ key: string; value: string; desc: string }> = [
    { key: 'midtrans_mode', value: mode, desc: 'Mode aktif Midtrans (sandbox / production)' },
  ];

  if (payload.sandbox) {
    if (payload.sandbox.merchantId !== undefined) {
      updates.push({
        key: 'midtrans_sandbox_merchant_id',
        value: sanitizeText(payload.sandbox.merchantId, 100),
        desc: 'Midtrans Sandbox Merchant ID',
      });
    }
    if (payload.sandbox.clientKey !== undefined) {
      updates.push({
        key: 'midtrans_sandbox_client_key',
        value: sanitizeKeyValue(payload.sandbox.clientKey, 160),
        desc: 'Midtrans Sandbox Client Key',
      });
    }
    if (payload.sandbox.clearServerKey) {
      updates.push({
        key: 'midtrans_sandbox_server_key',
        value: '',
        desc: 'Midtrans Sandbox Server Key',
      });
    } else if (payload.sandbox.serverKey && sanitizeKeyValue(payload.sandbox.serverKey, 200)) {
      updates.push({
        key: 'midtrans_sandbox_server_key',
        value: sanitizeKeyValue(payload.sandbox.serverKey, 200),
        desc: 'Midtrans Sandbox Server Key',
      });
    }
  }

  if (payload.production) {
    if (payload.production.merchantId !== undefined) {
      updates.push({
        key: 'midtrans_production_merchant_id',
        value: sanitizeText(payload.production.merchantId, 100),
        desc: 'Midtrans Production Merchant ID',
      });
    }
    if (payload.production.clientKey !== undefined) {
      updates.push({
        key: 'midtrans_production_client_key',
        value: sanitizeKeyValue(payload.production.clientKey, 160),
        desc: 'Midtrans Production Client Key',
      });
    }
    if (payload.production.clearServerKey) {
      updates.push({
        key: 'midtrans_production_server_key',
        value: '',
        desc: 'Midtrans Production Server Key',
      });
    } else if (payload.production.serverKey && sanitizeKeyValue(payload.production.serverKey, 200)) {
      updates.push({
        key: 'midtrans_production_server_key',
        value: sanitizeKeyValue(payload.production.serverKey, 200),
        desc: 'Midtrans Production Server Key',
      });
    }
  }

  for (const item of updates) {
    await upsertSheetRow<SettingRecord>('Settings', 'setting_key', {
      setting_key: item.key,
      setting_value: item.value,
      deskripsi: item.desc,
    });
  }

  return getMidtransAdminView();
}

export async function isMidtransConfigured(): Promise<boolean> {
  const cfg = await getMidtransRuntimeConfig();
  return Boolean(cfg.activeServerKey && cfg.activeClientKey);
}

export async function isMidtransProduction(): Promise<boolean> {
  const cfg = await getMidtransRuntimeConfig();
  return cfg.isProduction;
}

export async function getMidtransPublicConfig(): Promise<{
  clientKey: string;
  isProduction: boolean;
  configured: boolean;
}> {
  const cfg = await getMidtransRuntimeConfig();
  return {
    clientKey: cfg.activeClientKey,
    isProduction: cfg.isProduction,
    configured: Boolean(cfg.activeServerKey && cfg.activeClientKey),
  };
}

function getMidtransSnapBaseUrl(isProduction: boolean): string {
  return isProduction
    ? 'https://app.midtrans.com/snap/v1/transactions'
    : 'https://app.sandbox.midtrans.com/snap/v1/transactions';
}

function getMidtransCoreBaseUrl(isProduction: boolean): string {
  return isProduction
    ? 'https://api.midtrans.com/v2'
    : 'https://api.sandbox.midtrans.com/v2';
}

export async function testMidtransCredentials(targetMode?: MidtransMode): Promise<{
  ok: boolean;
  mode: MidtransMode;
  statusCode?: number;
  message: string;
}> {
  const cfg = await getMidtransRuntimeConfig();
  const mode: MidtransMode = targetMode || cfg.mode;
  const creds = mode === 'production' ? cfg.production : cfg.sandbox;

  if (!creds.clientKey || !creds.serverKey) {
    return {
      ok: false,
      mode,
      message: `Client Key atau Server Key mode ${mode.toUpperCase()} belum diisi.`,
    };
  }

  const isProd = mode === 'production';
  const auth = Buffer.from(`${creds.serverKey}:`).toString('base64');
  try {
    const res = await fetch(`${getMidtransCoreBaseUrl(isProd)}/JALENKU-PING-CHECK/status`, {
      headers: { Authorization: `Basic ${auth}`, Accept: 'application/json' },
    });
    if (res.status === 404 || res.status === 200) {
      return {
        ok: true,
        mode,
        statusCode: res.status,
        message: `Kredensial Midtrans ${mode.toUpperCase()} terhubung dan terverifikasi oleh server Midtrans.`,
      };
    }
    if (res.status === 401) {
      return {
        ok: false,
        mode,
        statusCode: 401,
        message: `Server Key mode ${mode.toUpperCase()} ditolak Midtrans (401 Unauthorized). Periksa kembali key Anda.`,
      };
    }
    return {
      ok: false,
      mode,
      statusCode: res.status,
      message: `Respon tidak terduga dari Midtrans (${res.status}).`,
    };
  } catch (err) {
    return {
      ok: false,
      mode,
      message: err instanceof Error ? err.message : 'Gagal menghubungi server Midtrans',
    };
  }
}

export async function createSnapTransaction(params: {
  orderId: string;
  grossAmount: number;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  items: Array<{ id: string; price: number; quantity: number; name: string }>;
}): Promise<{ snapToken: string; redirectUrl: string; mode: 'midtrans' | 'sandbox_preview' }> {
  const cfg = await getMidtransRuntimeConfig();
  if (!cfg.activeServerKey || !cfg.activeClientKey) {
    return {
      snapToken: `TEST-SNAP-${params.orderId}`,
      redirectUrl: `/checkout?order=${encodeURIComponent(params.orderId)}&sandbox=1`,
      mode: 'sandbox_preview',
    };
  }

  const serverKey = cfg.activeServerKey;
  const auth = Buffer.from(`${serverKey}:`).toString('base64');

  const response = await fetch(getMidtransSnapBaseUrl(cfg.isProduction), {
    method: 'POST',
    headers: {
      Authorization: `Basic ${auth}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      transaction_details: {
        order_id: params.orderId,
        gross_amount: Math.round(params.grossAmount),
      },
      customer_details: {
        first_name: params.customerName,
        email: params.customerEmail,
        phone: params.customerPhone,
      },
      item_details: params.items.map((i) => ({
        id: i.id.slice(0, 50),
        price: Math.round(i.price),
        quantity: i.quantity,
        name: i.name.slice(0, 50),
      })),
    }),
  });

  const data = (await response.json()) as { token?: string; redirect_url?: string; error_messages?: string[] };
  if (!response.ok || !data.token) {
    throw new Error(data.error_messages?.join(', ') || `Midtrans error HTTP ${response.status}`);
  }

  return {
    snapToken: data.token,
    redirectUrl: data.redirect_url || '',
    mode: 'midtrans',
  };
}

export async function verifyMidtransSignature(params: {
  orderId: string;
  statusCode: string;
  grossAmount: string;
  signatureKey: string;
}): Promise<boolean> {
  const cfg = await getMidtransRuntimeConfig();
  const candidates = [cfg.activeServerKey, cfg.sandbox.serverKey, cfg.production.serverKey].filter(Boolean);
  if (candidates.length === 0) return false;
  const incoming = String(params.signatureKey || '').toLowerCase();
  return candidates.some((serverKey) => {
    const computed = sha512(`${params.orderId}${params.statusCode}${params.grossAmount}${serverKey}`);
    return safeCompareHex(computed.toLowerCase(), incoming);
  });
}

export async function getMidtransTransactionStatus(orderId: string): Promise<Record<string, unknown>> {
  const cfg = await getMidtransRuntimeConfig();
  if (!cfg.activeServerKey || !cfg.activeClientKey) {
    const orders = await readSheet<OrderRecord>('Orders');
    const order = orders.find((o) => o.order_id === orderId);
    return {
      mode: 'sandbox_preview',
      order_id: orderId,
      transaction_status: order?.payment_status === 'BERHASIL' ? 'settlement' : 'pending',
    };
  }

  const serverKey = cfg.activeServerKey;
  const auth = Buffer.from(`${serverKey}:`).toString('base64');
  const res = await fetch(`${getMidtransCoreBaseUrl(cfg.isProduction)}/${encodeURIComponent(orderId)}/status`, {
    headers: { Authorization: `Basic ${auth}`, Accept: 'application/json' },
  });
  return (await res.json()) as Record<string, unknown>;
}

export async function processMidtransNotification(payload: {
  order_id: string;
  transaction_id?: string;
  payment_type?: string;
  gross_amount: string | number;
  transaction_status: string;
  fraud_status?: string;
  status_code?: string;
  signature_key?: string;
  isSandboxSimulation?: boolean;
}): Promise<{ ok: boolean; orderStatus: string; message: string }> {
  const orderId = String(payload.order_id || '');
  if (!orderId) return { ok: false, orderStatus: 'INVALID', message: 'order_id wajib diisi' };

  return withLock(`payment:${orderId}`, async () => {
    const now = nowWibIso();
    const orders = await readSheet<OrderRecord>('Orders');
    const order = orders.find((o) => o.order_id === orderId);
    if (!order) {
      return { ok: false, orderStatus: 'NOT_FOUND', message: `Order ${orderId} tidak ditemukan` };
    }

    const configured = await isMidtransConfigured();
    // Verify Midtrans signature unless it is explicit internal sandbox simulation when Midtrans key isn't set
    const signatureValid = payload.isSandboxSimulation && !configured
      ? true
      : await verifyMidtransSignature({
          orderId,
          statusCode: String(payload.status_code || '200'),
          grossAmount: String(payload.gross_amount),
          signatureKey: String(payload.signature_key || ''),
        });

    if (!signatureValid) {
      await appendSheetRow<PaymentRecord>('Payments', {
        payment_id: generateId('PAY'),
        order_id: orderId,
        transaction_id: String(payload.transaction_id || ''),
        payment_type: String(payload.payment_type || ''),
        gross_amount: Number(payload.gross_amount || 0),
        transaction_status: String(payload.transaction_status || ''),
        fraud_status: String(payload.fraud_status || ''),
        signature_valid: false,
        waktu_notifikasi: now,
        tanggal_update: now,
      });
      return { ok: false, orderStatus: order.payment_status, message: 'Signature Midtrans tidak valid' };
    }

    await appendSheetRow<PaymentRecord>('Payments', {
      payment_id: generateId('PAY'),
      order_id: orderId,
      transaction_id: String(payload.transaction_id || `TX-${orderId}`),
      payment_type: String(payload.payment_type || 'qris'),
      gross_amount: Number(payload.gross_amount || order.total_bayar),
      transaction_status: String(payload.transaction_status),
      fraud_status: String(payload.fraud_status || 'accept'),
      signature_valid: true,
      waktu_notifikasi: now,
      tanggal_update: now,
    });

    const txStatus = String(payload.transaction_status).toLowerCase();
    const fraudStatus = String(payload.fraud_status || 'accept').toLowerCase();
    const isSuccess = txStatus === 'settlement' || (txStatus === 'capture' && fraudStatus === 'accept');
    const isPending = txStatus === 'pending';
    const isExpired = txStatus === 'expire';
    const isCancelled = txStatus === 'cancel' || txStatus === 'deny';
    const isRefund = txStatus === 'refund' || txStatus === 'partial_refund';

    const emailConfig = await getEmailConfig();
    const appUrl = getAppBaseUrl();

    if (isSuccess) {
      // Idempotency guard: if already marked BERHASIL, do not duplicate stock/points/emails
      if (order.payment_status === 'BERHASIL') {
        return { ok: true, orderStatus: 'BERHASIL', message: 'Transaksi sudah diproses sebelumnya (idempotent)' };
      }

      const items = (await readSheet<OrderItemRecord>('Order_Items')).filter((i) => i.order_id === orderId);
      const products = await readSheet<ProductRecord>('Products');
      const stocks = await readSheet<DigitalStockRecord>('Digital_Stock');
      const users = await readSheet<UserRecord>('Users');
      const settings = await getSettingsMap();

      const requiresManual = true;

      // Check if order is for paying an existing Billing invoice
      const billingPrefix = 'PAY_BILL:';
      if (order.catatan.startsWith(billingPrefix)) {
        const billId = order.catatan.slice(billingPrefix.length).split('|')[0].trim();
        const bills = await readSheet<BillingRecord>('Billing');
        const bill = bills.find((b) => b.billing_id === billId);
        if (bill && bill.status_tagihan !== 'LUNAS') {
          await upsertSheetRow<BillingRecord>('Billing', 'billing_id', {
            ...bill,
            status_tagihan: 'LUNAS',
            tanggal_pembayaran: now,
          });
          await dispatchEmail({
            recipient: bill.email,
            recipientType: 'CUSTOMER',
            emailType: 'BILLING_PAID',
            relatedId: bill.billing_id,
            subject: `𝗝𝗔𝗟𝗘𝗡𝗞𝗨 𝗜𝗡𝗗𝗢𝗡𝗘𝗦𝗜𝗔 — Tagihan Lunas ${bill.billing_id}`,
            title: 'Konfirmasi Pembayaran Tagihan Lunas',
            recipientName: bill.nama_pelanggan,
            bodyLines: [`Terima kasih, tagihan ${bill.nama_tagihan} (${bill.billing_id}) telah kami terima dan berstatus LUNAS.`],
            details: [
              { label: 'Nomor Tagihan', value: bill.billing_id },
              { label: 'Nominal', value: `Rp ${bill.jumlah_tagihan.toLocaleString('id-ID')}` },
              { label: 'Tanggal Bayar', value: now },
            ],
            uniqueKey: `BILL_PAID:${bill.billing_id}`,
          });
            if (emailConfig.adminBillingEvents.onPaid && emailConfig.adminEmail) {
            await dispatchEmail({
              recipient: emailConfig.adminEmail,
              recipientType: 'ADMIN',
              emailType: 'BILLING_PAID',
              relatedId: bill.billing_id,
              subject: `Admin 𝗝𝗔𝗟𝗘𝗡𝗞𝗨 𝗜𝗡𝗗𝗢𝗡𝗘𝗦𝗜𝗔 — Tagihan Lunas ${bill.billing_id}`,
              title: 'Tagihan Telah Dibayar',
              recipientName: 'Admin JALENKU',
              bodyLines: [`Tagihan ${bill.billing_id} atas nama ${bill.nama_pelanggan} telah dibayar.`],
              uniqueKey: `ADMIN_BILL_PAID:${bill.billing_id}`,
            });
          }
          void sendUserPushNotification({
            userId: bill.user_id,
            title: `Tagihan ${bill.billing_id} Lunas`,
            body: `Pembayaran untuk ${bill.nama_tagihan} senilai Rp ${bill.jumlah_tagihan.toLocaleString('id-ID')} telah diterima.`,
            url: '/dashboard?tab=billing',
            tag: `bill-paid-${bill.billing_id}`,
            statusType: 'BILLING_PAID',
          });
        }
      }

      // Every transaction requires manual Admin confirmation
      for (const item of items) {
        const product = products.find((p) => p.product_id === item.product_id);
        if (!product) continue;

        if (product.stok > 0) {
          await upsertSheetRow<ProductRecord>('Products', 'product_id', {
            ...product,
            stok: Math.max(0, Number(product.stok) - Number(item.jumlah)),
            tanggal_update: now,
          });
        }
      }

      // Subscriptions activation or renewal
      await activateOrRenewSubscriptionForOrder(order, items, products);

      // Keep order in MENUNGGU_PROSES until Admin manually confirms it
      const fulfillmentStatus = 'MENUNGGU_PROSES';
      const updatedOrder: OrderRecord = {
        ...order,
        payment_method: String(payload.payment_type || order.payment_method || 'Midtrans'),
        payment_status: 'BERHASIL',
        fulfillment_status: fulfillmentStatus,
        midtrans_transaction_id: String(payload.transaction_id || order.midtrans_transaction_id),
        tanggal_pembayaran: now,
        tanggal_selesai: '',
        catatan: order.catatan,
      };
      await upsertSheetRow<OrderRecord>('Orders', 'order_id', updatedOrder);

      // Award Loyalty Points (once per order)
      const minTx = Number(settings.point_min_transaction || 10000);
      const ratePct = Number(settings.point_rate_percent || 1);
      const fixedBonus = Number(settings.point_fixed_bonus || 0);
      const existingPoints = await readSheet<PointRecord>('Points');
      const alreadyAwarded = existingPoints.some((pt) => pt.order_id === orderId && pt.tipe === 'MASUK');

      let earnedPoints = 0;
      if (!alreadyAwarded && order.total_bayar >= minTx) {
        const productBonus = items.reduce((acc, it) => {
          const prod = products.find((p) => p.product_id === it.product_id);
          return acc + Number(prod?.poin_reward || 0) * Number(it.jumlah || 1);
        }, 0);
        earnedPoints = productBonus > 0
          ? productBonus + fixedBonus
          : Math.floor((order.total_bayar * ratePct) / 100) + fixedBonus;

        if (earnedPoints > 0) {
          await appendSheetRow<PointRecord>('Points', {
            point_id: generateId('PNT'),
            user_id: order.user_id,
            order_id: orderId,
            tipe: 'MASUK',
            jumlah_poin: earnedPoints,
            keterangan: `Poin reward transaksi ${orderId}`,
            tanggal: now,
          });
        }
      }

      // Update customer stats
      const user = users.find((u) => u.user_id === order.user_id);
      if (user) {
        await upsertSheetRow<UserRecord>('Users', 'user_id', {
          ...user,
          total_transaksi: Number(user.total_transaksi || 0) + 1,
          total_pembelian: Number(user.total_pembelian || 0) + Number(order.total_bayar || 0),
          total_poin: Number(user.total_poin || 0) + earnedPoints,
        });
      }

      await createNotification({
        userId: order.user_id,
        judul: `Pembayaran Berhasil — Menunggu Konfirmasi Admin`,
        pesan: `Pembayaran untuk ${orderId} telah diterima. Pesanan Anda menunggu konfirmasi dari tim Admin.`,
        jenis: 'TRANSAKSI',
      });

      // Customer emails via GAS
      await dispatchEmail({
        recipient: order.email,
        recipientType: 'CUSTOMER',
        emailType: 'PAYMENT_SUCCESS',
        relatedId: orderId,
        subject: `𝗝𝗔𝗟𝗘𝗡𝗞𝗨 𝗜𝗡𝗗𝗢𝗡𝗘𝗦𝗜𝗔 — Pembayaran Berhasil — ${orderId}`,
        title: 'Pembayaran Anda Berhasil Diterima',
        recipientName: order.nama_pelanggan,
        bodyLines: [
          'Pembayaran Anda telah terverifikasi. Pesanan Anda saat ini menunggu proses dan konfirmasi manual oleh tim Admin kami.',
          'Anda akan menerima notifikasi email lanjutan beserta catatan pesanan setelah dikonfirmasi oleh Admin.',
        ],
        details: [
          { label: 'Nomor Order', value: orderId },
          { label: 'Total Pembayaran', value: `Rp ${order.total_bayar.toLocaleString('id-ID')}` },
          { label: 'Metode', value: updatedOrder.payment_method },
          { label: 'Status Pesanan', value: 'MENUNGGU KONFIRMASI ADMIN' },
          ...(earnedPoints > 0 ? [{ label: 'Poin Diperoleh', value: `+${earnedPoints} Poin` }] : []),
        ],
        ctaLabel: 'Lihat Detail Transaksi',
        ctaUrl: `${appUrl}/dashboard?tab=orders&order=${orderId}`,
        uniqueKey: `PAY_SUCCESS:${orderId}`,
      });

      // Admin notification email
      if (emailConfig.adminEmail) {
        await dispatchEmail({
          recipient: emailConfig.adminEmail,
          recipientType: 'ADMIN',
          emailType: 'MANUAL_ORDER_REQUIRED',
          relatedId: orderId,
          subject: `Konfirmasi Admin 𝗝𝗔𝗟𝗘𝗡𝗞𝗨 𝗜𝗡𝗗𝗢𝗡𝗘𝗦𝗜𝗔 — Pesanan Baru ${orderId}`,
          title: 'Pesanan Baru Menunggu Konfirmasi Admin',
          recipientName: 'Admin JALENKU',
          bodyLines: [
            `Order ${orderId} dari ${order.nama_pelanggan} (${order.email}) senilai Rp ${order.total_bayar.toLocaleString('id-ID')} telah dibayar dan menunggu konfirmasi manual Admin.`,
          ],
          ctaLabel: 'Konfirmasi Pesanan di Admin',
          ctaUrl: `${appUrl}/admin?tab=orders-pending`,
          uniqueKey: `ADMIN_PAY_SUCCESS:${orderId}`,
        });
      }

      // Web Push status-bar notifications (Customer + Admin)
      void Promise.all([
        sendUserPushNotification({
          userId: order.user_id,
          title: `Pembayaran Berhasil — ${orderId}`,
          body: `Pembayaran Rp ${Number(order.total_bayar || 0).toLocaleString('id-ID')} diterima. Pesanan menunggu konfirmasi Admin.`,
          url: `/dashboard?tab=orders&order=${orderId}`,
          tag: `order-${orderId}`,
          statusType: 'PAYMENT_SUCCESS',
        }),
        sendAdminPushNotification({
          title: `Pembayaran Masuk — ${orderId}`,
          body: `${order.nama_pelanggan} membayar Rp ${Number(order.total_bayar || 0).toLocaleString('id-ID')}. Segera proses di Admin.`,
          url: '/admin?tab=orders-pending',
          tag: `admin-pay-${orderId}`,
          statusType: 'MANUAL_ORDER_REQUIRED',
        }),
      ]);

      return {
        ok: true,
        orderStatus: 'BERHASIL',
        message: requiresManual ? 'Pembayaran terverifikasi, menunggu konfirmasi Admin' : 'Pembayaran terverifikasi',
      };
    }

    if (isPending) {
      await upsertSheetRow<OrderRecord>('Orders', 'order_id', {
        ...order,
        payment_method: String(payload.payment_type || order.payment_method),
        payment_status: 'PENDING',
        midtrans_transaction_id: String(payload.transaction_id || order.midtrans_transaction_id),
      });
      return { ok: true, orderStatus: 'PENDING', message: 'Menunggu pembayaran' };
    }

    if (isExpired || isCancelled) {
      const nextStatus = isExpired ? 'KEDALUWARSA' : 'DIBATALKAN';
      await upsertSheetRow<OrderRecord>('Orders', 'order_id', {
        ...order,
        payment_status: nextStatus,
        fulfillment_status: 'DIBATALKAN',
      });
      await dispatchEmail({
        recipient: order.email,
        recipientType: 'CUSTOMER',
        emailType: 'PAYMENT_EXPIRED',
        relatedId: orderId,
        subject: `𝗝𝗔𝗟𝗘𝗡𝗞𝗨 𝗜𝗡𝗗𝗢𝗡𝗘𝗦𝗜𝗔 — Pembayaran ${nextStatus} — ${orderId}`,
        title: `Status Pembayaran: ${nextStatus}`,
        recipientName: order.nama_pelanggan,
        bodyLines: [`Pesanan ${orderId} berstatus ${nextStatus}. Anda dapat membuat pesanan baru kapan saja.`],
        uniqueKey: `PAY_${nextStatus}:${orderId}`,
      });
      if (emailConfig.adminEmail) {
        await dispatchEmail({
          recipient: emailConfig.adminEmail,
          recipientType: 'ADMIN',
          emailType: 'PAYMENT_FAILED',
          relatedId: orderId,
          subject: `Admin 𝗝𝗔𝗟𝗘𝗡𝗞𝗨 𝗜𝗡𝗗𝗢𝗡𝗘𝗦𝗜𝗔 — Pembayaran ${nextStatus}: ${orderId}`,
          title: `Transaksi Pelanggan ${nextStatus}`,
          recipientName: 'Admin JALENKU',
          bodyLines: [`Pesanan ${orderId} oleh ${order.nama_pelanggan} (${order.email}) berstatus ${nextStatus}.`],
          uniqueKey: `ADMIN_PAY_${nextStatus}:${orderId}`,
        });
      }
      void sendUserPushNotification({
        userId: order.user_id,
        title: `Pembayaran ${nextStatus} — ${orderId}`,
        body: `Transaksi ${orderId} berstatus ${nextStatus}. Anda dapat membuat pesanan baru kapan saja.`,
        url: `/dashboard?tab=orders&order=${orderId}`,
        tag: `order-${orderId}`,
        statusType: 'PAYMENT_EXPIRED',
      });
      return { ok: true, orderStatus: nextStatus, message: `Transaksi ${nextStatus}` };
    }

    if (isRefund) {
      await upsertSheetRow<OrderRecord>('Orders', 'order_id', {
        ...order,
        payment_status: 'REFUND',
        fulfillment_status: 'DIBATALKAN',
      });
      // Reverse points on refund if setting enabled
      const settings = await getSettingsMap();
      if (settings.point_cancel_on_refund !== 'false') {
        const pts = await readSheet<PointRecord>('Points');
        const awarded = pts.find((p) => p.order_id === orderId && p.tipe === 'MASUK');
        const alreadyReversed = pts.some((p) => p.order_id === orderId && p.tipe === 'PEMBATALAN_REFUND');
        if (awarded && !alreadyReversed) {
          await appendSheetRow<PointRecord>('Points', {
            point_id: generateId('PNT'),
            user_id: order.user_id,
            order_id: orderId,
            tipe: 'PEMBATALAN_REFUND',
            jumlah_poin: -Math.abs(awarded.jumlah_poin),
            keterangan: `Pembatalan poin karena refund ${orderId}`,
            tanggal: now,
          });
          const users = await readSheet<UserRecord>('Users');
          const user = users.find((u) => u.user_id === order.user_id);
          if (user) {
            await upsertSheetRow<UserRecord>('Users', 'user_id', {
              ...user,
              total_poin: Math.max(0, Number(user.total_poin) - Math.abs(awarded.jumlah_poin)),
            });
          }
        }
      }
      void sendUserPushNotification({
        userId: order.user_id,
        title: `Transaksi ${orderId} Direfund`,
        body: `Status pengembalian dana untuk pesanan ${orderId} telah diperbarui.`,
        url: `/dashboard?tab=orders&order=${orderId}`,
        tag: `order-${orderId}`,
        statusType: 'ORDER_REFUNDED',
      });
      return { ok: true, orderStatus: 'REFUND', message: 'Refund dicatat' };
    }

    return { ok: true, orderStatus: order.payment_status, message: 'Notifikasi dicatat' };
  });
}

export async function cancelOrRefundOrderViaMidtrans(params: {
  orderId: string;
  reason?: string;
  forceRecordOnUnsupported?: boolean;
}): Promise<{
  ok: boolean;
  action: 'REFUND' | 'CANCEL' | 'NONE';
  orderStatus: string;
  refundMode: 'midtrans_api' | 'sandbox_preview' | 'manual_recorded';
  refundKey?: string;
  midtransStatusCode?: string;
  requiresManualConfirmation?: boolean;
  message: string;
}> {
  const orderId = sanitizeText(params.orderId, 80);
  if (!orderId) {
    return { ok: false, action: 'NONE', orderStatus: 'INVALID', refundMode: 'manual_recorded', message: 'Order ID tidak valid.' };
  }

  return withLock(`payment:${orderId}`, async () => {
    const now = nowWibIso();
    const orders = await readSheet<OrderRecord>('Orders');
    const order = orders.find((o) => o.order_id === orderId);
    if (!order) {
      return { ok: false, action: 'NONE', orderStatus: 'NOT_FOUND', refundMode: 'manual_recorded', message: `Order ${orderId} tidak ditemukan.` };
    }

    if (order.payment_status === 'REFUND' || order.payment_status === 'DIBATALKAN' || order.payment_status === 'KEDALUWARSA') {
      return {
        ok: false,
        action: 'NONE',
        orderStatus: order.payment_status,
        refundMode: 'manual_recorded',
        message: `Transaksi ${orderId} sudah berstatus ${order.payment_status}.`,
      };
    }

    const cleanReason = sanitizeText(params.reason, 250) || 'Dibatalkan oleh Admin JALENKU INDONESIA';
    const cfg = await getMidtransRuntimeConfig();
    const isPreviewOrder =
      !cfg.activeServerKey || !cfg.activeClientKey || String(order.snap_token || '').startsWith('TEST-SNAP-');
    const appUrl = getAppBaseUrl();

    // Case 1: Order is already paid -> Auto Refund via Midtrans Core API /v2/{id}/refund
    if (order.payment_status === 'BERHASIL') {
      const refundKey = `REF-${orderId.slice(-12)}-${Date.now().toString(36).toUpperCase()}`;
      let refundMode: 'midtrans_api' | 'sandbox_preview' | 'manual_recorded' = isPreviewOrder ? 'sandbox_preview' : 'midtrans_api';
      let midtransStatusCode = isPreviewOrder ? '200' : '';
      let midtransTxId = order.midtrans_transaction_id || `TX-${orderId}`;

      if (!isPreviewOrder) {
        const auth = Buffer.from(`${cfg.activeServerKey}:`).toString('base64');
        let mtData: {
          status_code?: string;
          status_message?: string;
          transaction_id?: string;
          refund_key?: string;
        } = {};
        let mtHttpStatus = 0;

        try {
          const mtRes = await fetch(`${getMidtransCoreBaseUrl(cfg.isProduction)}/${encodeURIComponent(orderId)}/refund`, {
            method: 'POST',
            headers: {
              Authorization: `Basic ${auth}`,
              'Content-Type': 'application/json',
              Accept: 'application/json',
            },
            body: JSON.stringify({
              refund_key: refundKey,
              amount: Math.round(Number(order.total_bayar || 0)),
              reason: cleanReason,
            }),
          });
          mtHttpStatus = mtRes.status;
          mtData = (await mtRes.json()) as typeof mtData;
        } catch (err) {
          if (!params.forceRecordOnUnsupported) {
            return {
              ok: false,
              action: 'REFUND',
              orderStatus: order.payment_status,
              refundMode: 'midtrans_api',
              message: err instanceof Error ? `Gagal menghubungi server Midtrans: ${err.message}` : 'Gagal menghubungi server Midtrans.',
            };
          }
          refundMode = 'manual_recorded';
        }

        midtransStatusCode = String(mtData.status_code || mtHttpStatus || '');
        if (mtData.transaction_id) midtransTxId = mtData.transaction_id;

        if (refundMode === 'midtrans_api') {
          if (mtHttpStatus === 401 || midtransStatusCode === '401') {
            return {
              ok: false,
              action: 'REFUND',
              orderStatus: order.payment_status,
              refundMode: 'midtrans_api',
              midtransStatusCode: '401',
              message: 'Server Key Midtrans tidak valid (401 Unauthorized). Periksa pengaturan Midtrans di Admin.',
            };
          }

          const accepted =
            (mtHttpStatus >= 200 && mtHttpStatus < 300) ||
            midtransStatusCode === '200' ||
            midtransStatusCode === '201';

          if (!accepted) {
            if (!params.forceRecordOnUnsupported) {
              return {
                ok: false,
                action: 'REFUND',
                orderStatus: order.payment_status,
                refundMode: 'midtrans_api',
                midtransStatusCode,
                requiresManualConfirmation: mtHttpStatus === 412 || mtHttpStatus === 400 || mtHttpStatus === 404,
                message: mtData.status_message
                  ? `Midtrans menolak refund otomatis (${midtransStatusCode}): ${mtData.status_message}`
                  : `Midtrans mengembalikan status ${midtransStatusCode || mtHttpStatus}.`,
              };
            }
            refundMode = 'manual_recorded';
          }
        }
      }

      // Log Payment refund entry
      await appendSheetRow<PaymentRecord>('Payments', {
        payment_id: generateId('PAY'),
        order_id: orderId,
        transaction_id: midtransTxId,
        payment_type: order.payment_method || 'midtrans',
        gross_amount: Number(order.total_bayar || 0),
        transaction_status: 'refund',
        fraud_status: 'accept',
        signature_valid: true,
        waktu_notifikasi: now,
        tanggal_update: now,
      });

      // Restore manual product stock when refunding
      const [items, products] = await Promise.all([
        readSheet<OrderItemRecord>('Order_Items'),
        readSheet<ProductRecord>('Products'),
      ]);
      const orderItems = items.filter((it) => it.order_id === orderId);
      for (const it of orderItems) {
        const prod = products.find((p) => p.product_id === it.product_id);
        if (prod && prod.sistem_pengiriman === 'MANUAL') {
          await upsertSheetRow<ProductRecord>('Products', 'product_id', {
            ...prod,
            stok: Number(prod.stok || 0) + Number(it.jumlah || 1),
            tanggal_update: now,
          });
        }
      }

      const refundSummaryNote =
        refundMode === 'midtrans_api'
          ? `REFUND OTOMATIS MIDTRANS (${refundKey}): ${cleanReason}`
          : refundMode === 'sandbox_preview'
            ? `REFUND SANDBOX PREVIEW (${refundKey}): ${cleanReason}`
            : `PEMBATALAN & REFUND DICATAT (${refundKey}): ${cleanReason}`;

      const updatedOrder: OrderRecord = {
        ...order,
        payment_status: 'REFUND',
        fulfillment_status: 'DIBATALKAN',
        catatan: `${order.catatan ? order.catatan + ' | ' : ''}${refundSummaryNote}`,
      };
      await upsertSheetRow<OrderRecord>('Orders', 'order_id', updatedOrder);

      // Reverse awarded points if enabled
      const settings = await getSettingsMap();
      if (settings.point_cancel_on_refund !== 'false') {
        const pts = await readSheet<PointRecord>('Points');
        const awarded = pts.find((p) => p.order_id === orderId && p.tipe === 'MASUK');
        const alreadyReversed = pts.some((p) => p.order_id === orderId && p.tipe === 'PEMBATALAN_REFUND');
        if (awarded && !alreadyReversed) {
          await appendSheetRow<PointRecord>('Points', {
            point_id: generateId('PNT'),
            user_id: order.user_id,
            order_id: orderId,
            tipe: 'PEMBATALAN_REFUND',
            jumlah_poin: -Math.abs(awarded.jumlah_poin),
            keterangan: `Pembatalan poin karena refund ${orderId}`,
            tanggal: now,
          });
          const users = await readSheet<UserRecord>('Users');
          const user = users.find((u) => u.user_id === order.user_id);
          if (user) {
            await upsertSheetRow<UserRecord>('Users', 'user_id', {
              ...user,
              total_poin: Math.max(0, Number(user.total_poin || 0) - Math.abs(awarded.jumlah_poin)),
            });
          }
        }
      }

      await createNotification({
        userId: order.user_id,
        judul: `Transaksi ${orderId} Dibatalkan & Dana Direfund`,
        pesan: `Pengembalian dana sebesar Rp ${Number(order.total_bayar || 0).toLocaleString('id-ID')} telah diproses melalui Midtrans ke metode/rekening pengirim Anda. Alasan: ${cleanReason}`,
        jenis: 'TRANSAKSI',
      });

      await dispatchEmail({
        recipient: order.email,
        recipientType: 'CUSTOMER',
        emailType: 'ORDER_REFUNDED',
        relatedId: orderId,
        subject: `𝗝𝗔𝗟𝗘𝗡𝗞𝗨 𝗜𝗡𝗗𝗢𝗡𝗘𝗦𝗜𝗔 — Pembatalan & Refund Otomatis — ${orderId}`,
        title: 'Transaksi Dibatalkan & Pengembalian Dana Diproses',
        recipientName: order.nama_pelanggan,
        bodyLines: [
          `Transaksi Anda (${orderId}) telah dibatalkan oleh Admin JALENKU INDONESIA.`,
          refundMode === 'midtrans_api'
            ? `Dana sebesar Rp ${Number(order.total_bayar || 0).toLocaleString('id-ID')} telah otomatis direfund melalui gateway Midtrans ke nomor pengirim / rekening / e-wallet asal (${order.payment_method || 'Midtrans'}).`
            : `Status pengembalian dana sebesar Rp ${Number(order.total_bayar || 0).toLocaleString('id-ID')} telah diproses dan dicatat pada sistem.`,
          `Catatan Admin: ${cleanReason}`,
        ],
        details: [
          { label: 'Nomor Order', value: orderId },
          { label: 'Kode Refund Midtrans', value: refundKey },
          { label: 'Nominal Refund', value: `Rp ${Number(order.total_bayar || 0).toLocaleString('id-ID')}` },
          { label: 'Kanal Pembayaran', value: order.payment_method || 'Midtrans' },
          { label: 'Status Pembayaran', value: 'REFUND' },
        ],
        ctaLabel: 'Lihat Riwayat Transaksi',
        ctaUrl: `${appUrl}/dashboard?tab=orders&order=${orderId}`,
        uniqueKey: `ORDER_REFUND:${orderId}:${refundKey}`,
        forceResend: true,
      });

      void sendUserPushNotification({
        userId: order.user_id,
        title: `Transaksi ${orderId} Dibatalkan & Direfund`,
        body: `Dana sebesar Rp ${Number(order.total_bayar || 0).toLocaleString('id-ID')} sedang/telah direfund. Alasan: ${cleanReason}`,
        url: `/dashboard?tab=orders&order=${orderId}`,
        tag: `order-${orderId}`,
        statusType: 'ORDER_REFUNDED',
      });

      return {
        ok: true,
        action: 'REFUND',
        orderStatus: 'REFUND',
        refundMode,
        refundKey,
        midtransStatusCode,
        message:
          refundMode === 'midtrans_api'
            ? `Transaksi ${orderId} dibatalkan dan refund otomatis Midtrans (${refundKey}) berhasil diproses ke rekening/nomor pengirim pembeli.`
            : refundMode === 'sandbox_preview'
              ? `Transaksi ${orderId} dibatalkan dan refund otomatis disimulasikan (${refundKey}).`
              : `Transaksi ${orderId} dibatalkan dan status refund dicatat (${refundKey}).`,
      };
    }

    // Case 2: Order is PENDING -> Cancel transaction at Midtrans Core API /v2/{id}/cancel
    if (!isPreviewOrder) {
      const auth = Buffer.from(`${cfg.activeServerKey}:`).toString('base64');
      try {
        await fetch(`${getMidtransCoreBaseUrl(cfg.isProduction)}/${encodeURIComponent(orderId)}/cancel`, {
          method: 'POST',
          headers: {
            Authorization: `Basic ${auth}`,
            Accept: 'application/json',
          },
        });
      } catch {
        // Proceed with local cancellation even if invoice had not been opened on Snap yet
      }
    }

    await appendSheetRow<PaymentRecord>('Payments', {
      payment_id: generateId('PAY'),
      order_id: orderId,
      transaction_id: order.midtrans_transaction_id || `TX-${orderId}`,
      payment_type: order.payment_method || 'midtrans',
      gross_amount: Number(order.total_bayar || 0),
      transaction_status: 'cancel',
      fraud_status: 'accept',
      signature_valid: true,
      waktu_notifikasi: now,
      tanggal_update: now,
    });

    const cancelledOrder: OrderRecord = {
      ...order,
      payment_status: 'DIBATALKAN',
      fulfillment_status: 'DIBATALKAN',
      catatan: `${order.catatan ? order.catatan + ' | ' : ''}DIBATALKAN ADMIN: ${cleanReason}`,
    };
    await upsertSheetRow<OrderRecord>('Orders', 'order_id', cancelledOrder);

    await createNotification({
      userId: order.user_id,
      judul: `Pesanan ${orderId} Dibatalkan`,
      pesan: `Pesanan ${orderId} telah dibatalkan oleh Admin. Alasan: ${cleanReason}`,
      jenis: 'TRANSAKSI',
    });

    await dispatchEmail({
      recipient: order.email,
      recipientType: 'CUSTOMER',
      emailType: 'ORDER_CANCELLED',
      relatedId: orderId,
      subject: `𝗝𝗔𝗟𝗘𝗡𝗞𝗨 𝗜𝗡𝗗𝗢𝗡𝗘𝗦𝗜𝗔 — Pesanan Dibatalkan — ${orderId}`,
      title: 'Pesanan Anda Telah Dibatalkan',
      recipientName: order.nama_pelanggan,
      bodyLines: [
        `Pesanan Anda dengan nomor ${orderId} telah dibatalkan sebelum pembayaran diselesaikan.`,
        `Alasan / Catatan Admin: ${cleanReason}`,
      ],
      details: [
        { label: 'Nomor Order', value: orderId },
        { label: 'Nominal', value: `Rp ${Number(order.total_bayar || 0).toLocaleString('id-ID')}` },
        { label: 'Status', value: 'DIBATALKAN' },
      ],
      ctaLabel: 'Belanja Lagi di JALENKU',
      ctaUrl: `${appUrl}/products`,
      uniqueKey: `ORDER_CANCEL:${orderId}:${Date.now()}`,
      forceResend: true,
    });

    void sendUserPushNotification({
      userId: order.user_id,
      title: `Pesanan ${orderId} Dibatalkan`,
      body: `Pesanan ${orderId} telah dibatalkan oleh Admin. Alasan: ${cleanReason}`,
      url: `/dashboard?tab=orders&order=${orderId}`,
      tag: `order-${orderId}`,
      statusType: 'ORDER_CANCELLED',
    });

    return {
      ok: true,
      action: 'CANCEL',
      orderStatus: 'DIBATALKAN',
      refundMode: isPreviewOrder ? 'sandbox_preview' : 'midtrans_api',
      message: `Pesanan pending ${orderId} berhasil dibatalkan di Midtrans dan sistem.`,
    };
  });
}
