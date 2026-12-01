import fs from 'node:fs';
import path from 'node:path';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getPreviewAdminHash, readSheet, setPreviewAdminHash, upsertSheetRow, } from './googleSheets.js';
import { generateId, hashPasswordScrypt, nowWibIso, verifyPasswordScrypt, verifySessionToken, } from '../utils/crypto.js';
let cachedAppletConfig;
function readAppletConfigFile() {
    if (cachedAppletConfig !== undefined)
        return cachedAppletConfig;
    try {
        const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
        if (!fs.existsSync(configPath)) {
            cachedAppletConfig = null;
            return null;
        }
        const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8'));
        if (!parsed?.projectId || parsed.projectId === 'remixed-project-id') {
            cachedAppletConfig = null;
            return null;
        }
        cachedAppletConfig = parsed;
        return cachedAppletConfig;
    }
    catch {
        cachedAppletConfig = null;
        return null;
    }
}
function readEnvFirebaseWebConfig() {
    let jsonCfg = {};
    const rawJson = (process.env.FIREBASE_WEB_CONFIG || process.env.VITE_FIREBASE_CONFIG || '').trim();
    if (rawJson) {
        try {
            jsonCfg = JSON.parse(rawJson);
        }
        catch {
            jsonCfg = {};
        }
    }
    const apiKey = (process.env.VITE_FIREBASE_API_KEY ||
        process.env.FIREBASE_API_KEY ||
        process.env.NEXT_PUBLIC_FIREBASE_API_KEY ||
        jsonCfg.apiKey ||
        '').trim();
    const projectId = (process.env.VITE_FIREBASE_PROJECT_ID ||
        process.env.FIREBASE_PROJECT_ID ||
        process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ||
        jsonCfg.projectId ||
        '').trim();
    const authDomain = (process.env.VITE_FIREBASE_AUTH_DOMAIN ||
        process.env.FIREBASE_AUTH_DOMAIN ||
        process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN ||
        jsonCfg.authDomain ||
        (projectId ? `${projectId}.firebaseapp.com` : '')).trim();
    const appId = (process.env.VITE_FIREBASE_APP_ID ||
        process.env.FIREBASE_APP_ID ||
        process.env.NEXT_PUBLIC_FIREBASE_APP_ID ||
        jsonCfg.appId ||
        '').trim();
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
export function getFirebaseConfigSource() {
    if (readEnvFirebaseWebConfig())
        return 'env';
    const hasAnyEnv = Boolean(process.env.VITE_FIREBASE_API_KEY ||
        process.env.FIREBASE_API_KEY ||
        process.env.VITE_FIREBASE_PROJECT_ID ||
        process.env.FIREBASE_WEB_CONFIG);
    if (hasAnyEnv)
        return 'none';
    const fileCfg = readAppletConfigFile();
    if (fileCfg?.apiKey && fileCfg.authDomain && fileCfg.projectId)
        return 'applet_config';
    return 'none';
}
export function getFirebaseWebConfig() {
    const envCfg = readEnvFirebaseWebConfig();
    if (envCfg)
        return envCfg;
    // Never override user-supplied Firebase environment keys with firebase-applet-config.json
    const hasAnyEnv = Boolean(process.env.VITE_FIREBASE_API_KEY ||
        process.env.FIREBASE_API_KEY ||
        process.env.VITE_FIREBASE_PROJECT_ID ||
        process.env.FIREBASE_WEB_CONFIG);
    if (hasAnyEnv)
        return null;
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
export function isFirebaseAdminConfigured() {
    return Boolean(getFirebaseWebConfig()?.projectId || process.env.FIREBASE_PROJECT_ID);
}
export function isFirebaseWebConfigured() {
    return Boolean(getFirebaseWebConfig());
}
function ensureFirebaseAdminApp() {
    if (!isFirebaseAdminConfigured())
        return null;
    const webCfg = getFirebaseWebConfig();
    const targetProjectId = webCfg?.projectId || (process.env.FIREBASE_PROJECT_ID || '').trim();
    if (!targetProjectId)
        return null;
    const appName = `jalenku-${targetProjectId}`;
    const existing = getApps().find((a) => a.name === appName);
    if (existing)
        return existing;
    return initializeApp({ projectId: targetProjectId }, appName);
}
export function getAdminUidList() {
    return (process.env.ADMIN_FIREBASE_UIDS || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
}
export function isAdminUidOrEmail(uid, email) {
    const uids = getAdminUidList();
    if (uids.includes(uid))
        return true;
    const adminEmails = (process.env.ADMIN_EMAILS || 'fara.idstudio@gmail.com')
        .split(',')
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean);
    if (email && adminEmails.includes(email.toLowerCase()))
        return true;
    return false;
}
export async function getStoredPreviewAdminHash() {
    const mem = getPreviewAdminHash();
    if (mem)
        return mem;
    const settings = await readSheet('Settings');
    const row = settings.find((s) => s.setting_key === 'preview_admin_password_hash');
    if (row?.setting_value) {
        setPreviewAdminHash(row.setting_value);
        return row.setting_value;
    }
    return null;
}
export async function claimPreviewAdminPassword(password) {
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
    await upsertSheetRow('Settings', 'setting_key', {
        setting_key: 'preview_admin_password_hash',
        setting_value: hash,
        deskripsi: 'Hash scrypt admin pertama pada mode preview',
    });
    return { ok: true };
}
export async function verifyPreviewAdminPassword(password) {
    if (process.env.ADMIN_PREVIEW_PASSCODE) {
        return password === process.env.ADMIN_PREVIEW_PASSCODE;
    }
    const hash = await getStoredPreviewAdminHash();
    if (!hash)
        return false;
    return verifyPasswordScrypt(password, hash);
}
export async function verifyRequestAuth(authHeader) {
    if (!authHeader || !authHeader.startsWith('Bearer '))
        return null;
    const token = authHeader.slice(7).trim();
    if (!token)
        return null;
    // 1. Try Firebase Admin verification when configured
    const app = ensureFirebaseAdminApp();
    if (app) {
        try {
            const decoded = await getAuth(app).verifyIdToken(token);
            const role = isAdminUidOrEmail(decoded.uid, decoded.email) ? 'admin' : 'customer';
            return {
                uid: decoded.uid,
                email: decoded.email || '',
                nama: decoded.name || decoded.email?.split('@')[0] || 'Pengguna',
                picture: decoded.picture || '',
                role,
                authProvider: 'firebase',
            };
        }
        catch {
            // Fall through to check preview session token ONLY if token is a signed preview token
        }
    }
    // 2. Verify server-issued HMAC-SHA256 preview session token
    const session = verifySessionToken(token);
    if (session) {
        return {
            uid: session.uid,
            email: session.email,
            nama: session.nama,
            picture: '',
            role: session.role,
            authProvider: 'preview_session',
        };
    }
    return null;
}
export async function syncUserRecord(principal) {
    const users = await readSheet('Users');
    const existing = users.find((u) => u.firebase_uid === principal.uid || (principal.email && u.email.toLowerCase() === principal.email.toLowerCase()));
    const now = nowWibIso();
    if (existing) {
        const updated = {
            ...existing,
            firebase_uid: existing.firebase_uid || principal.uid,
            nama: existing.nama || principal.nama,
            foto_profil: existing.foto_profil || principal.picture,
            role: principal.role === 'admin' || isAdminUidOrEmail(existing.firebase_uid, existing.email) ? 'admin' : existing.role,
            last_login: now,
        };
        await upsertSheetRow('Users', 'user_id', updated);
        return { user: updated, isNew: false };
    }
    const newUser = {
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
    await upsertSheetRow('Users', 'user_id', newUser);
    return { user: newUser, isNew: true };
}
