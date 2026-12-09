/**
 * EmailService.gs — Mesin Pengiriman Email Maksimal, Anti-Duplikasi, Log, & Retry Queue
 */

function preventDuplicateEmail(uniqueKey, overrideSpreadsheetId) {
  if (!uniqueKey) return false;
  try {
    var ss = getDatabaseSpreadsheet(overrideSpreadsheetId);
    var sheet = ss.getSheetByName('Email_Logs');
    if (!sheet) return false;
    var rows = sheet.getDataRange().getValues();
    for (var i = 1; i < rows.length; i++) {
      var rowStatus = String(rows[i][8] || '');
      var rowKey = String(rows[i][10] || '');
      if (rowKey === uniqueKey && rowStatus === 'SENT') {
        return true;
      }
    }
  } catch (e) {}
  return false;
}

function recordEmailLog(entry, overrideSpreadsheetId) {
  try {
    var ss = getDatabaseSpreadsheet(overrideSpreadsheetId);
    var sheet = ss.getSheetByName('Email_Logs');
    if (!sheet) {
      sheet = ss.insertSheet('Email_Logs');
      sheet.appendRow([
        'email_id', 'recipient', 'recipient_type', 'email_type', 'related_id',
        'subject', 'scheduled_date', 'sent_at', 'status', 'error_message', 'unique_key'
      ]);
    }
    var emailId = 'EML-' + new Date().getTime().toString(36).toUpperCase();
    sheet.appendRow([
      emailId,
      entry.recipient || '',
      entry.recipientType || 'CUSTOMER',
      entry.emailType || '',
      entry.relatedId || '',
      entry.subject || '',
      entry.scheduledDate || formatWibDateOnly(new Date()),
      formatWibIso(new Date()),
      entry.status || 'SENT',
      entry.errorMessage || '',
      entry.uniqueKey || ''
    ]);
    if (typeof invalidateGasSheetCache === 'function') {
      invalidateGasSheetCache(ss.getId(), ['Email_Logs']);
    }
    return emailId;
  } catch (e) {
    return 'EML-' + new Date().getTime().toString(36).toUpperCase();
  }
}

function enqueueFailedEmail(entry, htmlBody, overrideSpreadsheetId) {
  try {
    var ss = getDatabaseSpreadsheet(overrideSpreadsheetId);
    var sheet = ss.getSheetByName('Email_Queue');
    if (!sheet) {
      sheet = ss.insertSheet('Email_Queue');
      sheet.appendRow([
        'queue_id', 'recipient', 'recipient_type', 'email_type', 'related_id',
        'subject', 'email_data', 'scheduled_at', 'status', 'attempt_count', 'sent_at', 'unique_key'
      ]);
    }
    sheet.appendRow([
      'QUE-' + new Date().getTime().toString(36).toUpperCase(),
      entry.recipient || '',
      entry.recipientType || 'CUSTOMER',
      entry.emailType || '',
      entry.relatedId || '',
      entry.subject || '',
      JSON.stringify({ htmlBody: htmlBody || '' }),
      formatWibIso(new Date()),
      'RETRY',
      1,
      '',
      entry.uniqueKey || ''
    ]);
    if (typeof invalidateGasSheetCache === 'function') {
      invalidateGasSheetCache(ss.getId(), ['Email_Queue']);
    }
  } catch (e) {}
}

