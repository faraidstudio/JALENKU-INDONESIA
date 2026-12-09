import fs from 'node:fs';
import path from 'node:path';
import {
  appendSheetRow,
  getActiveSpreadsheetId,
  getEmailConfig,
  getSettingsMap,
  isSheetsConfigured,
  readSheet,
  upsertSheetRow,
} from './googleSheets.js';
import {
  getAppBaseUrl,
  getRuntimeGasCredentials,
  saveGasCredentialsToWorkspace,
} from './workspaceContext.js';
import { callGasWebApp } from './gasBridge.js';
import { isDriveConfigured, listDriveFiles, uploadFile } from './googleDrive.js';
import {
  DEFAULT_EMAIL_LOGO_BASE64,
  DEFAULT_EMAIL_LOGO_MIME,
} from '../assets/defaultEmailLogo.js';
import type { EmailLogRecord, EmailQueueRecord, SettingRecord } from '../../src/types/index.js';
import { formatWibDateOnly, generateId, isSafeHttpUrl, nowWibIso } from '../utils/crypto.js';

export interface GasRuntimeConfig {
  webAppUrl: string;
  sharedSecret: string;
  configured: boolean;
  source: 'app_settings' | 'env' | 'none';
}

export interface GasAdminView {
  webAppUrl: string;
  hasSharedSecret: boolean;
  sharedSecretMask: string;
  configured: boolean;
  source: 'app_settings' | 'env' | 'none';
}

function sanitizeUrlInput(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\r\n\t<>]/g, '').trim().slice(0, 500);
}

function sanitizeSecretInput(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\r\n\t<>]/g, '').trim().slice(0, 200);
}

function maskSecret(secret: string): string {
  const clean = secret.trim();
  if (!clean) return '';
  if (clean.length <= 6) return '••••••';
  return `${clean.slice(0, 4)}••••${clean.slice(-4)}`;
}

export async function getGasRuntimeConfig(): Promise<GasRuntimeConfig> {
  const runtime = getRuntimeGasCredentials();
  if (runtime.configured) {
    return runtime;
  }

  // Fallback: check Settings sheet if Sheets is already accessible (e.g., via Service Account or partial local store)
  if (isSheetsConfigured()) {
    try {
      const settings = await getSettingsMap();
      const hasAppUrl = Object.prototype.hasOwnProperty.call(settings, 'gas_web_app_url');
      const hasAppSecret = Object.prototype.hasOwnProperty.call(settings, 'gas_shared_secret');
      const appUrl = (settings.gas_web_app_url || '').trim();
      const appSecret = (settings.gas_shared_secret || '').trim();

      if (appUrl || appSecret) {
        const merged = saveGasCredentialsToWorkspace({
          webAppUrl: hasAppUrl ? appUrl : runtime.webAppUrl,
          sharedSecret: hasAppSecret ? appSecret : runtime.sharedSecret,
        });
        return merged;
      }
    } catch {
      // Ignore if Settings sheet is unreachable
    }
  }

  return runtime;
}

export async function getGasAdminView(): Promise<GasAdminView> {
  const cfg = await getGasRuntimeConfig();
  return {
    webAppUrl: cfg.webAppUrl,
    hasSharedSecret: Boolean(cfg.sharedSecret),
    sharedSecretMask: maskSecret(cfg.sharedSecret),
    configured: cfg.configured,
    source: cfg.source,
  };
}

export async function saveGasAdminConfig(payload: {
  webAppUrl?: string;
  sharedSecret?: string;
  clearSharedSecret?: boolean;
}): Promise<GasAdminView> {
  const updates: Array<{ key: string; value: string; desc: string }> = [];
  let cleanUrl: string | undefined;
  let cleanSecret: string | undefined;

  if (payload.webAppUrl !== undefined) {
    cleanUrl = sanitizeUrlInput(payload.webAppUrl);
    if (cleanUrl && !isSafeHttpUrl(cleanUrl)) {
      throw new Error('URL Web App GAS tidak valid. Gunakan tautan https://script.google.com/...');
    }
    updates.push({
      key: 'gas_web_app_url',
      value: cleanUrl,
      desc: 'URL Web App Google Apps Script untuk pengiriman email otomatis & bridge Workspace',
    });
  }

  if (payload.clearSharedSecret) {
    updates.push({
      key: 'gas_shared_secret',
      value: '',
      desc: 'Shared Secret autentikasi Google Apps Script',
    });
  } else if (payload.sharedSecret !== undefined) {
    cleanSecret = sanitizeSecretInput(payload.sharedSecret);
    if (cleanSecret) {
      updates.push({
        key: 'gas_shared_secret',
        value: cleanSecret,
        desc: 'Shared Secret autentikasi Google Apps Script',
      });
    }
  }

  // Persist immediately in synchronous Workspace context + .jalenku-workspace.json
  // so GAS Bridge becomes active even before Spreadsheet ID is saved.
  saveGasCredentialsToWorkspace({
    webAppUrl: cleanUrl,
    sharedSecret: cleanSecret,
    clearSharedSecret: payload.clearSharedSecret,
  });

  // Also mirror to Settings sheet if Spreadsheet is connected
  if (isSheetsConfigured()) {
    try {
      for (const item of updates) {
        await upsertSheetRow<SettingRecord>('Settings', 'setting_key', {
          setting_key: item.key,
          setting_value: item.value,
          deskripsi: item.desc,
        });
      }
    } catch {
      // Non-fatal if Spreadsheet ID is set later
    }
  }

  return getGasAdminView();
}

