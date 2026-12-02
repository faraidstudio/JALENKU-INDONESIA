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

function resolveEmailLogoPayload(rawUrl?: string): {
  resolvedUrl: string;
  logoBase64?: string;
  logoMimeType?: string;
} {
  const trimmed = (rawUrl || '').trim();
  const base = getAppBaseUrl();
  const isDefaultLogo = !trimmed || DEFAULT_LOGO_PATHS.has(trimmed);

  if (isDefaultLogo) {
    return {
      resolvedUrl: `${base}/assets/jalenku-email-logo.png`,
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
        // Fall back to absolute URL
      }
    }
    return {
      resolvedUrl: `${base}${trimmed}`,
    };
  }

  return {
    resolvedUrl: trimmed,
  };
}

function resolveEmailLogoUrl(rawUrl?: string): string {
  return resolveEmailLogoPayload(rawUrl).resolvedUrl;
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
}): string {
  const color = params.primaryColor || '#033EDD';
  const rowsHtml = (params.details || [])
    .map(
      (d) =>
        `<tr><td style="padding:8px 0;color:#64748B;font-size:13px;border-bottom:1px solid #E2E8F0;">${escapeHtml(d.label)}</td><td style="padding:8px 0;color:#0F172A;font-size:13px;font-weight:600;text-align:right;border-bottom:1px solid #E2E8F0;">${escapeHtml(d.value)}</td></tr>`
    )
    .join('');

  const ctaHtml = params.ctaLabel && params.ctaUrl
    ? `<div style="margin:24px 0;"><a href="${escapeHtml(params.ctaUrl)}" style="display:inline-block;background:${color};color:#FFFFFF;text-decoration:none;font-weight:600;font-size:14px;padding:12px 24px;border-radius:8px;">${escapeHtml(params.ctaLabel)}</a></div>`
    : '';

  const resolvedLogoUrl = resolveEmailLogoUrl(params.logoUrl);
  const logoHtml =
    `<div style="display:inline-block;background:#033EDD;padding:8px;border-radius:12px;margin:0 auto;">` +
    `<img data-jalenku-logo="1" src="${escapeHtml(resolvedLogoUrl)}" alt="JK" width="56" height="56" style="display:block;width:56px;height:56px;margin:0 auto;border:0;outline:none;border-radius:8px;" />` +
    `</div>`;

  return `<!doctype html>
<html>
<body style="margin:0;padding:24px;background:#F1F5F9;font-family:'Plus Jakarta Sans',Arial,sans-serif;color:#0F172A;">
  <div style="max-width:600px;margin:0 auto;background:#FFFFFF;border-radius:12px;overflow:hidden;border:1px solid #E2E8F0;">
    <div style="background:${color};padding:24px 28px;text-align:center;color:#FFFFFF;">
      ${logoHtml}
      <div style="font-size:15px;font-weight:800;letter-spacing:0.02em;color:#FFFFFF;margin-top:8px;">JALENKU INDONESIA</div>
      <div style="font-size:12px;color:#DBEAFE;margin-top:3px;">Pusat Produk Digital Terpercaya</div>
    </div>
    <div style="padding:28px;">
      <h2 style="margin:0 0 12px;font-size:20px;color:#0F172A;">${escapeHtml(params.title)}</h2>
      <p style="margin:0 0 16px;font-size:14px;color:#334155;">Halo ${escapeHtml(params.recipientName)},</p>
      ${params.bodyLines.map((l) => `<p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#334155;">${escapeHtml(l)}</p>`).join('')}
      ${rowsHtml ? `<table style="width:100%;border-collapse:collapse;margin:18px 0;">${rowsHtml}</table>` : ''}
      ${ctaHtml}
    </div>
    <div style="background:#F8FAFC;padding:18px 28px;border-top:1px solid #E2E8F0;font-size:12px;color:#64748B;">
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
  ctaLabel?: string;
  ctaUrl?: string;
  uniqueKey: string;
  scheduledDate?: string;
  forceResend?: boolean;
}): Promise<{ ok: boolean; status: EmailLogRecord['status']; emailId: string; error?: string }> {
  const [config, gasCfg] = await Promise.all([getEmailConfig(), getGasRuntimeConfig()]);

  if (!config.autoEmailEnabled && !params.forceResend) {
    return { ok: false, status: 'SKIPPED_DUPLICATE', emailId: '', error: 'Email otomatis dinonaktifkan' };
  }
  if (params.recipientType === 'CUSTOMER' && !config.customerEmailEnabled && !params.forceResend) {
    return { ok: false, status: 'SKIPPED_DUPLICATE', emailId: '', error: 'Email pelanggan dinonaktifkan' };
  }
  if (params.recipientType === 'ADMIN' && !config.adminEmailEnabled && !params.forceResend) {
    return { ok: false, status: 'SKIPPED_DUPLICATE', emailId: '', error: 'Email admin dinonaktifkan' };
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

  const logoPayload = resolveEmailLogoPayload(config.emailLogoUrl);
  const customTpl = config.customTemplates?.[params.emailType];
  const finalSubject = customTpl?.subject || params.subject;
  const htmlBody = customTpl?.bodyHtml
    ? customTpl.bodyHtml
        .replace(/\{\{nama\}\}/g, escapeHtml(params.recipientName))
        .replace(/\{\{related_id\}\}/g, escapeHtml(params.relatedId))
        .replace(/\{\{logo_url\}\}/g, escapeHtml(logoPayload.resolvedUrl))
    : renderEmailHtml({
        title: params.title,
        recipientName: params.recipientName,
        bodyLines: params.bodyLines,
        details: params.details,
        ctaLabel: params.ctaLabel,
        ctaUrl: params.ctaUrl,
        primaryColor: config.primaryColor,
        footerText: config.footerText,
        logoUrl: config.emailLogoUrl,
      });

  const emailId = generateId('EML');
  const now = nowWibIso();
  const scheduledDate = params.scheduledDate || formatWibDateOnly();

  if (!gasCfg.configured) {
    const previewLog: EmailLogRecord = {
      email_id: emailId,
      recipient: params.recipient,
      recipient_type: params.recipientType,
      email_type: params.emailType,
      related_id: params.relatedId,
      subject: finalSubject,
      scheduled_date: scheduledDate,
      sent_at: now,
      status: 'QUEUED_PREVIEW',
      error_message: 'URL Web App GAS atau Shared Secret belum diatur di Pengaturan Integrasi Admin (tersimpan di antrean preview).',
      unique_key: params.uniqueKey,
    };
    await appendSheetRow<EmailLogRecord>('Email_Logs', previewLog);
    await appendSheetRow<EmailQueueRecord>('Email_Queue', {
      queue_id: generateId('QUE'),
      recipient: params.recipient,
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
    return { ok: true, status: 'QUEUED_PREVIEW', emailId };
  }

  try {
    await callGasWebApp(
      'sendEmail',
      {
        spreadsheetId: getActiveSpreadsheetId() || '',
        appUrl: getAppBaseUrl(),
        recipient: params.recipient,
        recipientType: params.recipientType,
        emailType: params.emailType,
        relatedId: params.relatedId,
        recipientName: params.recipientName,
        subject: finalSubject,
        title: params.title,
        bodyLines: params.bodyLines,
        details: params.details,
        ctaLabel: params.ctaLabel,
        ctaUrl: params.ctaUrl,
        htmlBody,
        emailLogoUrl: config.emailLogoUrl || logoPayload.resolvedUrl,
        logoBase64: logoPayload.logoBase64,
        logoMimeType: logoPayload.logoMimeType,
        replyTo: config.replyToEmail,
        senderName: config.senderName,
        uniqueKey: params.uniqueKey,
        scheduledDate,
        forceResend: Boolean(params.forceResend),
      },
      { webAppUrl: gasCfg.webAppUrl, sharedSecret: gasCfg.sharedSecret }
    );

    await appendSheetRow<EmailLogRecord>('Email_Logs', {
      email_id: emailId,
      recipient: params.recipient,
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
    await appendSheetRow<EmailLogRecord>('Email_Logs', {
      email_id: emailId,
      recipient: params.recipient,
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
      recipient: params.recipient,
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

  const logoPayload = resolveEmailLogoPayload(config.emailLogoUrl);
  try {
    await callGasWebApp(
      'sendEmail',
      {
        spreadsheetId: getActiveSpreadsheetId() || '',
        appUrl: getAppBaseUrl(),
        recipient: item.recipient,
        recipientType: item.recipient_type,
        emailType: item.email_type,
        relatedId: item.related_id,
        subject: item.subject,
        htmlBody,
        emailLogoUrl: config.emailLogoUrl || logoPayload.resolvedUrl,
        logoBase64: logoPayload.logoBase64,
        logoMimeType: logoPayload.logoMimeType,
        replyTo: config.replyToEmail,
        senderName: config.senderName,
        uniqueKey: `${item.unique_key}:retry:${item.attempt_count + 1}`,
        forceResend: true,
      },
      { webAppUrl: gasCfg.webAppUrl, sharedSecret: gasCfg.sharedSecret }
    );

    await upsertSheetRow<EmailQueueRecord>('Email_Queue', 'queue_id', {
      ...item,
      status: 'SENT',
      attempt_count: item.attempt_count + 1,
      sent_at: nowWibIso(),
    });
    return { ok: true };
  } catch (err) {
    await upsertSheetRow<EmailQueueRecord>('Email_Queue', 'queue_id', {
      ...item,
      status: 'RETRY',
      attempt_count: item.attempt_count + 1,
    });
    return { ok: false, error: err instanceof Error ? err.message : 'Gagal kirim ulang' };
  }
}
