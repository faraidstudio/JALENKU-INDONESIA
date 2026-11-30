import {
  appendSheetRow,
  getEmailConfig,
  readSheet,
  upsertSheetRow,
} from './googleSheets.js';
import type { EmailLogRecord, EmailQueueRecord } from '../../src/types/index.js';
import { formatWibDateOnly, generateId, nowWibIso } from '../utils/crypto.js';

export function isGasConfigured(): boolean {
  return Boolean(process.env.GAS_WEB_APP_URL && process.env.GAS_SHARED_SECRET);
}

function resolveEmailLogoUrl(rawUrl?: string): string {
  const pathOrUrl = (rawUrl || '').trim() || '/assets/aistudio/Jalenku_Chat_Bubble_Logo_fa183cd9.png';
  if (pathOrUrl.startsWith('/')) {
    const base = (process.env.APP_URL || '').trim().replace(/\/$/, '');
    return base ? `${base}${pathOrUrl}` : pathOrUrl;
  }
  return pathOrUrl;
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
    `<div style="display:inline-block;background:#033EDD;padding:10px;border-radius:12px;margin:0 auto;">` +
    `<img src="${escapeHtml(resolvedLogoUrl)}" alt="JALENKU INDONESIA" width="56" height="56" style="display:block;width:56px;height:56px;margin:0 auto;border:0;outline:none;" />` +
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
  const config = await getEmailConfig();

  // Respect global & type toggles
  if (!config.autoEmailEnabled && !params.forceResend) {
    return { ok: false, status: 'SKIPPED_DUPLICATE', emailId: '', error: 'Email otomatis dinonaktifkan' };
  }
  if (params.recipientType === 'CUSTOMER' && !config.customerEmailEnabled && !params.forceResend) {
    return { ok: false, status: 'SKIPPED_DUPLICATE', emailId: '', error: 'Email pelanggan dinonaktifkan' };
  }
  if (params.recipientType === 'ADMIN' && !config.adminEmailEnabled && !params.forceResend) {
    return { ok: false, status: 'SKIPPED_DUPLICATE', emailId: '', error: 'Email admin dinonaktifkan' };
  }

  // Deduplication check on unique_key
  if (!params.forceResend) {
    const logs = await readSheet<EmailLogRecord>('Email_Logs');
    const duplicate = logs.find(
      (l) => l.unique_key === params.uniqueKey && (l.status === 'SENT' || l.status === 'QUEUED_PREVIEW')
    );
    if (duplicate) {
      return { ok: true, status: 'SKIPPED_DUPLICATE', emailId: duplicate.email_id };
    }
  }

  // Allow custom template overrides from admin Email_Settings
  const customTpl = config.customTemplates?.[params.emailType];
  const finalSubject = customTpl?.subject || params.subject;
  const htmlBody = customTpl?.bodyHtml
    ? customTpl.bodyHtml
        .replace(/\{\{nama\}\}/g, escapeHtml(params.recipientName))
        .replace(/\{\{related_id\}\}/g, escapeHtml(params.relatedId))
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

  if (!isGasConfigured()) {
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
      error_message: 'GAS_WEB_APP_URL belum dikonfigurasi (tersimpan di antrean log preview).',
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
    const response = await fetch(process.env.GAS_WEB_APP_URL!, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        secret: process.env.GAS_SHARED_SECRET,
        action: 'sendEmail',
        recipient: params.recipient,
        recipientType: params.recipientType,
        emailType: params.emailType,
        relatedId: params.relatedId,
        subject: finalSubject,
        htmlBody,
        replyTo: config.replyToEmail,
        senderName: config.senderName,
        uniqueKey: params.uniqueKey,
        scheduledDate,
      }),
    });
    const json = (await response.json()) as { ok?: boolean; error?: string };
    if (!response.ok || !json.ok) {
      throw new Error(json.error || `GAS HTTP ${response.status}`);
    }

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

  const config = await getEmailConfig();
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

  if (!isGasConfigured()) {
    return { ok: false, error: 'GAS_WEB_APP_URL dan GAS_SHARED_SECRET belum dikonfigurasi' };
  }

  try {
    const response = await fetch(process.env.GAS_WEB_APP_URL!, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        secret: process.env.GAS_SHARED_SECRET,
        action: 'sendEmail',
        recipient: item.recipient,
        recipientType: item.recipient_type,
        emailType: item.email_type,
        relatedId: item.related_id,
        subject: item.subject,
        htmlBody,
        replyTo: config.replyToEmail,
        senderName: config.senderName,
        uniqueKey: `${item.unique_key}:retry:${item.attempt_count + 1}`,
      }),
    });
    const json = (await response.json()) as { ok?: boolean; error?: string };
    if (!response.ok || !json.ok) throw new Error(json.error || `HTTP ${response.status}`);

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
