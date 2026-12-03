import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { App } from 'firebase-admin/app';
import {
  getPreviewAdminHash,
  readSheet,
  setPreviewAdminHash,
  upsertSheetRow,
} from './googleSheets.js';
import type { SettingRecord, UserRecord } from '../../src/types/index.js';
import {
  generateId,
  hashPasswordScrypt,
  nowWibIso,
  verifyPasswordScrypt,
  verifySessionToken,
} from '../utils/crypto.js';

export interface FirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId?: string;
}

const GOOGLE_SECURETOKEN_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

let cachedGoogleCerts: Record<string, string> | null = null;
let cachedGoogleCertsExpiresAt = 0;

let cachedAppletConfig: Partial<FirebaseWebConfig> | null | undefined;

function readAppletConfigFile(): Partial<FirebaseWebConfig> | null {
  if (cachedAppletConfig !== undefined) return cachedAppletConfig;
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) {
      cachedAppletConfig = null;
      return null;
    }
    const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8')) as Partial<FirebaseWebConfig>;
    if (!parsed?.projectId || parsed.projectId === 'remixed-project-id') {
      cachedAppletConfig = null;
      return null;
    }
    cachedAppletConfig = parsed;
    return cachedAppletConfig;
  } catch {
    cachedAppletConfig = null;
    return null;
  }
}

function readEnvFirebaseWebConfig(): FirebaseWebConfig | null {
  let jsonCfg: Partial<FirebaseWebConfig> = {};
  const rawJson = (process.env.FIREBASE_WEB_CONFIG || process.env.VITE_FIREBASE_CONFIG || '').trim();
  if (rawJson) {
    try {
      jsonCfg = JSON.parse(rawJson) as Partial<FirebaseWebConfig>;
    } catch {
      jsonCfg = {};
    }
  }

  const apiKey = (
    process.env.VITE_FIREBASE_API_KEY ||
    process.env.FIREBASE_API_KEY ||
    process.env.NEXT_PUBLIC_FIREBASE_API_KEY ||
    jsonCfg.apiKey ||
    ''
  ).trim();
  const projectId = (
    process.env.VITE_FIREBASE_PROJECT_ID ||
    process.env.FIREBASE_PROJECT_ID ||
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ||
    jsonCfg.projectId ||
    ''
  ).trim();
  const authDomain = (
    process.env.VITE_FIREBASE_AUTH_DOMAIN ||
    process.env.FIREBASE_AUTH_DOMAIN ||
    process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN ||
    jsonCfg.authDomain ||
    (projectId ? `${projectId}.firebaseapp.com` : '')
  ).trim();
  const appId = (
    process.env.VITE_FIREBASE_APP_ID ||
    process.env.FIREBASE_APP_ID ||
    process.env.NEXT_PUBLIC_FIREBASE_APP_ID ||
    jsonCfg.appId ||
    ''
  ).trim();

  if (apiKey && projectId && authDomain) {
    return {
      apiKey,
      authDomain,
      projectId,
      ...(appId ? { appId } : {}),
    };
  }
  return null;
}

export function getFirebaseConfigSource(): 'env' | 'applet_config' | 'none' {
  if (readEnvFirebaseWebConfig()) return 'env';
  const hasAnyEnv = Boolean(
    process.env.VITE_FIREBASE_API_KEY ||
      process.env.FIREBASE_API_KEY ||
      process.env.VITE_FIREBASE_PROJECT_ID ||
      process.env.FIREBASE_WEB_CONFIG
  );
  if (hasAnyEnv) return 'none';
  const fileCfg = readAppletConfigFile();
  if (fileCfg?.apiKey && fileCfg.authDomain && fileCfg.projectId) return 'applet_config';
  return 'none';
}

