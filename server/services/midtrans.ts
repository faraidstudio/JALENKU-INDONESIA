import {
  appendSheetRow,
  getEmailConfig,
  getSettingsMap,
  readSheet,
  saveOrderMetadata,
  upsertSheetRow,
  withLock,
} from './googleSheets.js';
import { dispatchEmail } from './gasEmail.js';
import { getAppBaseUrl } from './workspaceContext.js';
import { createNotification } from './notifications.js';
import { sendAdminPushNotification, sendUserPushNotification } from './webPush.js';
import { activateOrRenewSubscriptionForOrder } from './subscriptions.js';
import { formatPaymentMethodLabel } from '../../src/utils/orderStatus.js';
import type {
  BillingRecord,
  DigitalStockRecord,
  OrderItemRecord,
  OrderPaymentDetails,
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
  enabledPayments?: string[];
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

  const snapBody: Record<string, unknown> = {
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
  };

  if (Array.isArray(params.enabledPayments) && params.enabledPayments.length > 0) {
    snapBody.enabled_payments = params.enabledPayments;
  }

  const response = await fetch(getMidtransSnapBaseUrl(cfg.isProduction), {
    method: 'POST',
    headers: {
      Authorization: `Basic ${auth}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(snapBody),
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

export interface MidtransPaymentPayloadFields {
  payment_type?: string;
  va_numbers?: Array<{ bank?: string; va_number?: string }>;
  permata_va_number?: string;
  biller_code?: string;
  bill_key?: string;
  payment_code?: string;
  store?: string;
  bank?: string;
  acquirer?: string;
  masked_card?: string;
  expiry_time?: string;
  pdf_url?: string;
}

function stableNumericHash(input: string, length: number): string {
  const hex = sha512(input);
  let digits = '';
  for (let i = 0; i < hex.length && digits.length < length; i++) {
    const code = hex.charCodeAt(i);
    digits += String(code % 10);
  }
  return digits.padEnd(length, '8').slice(0, length);
}

export function extractPaymentDetailsFromMidtransPayload(
  orderId: string,
  payload: MidtransPaymentPayloadFields,
  isSandboxMode = false
): OrderPaymentDetails {
  const rawType = sanitizeText(String(payload.payment_type || ''), 60).toLowerCase();
  const firstVa = Array.isArray(payload.va_numbers) && payload.va_numbers.length > 0 ? payload.va_numbers[0] : undefined;
  let bank = sanitizeText(String(firstVa?.bank || payload.bank || ''), 30).toUpperCase();
  let vaNumber = sanitizeText(String(firstVa?.va_number || ''), 60);
  let permataVa = sanitizeText(String(payload.permata_va_number || ''), 60);
  let billerCode = sanitizeText(String(payload.biller_code || ''), 30);
  let billKey = sanitizeText(String(payload.bill_key || ''), 60);
  let paymentCode = sanitizeText(String(payload.payment_code || ''), 60);
  let store = sanitizeText(String(payload.store || ''), 40);
  const acquirer = sanitizeText(String(payload.acquirer || ''), 40);
  const maskedCard = sanitizeText(String(payload.masked_card || ''), 40);
  const expiryTime = sanitizeText(String(payload.expiry_time || ''), 40);
  const pdfUrl = sanitizeText(String(payload.pdf_url || ''), 500);

  if (!bank && rawType === 'bca_va') bank = 'BCA';
  if (!bank && rawType === 'bni_va') bank = 'BNI';
  if (!bank && rawType === 'bri_va') bank = 'BRI';
  if (!bank && rawType === 'cimb_va') bank = 'CIMB';
  if (!bank && (rawType === 'permata' || rawType === 'permata_va')) bank = 'PERMATA';

  if (isSandboxMode && rawType) {
    if ((rawType === 'bca_va' || rawType === 'bni_va' || rawType === 'bri_va' || rawType === 'bank_transfer') && !vaNumber) {
      const prefix = bank === 'BCA' ? '39010' : bank === 'BNI' ? '88080' : bank === 'BRI' ? '26215' : '88010';
      vaNumber = `${prefix}${stableNumericHash(`${orderId}:${bank || rawType}`, 11)}`;
    } else if ((rawType === 'mandiri_bill' || rawType === 'mandiri_va' || rawType === 'echannel') && !billKey) {
      billerCode = billerCode || '70012';
      billKey = `${stableNumericHash(`${orderId}:mandiri`, 12)}`;
    } else if ((rawType === 'permata_va' || rawType === 'permata') && !permataVa) {
      permataVa = `857800${stableNumericHash(`${orderId}:permata`, 10)}`;
    } else if (rawType === 'cstore' && !paymentCode) {
      store = store || 'Alfamart';
      paymentCode = `JLK${stableNumericHash(`${orderId}:cstore`, 9)}`;
    }
  }

  const partialDetails: OrderPaymentDetails = {
    ...(rawType ? { raw_type: rawType } : {}),
    ...(bank ? { bank } : {}),
    ...(vaNumber ? { va_number: vaNumber } : {}),
    ...(permataVa ? { permata_va_number: permataVa } : {}),
    ...(billerCode ? { biller_code: billerCode } : {}),
    ...(billKey ? { bill_key: billKey } : {}),
    ...(paymentCode ? { payment_code: paymentCode } : {}),
    ...(store ? { store } : {}),
    ...(acquirer ? { acquirer } : {}),
    ...(maskedCard ? { masked_card: maskedCard } : {}),
    ...(expiryTime ? { expiry_time: expiryTime } : {}),
    ...(pdfUrl ? { pdf_url: pdfUrl } : {}),
    updated_at: nowWibIso(),
  };

  partialDetails.label = formatPaymentMethodLabel(rawType, partialDetails);
  return partialDetails;
}

export async function recordSelectedPaymentChannel(
  orderId: string,
  userId: string,
  payload: MidtransPaymentPayloadFields & { isSandboxMode?: boolean; transaction_id?: string }
): Promise<OrderRecord | null> {
  const cleanId = sanitizeText(orderId, 80);
  if (!cleanId) return null;

  return withLock(`payment-select:${cleanId}`, async () => {
    const orders = await readSheet<OrderRecord>('Orders');
    const order = orders.find((o) => o.order_id === cleanId);
    if (!order) return null;
    if (userId && order.user_id !== userId) return null;

    const details = extractPaymentDetailsFromMidtransPayload(
      cleanId,
      payload,
      Boolean(payload.isSandboxMode || String(order.snap_token || '').startsWith('TEST-SNAP-'))
    );
    const formattedMethod = formatPaymentMethodLabel(payload.payment_type || order.payment_method, details);
    details.label = formattedMethod;

    await saveOrderMetadata(cleanId, { payment_details: details });

    const updatedOrder: OrderRecord = {
      ...order,
      payment_method: formattedMethod,
      ...(payload.transaction_id ? { midtrans_transaction_id: sanitizeText(payload.transaction_id, 100) } : {}),
    };
    await upsertSheetRow<OrderRecord>('Orders', 'order_id', updatedOrder);

    return {
      ...updatedOrder,
      payment_details: details,
    };
  });
}

export async function syncPendingOrderFromMidtrans(order: OrderRecord): Promise<OrderRecord> {
  if (!order || order.payment_status !== 'PENDING') return order;
  if (String(order.snap_token || '').startsWith('TEST-SNAP-')) return order;
  const cfg = await getMidtransRuntimeConfig();
  if (!cfg.activeServerKey || !cfg.activeClientKey) return order;

  try {
    const auth = Buffer.from(`${cfg.activeServerKey}:`).toString('base64');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const res = await fetch(
      `${getMidtransCoreBaseUrl(cfg.isProduction)}/${encodeURIComponent(order.order_id)}/status`,
      {
        headers: { Authorization: `Basic ${auth}`, Accept: 'application/json' },
        signal: controller.signal,
      }
    ).finally(() => clearTimeout(timer));

    if (!res.ok) return order;
    const data = (await res.json()) as Record<string, unknown>;
    const txStatus = String(data.transaction_status || '').toLowerCase();
    if (!txStatus) return order;

    const details = extractPaymentDetailsFromMidtransPayload(order.order_id, {
      payment_type: typeof data.payment_type === 'string' ? data.payment_type : undefined,
      va_numbers: Array.isArray(data.va_numbers)
        ? (data.va_numbers as Array<{ bank?: string; va_number?: string }>)
        : undefined,
      permata_va_number: typeof data.permata_va_number === 'string' ? data.permata_va_number : undefined,
      biller_code: typeof data.biller_code === 'string' ? data.biller_code : undefined,
      bill_key: typeof data.bill_key === 'string' ? data.bill_key : undefined,
      payment_code: typeof data.payment_code === 'string' ? data.payment_code : undefined,
      store: typeof data.store === 'string' ? data.store : undefined,
      bank: typeof data.bank === 'string' ? data.bank : undefined,
      acquirer: typeof data.acquirer === 'string' ? data.acquirer : undefined,
      masked_card: typeof data.masked_card === 'string' ? data.masked_card : undefined,
      expiry_time: typeof data.expiry_time === 'string' ? data.expiry_time : undefined,
    });

    if (details.raw_type || details.va_number || details.bill_key || details.payment_code || details.permata_va_number) {
      await saveOrderMetadata(order.order_id, { payment_details: details });
    }

    if (
      txStatus === 'settlement' ||
      txStatus === 'capture' ||
      txStatus === 'expire' ||
      txStatus === 'cancel' ||
      txStatus === 'deny' ||
      txStatus === 'refund' ||
      txStatus === 'partial_refund' ||
      txStatus === 'pending'
    ) {
      await processMidtransNotification({
        order_id: order.order_id,
        transaction_id: typeof data.transaction_id === 'string' ? data.transaction_id : undefined,
        payment_type: typeof data.payment_type === 'string' ? data.payment_type : undefined,
        gross_amount: String(data.gross_amount || order.total_bayar),
        transaction_status: txStatus,
        fraud_status: typeof data.fraud_status === 'string' ? data.fraud_status : undefined,
        status_code: typeof data.status_code === 'string' ? data.status_code : '200',
        signature_key: typeof data.signature_key === 'string' ? data.signature_key : undefined,
        trustedCoreApiResult: true,
        va_numbers: details.va_number
          ? [{ bank: details.bank, va_number: details.va_number }]
          : undefined,
        permata_va_number: details.permata_va_number,
        biller_code: details.biller_code,
        bill_key: details.bill_key,
        payment_code: details.payment_code,
        store: details.store,
        bank: details.bank,
        acquirer: details.acquirer,
        masked_card: details.masked_card,
        expiry_time: details.expiry_time,
      });

      const refreshed = await readSheet<OrderRecord>('Orders');
      const latest = refreshed.find((o) => o.order_id === order.order_id);
      if (latest) {
        return {
          ...latest,
          payment_details: details,
        };
      }
    }

    return {
      ...order,
      payment_method: details.label || order.payment_method,
      payment_details: details,
    };
  } catch {
    return order;
  }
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
  const json = (await res.json()) as Record<string, unknown>;
  if (res.ok && json && typeof json.transaction_status === 'string') {
    const details = extractPaymentDetailsFromMidtransPayload(orderId, {
      payment_type: typeof json.payment_type === 'string' ? json.payment_type : undefined,
      va_numbers: Array.isArray(json.va_numbers)
        ? (json.va_numbers as Array<{ bank?: string; va_number?: string }>)
        : undefined,
      permata_va_number: typeof json.permata_va_number === 'string' ? json.permata_va_number : undefined,
      biller_code: typeof json.biller_code === 'string' ? json.biller_code : undefined,
      bill_key: typeof json.bill_key === 'string' ? json.bill_key : undefined,
      payment_code: typeof json.payment_code === 'string' ? json.payment_code : undefined,
      store: typeof json.store === 'string' ? json.store : undefined,
      bank: typeof json.bank === 'string' ? json.bank : undefined,
      acquirer: typeof json.acquirer === 'string' ? json.acquirer : undefined,
      masked_card: typeof json.masked_card === 'string' ? json.masked_card : undefined,
      expiry_time: typeof json.expiry_time === 'string' ? json.expiry_time : undefined,
    });
    if (details.raw_type) {
      await saveOrderMetadata(orderId, { payment_details: details });
    }
  }
  return json;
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
  trustedCoreApiResult?: boolean;
  va_numbers?: Array<{ bank?: string; va_number?: string }>;
  permata_va_number?: string;
  biller_code?: string;
  bill_key?: string;
  payment_code?: string;
  store?: string;
  bank?: string;
  acquirer?: string;
  masked_card?: string;
  expiry_time?: string;
  pdf_url?: string;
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
    // Verify Midtrans signature unless it is explicit internal sandbox simulation when Midtrans key isn't set,
    // or a direct authenticated Core API /v2/{id}/status sync inside server memory
    const signatureValid =
      payload.trustedCoreApiResult || (payload.isSandboxSimulation && !configured)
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

    const extractedPaymentDetails = extractPaymentDetailsFromMidtransPayload(
      orderId,
      payload,
      Boolean(payload.isSandboxSimulation && !configured)
    );
    const resolvedMethodLabel = formatPaymentMethodLabel(
      payload.payment_type || order.payment_method,
      extractedPaymentDetails
    );
    if (extractedPaymentDetails.raw_type) {
      extractedPaymentDetails.label = resolvedMethodLabel;
      await saveOrderMetadata(orderId, { payment_details: extractedPaymentDetails });
    }

    await appendSheetRow<PaymentRecord>('Payments', {
      payment_id: generateId('PAY'),
      order_id: orderId,
      transaction_id: String(payload.transaction_id || `TX-${orderId}`),
      payment_type: resolvedMethodLabel,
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
            subject: `Jalenku Indonesia — Tagihan Lunas ${bill.billing_id}`,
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
          if (emailConfig.adminBillingEvents.onPaid) {
            await dispatchEmail({
              recipient: emailConfig.adminEmail || '',
              recipientType: 'ADMIN',
              emailType: 'BILLING_PAID',
              relatedId: bill.billing_id,
              subject: `Admin Jalenku Indonesia — Tagihan Lunas ${bill.billing_id}`,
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
        payment_method: resolvedMethodLabel || String(payload.payment_type || order.payment_method || 'Midtrans'),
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
        subject: `Jalenku Indonesia — Pembayaran Berhasil — ${orderId}`,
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
      await dispatchEmail({
        recipient: emailConfig.adminEmail || '',
        recipientType: 'ADMIN',
        emailType: 'MANUAL_ORDER_REQUIRED',
        relatedId: orderId,
        subject: `Konfirmasi Admin Jalenku Indonesia — Pesanan Baru ${orderId}`,
        title: 'Pesanan Baru Menunggu Konfirmasi Admin',
        recipientName: 'Admin JALENKU',
        bodyLines: [
          `Order ${orderId} dari ${order.nama_pelanggan} (${order.email}) senilai Rp ${order.total_bayar.toLocaleString('id-ID')} telah dibayar dan menunggu konfirmasi manual Admin.`,
        ],
        ctaLabel: 'Konfirmasi Pesanan di Admin',
        ctaUrl: `${appUrl}/admin?tab=orders-pending`,
        uniqueKey: `ADMIN_PAY_SUCCESS:${orderId}`,
      });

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
        payment_method: resolvedMethodLabel || String(payload.payment_type || order.payment_method),
        payment_status: 'PENDING',
        fulfillment_status: 'MENUNGGU_PEMBAYARAN',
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
        subject: `Jalenku Indonesia — Pembayaran ${nextStatus} — ${orderId}`,
        title: `Status Pembayaran: ${nextStatus}`,
        recipientName: order.nama_pelanggan,
        bodyLines: [`Pesanan ${orderId} berstatus ${nextStatus}. Anda dapat membuat pesanan baru kapan saja.`],
        uniqueKey: `PAY_${nextStatus}:${orderId}`,
      });
      await dispatchEmail({
        recipient: emailConfig.adminEmail || '',
        recipientType: 'ADMIN',
        emailType: 'PAYMENT_FAILED',
        relatedId: orderId,
        subject: `Admin Jalenku Indonesia — Pembayaran ${nextStatus}: ${orderId}`,
        title: `Transaksi Pelanggan ${nextStatus}`,
        recipientName: 'Admin JALENKU',
        bodyLines: [`Pesanan ${orderId} oleh ${order.nama_pelanggan} (${order.email}) berstatus ${nextStatus}.`],
        uniqueKey: `ADMIN_PAY_${nextStatus}:${orderId}`,
      });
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
        subject: `Jalenku Indonesia — Pembatalan & Refund Otomatis — ${orderId}`,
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
      subject: `Jalenku Indonesia — Pesanan Dibatalkan — ${orderId}`,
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
      ctaLabel: 'Belanja Lagi di Jalenku',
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