function syncAppUrlPropertyIfNeeded(payloadAppUrl) {
  var clean = String(payloadAppUrl || '').trim().replace(/\/+$/, '');
  if (!clean || isLocalhostGasUrl(clean)) return;
  if (/^https:\/\/ais-dev-/i.test(clean)) return;
  if (!/^https:\/\//i.test(clean)) return;
  try {
    var props = PropertiesService.getScriptProperties();
    var existing = String(props.getProperty('APP_URL') || '').trim();
    if (!existing || isLocalhostGasUrl(existing) || /^https:\/\/ais-dev-/i.test(existing) || existing !== clean) {
      props.setProperty('APP_URL', clean);
    }
  } catch (e) {}
}

function isPublicLogoUrlGas(url) {
  var u = String(url || '').trim();
  if (!/^https:\/\//i.test(u)) return false;
  if (isLocalhostGasUrl(u)) return false;
  if (/^https:\/\/ais-dev-/i.test(u)) return false;
  return true;
}

function isUrlFetchableImageGas(url) {
  if (!isPublicLogoUrlGas(url)) return false;
  try {
    var resp = UrlFetchApp.fetch(url, {
      muteHttpExceptions: true,
      followRedirects: true
    });
    var code = resp.getResponseCode();
    if (code < 200 || code >= 300) return false;
    var headers = resp.getHeaders() || {};
    var ctype = String(headers['Content-Type'] || headers['content-type'] || '').toLowerCase();
    if (ctype.indexOf('image/') !== 0) return false;
    var bytes = resp.getContent();
    return Boolean(bytes && bytes.length > 100);
  } catch (e) {
    return false;
  }
}

function ensurePublicDriveLogoUrlGas(payload) {
  var EMAIL_LOGO_VERSION = 'fa183cd9-v3';
  var EMAIL_LOGO_FILENAME = 'jalenku-chat-bubble-logo-fa183cd9.png';
  try {
    var props = PropertiesService.getScriptProperties();
    var cachedVersion = String(props.getProperty('DRIVE_EMAIL_LOGO_VERSION') || '').trim();
    var cachedUrl = String(props.getProperty('DRIVE_EMAIL_LOGO_URL') || '').trim();
    if (cachedVersion === EMAIL_LOGO_VERSION && cachedUrl && isPublicLogoUrlGas(cachedUrl)) {
      var cachedDriveId = extractDriveFileIdGas(cachedUrl);
      if (cachedDriveId) {
        try {
          var existingFile = DriveApp.getFileById(cachedDriveId);
          if (existingFile && !existingFile.isTrashed()) {
            try {
              existingFile.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
            } catch (sErr) {}
            return cachedUrl;
          }
        } catch (fileErr) {}
      } else if (isUrlFetchableImageGas(cachedUrl)) {
        return cachedUrl;
      }
    }

    var targetFolder = null;
    try {
      var rootFolder = getRootDriveFolder();
      if (rootFolder) {
        var foldersMap = typeof ensureDriveSubfoldersMap === 'function'
          ? ensureDriveSubfoldersMap(rootFolder, true)
          : {};
        targetFolder = foldersMap['Email Assets'] || rootFolder;
      }
    } catch (rootErr) {}

    if (!targetFolder) {
      try {
        var assetFolders = DriveApp.getFoldersByName('Email Assets');
        while (assetFolders.hasNext()) {
          var af = assetFolders.next();
          if (!af.isTrashed()) {
            targetFolder = af;
            break;
          }
        }
        if (!targetFolder) {
          targetFolder = DriveApp.getRootFolder();
        }
      } catch (rfErr) {}
    }

    var logoFile = null;
    if (targetFolder) {
      var existing = targetFolder.getFilesByName(EMAIL_LOGO_FILENAME);
      while (existing.hasNext()) {
        var candidate = existing.next();
        if (!candidate.isTrashed() && candidate.getSize() > 100) {
          logoFile = candidate;
          break;
        }
      }
    }

    if (!logoFile) {
      try {
        var globalFiles = DriveApp.getFilesByName(EMAIL_LOGO_FILENAME);
        while (globalFiles.hasNext()) {
          var gf = globalFiles.next();
          if (!gf.isTrashed() && gf.getSize() > 100) {
            logoFile = gf;
            break;
          }
        }
      } catch (gfErr) {}
    }

    if (!logoFile && payload && payload.logoBase64 && targetFolder) {
      var mime = String(payload.logoMimeType || 'image/png');
      var bytes = Utilities.base64Decode(String(payload.logoBase64));
      var blob = Utilities.newBlob(bytes, mime, EMAIL_LOGO_FILENAME);
      logoFile = targetFolder.createFile(blob);
    }

    if (!logoFile) return '';

    var sharedOk = false;
    try {
      logoFile.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
      sharedOk = true;
    } catch (shareErr) {}

    var fileId = encodeURIComponent(logoFile.getId());
    var candidates = [
      'https://lh3.googleusercontent.com/d/' + fileId + '=s256',
      'https://drive.google.com/thumbnail?id=' + fileId + '&sz=w256',
      'https://drive.google.com/uc?export=view&id=' + fileId
    ];

    for (var i = 0; i < candidates.length; i++) {
      if (isUrlFetchableImageGas(candidates[i])) {
        try {
          props.setProperty('DRIVE_EMAIL_LOGO_URL', candidates[i]);
          props.setProperty('DRIVE_EMAIL_LOGO_VERSION', EMAIL_LOGO_VERSION);
        } catch (propErr) {}
        return candidates[i];
      }
    }

    if (sharedOk) {
      var defaultCdnUrl = candidates[0];
      try {
        props.setProperty('DRIVE_EMAIL_LOGO_URL', defaultCdnUrl);
        props.setProperty('DRIVE_EMAIL_LOGO_VERSION', EMAIL_LOGO_VERSION);
      } catch (propErr2) {}
      return defaultCdnUrl;
    }
  } catch (e) {}
  return '';
}

function resolvePublicEmailLogoUrl(payload, cfg, fallbackLogoUrl) {
  var rawLogoSetting = String((payload && payload.emailLogoUrl) || (cfg && cfg.emailLogoUrl) || '').trim();
  var driveId = extractDriveFileIdGas(rawLogoSetting);
  if (driveId) {
    try {
      DriveApp.getFileById(driveId).setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    } catch (e) {}
    return 'https://lh3.googleusercontent.com/d/' + encodeURIComponent(driveId) + '=s256';
  }

  var isDefaultPath = !rawLogoSetting ||
    rawLogoSetting.charAt(0) === '/' ||
    isLocalhostGasUrl(rawLogoSetting) ||
    /^https:\/\/ais-dev-/i.test(rawLogoSetting) ||
    /\/assets\/(?:aistudio\/Jalenku_Chat_Bubble_Logo|jalenku-email-logo)/i.test(rawLogoSetting);

  if (!isDefaultPath && isUrlFetchableImageGas(rawLogoSetting)) {
    return rawLogoSetting;
  }

  var driveCdnUrl = ensurePublicDriveLogoUrlGas(payload);
  if (driveCdnUrl) {
    return driveCdnUrl;
  }

  if (isUrlFetchableImageGas(fallbackLogoUrl)) {
    return fallbackLogoUrl;
  }

  return '';
}

function buildJalenkuHtmlCodeLogoGas() {
  return '<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 auto;background:#033EDD;border-radius:10px;width:68px;height:64px;">' +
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
    '</td></tr></table></td></tr></table>';
}

function applyEmailLogoToHtml(htmlBody, publicLogoUrl) {
  var html = String(htmlBody || '');
  var cleanUrl = String(publicLogoUrl || '').trim();

  if (cleanUrl) {
    var escUrl = escapeHtmlGas(cleanUrl);
    html = html.replace(/\{\{logo_url\}\}/g, escUrl);
    html = html.replace(/(<img\b[^>]*data-jalenku-logo="1"[^>]*\bsrc=")[^"]*(")/gi, '$1' + escUrl + '$2');
    html = html.replace(/(<img\b[^>]*\bsrc=")[^"]*("[^>]*data-jalenku-logo="1")/gi, '$1' + escUrl + '$2');
    html = html.replace(/(<img\b[^>]*\balt="(?:JALENKU INDONESIA|Jalenku Indonesia|JK)"[^>]*\bsrc=")[^"]*(")/gi, '$1' + escUrl + '$2');
    html = html.replace(/(<img\b[^>]*\bsrc=")[^"]*("[^>]*\balt="(?:JALENKU INDONESIA|Jalenku Indonesia|JK)")/gi, '$1' + escUrl + '$2');
    html = html.replace(/(<img\b[^>]*\bsrc=")cid:jalenkuLogo(")/gi, '$1' + escUrl + '$2');
    html = html.replace(/(<img\b[^>]*\bsrc=")\/assets\/[^"]*(")/gi, '$1' + escUrl + '$2');
    html = html.replace(/(<img\b[^>]*\bsrc=")https?:\/\/(?:localhost|127\.0\.0\.1)[^"]*(")/gi, '$1' + escUrl + '$2');
    html = html.replace(/(<img\b[^>]*\bsrc=")https?:\/\/ais-dev-[^"]*(")/gi, '$1' + escUrl + '$2');
    return html;
  }

  // Fallback kode HTML murni menyerupai logo Jalenku (tanpa JK & tanpa file lampiran)
  var htmlLogo = buildJalenkuHtmlCodeLogoGas();
  html = html.replace(/<img\b[^>]*data-jalenku-logo="1"[^>]*>/gi, htmlLogo);
  html = html.replace(/<img\b[^>]*\bsrc="cid:jalenkuLogo"[^>]*>/gi, htmlLogo);
  html = html.replace(/<img\b[^>]*\bsrc="\/assets\/[^"]*"[^>]*>/gi, htmlLogo);
  html = html.replace(/<img\b[^>]*\bsrc="https?:\/\/(?:localhost|127\.0\.0\.1)[^"]*"[^>]*>/gi, htmlLogo);
  html = html.replace(/<img\b[^>]*\bsrc="https?:\/\/ais-dev-[^"]*"[^>]*>/gi, htmlLogo);
  return html;
}

function sanitizeReplyToGas(raw) {
  var clean = String(raw || '').trim();
  if (!clean || clean.indexOf('@') === -1) return '';
  var lower = clean.toLowerCase();
  if (/@jalenku\.id$/i.test(lower)) return '';
  return clean;
}

function buildPlainTextEmailBody(payload, htmlBody) {
  var lines = [];
  if (payload && payload.title) lines.push(String(payload.title));
  if (payload && payload.recipientName) lines.push('Halo ' + String(payload.recipientName) + ',');
  if (payload && Array.isArray(payload.bodyLines) && payload.bodyLines.length > 0) {
    for (var i = 0; i < payload.bodyLines.length; i++) {
      lines.push(String(payload.bodyLines[i]));
    }
  }
  if (payload && payload.highlightBox) {
    lines.push('');
    lines.push((payload.highlightTitle ? String(payload.highlightTitle) + ': ' : 'Catatan Admin: ') + String(payload.highlightBox));
  }
  if (payload && Array.isArray(payload.details) && payload.details.length > 0) {
    lines.push('');
    for (var j = 0; j < payload.details.length; j++) {
      var d = payload.details[j];
      if (d && d.label) lines.push(String(d.label) + ': ' + String(d.value || ''));
    }
  }
  if (payload && payload.ctaUrl) {
    lines.push('');
    lines.push((payload.ctaLabel ? String(payload.ctaLabel) + ': ' : '') + String(payload.ctaUrl));
  }
  if (lines.length >= 2) {
    return lines.join('\n\n') + '\n\n--\nJalenku Indonesia';
  }
  var stripped = String(htmlBody || '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<\/(p|div|tr|h1|h2|h3|li)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#39;/g, "'")
    .replace(/&#9829;&#xFE0E;/gi, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/[ \t]+/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return stripped || 'Jalenku Indonesia';
}

function getSettingsAdminEmailGas(overrideSpreadsheetId) {
  try {
    var ss = getDatabaseSpreadsheet(overrideSpreadsheetId);
    var sheet = ss.getSheetByName('Settings');
    if (!sheet) return '';
    var rows = sheet.getDataRange().getValues();
    for (var i = 1; i < rows.length; i++) {
      if (String(rows[i][0] || '').trim() === 'email_admin') {
        return String(rows[i][1] || '').trim();
      }
    }
  } catch (e) {}
  return '';
}

function sendTransactionalEmail(payload) {
  var ssId = payload.spreadsheetId || '';
  var forceResend = Boolean(payload.forceResend);
  if (payload && payload.appUrl) {
    syncAppUrlPropertyIfNeeded(payload.appUrl);
  }

  if (!forceResend && preventDuplicateEmail(payload.uniqueKey, ssId)) {
    return { ok: true, skipped: true, reason: 'DUPLICATE_UNIQUE_KEY' };
  }

  var cfg = getEmailSettingsConfig(ssId);
  var recipientType = String(payload.recipientType || 'CUSTOMER').toUpperCase();
  var emailType = String(payload.emailType || '');

  var cfgAdmin = String(cfg.adminEmail || '').trim();
  var settingsAdmin = getSettingsAdminEmailGas(ssId);
  var PLACEHOLDER = 'admin@jalenku.id';
  var resolvedAdmin = '';
  if (cfgAdmin && cfgAdmin.indexOf('@') !== -1 && !/@jalenku\.id$/i.test(cfgAdmin) && cfgAdmin.toLowerCase() !== PLACEHOLDER) {
    resolvedAdmin = cfgAdmin;
  } else if (settingsAdmin && settingsAdmin.indexOf('@') !== -1 && !/@jalenku\.id$/i.test(settingsAdmin) && settingsAdmin.toLowerCase() !== PLACEHOLDER) {
    resolvedAdmin = settingsAdmin;
  } else {
    try {
      var ownerEmail = String(Session.getEffectiveUser().getEmail() || '').trim();
      if (ownerEmail && ownerEmail.indexOf('@') !== -1) {
        resolvedAdmin = ownerEmail;
      }
    } catch (ownerErr) {}
  }

  var recipient = String(payload.recipient || '').trim();
  if (recipientType === 'ADMIN') {
    recipient = resolvedAdmin || recipient;
  }
  if (!recipient || recipient.indexOf('@') === -1 || /@jalenku\.id$/i.test(recipient)) {
    return { ok: false, error: 'Alamat email penerima belum diisi atau masih memakai alamat placeholder @jalenku.id.' };
  }

  if (!forceResend) {
    if (cfg.autoEmailEnabled === false) {
      return { ok: false, skipped: true, error: 'Email otomatis dinonaktifkan di pengaturan.' };
    }
    if (recipientType === 'CUSTOMER') {
      if (cfg.customerEmailEnabled === false) {
        return { ok: false, skipped: true, error: 'Email pelanggan dinonaktifkan di pengaturan.' };
      }
      if (Array.isArray(cfg.enabledCustomerTypes) && cfg.enabledCustomerTypes.length > 0 && emailType && cfg.enabledCustomerTypes.indexOf(emailType) === -1) {
        return { ok: false, skipped: true, error: 'Jenis email pelanggan ' + emailType + ' dinonaktifkan.' };
      }
    }
    if (recipientType === 'ADMIN') {
      if (cfg.adminEmailEnabled === false) {
        return { ok: false, skipped: true, error: 'Email admin dinonaktifkan di pengaturan.' };
      }
      if (Array.isArray(cfg.enabledAdminTypes) && cfg.enabledAdminTypes.length > 0 && emailType && cfg.enabledAdminTypes.indexOf(emailType) === -1) {
        return { ok: false, skipped: true, error: 'Jenis email admin ' + emailType + ' dinonaktifkan.' };
      }
    }
  }

  var shouldRecordLog = !(payload && payload.recordLogInGas === false);
  var resolved = resolveEmailContentByType(payload, cfg);
  var subject = typeof formatEmailSubjectGas === 'function'
    ? formatEmailSubjectGas(resolved.subject)
    : resolved.subject;
  var rawLogoSetting = (payload && payload.emailLogoUrl) || (cfg && cfg.emailLogoUrl) || '';
  var fallbackLogoUrl = resolveGasLogoUrl(rawLogoSetting, payload && payload.appUrl);
  var publicLogoUrl = resolvePublicEmailLogoUrl(payload, cfg, fallbackLogoUrl);
  var htmlBody = applyEmailLogoToHtml(resolved.htmlBody, publicLogoUrl);
  var plainBody = buildPlainTextEmailBody(payload, htmlBody);

  var rawSenderName = String(payload.senderName || cfg.senderName || 'Jalenku Indonesia').trim();
  var cleanSenderName = (!rawSenderName || /^JALENKU(?:\s+INDONESIA)?$/i.test(rawSenderName) || rawSenderName === rawSenderName.toUpperCase())
    ? 'Jalenku Indonesia'
    : rawSenderName;

  try {
    var mailOptions = {
      to: recipient,
      subject: subject,
      body: plainBody,
      htmlBody: htmlBody,
      name: cleanSenderName
    };
    var replyTo = sanitizeReplyToGas(payload.replyTo || cfg.replyToEmail || '');
    if (replyTo) {
      mailOptions.replyTo = replyTo;
    }

    MailApp.sendEmail(mailOptions);

    var emailId = shouldRecordLog
      ? recordEmailLog({
          recipient: recipient,
          recipientType: recipientType,
          emailType: payload.emailType || '',
          relatedId: payload.relatedId || '',
          subject: subject,
          scheduledDate: payload.scheduledDate,
          status: 'SENT',
          errorMessage: '',
          uniqueKey: payload.uniqueKey || ''
        }, ssId)
      : 'EML-' + new Date().getTime().toString(36).toUpperCase();

    var remainingQuota = null;
    try {
      remainingQuota = MailApp.getRemainingDailyQuota();
    } catch (qErr) {}

    return { ok: true, emailId: emailId, remainingQuota: remainingQuota };
  } catch (err) {
    var msg = err && err.message ? err.message : String(err);
    if (shouldRecordLog) {
      recordEmailLog({
        recipient: recipient,
        recipientType: recipientType,
        emailType: payload.emailType || '',
        relatedId: payload.relatedId || '',
        subject: subject,
        scheduledDate: payload.scheduledDate,
        status: 'FAILED',
        errorMessage: msg,
        uniqueKey: payload.uniqueKey || ''
      }, ssId);
    }

    if (payload.enqueueOnFailure) {
      enqueueFailedEmail({
        recipient: recipient,
        recipientType: recipientType,
        emailType: payload.emailType || '',
        relatedId: payload.relatedId || '',
        subject: subject,
        uniqueKey: payload.uniqueKey || ''
      }, htmlBody, ssId);
    }

    return { ok: false, error: msg };
  }
}

function sendBatchEmails(payload) {
  var items = Array.isArray(payload.emails) ? payload.emails : [];
  var results = [];
  for (var i = 0; i < items.length; i++) {
    var item = items[i];
    if (payload.spreadsheetId && !item.spreadsheetId) {
      item.spreadsheetId = payload.spreadsheetId;
    }
    results.push(sendTransactionalEmail(item));
  }
  return { ok: true, results: results };
}

function processEmailQueue(overrideSpreadsheetId) {
  var ss = getDatabaseSpreadsheet(overrideSpreadsheetId);
  var sheet = ss.getSheetByName('Email_Queue');
  if (!sheet) return { processed: 0 };
  var cfg = getEmailSettingsConfig(overrideSpreadsheetId);
  var maxRetries = Number(cfg.maxRetries || 3);
  var rows = sheet.getDataRange().getValues();
  var processed = 0;

  for (var i = 1; i < rows.length; i++) {
    var status = String(rows[i][8] || '');
    var attempts = Number(rows[i][9] || 0);
    if ((status === 'QUEUED' || status === 'RETRY') && attempts < maxRetries) {
      var dataObj = {};
      try { dataObj = JSON.parse(String(rows[i][6] || '{}')); } catch (e) {}
      sheet.getRange(i + 1, 9).setValue('PROCESSING');

      var res = sendTransactionalEmail({
        spreadsheetId: overrideSpreadsheetId || '',
        recipient: String(rows[i][1]),
        recipientType: String(rows[i][2]),
        emailType: String(rows[i][3]),
        relatedId: String(rows[i][4]),
        subject: String(rows[i][5]),
        htmlBody: dataObj.htmlBody || '',
        uniqueKey: String(rows[i][11]),
        forceResend: true
      });

      sheet.getRange(i + 1, 10).setValue(attempts + 1);
      if (res.ok) {
        sheet.getRange(i + 1, 9).setValue('SENT');
        sheet.getRange(i + 1, 11).setValue(formatWibIso(new Date()));
      } else {
        sheet.getRange(i + 1, 9).setValue(attempts + 1 >= maxRetries ? 'FAILED' : 'RETRY');
      }
      processed++;
    }
  }
  return { processed: processed };
}
