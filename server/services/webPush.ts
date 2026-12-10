import crypto from 'node:crypto';
import * as webpush from 'web-push';
import {
  getActiveSpreadsheetId,
  getSettingsMap,
  readSheet,
  upsertSheetRow,
  withLock,
  writeAllSheetRows,
} from './googleSheets.js';
import { callGasWebApp } from './gasBridge.js';
import { isGasBridgeConfigured } from './workspaceContext.js';
import { createNotification } from './notifications.js';
import type { PushSubscriptionRecord, SettingRecord, StoreStatus } from '../../src/types/index.js';
import { nowWibIso, sanitizeText } from '../utils/crypto.js';

export interface VapidKeyPair {
  publicKey: string;
  privateKey: string;
  subject: string;
}

let cachedVapid: VapidKeyPair | null = null;
let lastGasSyncedKeySig = '';

function buildSubject(emailAdmin?: string): string {
  const envSub = String(process.env.VAPID_SUBJECT || '').trim();
  if (envSub && /^(mailto:|https:\/\/)/i.test(envSub)) {
    return envSub;
  }
  const cleanEmail = String(emailAdmin || 'admin@jalenku.id').trim();
  if (/^(mailto:|https:\/\/)/i.test(cleanEmail)) {
    return cleanEmail;
  }
  return cleanEmail.includes('@') ? `mailto:${cleanEmail}` : 'mailto:admin@jalenku.id';
}

async function syncVapidPairToGasAndSheets(
  pair: VapidKeyPair,
  options: { writeSheets?: boolean; forceGas?: boolean } = {}
): Promise<boolean> {
  if (options.writeSheets) {
    try {
      await Promise.all([
        upsertSheetRow<SettingRecord>('Settings', 'setting_key', {
          setting_key: 'vapid_public_key',
          setting_value: pair.publicKey,
          deskripsi: 'VAPID Public Key untuk Web Push Notifikasi Bilah Status',
        }),
        upsertSheetRow<SettingRecord>('Settings', 'setting_key', {
          setting_key: 'vapid_private_key',
          setting_value: pair.privateKey,
          deskripsi: 'VAPID Private Key Web Push (rahasia server)',
        }),
      ]);
    } catch {
      // Sheets may not be initialized yet
    }
  }

  if (!isGasBridgeConfigured()) {
    return false;
  }

  const sig = `${pair.publicKey}|${pair.privateKey}|${pair.subject}`;
  if (!options.forceGas && lastGasSyncedKeySig === sig) {
    return true;
  }

  try {
    await callGasWebApp('saveVapidConfig', {
      spreadsheetId: getActiveSpreadsheetId() || undefined,
      publicKey: pair.publicKey,
      privateKey: pair.privateKey,
      subject: pair.subject,
    });
    lastGasSyncedKeySig = sig;
    return true;
  } catch {
    return false;
  }
}

export async function getVapidConfig(): Promise<VapidKeyPair> {
  const envPub = String(process.env.VAPID_PUBLIC_KEY || '').trim();
  const envPriv = String(process.env.VAPID_PRIVATE_KEY || '').trim();
  if (envPub && envPriv) {
    const envPair: VapidKeyPair = {
      publicKey: envPub,
      privateKey: envPriv,
      subject: buildSubject(),
    };
    cachedVapid = envPair;
    return envPair;
  }

  if (cachedVapid) {
    return cachedVapid;
  }

  return withLock('vapid-keygen', async () => {
    if (cachedVapid) return cachedVapid;

    const settings = await getSettingsMap().catch(() => ({} as Record<string, string>));
    let storedPub = String(settings.vapid_public_key || '').trim();
    let storedPriv = String(settings.vapid_private_key || '').trim();
    let storedSub = buildSubject(settings.email_admin);

    if (storedPub && storedPriv) {
      cachedVapid = {
        publicKey: storedPub,
        privateKey: storedPriv,
        subject: storedSub,
      };
      void syncVapidPairToGasAndSheets(cachedVapid, { writeSheets: false });
      return cachedVapid;
    }

    if (isGasBridgeConfigured()) {
      try {
        const gasRes = await callGasWebApp<{
          ok?: boolean;
          publicKey?: string;
          privateKey?: string;
          subject?: string;
        }>('getVapidConfig', {
          spreadsheetId: getActiveSpreadsheetId() || undefined,
        });
        const gasPub = String(gasRes.publicKey || '').trim();
        const gasPriv = String(gasRes.privateKey || '').trim();
        const gasSub = String(gasRes.subject || '').trim();
        if (gasPub && gasPriv) {
          storedPub = gasPub;
          storedPriv = gasPriv;
          if (gasSub && /^(mailto:|https:\/\/)/i.test(gasSub)) {
            storedSub = gasSub;
          }
          cachedVapid = {
            publicKey: storedPub,
            privateKey: storedPriv,
            subject: storedSub,
          };
          lastGasSyncedKeySig = `${storedPub}|${storedPriv}|${storedSub}`;
          void syncVapidPairToGasAndSheets(cachedVapid, { writeSheets: true });
          return cachedVapid;
        }
      } catch {
        // Fallback to generating a fresh pair below
      }
    }

    const generated = webpush.generateVAPIDKeys();
    const nextPair: VapidKeyPair = {
      publicKey: generated.publicKey,
      privateKey: generated.privateKey,
      subject: storedSub,
    };

    await syncVapidPairToGasAndSheets(nextPair, { writeSheets: true, forceGas: true });
    cachedVapid = nextPair;
    return nextPair;
  });
}