export async function testGasConnection(): Promise<{
  connected: boolean;
  remainingDailyEmailQuota?: number;
  error?: string;
}> {
  const cfg = await getGasRuntimeConfig();
  if (!cfg.webAppUrl || !cfg.sharedSecret) {
    return {
      connected: false,
      error: 'URL Web App GAS atau Shared Secret belum diisi pada pengaturan Integrasi Admin.',
    };
  }
  try {
    const json = await callGasWebApp<{
      ok?: boolean;
      remainingDailyEmailQuota?: number;
      error?: string;
    }>('ping', {}, { webAppUrl: cfg.webAppUrl, sharedSecret: cfg.sharedSecret });
    return {
      connected: Boolean(json.ok),
      remainingDailyEmailQuota: json.remainingDailyEmailQuota,
      error: json.error,
    };
  } catch (err) {
    return {
      connected: false,
      error: err instanceof Error ? err.message : 'Gagal menghubungi Google Apps Script',
    };
  }
}

export async function isGasConfigured(): Promise<boolean> {
  const cfg = await getGasRuntimeConfig();
  return cfg.configured;
}

const DEFAULT_LOGO_PATHS = new Set([
  '/assets/aistudio/Jalenku_Chat_Bubble_Logo_fa183cd9.png',
  '/assets/jalenku-email-logo.png',
]);

function extractDriveFileId(rawUrl: string): string {
  const str = rawUrl.trim();
  if (!str) return '';
  if (!/drive\.google\.com|googleusercontent\.com/i.test(str)) return '';
  const byPath = str.match(/\/(?:file\/)?d\/([a-zA-Z0-9_-]{15,})/);
  if (byPath?.[1]) return byPath[1];
  const byQuery = str.match(/[?&]id=([a-zA-Z0-9_-]{15,})/);
  if (byQuery?.[1]) return byQuery[1];
  return '';
}

function getMimeFromExt(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.gif') return 'image/gif';
  return 'image/png';
}

function isDefaultLogoSetting(rawUrl?: string): boolean {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return true;
  if (DEFAULT_LOGO_PATHS.has(trimmed)) return true;
  if (/\/assets\/(?:aistudio\/Jalenku_Chat_Bubble_Logo|jalenku-email-logo)/i.test(trimmed)) return true;
  return false;
}

function resolveEmailLogoPayload(rawUrl?: string): {
  resolvedUrl: string;
  logoBase64?: string;
  logoMimeType?: string;
} {
  const trimmed = (rawUrl || '').trim();
  const base = getAppBaseUrl();

  if (isDefaultLogoSetting(trimmed)) {
    return {
      resolvedUrl: `${base}/assets/aistudio/Jalenku_Chat_Bubble_Logo_fa183cd9.png`,
      logoBase64: DEFAULT_EMAIL_LOGO_BASE64,
      logoMimeType: DEFAULT_EMAIL_LOGO_MIME,
    };
  }

  const driveId = extractDriveFileId(trimmed);
  if (driveId) {
    return {
      resolvedUrl: `https://lh3.googleusercontent.com/d/${encodeURIComponent(driveId)}=s256`,
    };
  }

  if (trimmed.startsWith('/')) {
    const publicRoot = path.resolve(process.cwd(), 'public');
    const candidatePath = path.resolve(publicRoot, trimmed.replace(/^\/+/, ''));
    if (
      candidatePath.startsWith(publicRoot + path.sep) &&
      fs.existsSync(candidatePath) &&
      fs.statSync(candidatePath).size <= 512 * 1024
    ) {
      try {
        const b64 = fs.readFileSync(candidatePath).toString('base64');
        return {
          resolvedUrl: `${base}${trimmed}`,
          logoBase64: b64,
          logoMimeType: getMimeFromExt(candidatePath),
        };
      } catch {
        // Fall back to default chat bubble logo base64 below
      }
    }
    return {
      resolvedUrl: `${base}/assets/aistudio/Jalenku_Chat_Bubble_Logo_fa183cd9.png`,
      logoBase64: DEFAULT_EMAIL_LOGO_BASE64,
      logoMimeType: DEFAULT_EMAIL_LOGO_MIME,
    };
  }

  return {
    resolvedUrl: trimmed,
    logoBase64: DEFAULT_EMAIL_LOGO_BASE64,
    logoMimeType: DEFAULT_EMAIL_LOGO_MIME,
  };
}

function resolveEmailLogoUrl(rawUrl?: string): string {
  return resolveEmailLogoPayload(rawUrl).resolvedUrl;
}

const BACKEND_EMAIL_LOGO_VERSION = 'fa183cd9-v3';
const BACKEND_EMAIL_LOGO_FILENAME = 'jalenku-chat-bubble-logo-fa183cd9.png';
let cachedBackendDriveLogoUrl = '';