export function getFirebaseWebConfig(): FirebaseWebConfig | null {
  const envCfg = readEnvFirebaseWebConfig();
  if (envCfg) return envCfg;

  // Never override user-supplied Firebase environment keys with firebase-applet-config.json
  const hasAnyEnv = Boolean(
    process.env.VITE_FIREBASE_API_KEY ||
      process.env.FIREBASE_API_KEY ||
      process.env.VITE_FIREBASE_PROJECT_ID ||
      process.env.FIREBASE_WEB_CONFIG
  );
  if (hasAnyEnv) return null;

  const fileCfg = readAppletConfigFile();
  if (fileCfg?.apiKey && fileCfg.authDomain && fileCfg.projectId) {
    return {
      apiKey: fileCfg.apiKey,
      authDomain: fileCfg.authDomain,
      projectId: fileCfg.projectId,
      ...(fileCfg.appId ? { appId: fileCfg.appId } : {}),
    };
  }
  return null;
}

export function getConfiguredFirebaseProjectId(): string {
  const webCfg = getFirebaseWebConfig();
  if (webCfg?.projectId) return webCfg.projectId;
  return (
    process.env.FIREBASE_PROJECT_ID ||
    process.env.VITE_FIREBASE_PROJECT_ID ||
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ||
    ''
  ).trim();
}

export function isFirebaseAdminConfigured(): boolean {
  return Boolean(getConfiguredFirebaseProjectId());
}

export function isFirebaseWebConfigured(): boolean {
  return Boolean(getFirebaseWebConfig());
}

async function ensureFirebaseAdminApp(): Promise<App | null> {
  const targetProjectId = getConfiguredFirebaseProjectId();
  if (!targetProjectId) return null;

  const { getApps, initializeApp } = await import('firebase-admin/app');
  const appName = `jalenku-${targetProjectId}`;
  const existing = getApps().find((a) => a.name === appName);
  if (existing) return existing;

  return initializeApp({ projectId: targetProjectId }, appName);
}

async function fetchGoogleSecureTokenCerts(forceRefresh = false): Promise<Record<string, string>> {
  if (!forceRefresh && cachedGoogleCerts && Date.now() < cachedGoogleCertsExpiresAt) {
    return cachedGoogleCerts;
  }

  const res = await fetch(GOOGLE_SECURETOKEN_CERTS_URL);
  if (!res.ok) {
    throw new Error(`Gagal mengambil sertifikat publik Google (${res.status}).`);
  }
  const certs = (await res.json()) as Record<string, string>;
  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = /max-age=(\d+)/i.exec(cacheControl);
  const maxAgeSec = maxAgeMatch ? Math.max(60, Number(maxAgeMatch[1])) : 3600;
  cachedGoogleCerts = certs;
  cachedGoogleCertsExpiresAt = Date.now() + maxAgeSec * 1000;
  return certs;
}

interface FirebaseJwtPayload {
  aud?: string;
  iss?: string;
  sub?: string;
  exp?: number;
  iat?: number;
  auth_time?: number;
  email?: string;
  name?: string;
  picture?: string;
}

interface FirebaseJwtHeader {
  alg?: string;
  kid?: string;
}

function parseJwtParts(token: string): {
  header: FirebaseJwtHeader;
  payload: FirebaseJwtPayload;
  signingInput: string;
  signature: Buffer;
} | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')) as FirebaseJwtHeader;
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as FirebaseJwtPayload;
    const signature = Buffer.from(parts[2], 'base64url');
    return {
      header,
      payload,
      signingInput: `${parts[0]}.${parts[1]}`,
      signature,
    };
  } catch {
    return null;
  }
}