export async function getVapidStatusForAdmin(): Promise<{
  publicKey: string;
  privateKey: string;
  subject: string;
  source: 'env' | 'gas_and_sheets';
  gasConfigured: boolean;
  gasSynced: boolean;
}> {
  const pair = await getVapidConfig();
  const fromEnv = Boolean(
    String(process.env.VAPID_PUBLIC_KEY || '').trim() &&
      String(process.env.VAPID_PRIVATE_KEY || '').trim()
  );
  const gasConfigured = isGasBridgeConfigured();
  const gasSynced = gasConfigured
    ? await syncVapidPairToGasAndSheets(pair, { writeSheets: !fromEnv, forceGas: false })
    : false;
  return {
    publicKey: pair.publicKey,
    privateKey: pair.privateKey,
    subject: pair.subject,
    source: fromEnv ? 'env' : 'gas_and_sheets',
    gasConfigured,
    gasSynced,
  };
}

export async function syncOrRegenerateVapidForAdmin(options?: {
  regenerate?: boolean;
  subject?: string;
}): Promise<{
  publicKey: string;
  privateKey: string;
  subject: string;
  gasConfigured: boolean;
  gasSynced: boolean;
}> {
  const settings = await getSettingsMap().catch(() => ({} as Record<string, string>));
  const current = await getVapidConfig();
  const rawSubject = String(options?.subject || '').trim();
  const nextSubject =
    rawSubject && /^(mailto:|https:\/\/)/i.test(rawSubject)
      ? rawSubject
      : buildSubject(settings.email_admin || current.subject);

  let nextPair: VapidKeyPair;
  if (options?.regenerate) {
    const generated = webpush.generateVAPIDKeys();
    nextPair = {
      publicKey: generated.publicKey,
      privateKey: generated.privateKey,
      subject: nextSubject,
    };
  } else {
    nextPair = {
      publicKey: current.publicKey,
      privateKey: current.privateKey,
      subject: nextSubject,
    };
  }

  cachedVapid = nextPair;
  const gasConfigured = isGasBridgeConfigured();
  const gasSynced = await syncVapidPairToGasAndSheets(nextPair, {
    writeSheets: true,
    forceGas: true,
  });

  return {
    publicKey: nextPair.publicKey,
    privateKey: nextPair.privateKey,
    subject: nextPair.subject,
    gasConfigured,
    gasSynced,
  };
}