function isPublicHttpsImageUrl(rawUrl?: string): boolean {
  const u = String(rawUrl || '').trim();
  if (!/^https:\/\//i.test(u)) return false;
  if (/^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?(\/|$)/i.test(u)) return false;
  if (/^https:\/\/ais-dev-/i.test(u)) return false;
  return true;
}

async function ensureBackendPublicEmailLogoUrl(
  effectiveLogoSetting: string,
  settings: Record<string, string>
): Promise<string> {
  const trimmed = String(effectiveLogoSetting || '').trim();
  const driveId = extractDriveFileId(trimmed);
  if (driveId && !driveId.startsWith('DRV-')) {
    return `https://lh3.googleusercontent.com/d/${encodeURIComponent(driveId)}=s256`;
  }

  if (!isDefaultLogoSetting(trimmed) && isPublicHttpsImageUrl(trimmed)) {
    return trimmed;
  }

  if (cachedBackendDriveLogoUrl && isPublicHttpsImageUrl(cachedBackendDriveLogoUrl)) {
    return cachedBackendDriveLogoUrl;
  }

  const savedVersion = String(settings.email_drive_logo_version || '').trim();
  const savedUrl = String(settings.email_drive_logo_url || '').trim();
  if (savedVersion === BACKEND_EMAIL_LOGO_VERSION && isPublicHttpsImageUrl(savedUrl)) {
    cachedBackendDriveLogoUrl = savedUrl;
    return savedUrl;
  }

  if (!isDriveConfigured()) {
    return '';
  }

  try {
    const existingFiles = await listDriveFiles().catch(() => []);
    const existing = existingFiles.find(
      (f) => f.name === BACKEND_EMAIL_LOGO_FILENAME && f.id && !f.id.startsWith('DRV-')
    );
    let realDriveId = existing?.id || '';

    if (!realDriveId) {
      const uploaded = await uploadFile({
        buffer: Buffer.from(DEFAULT_EMAIL_LOGO_BASE64, 'base64'),
        fileName: BACKEND_EMAIL_LOGO_FILENAME,
        mimeType: DEFAULT_EMAIL_LOGO_MIME,
        folderName: 'Email Assets',
      });
      if (uploaded.id && !uploaded.id.startsWith('DRV-')) {
        realDriveId = uploaded.id;
      }
    }

    if (realDriveId) {
      const cdnUrl = `https://lh3.googleusercontent.com/d/${encodeURIComponent(realDriveId)}=s256`;
      cachedBackendDriveLogoUrl = cdnUrl;
      await Promise.all([
        upsertSheetRow<SettingRecord>('Settings', 'setting_key', {
          setting_key: 'email_drive_logo_url',
          setting_value: cdnUrl,
          deskripsi: 'URL CDN Publik Google Drive untuk Logo Email Jalenku',
        }).catch(() => undefined),
        upsertSheetRow<SettingRecord>('Settings', 'setting_key', {
          setting_key: 'email_drive_logo_version',
          setting_value: BACKEND_EMAIL_LOGO_VERSION,
          deskripsi: 'Versi cache logo email Google Drive',
        }).catch(() => undefined),
      ]);
      return cdnUrl;
    }
  } catch {
    // Fall back to pure HTML code logo when Drive is temporarily unreachable
  }

  return '';
}

export function buildJalenkuHtmlCodeLogo(): string {
  return (
    '<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 auto;background:#033EDD;border-radius:10px;width:68px;height:64px;">' +
    '<tr><td align="center" valign="middle" style="padding:5px;">' +
    '<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="58"><tr>' +
    '<td width="30" valign="middle" style="padding-right:4px;">' +
    '<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="right" style="margin-bottom:2px;"><tr>' +
    '<td style="width:18px;border:2px solid #FF8A00;border-radius:3px;padding:2px 3px;">' +
    '<div style="width:12px;height:2px;background:#FF8A00;margin-bottom:2px;"></div>' +
    '<div style="width:8px;height:2px;background:#FF8A00;"></div>' +
    '</td></tr></table>' +
    '<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="30"><tr>' +
    '<td width="13" valign="top" style="padding-right:2px;">' +
    '<div style="width:11px;height:10px;border:2px solid #FF8A00;border-radius:3px;text-align:center;line-height:10px;font-size:8px;font-weight:bold;color:#FF8A00;">&#9829;&#xFE0E;</div>' +
    '</td>' +
    '<td width="15" valign="bottom">' +
    '<div style="width:12px;height:11px;border:2px solid #FF8A00;border-radius:3px;padding:2px 0;text-align:center;">' +
    '<div style="width:5px;height:5px;border:2px solid #FF8A00;border-radius:50%;margin:0 auto;"></div>' +
    '</div></td>' +
    '</tr></table></td>' +
    '<td width="24" align="left" valign="middle" style="font-family:\'Plus Jakarta Sans\',Arial,sans-serif;font-weight:900;font-size:10px;line-height:11px;letter-spacing:0.3px;">' +
    '<div style="color:#FFFFFF;">JA</div>' +
    '<div style="color:#FF8A00;">LEN</div>' +
    '<div style="color:#FFFFFF;">KU</div>' +
    '</td></tr></table></td></tr></table>'
  );
}

export const BOLD_BRAND_SUBJECT = 'Jalenku Indonesia';

function normalizeMathUnicodeToAscii(str: string): string {
  return String(str || '').replace(/[\u{1D5D4}-\u{1D5ED}]/gu, (ch) => {
    const code = ch.codePointAt(0);
    if (!code) return ch;
    return String.fromCharCode(65 + (code - 0x1d5d4));
  });
}

function sanitizeReplyToAddress(raw?: string): string {
  const clean = String(raw || '').trim();
  if (!clean || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) return '';
  const lower = clean.toLowerCase();
  if (/@jalenku\.id$/i.test(lower)) return '';
  return clean;
}

function normalizeSenderName(raw?: string): string {
  const clean = String(raw || '').trim();
  if (!clean || /^JALENKU(?:\s+INDONESIA)?$/i.test(clean) || clean === clean.toUpperCase()) {
    return 'Jalenku Indonesia';
  }
  return clean;
}

export function formatEmailSubject(rawSubject: string): string {
  let clean = normalizeMathUnicodeToAscii(String(rawSubject || '')).trim();
  clean = clean
    .replace(/^\s*\[JALENKU INDONESIA\]\s*/i, `${BOLD_BRAND_SUBJECT} - `)
    .replace(/^\s*\[ADMIN JALENKU\]\s*/i, `Admin ${BOLD_BRAND_SUBJECT} - `)
    .replace(/^\s*\[KONFIRMASI ADMIN\]\s*/i, `Konfirmasi Admin ${BOLD_BRAND_SUBJECT} - `)
    .replace(/^\s*\[TEST\]\s*/i, '')
    .replace(/[\[\]]/g, '')
    .replace(/\s*—\s*/g, ' - ')
    .replace(/\s+/g, ' ')
    .trim();

  clean = clean
    .replace(/ADMIN JALENKU(?:\s+INDONESIA)?/gi, `Admin ${BOLD_BRAND_SUBJECT}`)
    .replace(/JALENKU INDONESIA/gi, BOLD_BRAND_SUBJECT)
    .replace(/\bTERLAMBAT\b/g, 'Melewati Jatuh Tempo')
    .replace(/!+$/g, '')
    .trim();

  return clean || BOLD_BRAND_SUBJECT;
}

function highlightBrandHtml(escapedText: string, colorHex = '#0F172A'): string {
  return escapedText.replace(
    /JALENKU INDONESIA/gi,
    `<strong style="font-weight:800;color:${colorHex};">JALENKU INDONESIA</strong>`
  );
}

export function renderEmailHtml(params: {
  title: string;
  recipientName: string;
  bodyLines: string[];
  details?: Array<{ label: string; value: string }>;
  ctaLabel?: string;
  ctaUrl?: string;
  primaryColor?: string;
  footerText?: string;
  logoUrl?: string;
  highlightTitle?: string;
  highlightBox?: string;
}): string {
  const color = params.primaryColor || '#033EDD';
  const rowsHtml = (params.details || [])
    .map(
      (d) =>
        `<tr><td style="padding:8px 0;color:#64748B;font-size:13px;border-bottom:1px solid #E2E8F0;">${escapeHtml(d.label)}</td><td style="padding:8px 0;color:#0F172A;font-size:13px;font-weight:600;text-align:right;border-bottom:1px solid #E2E8F0;">${escapeHtml(d.value)}</td></tr>`
    )
    .join('');

  const noteBoxHtml = params.highlightBox
    ? `<div style="margin:18px 0;padding:14px 16px;border-radius:10px;background:#EFF6FF;border:1px solid #BFDBFE;font-size:13px;line-height:1.6;color:#1E3A8A;"><div style="font-weight:700;margin-bottom:4px;">${escapeHtml(params.highlightTitle || 'Catatan Admin')}</div><div>${highlightBrandHtml(escapeHtml(params.highlightBox), '#1E3A8A')}</div></div>`
    : '';

  const ctaHtml = params.ctaLabel && params.ctaUrl
    ? `<div style="margin:24px 0;"><a href="${escapeHtml(params.ctaUrl)}" style="display:inline-block;background:${color};color:#FFFFFF;text-decoration:none;font-weight:600;font-size:14px;padding:12px 24px;border-radius:8px;">${escapeHtml(params.ctaLabel)}</a></div>`
    : '';

  const resolvedLogoUrl = resolveEmailLogoUrl(params.logoUrl);
  const logoInnerHtml = isPublicHttpsImageUrl(resolvedLogoUrl)
    ? `<img data-jalenku-logo="1" src="${escapeHtml(resolvedLogoUrl)}" alt="Jalenku Indonesia" width="64" height="64" style="display:block;width:64px;height:64px;margin:0 auto;border:0;outline:none;border-radius:10px;" />`
    : buildJalenkuHtmlCodeLogo();
  const logoHtml =
    `<div style="display:inline-block;background:#033EDD;padding:6px;border-radius:14px;border:1px solid rgba(255,255,255,0.16);box-shadow:0 4px 12px rgba(0,0,0,0.14);margin:0 auto;">` +
    logoInnerHtml +
    `</div>`;

  return `<!doctype html>
<html>
<body style="margin:0;padding:24px;background:#F1F5F9;font-family:'Plus Jakarta Sans',Arial,sans-serif;color:#0F172A;">
  <div style="max-width:600px;margin:0 auto;background:#FFFFFF;border-radius:12px;overflow:hidden;border:1px solid #E2E8F0;">
    <div style="background:${color};padding:28px 24px;text-align:center;color:#FFFFFF;">
      ${logoHtml}
      <div style="font-size:17px;font-weight:800;letter-spacing:0.04em;color:#FFFFFF;margin-top:14px;">JALENKU INDONESIA</div>
      <div style="font-size:12px;color:#DBEAFE;margin-top:4px;">Pusat Produk Digital Terpercaya</div>
    </div>
    <div style="padding:28px 24px;">
      <h2 style="margin:0 0 12px;font-size:20px;font-weight:700;color:#0F172A;">${highlightBrandHtml(escapeHtml(params.title))}</h2>
      <p style="margin:0 0 16px;font-size:14px;color:#334155;">Halo ${escapeHtml(params.recipientName)},</p>
      ${params.bodyLines.map((l) => `<p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#334155;">${highlightBrandHtml(escapeHtml(l), '#0F172A')}</p>`).join('')}
      ${noteBoxHtml}
      ${rowsHtml ? `<table style="width:100%;border-collapse:collapse;margin:18px 0;">${rowsHtml}</table>` : ''}
      ${ctaHtml}
    </div>
    <div style="background:#F8FAFC;padding:18px 24px;border-top:1px solid #E2E8F0;font-size:12px;line-height:1.5;color:#64748B;">
      ${escapeHtml(params.footerText || 'JALENKU INDONESIA — Pusat Pembelian Produk Digital Murah, Mudah, Cepat, dan Terpercaya.')}
    </div>
  </div>
</body>
</html>`;
}

function escapeHtml(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function isValidEmailAddress(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

function resolveAdminInbox(
  emailConfig: { adminEmail?: string },
  settings: Record<string, string>
): { resolvedAdminEmail: string; adminInboxSet: Set<string> } {
  const PLACEHOLDER = 'admin@jalenku.id';
  const cfgAdmin = String(emailConfig.adminEmail || '').trim();
  const settingAdmin = String(settings.email_admin || '').trim();

  let resolvedAdminEmail = '';
  if (isValidEmailAddress(cfgAdmin) && cfgAdmin.toLowerCase() !== PLACEHOLDER) {
    resolvedAdminEmail = cfgAdmin;
  } else if (isValidEmailAddress(settingAdmin) && settingAdmin.toLowerCase() !== PLACEHOLDER) {
    resolvedAdminEmail = settingAdmin;
  } else if (isValidEmailAddress(cfgAdmin)) {
    resolvedAdminEmail = cfgAdmin;
  } else if (isValidEmailAddress(settingAdmin)) {
    resolvedAdminEmail = settingAdmin;
  }

  const adminInboxSet = new Set<string>();
  const hasRealAdmin =
    (isValidEmailAddress(cfgAdmin) && cfgAdmin.toLowerCase() !== PLACEHOLDER) ||
    (isValidEmailAddress(settingAdmin) && settingAdmin.toLowerCase() !== PLACEHOLDER);

  for (const candidate of [resolvedAdminEmail, cfgAdmin, settingAdmin]) {
    const clean = candidate.trim().toLowerCase();
    if (!clean || !isValidEmailAddress(clean)) continue;
    if (hasRealAdmin && clean === PLACEHOLDER) continue;
    adminInboxSet.add(clean);
  }

  return { resolvedAdminEmail, adminInboxSet };
}

export interface EmailDiagnostics {
  gasConfigured: boolean;
  gasSource: 'app_settings' | 'env' | 'none';
  resolvedAdminEmail: string;
  isPlaceholderAdminEmail: boolean;
  autoEmailEnabled: boolean;
  customerEmailEnabled: boolean;
  adminEmailEnabled: boolean;
}

export async function getEmailDiagnostics(): Promise<EmailDiagnostics> {
  const [config, gasCfg, settings] = await Promise.all([
    getEmailConfig(),
    getGasRuntimeConfig(),
    getSettingsMap().catch(() => ({} as Record<string, string>)),
  ]);
  const { resolvedAdminEmail } = resolveAdminInbox(config, settings);
  const cleanAdmin = resolvedAdminEmail.trim().toLowerCase();
  return {
    gasConfigured: gasCfg.configured,
    gasSource: gasCfg.source,
    resolvedAdminEmail,
    isPlaceholderAdminEmail: !cleanAdmin || cleanAdmin === 'admin@jalenku.id',
    autoEmailEnabled: config.autoEmailEnabled !== false,
    customerEmailEnabled: config.customerEmailEnabled !== false,
    adminEmailEnabled: config.adminEmailEnabled !== false,
  };
}

export async function dispatchEmail(params: {
  recipient: string;
  recipientType: 'CUSTOMER' | 'ADMIN';
  emailType: string;
  relatedId: string;
  subject: string;
  title: string;
  recipientName: string;
  bodyLines: string[];
  details?: Array<{ label: string; value: string }>;
  highlightTitle?: string;
  highlightBox?: string;
  adminNote?: string;
  ctaLabel?: string;
  ctaUrl?: string;
  uniqueKey: string;
  scheduledDate?: string;
  forceResend?: boolean;
}): Promise<{ ok: boolean; status: EmailLogRecord['status']; emailId: string; error?: string }> {
  const [config, gasCfg, settings] = await Promise.all([
    getEmailConfig(),
    getGasRuntimeConfig(),
    getSettingsMap().catch(() => ({} as Record<string, string>)),
  ]);

  if (!config.autoEmailEnabled && !params.forceResend) {
    return { ok: false, status: 'SKIPPED_DUPLICATE', emailId: '', error: 'Email otomatis dinonaktifkan' };
  }
  if (params.recipientType === 'CUSTOMER') {
    if (!config.customerEmailEnabled && !params.forceResend) {
      return { ok: false, status: 'SKIPPED_DUPLICATE', emailId: '', error: 'Email pelanggan dinonaktifkan' };
    }
    if (
      !params.forceResend &&
      Array.isArray(config.enabledCustomerTypes) &&
      config.enabledCustomerTypes.length > 0 &&
      !config.enabledCustomerTypes.includes(params.emailType)
    ) {
      return {
        ok: false,
        status: 'SKIPPED_DUPLICATE',
        emailId: '',
        error: `Jenis email pelanggan ${params.emailType} dinonaktifkan`,
      };
    }
  }
  if (params.recipientType === 'ADMIN') {
    if (!config.adminEmailEnabled && !params.forceResend) {
      return { ok: false, status: 'SKIPPED_DUPLICATE', emailId: '', error: 'Email admin dinonaktifkan' };
    }
    if (
      !params.forceResend &&
      Array.isArray(config.enabledAdminTypes) &&
      config.enabledAdminTypes.length > 0 &&
      !config.enabledAdminTypes.includes(params.emailType)
    ) {
      return {
        ok: false,
        status: 'SKIPPED_DUPLICATE',
        emailId: '',
        error: `Jenis email admin ${params.emailType} dinonaktifkan`,
      };
    }
  }

  const { resolvedAdminEmail } = resolveAdminInbox(config, settings);
  let targetRecipient = String(params.recipient || '').trim();

  if (params.recipientType === 'ADMIN') {
    targetRecipient = resolvedAdminEmail || targetRecipient;
    if (!isValidEmailAddress(targetRecipient) || /@jalenku\.id$/i.test(targetRecipient)) {
      return {
        ok: false,
        status: 'FAILED',
        emailId: '',
        error: 'Alamat email admin belum diisi atau masih memakai alamat placeholder admin@jalenku.id.',
      };
    }
  } else {
    if (!isValidEmailAddress(targetRecipient) || /@jalenku\.id$/i.test(targetRecipient)) {
      return {
        ok: false,
        status: 'FAILED',
        emailId: '',
        error: 'Alamat email pelanggan tidak valid.',
      };
    }
  }

  if (!params.forceResend) {
    const logs = await readSheet<EmailLogRecord>('Email_Logs');
    const duplicate = logs.find(
      (l) => l.unique_key === params.uniqueKey && (l.status === 'SENT' || l.status === 'QUEUED_PREVIEW')
    );
    if (duplicate) {
      return { ok: true, status: 'SKIPPED_DUPLICATE', emailId: duplicate.email_id };
    }
  }

  const effectiveEmailLogoSetting =
    !isDefaultLogoSetting(config.emailLogoUrl) && config.emailLogoUrl
      ? config.emailLogoUrl
      : (settings.logo_url || config.emailLogoUrl);
  const publicDriveLogoUrl = await ensureBackendPublicEmailLogoUrl(effectiveEmailLogoSetting, settings);
  const resolvedEmailLogoSetting = publicDriveLogoUrl || effectiveEmailLogoSetting;
  const logoPayload = resolveEmailLogoPayload(resolvedEmailLogoSetting);
  const adminNoteText = String(params.adminNote || params.highlightBox || '').trim();
  const customTpl =
    params.recipientType === 'ADMIN'
      ? config.customTemplates?.[`ADMIN_${params.emailType}`]
      : config.customTemplates?.[params.emailType];
  const finalSubject = formatEmailSubject(customTpl?.subject || params.subject);
  const htmlBody = customTpl?.bodyHtml
    ? customTpl.bodyHtml
        .replace(/\{\{nama\}\}/g, escapeHtml(params.recipientName))
        .replace(/\{\{related_id\}\}/g, escapeHtml(params.relatedId))
        .replace(/\{\{order_id\}\}/g, escapeHtml(params.relatedId))
        .replace(/\{\{billing_id\}\}/g, escapeHtml(params.relatedId))
        .replace(/\{\{catatan_admin\}\}/g, escapeHtml(adminNoteText))
        .replace(/\{\{admin_note\}\}/g, escapeHtml(adminNoteText))
        .replace(/\{\{logo_url\}\}/g, escapeHtml(publicDriveLogoUrl || logoPayload.resolvedUrl))
    : renderEmailHtml({
        title: params.title,
        recipientName: params.recipientName,
        bodyLines: params.bodyLines,
        details: params.details,
        highlightTitle: params.highlightTitle,
        highlightBox: params.highlightBox,
        ctaLabel: params.ctaLabel,
        ctaUrl: params.ctaUrl,
        primaryColor: config.primaryColor,
        footerText: config.footerText,
        logoUrl: publicDriveLogoUrl || effectiveEmailLogoSetting,
      });

  const emailId = generateId('EML');
  const now = nowWibIso();
  const scheduledDate = params.scheduledDate || formatWibDateOnly();

  if (!gasCfg.configured) {
    const notConfiguredMsg =
      'URL Web App GAS atau Shared Secret belum aktif di server (tersimpan di antrean preview).';
    console.warn(`[Email] ${params.recipientType}/${params.emailType} -> ${targetRecipient} ditahan (QUEUED_PREVIEW): ${notConfiguredMsg}`);
    const previewLog: EmailLogRecord = {
      email_id: emailId,
      recipient: targetRecipient,
      recipient_type: params.recipientType,
      email_type: params.emailType,
      related_id: params.relatedId,
      subject: finalSubject,
      scheduled_date: scheduledDate,
      sent_at: now,
      status: 'QUEUED_PREVIEW',
      error_message: notConfiguredMsg,
      unique_key: params.uniqueKey,
    };
    await appendSheetRow<EmailLogRecord>('Email_Logs', previewLog);
    await appendSheetRow<EmailQueueRecord>('Email_Queue', {
      queue_id: generateId('QUE'),
      recipient: targetRecipient,
      recipient_type: params.recipientType,
      email_type: params.emailType,
      related_id: params.relatedId,
      subject: finalSubject,
      email_data: JSON.stringify({ htmlBody }),
      scheduled_at: now,
      status: 'QUEUED',
      attempt_count: 0,
      sent_at: '',
      unique_key: params.uniqueKey,
    });
    return { ok: false, status: 'QUEUED_PREVIEW', emailId, error: notConfiguredMsg };
  }

  try {
    const gasRes = await callGasWebApp<{
      ok?: boolean;
      skipped?: boolean;
      reason?: string;
      error?: string;
      emailId?: string;
      remainingQuota?: number;
    }>(
      'sendEmail',
      {
        spreadsheetId: getActiveSpreadsheetId() || '',
        appUrl: getAppBaseUrl(),
        recipient: targetRecipient,
        recipientType: params.recipientType,
        emailType: params.emailType,
        relatedId: params.relatedId,
        recipientName: params.recipientName,
        subject: finalSubject,
        title: params.title,
        bodyLines: params.bodyLines,
        details: params.details,
        highlightTitle: params.highlightTitle,
        highlightBox: params.highlightBox,
        templateData: adminNoteText ? { catatan: adminNoteText } : undefined,
        ctaLabel: params.ctaLabel,
        ctaUrl: params.ctaUrl,
        htmlBody,
        emailLogoUrl: publicDriveLogoUrl || effectiveEmailLogoSetting || logoPayload.resolvedUrl,
        logoBase64: logoPayload.logoBase64,
        logoMimeType: logoPayload.logoMimeType,
        replyTo: sanitizeReplyToAddress(config.replyToEmail),
        senderName: normalizeSenderName(config.senderName),
        uniqueKey: params.uniqueKey,
        scheduledDate,
        forceResend: Boolean(params.forceResend),
        recordLogInGas: false,
      },
      { webAppUrl: gasCfg.webAppUrl, sharedSecret: gasCfg.sharedSecret }
    );

    if (gasRes.skipped) {
      const skipMsg = gasRes.error || gasRes.reason || 'Email dilewati oleh aturan GAS.';
      console.warn(`[Email] ${params.recipientType}/${params.emailType} -> ${targetRecipient} dilewati GAS: ${skipMsg}`);
      await appendSheetRow<EmailLogRecord>('Email_Logs', {
        email_id: emailId,
        recipient: targetRecipient,
        recipient_type: params.recipientType,
        email_type: params.emailType,
        related_id: params.relatedId,
        subject: finalSubject,
        scheduled_date: scheduledDate,
        sent_at: now,
        status: 'SKIPPED_DUPLICATE',
        error_message: skipMsg,
        unique_key: params.uniqueKey,
      });
      return { ok: false, status: 'SKIPPED_DUPLICATE', emailId, error: skipMsg };
    }

    await appendSheetRow<EmailLogRecord>('Email_Logs', {
      email_id: emailId,
      recipient: targetRecipient,
      recipient_type: params.recipientType,
      email_type: params.emailType,
      related_id: params.relatedId,
      subject: finalSubject,
      scheduled_date: scheduledDate,
      sent_at: now,
      status: 'SENT',
      error_message: '',
      unique_key: params.uniqueKey,
    });
    return { ok: true, status: 'SENT', emailId };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Gagal mengirim ke GAS';
    console.warn(`[Email] ${params.recipientType}/${params.emailType} -> ${targetRecipient} GAGAL: ${errMsg}`);
    await appendSheetRow<EmailLogRecord>('Email_Logs', {
      email_id: emailId,
      recipient: targetRecipient,
      recipient_type: params.recipientType,
      email_type: params.emailType,
      related_id: params.relatedId,
      subject: finalSubject,
      scheduled_date: scheduledDate,
      sent_at: now,
      status: 'FAILED',
      error_message: errMsg,
      unique_key: params.uniqueKey,
    });
    await appendSheetRow<EmailQueueRecord>('Email_Queue', {
      queue_id: generateId('QUE'),
      recipient: targetRecipient,
      recipient_type: params.recipientType,
      email_type: params.emailType,
      related_id: params.relatedId,
      subject: finalSubject,
      email_data: JSON.stringify({ htmlBody }),
      scheduled_at: now,
      status: 'RETRY',
      attempt_count: 1,
      sent_at: '',
      unique_key: params.uniqueKey,
    });
    return { ok: false, status: 'FAILED', emailId, error: errMsg };
  }
}

export async function retryEmailQueueItem(queueId: string): Promise<{ ok: boolean; error?: string }> {
  const queue = await readSheet<EmailQueueRecord>('Email_Queue');
  const item = queue.find((q) => q.queue_id === queueId);
  if (!item) return { ok: false, error: 'Item antrean tidak ditemukan' };

  const [config, gasCfg] = await Promise.all([getEmailConfig(), getGasRuntimeConfig()]);
  if (item.attempt_count >= config.maxRetries) {
    await upsertSheetRow<EmailQueueRecord>('Email_Queue', 'queue_id', {
      ...item,
      status: 'FAILED',
    });
    return { ok: false, error: `Batas percobaan ulang (${config.maxRetries}x) tercapai` };
  }

  let htmlBody = '';
  try {
    const parsed = JSON.parse(item.email_data) as { htmlBody?: string };
    htmlBody = parsed.htmlBody || '';
  } catch {
    htmlBody = '';
  }

  if (!gasCfg.configured) {
    return {
      ok: false,
      error: 'URL Web App GAS dan Shared Secret belum diisi pada menu Integrasi Admin.',
    };
  }

  const settings = await getSettingsMap().catch(() => ({} as Record<string, string>));
  const effectiveLogo =
    !isDefaultLogoSetting(config.emailLogoUrl) && config.emailLogoUrl
      ? config.emailLogoUrl
      : (settings.logo_url || config.emailLogoUrl);
  const publicDriveLogoUrl = await ensureBackendPublicEmailLogoUrl(effectiveLogo, settings);
  const logoPayload = resolveEmailLogoPayload(publicDriveLogoUrl || effectiveLogo);
  const retryNow = nowWibIso();
  try {
    const gasRes = await callGasWebApp<{ ok?: boolean; skipped?: boolean; reason?: string; error?: string }>(
      'sendEmail',
      {
        spreadsheetId: getActiveSpreadsheetId() || '',
        appUrl: getAppBaseUrl(),
        recipient: item.recipient,
        recipientType: item.recipient_type,
        emailType: item.email_type,
        relatedId: item.related_id,
        subject: formatEmailSubject(item.subject),
        htmlBody,
        emailLogoUrl: publicDriveLogoUrl || effectiveLogo || logoPayload.resolvedUrl,
        logoBase64: logoPayload.logoBase64,
        logoMimeType: logoPayload.logoMimeType,
        replyTo: sanitizeReplyToAddress(config.replyToEmail),
        senderName: normalizeSenderName(config.senderName),
        uniqueKey: `${item.unique_key}:retry:${item.attempt_count + 1}`,
        forceResend: true,
        recordLogInGas: false,
      },
      { webAppUrl: gasCfg.webAppUrl, sharedSecret: gasCfg.sharedSecret }
    );

    if (gasRes.skipped) {
      const skipMsg = gasRes.error || gasRes.reason || 'Email dilewati oleh aturan GAS.';
      return { ok: false, error: skipMsg };
    }

    await Promise.all([
      upsertSheetRow<EmailQueueRecord>('Email_Queue', 'queue_id', {
        ...item,
        status: 'SENT',
        attempt_count: item.attempt_count + 1,
        sent_at: retryNow,
      }),
      appendSheetRow<EmailLogRecord>('Email_Logs', {
        email_id: generateId('EML'),
        recipient: item.recipient,
        recipient_type: item.recipient_type,
        email_type: item.email_type,
        related_id: item.related_id,
        subject: formatEmailSubject(item.subject),
        scheduled_date: formatWibDateOnly(),
        sent_at: retryNow,
        status: 'SENT',
        error_message: '',
        unique_key: `${item.unique_key}:retry:${item.attempt_count + 1}`,
      }),
    ]);
    return { ok: true };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Gagal kirim ulang';
    await upsertSheetRow<EmailQueueRecord>('Email_Queue', 'queue_id', {
      ...item,
      status: item.attempt_count + 1 >= config.maxRetries ? 'FAILED' : 'RETRY',
      attempt_count: item.attempt_count + 1,
    });
    return { ok: false, error: errMsg };
  }
}

export async function processPendingEmailQueue(): Promise<{
  ok: boolean;
  totalPending: number;
  sentCount: number;
  failedCount: number;
  error?: string;
}> {
  const gasCfg = await getGasRuntimeConfig();
  if (!gasCfg.configured) {
    return {
      ok: false,
      totalPending: 0,
      sentCount: 0,
      failedCount: 0,
      error: 'URL Web App GAS dan Shared Secret belum aktif di server.',
    };
  }

  const queue = await readSheet<EmailQueueRecord>('Email_Queue');
  const pending = queue.filter((q) => q.status === 'QUEUED' || q.status === 'RETRY');
  let sentCount = 0;
  let failedCount = 0;
  let lastError: string | undefined;

  for (const item of pending) {
    const res = await retryEmailQueueItem(item.queue_id);
    if (res.ok) {
      sentCount++;
    } else {
      failedCount++;
      if (res.error) lastError = res.error;
    }
  }

  return {
    ok: failedCount === 0,
    totalPending: pending.length,
    sentCount,
    failedCount,
    ...(lastError ? { error: lastError } : {}),
  };
}