async function verifyFirebaseIdTokenWithCrypto(
  token: string,
  expectedProjectId: string
): Promise<{ principal?: AuthenticatedPrincipal; reason?: string; code?: string }> {
  const parsed = parseJwtParts(token);
  if (!parsed) {
    return { reason: 'Format token sesi tidak valid.', code: 'INVALID_JWT_FORMAT' };
  }

  const { header, payload, signingInput, signature } = parsed;
  if (header.alg !== 'RS256' || !header.kid) {
    return { reason: 'Header token Firebase tidak valid.', code: 'INVALID_JWT_HEADER' };
  }

  if (payload.aud !== expectedProjectId) {
    return {
      reason: `Konfigurasi Firebase client ("${payload.aud || 'unknown'}") tidak cocok dengan server ("${expectedProjectId}").`,
      code: 'FIREBASE_PROJECT_MISMATCH',
    };
  }

  const expectedIssuer = `https://securetoken.google.com/${expectedProjectId}`;
  if (payload.iss !== expectedIssuer) {
    return {
      reason: 'Penerbit (issuer) token Firebase tidak cocok dengan proyek server.',
      code: 'FIREBASE_ISSUER_MISMATCH',
    };
  }

  if (!payload.sub || typeof payload.sub !== 'string' || payload.sub.length > 128) {
    return { reason: 'Identitas pengguna (sub) di token Firebase tidak valid.', code: 'INVALID_SUB' };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (!payload.exp || payload.exp <= nowSec - 60) {
    return {
      reason: 'Sesi token login Google sudah kedaluwarsa. Silakan klik Masuk kembali.',
      code: 'TOKEN_EXPIRED',
    };
  }

  if (payload.iat && payload.iat > nowSec + 300) {
    return {
      reason: 'Waktu penerbitan token belum valid (periksa sinkronisasi jam perangkat).',
      code: 'TOKEN_IAT_FUTURE',
    };
  }

  let certs = await fetchGoogleSecureTokenCerts(false);
  let certPem = certs[header.kid];
  if (!certPem) {
    certs = await fetchGoogleSecureTokenCerts(true);
    certPem = certs[header.kid];
  }
  if (!certPem) {
    return {
      reason: 'Sertifikat verifikasi Google tidak cocok atau token sudah usang. Silakan login ulang.',
      code: 'UNKNOWN_KID',
    };
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(signingInput);
  verifier.end();
  const validSig = verifier.verify(certPem, signature);
  if (!validSig) {
    return { reason: 'Tanda tangan digital token Firebase tidak valid.', code: 'INVALID_SIGNATURE' };
  }

  const email = payload.email || '';
  const role: 'admin' | 'customer' = isAdminUidOrEmail(payload.sub, email) ? 'admin' : 'customer';
  return {
    principal: {
      uid: payload.sub,
      email,
      nama: payload.name || email.split('@')[0] || 'Pengguna',
      picture: payload.picture || '',
      role,
      authProvider: 'firebase',
    },
  };
}

export function getAdminUidList(): string[] {
  return (process.env.ADMIN_FIREBASE_UIDS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function isAdminUidOrEmail(uid: string, email?: string): boolean {
  const uids = getAdminUidList();
  if (uids.includes(uid)) return true;
  const adminEmails = (process.env.ADMIN_EMAILS || 'fara.idstudio@gmail.com')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  if (email && adminEmails.includes(email.toLowerCase())) return true;
  return false;
}

export async function getStoredPreviewAdminHash(): Promise<string | null> {
  const mem = getPreviewAdminHash();
  if (mem) return mem;
  const settings = await readSheet<SettingRecord>('Settings');
  const row = settings.find((s) => s.setting_key === 'preview_admin_password_hash');
  if (row?.setting_value) {
    setPreviewAdminHash(row.setting_value);
    return row.setting_value;
  }
  return null;
}

export async function claimPreviewAdminPassword(password: string): Promise<{ ok: boolean; error?: string }> {
  if (process.env.ADMIN_PREVIEW_PASSCODE) {
    return { ok: false, error: 'Passcode admin sudah dikunci melalui environment variable.' };
  }
  const existing = await getStoredPreviewAdminHash();
  if (existing) {
    return { ok: false, error: 'Akun admin sudah diklaim sebelumnya.' };
  }
  if (!password || password.length < 8) {
    return { ok: false, error: 'Password admin minimal 8 karakter.' };
  }
  const hash = hashPasswordScrypt(password);
  setPreviewAdminHash(hash);
  await upsertSheetRow<SettingRecord>('Settings', 'setting_key', {
    setting_key: 'preview_admin_password_hash',
    setting_value: hash,
    deskripsi: 'Hash scrypt admin pertama pada mode preview',
  });
  return { ok: true };
}

export async function verifyPreviewAdminPassword(password: string): Promise<boolean> {
  if (process.env.ADMIN_PREVIEW_PASSCODE) {
    return password === process.env.ADMIN_PREVIEW_PASSCODE;
  }
  const hash = await getStoredPreviewAdminHash();
  if (!hash) return false;
  return verifyPasswordScrypt(password, hash);
}

export interface AuthenticatedPrincipal {
  uid: string;
  email: string;
  nama: string;
  picture: string;
  role: 'admin' | 'customer';
  authProvider: 'firebase' | 'preview_session';
}

export interface AuthVerificationResult {
  principal: AuthenticatedPrincipal | null;
  reason?: string;
  code?: string;
}

export async function verifyRequestAuthDetailed(authHeader?: string): Promise<AuthVerificationResult> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return {
      principal: null,
      reason: 'Sesi otorisasi tidak ditemukan. Silakan login kembali.',
      code: 'MISSING_AUTH_HEADER',
    };
  }
  const token = authHeader.slice(7).trim();
  if (!token) {
    return {
      principal: null,
      reason: 'Token autentikasi kosong. Silakan login kembali.',
      code: 'EMPTY_AUTH_TOKEN',
    };
  }

  // 1. Check server-issued HMAC-SHA256 preview session token first when formatted as payload.sig (2 parts)
  if (token.split('.').length === 2) {
    const session = verifySessionToken(token);
    if (session) {
      return {
        principal: {
          uid: session.uid,
          email: session.email,
          nama: session.nama,
          picture: '',
          role: session.role,
          authProvider: 'preview_session',
        },
      };
    }
    return {
      principal: null,
      reason: 'Sesi preview tidak valid atau kedaluwarsa. Silakan masuk ulang.',
      code: 'PREVIEW_SESSION_EXPIRED',
    };
  }

  // 2. Verify Firebase ID Token (3-part JWT)
  const targetProjectId = getConfiguredFirebaseProjectId();
  if (!targetProjectId) {
    return {
      principal: null,
      reason: 'Firebase Project ID di server belum terkonfigurasi.',
      code: 'FIREBASE_PROJECT_UNCONFIGURED',
    };
  }

  try {
    const app = await ensureFirebaseAdminApp();
    if (app) {
      const { getAuth } = await import('firebase-admin/auth');
      const decoded = await getAuth(app).verifyIdToken(token);
      const role: 'admin' | 'customer' = isAdminUidOrEmail(decoded.uid, decoded.email) ? 'admin' : 'customer';
      return {
        principal: {
          uid: decoded.uid,
          email: decoded.email || '',
          nama: decoded.name || decoded.email?.split('@')[0] || 'Pengguna',
          picture: decoded.picture || '',
          role,
          authProvider: 'firebase',
        },
      };
    }
  } catch (adminErr) {
    console.warn(
      'firebase-admin verifyIdToken fallback triggered:',
      adminErr instanceof Error ? adminErr.message : adminErr
    );
  }

  // 3. Resilient pure-Node crypto RS256 fallback (handles serverless bundler/HttpClient issues)
  try {
    const fallbackResult = await verifyFirebaseIdTokenWithCrypto(token, targetProjectId);
    if (fallbackResult.principal) {
      return { principal: fallbackResult.principal };
    }
    return {
      principal: null,
      reason: fallbackResult.reason || 'Token tidak valid atau kedaluwarsa.',
      code: fallbackResult.code || 'TOKEN_INVALID',
    };
  } catch (cryptoErr) {
    return {
      principal: null,
      reason:
        cryptoErr instanceof Error && cryptoErr.message
          ? cryptoErr.message
          : 'Gagal memverifikasi token login Google di server.',
      code: 'TOKEN_VERIFICATION_ERROR',
    };
  }
}

export async function verifyRequestAuth(authHeader?: string): Promise<AuthenticatedPrincipal | null> {
  const result = await verifyRequestAuthDetailed(authHeader);
  return result.principal;
}

export function buildFallbackUserRecord(principal: AuthenticatedPrincipal): UserRecord {
  const now = nowWibIso();
  return {
    user_id: generateId('USR'),
    firebase_uid: principal.uid,
    nama: principal.nama || 'Pelanggan Jalenku',
    email: principal.email,
    whatsapp: '',
    foto_profil: principal.picture || '',
    role: principal.role,
    status: 'AKTIF',
    total_transaksi: 0,
    total_pembelian: 0,
    total_poin: 0,
    tanggal_daftar: now,
    last_login: now,
  };
}

const LAST_LOGIN_REFRESH_MS = 15 * 60_000;

function shouldTouchLastLogin(lastLogin?: string): boolean {
  if (!lastLogin) return true;
  const normalized = lastLogin.includes('T') ? lastLogin : lastLogin.replace(' ', 'T');
  const parsed = Date.parse(normalized);
  if (!Number.isFinite(parsed)) return true;
  return Date.now() - parsed >= LAST_LOGIN_REFRESH_MS;
}

export async function syncUserRecord(
  principal: AuthenticatedPrincipal,
  options?: { touchLastLogin?: boolean }
): Promise<{
  user: UserRecord;
  isNew: boolean;
}> {
  const users = await readSheet<UserRecord>('Users');
  const existing = users.find(
    (u) => u.firebase_uid === principal.uid || (principal.email && u.email.toLowerCase() === principal.email.toLowerCase())
  );

  const now = nowWibIso();
  if (existing) {
    const nextUid = existing.firebase_uid || principal.uid;
    const nextNama = existing.nama || principal.nama;
    const nextFoto = existing.foto_profil || principal.picture;
    const nextRole: UserRecord['role'] =
      principal.role === 'admin' || isAdminUidOrEmail(existing.firebase_uid, existing.email)
        ? 'admin'
        : existing.role;

    const coreFieldsChanged =
      nextUid !== existing.firebase_uid ||
      nextNama !== existing.nama ||
      nextFoto !== existing.foto_profil ||
      nextRole !== existing.role;
    const needLoginTouch =
      options?.touchLastLogin !== false && shouldTouchLastLogin(existing.last_login);

    if (!coreFieldsChanged && !needLoginTouch) {
      return { user: existing, isNew: false };
    }

    const updated: UserRecord = {
      ...existing,
      firebase_uid: nextUid,
      nama: nextNama,
      foto_profil: nextFoto,
      role: nextRole,
      last_login: needLoginTouch ? now : existing.last_login,
    };
    await upsertSheetRow<UserRecord>('Users', 'user_id', updated);
    return { user: updated, isNew: false };
  }

  const newUser: UserRecord = {
    user_id: generateId('USR'),
    firebase_uid: principal.uid,
    nama: principal.nama || 'Pelanggan Jalenku',
    email: principal.email,
    whatsapp: '',
    foto_profil: principal.picture || '',
    role: principal.role,
    status: 'AKTIF',
    total_transaksi: 0,
    total_pembelian: 0,
    total_poin: 0,
    tanggal_daftar: now,
    last_login: now,
  };
  await upsertSheetRow<UserRecord>('Users', 'user_id', newUser);
  return { user: newUser, isNew: true };
}

export async function resolveUserRecordForRequest(
  principal: AuthenticatedPrincipal
): Promise<{
  user: UserRecord;
  isNew: boolean;
}> {
  return syncUserRecord(principal, { touchLastLogin: false });
}