export function isValidPushEndpoint(raw: string): boolean {
  const clean = String(raw || '').trim();
  if (!clean || clean.length > 1200) return false;
  try {
    const parsed = new URL(clean);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host === '169.254.169.254' ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
      /^169\.254\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function makeSubIdFromEndpoint(endpoint: string): string {
  const digest = crypto.createHash('sha256').update(endpoint).digest('hex').slice(0, 20).toUpperCase();
  return `PSH-${digest}`;
}

export function detectDeviceLabel(userAgent?: string, customLabel?: string): string {
  const explicit = sanitizeText(customLabel, 80);
  if (explicit) return explicit;
  const ua = String(userAgent || '');
  if (/iphone/i.test(ua)) return 'iPhone (iOS)';
  if (/ipad/i.test(ua)) return 'iPad (iPadOS)';
  if (/android/i.test(ua)) return 'HP Android';
  if (/windows/i.test(ua)) return 'Laptop / PC Windows';
  if (/macintosh|mac os/i.test(ua)) return 'MacBook / iMac';
  if (/linux/i.test(ua)) return 'Perangkat Linux';
  return 'Browser Perangkat';
}

export async function registerDevicePushSubscription(params: {
  userId: string;
  role: string;
  isAuthenticated?: boolean;
  previousEndpoint?: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  userAgent?: string;
  deviceLabel?: string;
}): Promise<{ sub_id: string; device_label: string; status: string; user_id: string; role: string }> {
  const cleanEndpoint = String(params.endpoint || '').trim();
  const cleanPreviousEndpoint = String(params.previousEndpoint || '').trim();
  const cleanP256dh = String(params.p256dh || '').trim();
  const cleanAuth = String(params.auth || '').trim();

  if (!isValidPushEndpoint(cleanEndpoint)) {
    throw new Error('Endpoint push notification tidak valid atau harus menggunakan HTTPS publik.');
  }
  if (!cleanP256dh || cleanP256dh.length < 20 || !cleanAuth || cleanAuth.length < 8) {
    throw new Error('Kunci enkripsi perangkat (p256dh/auth) tidak lengkap.');
  }

  const subId = makeSubIdFromEndpoint(cleanEndpoint);
  const prevSubId = cleanPreviousEndpoint ? makeSubIdFromEndpoint(cleanPreviousEndpoint) : '';
  const allSubs = await readSheet<PushSubscriptionRecord>('Push_Subscriptions');
  const existing = allSubs.find(
    (s) =>
      s.sub_id === subId ||
      s.endpoint === cleanEndpoint ||
      (cleanPreviousEndpoint && (s.endpoint === cleanPreviousEndpoint || s.sub_id === prevSubId))
  );

  const incomingUserId = sanitizeText(params.userId, 80) || 'VISITOR';
  const incomingRole = sanitizeText(params.role, 30) || 'guest';
  const hasExistingAccount = Boolean(existing?.user_id && existing.user_id !== 'VISITOR');

  // Never downgrade a device that previously logged into an account back to VISITOR/guest
  // during background SW renewal or before client session finishes restoring.
  const resolvedUserId =
    params.isAuthenticated || !hasExistingAccount ? incomingUserId : existing!.user_id;
  const resolvedRole =
    params.isAuthenticated || !hasExistingAccount ? incomingRole : existing!.role || 'customer';

  const now = nowWibIso();
  const record: PushSubscriptionRecord = {
    sub_id: subId,
    user_id: resolvedUserId,
    role: resolvedRole,
    endpoint: cleanEndpoint,
    p256dh: cleanP256dh,
    auth: cleanAuth,
    device_label: detectDeviceLabel(params.userAgent, params.deviceLabel || existing?.device_label),
    status: 'AKTIF',
    created_at: existing?.created_at || now,
    updated_at: now,
  };

  if (existing && existing.sub_id !== subId) {
    const cleaned = allSubs.filter((s) => s.sub_id !== existing.sub_id && s.sub_id !== subId);
    cleaned.push(record);
    await writeAllSheetRows<PushSubscriptionRecord>('Push_Subscriptions', cleaned);
  } else {
    await upsertSheetRow<PushSubscriptionRecord>('Push_Subscriptions', 'sub_id', record);
  }

  return {
    sub_id: record.sub_id,
    device_label: record.device_label,
    status: record.status,
    user_id: record.user_id,
    role: record.role,
  };
}

export async function unregisterDevicePushSubscription(endpoint: string): Promise<boolean> {
  const clean = String(endpoint || '').trim();
  if (!clean) return false;
  const subId = makeSubIdFromEndpoint(clean);
  const all = await readSheet<PushSubscriptionRecord>('Push_Subscriptions');
  const next = all.filter((s) => s.sub_id !== subId && s.endpoint !== clean);
  if (next.length === all.length) return false;
  await writeAllSheetRows<PushSubscriptionRecord>('Push_Subscriptions', next);
  return true;
}

export interface SendPushResult {
  targeted: number;
  sent: number;
  failed: number;
  removed: number;
}

export async function sendPushToTarget(params: {
  audience: 'all' | 'customers' | 'admins' | 'user';
  userId?: string;
  title: string;
  body: string;
  url?: string;
  tag?: string;
  statusType?: string;
}): Promise<SendPushResult> {
  const [vapid, allSubs] = await Promise.all([
    getVapidConfig(),
    readSheet<PushSubscriptionRecord>('Push_Subscriptions'),
  ]);

  const activeSubs = allSubs.filter((s) => s.status === 'AKTIF' && isValidPushEndpoint(s.endpoint));
  const filtered = activeSubs.filter((s) => {
    if (params.audience === 'all') return true;
    if (params.audience === 'admins') return s.role === 'admin';
    if (params.audience === 'customers') return s.role !== 'admin';
    if (params.audience === 'user') return Boolean(params.userId && s.user_id === params.userId);
    return false;
  });

  // Deduplicate by endpoint
  const seenEndpoints = new Set<string>();
  const targets = filtered.filter((s) => {
    if (seenEndpoints.has(s.endpoint)) return false;
    seenEndpoints.add(s.endpoint);
    return true;
  });

  if (targets.length === 0) {
    return { targeted: 0, sent: 0, failed: 0, removed: 0 };
  }

  const payloadJson = JSON.stringify({
    title: sanitizeText(params.title, 120) || 'JALENKU INDONESIA',
    body: sanitizeText(params.body, 320),
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    url: params.url || '/',
    tag: sanitizeText(params.tag, 60) || 'jalenku-store-status',
    statusType: sanitizeText(params.statusType, 40) || 'INFO',
    timestamp: Date.now(),
  });

  const expiredSubIds = new Set<string>();
  let sent = 0;
  let failed = 0;

  // Dispatch in parallel chunks of 20
  for (let i = 0; i < targets.length; i += 20) {
    const chunk = targets.slice(i, i + 20);
    await Promise.all(
      chunk.map(async (sub) => {
        try {
          await webpush.sendNotification(
            {
              endpoint: sub.endpoint,
              keys: {
                p256dh: sub.p256dh,
                auth: sub.auth,
              },
            },
            payloadJson,
            {
              vapidDetails: {
                subject: vapid.subject,
                publicKey: vapid.publicKey,
                privateKey: vapid.privateKey,
              },
              TTL: 86400,
              urgency: 'high',
            }
          );
          sent += 1;
        } catch (err) {
          failed += 1;
          const statusCode = Number((err as { statusCode?: number })?.statusCode || 0);
          const errBody = String((err as { body?: string; message?: string })?.body || (err as Error)?.message || '');
          const isStaleKeyMismatch =
            (statusCode === 400 || statusCode === 403) &&
            /VapidPkHashMismatch|VAPID|unsubscribed|expired/i.test(errBody);
          if (statusCode === 404 || statusCode === 410 || isStaleKeyMismatch) {
            expiredSubIds.add(sub.sub_id);
          }
        }
      })
    );
  }

  if (expiredSubIds.size > 0) {
    const cleaned = allSubs.filter((s) => !expiredSubIds.has(s.sub_id));
    await writeAllSheetRows<PushSubscriptionRecord>('Push_Subscriptions', cleaned).catch(() => {});
  }

  return {
    targeted: targets.length,
    sent,
    failed,
    removed: expiredSubIds.size,
  };
}

export function buildStoreStatusCopy(status: StoreStatus, customNote?: string): {
  title: string;
  body: string;
  tag: string;
} {
  const note = sanitizeText(customNote, 240);
  if (status === 'MAINTENANCE') {
    return {
      title: 'JALENKU INDONESIA — Pemeliharaan Sistem',
      body:
        note ||
        'Toko sedang dalam pemeliharaan berkala untuk peningkatan layanan. Kami akan mengirim notifikasi lagi saat toko sudah buka kembali.',
      tag: 'jalenku-status-maintenance',
    };
  }
  if (status === 'TUTUP') {
    return {
      title: 'JALENKU INDONESIA — Toko Sedang Tutup',
      body:
        note ||
        'Layanan operasional toko sedang tutup sementara. Pesanan akan diproses saat jam operasional buka kembali.',
      tag: 'jalenku-status-tutup',
    };
  }
  if (status === 'SIBUK') {
    return {
      title: 'JALENKU INDONESIA — Antrean Pesanan Tinggi',
      body:
        note ||
        'Toko tetap buka dengan antrean pesanan cukup tinggi. Proses manual mungkin memerlukan waktu sedikit lebih lama.',
      tag: 'jalenku-status-sibuk',
    };
  }
  return {
    title: 'JALENKU INDONESIA — Toko Sudah Buka!',
    body:
      note ||
      'Toko sudah buka & beroperasi normal! Silakan lanjutkan pembelian produk digital favorit Anda dengan proses cepat.',
    tag: 'jalenku-status-buka',
  };
}

export async function broadcastStoreStatusNotification(params: {
  storeStatus: StoreStatus;
  note?: string;
  customTitle?: string;
  audience?: 'all' | 'customers' | 'admins';
  sendPush?: boolean;
  recordInApp?: boolean;
}): Promise<SendPushResult> {
  const copy = buildStoreStatusCopy(params.storeStatus, params.note);
  const title = sanitizeText(params.customTitle, 120) || copy.title;
  const body = copy.body;

  const tasks: Promise<unknown>[] = [];
  let pushResult: SendPushResult = { targeted: 0, sent: 0, failed: 0, removed: 0 };

  if (params.recordInApp !== false) {
    tasks.push(
      createNotification({
        userId: 'ALL',
        judul: title,
        pesan: body,
        jenis: 'SISTEM',
      }).catch(() => {})
    );
  }

  if (params.sendPush !== false) {
    tasks.push(
      sendPushToTarget({
        audience: params.audience || 'all',
        title,
        body,
        url: '/',
        tag: copy.tag,
        statusType: params.storeStatus,
      }).then((res) => {
        pushResult = res;
      })
    );
  }

  await Promise.all(tasks);
  return pushResult;
}

export async function sendUserPushNotification(params: {
  userId: string;
  title: string;
  body: string;
  url?: string;
  tag?: string;
  statusType?: string;
}): Promise<void> {
  try {
    await sendPushToTarget({
      audience: 'user',
      userId: params.userId,
      title: params.title,
      body: params.body,
      url: params.url || '/dashboard',
      tag: params.tag || 'jalenku-user-alert',
      statusType: params.statusType || 'USER',
    });
  } catch {
    // Best-effort non-blocking push
  }
}

export async function sendAdminPushNotification(params: {
  title: string;
  body: string;
  url?: string;
  tag?: string;
  statusType?: string;
}): Promise<void> {
  try {
    await sendPushToTarget({
      audience: 'admins',
      title: params.title,
      body: params.body,
      url: params.url || '/admin',
      tag: params.tag || 'jalenku-admin-alert',
      statusType: params.statusType || 'ADMIN',
    });
  } catch {
    // Best-effort non-blocking push
  }
}

export async function broadcastStoreInfoPush(params: {
  kind: 'HOURS' | 'UPDATE' | 'PROMO';
  title: string;
  body: string;
  url?: string;
  audience?: 'all' | 'customers' | 'admins';
}): Promise<SendPushResult> {
  const title = sanitizeText(params.title, 120) || 'JALENKU INDONESIA — Pembaruan Toko';
  const body = sanitizeText(params.body, 320);
  let pushResult: SendPushResult = { targeted: 0, sent: 0, failed: 0, removed: 0 };

  await Promise.all([
    createNotification({
      userId: 'ALL',
      judul: title,
      pesan: body,
      jenis: 'SISTEM',
    }).catch(() => {}),
    sendPushToTarget({
      audience: params.audience || 'all',
      title,
      body,
      url: params.url || '/',
      tag: `jalenku-info-${params.kind.toLowerCase()}`,
      statusType: params.kind,
    })
      .then((res) => {
        pushResult = res;
      })
      .catch(() => {}),
  ]);

  return pushResult;
}
