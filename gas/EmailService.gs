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
  if (!/^https:\/\//i.test(clean)) return;
  try {
    var props = PropertiesService.getScriptProperties();
    var existing = String(props.getProperty('APP_URL') || '').trim();
    if (!existing || isLocalhostGasUrl(existing) || existing !== clean) {
      props.setProperty('APP_URL', clean);
    }
  } catch (e) {}
}

function cacheDefaultEmailLogoBase64(b64, mimeType) {
  if (!b64 || b64.length > 180000) return;
  try {
    var props = PropertiesService.getScriptProperties();
    props.setProperty('CACHED_EMAIL_LOGO_B64', String(b64));
    props.setProperty('CACHED_EMAIL_LOGO_MIME', String(mimeType || 'image/png'));
  } catch (e) {}
}

function resolveEmailLogoBlob(payload, cfg, fallbackLogoUrl) {
  // 1. Prioritas utama: Base64 langsung dari backend (anti error localhost/CORS/Vercel)
  if (payload && payload.logoBase64) {
    try {
      var mime = String(payload.logoMimeType || 'image/png');
      var bytes = Utilities.base64Decode(String(payload.logoBase64));
      cacheDefaultEmailLogoBase64(payload.logoBase64, mime);
      var blob1 = Utilities.newBlob(bytes, mime, 'jalenkuLogo');
      blob1.setName('jalenkuLogo');
      return blob1;
    } catch (e) {}
  }

  // 2. Google Drive file ID -> baca langsung lewat DriveApp (anti blokir proxy Gmail)
  var rawLogoSetting = (payload && payload.emailLogoUrl) || (cfg && cfg.emailLogoUrl) || '';
  var driveId = extractDriveFileIdGas(rawLogoSetting);
  if (driveId) {
    try {
      var fileBlob = DriveApp.getFileById(driveId).getBlob();
      fileBlob.setName('jalenkuLogo');
      return fileBlob;
    } catch (e) {}
  }

  // 3. Ambil gambar dari URL publik HTTPS (non-localhost)
  if (fallbackLogoUrl && /^https?:\/\//i.test(fallbackLogoUrl) && !isLocalhostGasUrl(fallbackLogoUrl)) {
    try {
      var resp = UrlFetchApp.fetch(fallbackLogoUrl, {
        muteHttpExceptions: true,
        followRedirects: true
      });
      if (resp.getResponseCode() === 200) {
        var fetchedBlob = resp.getBlob();
        var ctype = String(fetchedBlob.getContentType() || '').toLowerCase();
        if (ctype.indexOf('image/') === 0) {
          fetchedBlob.setName('jalenkuLogo');
          return fetchedBlob;
        }
      }
    } catch (e) {}
  }

  // 4. Fallback dari cache ScriptProperties (dipakai saat Scheduler 15 menit jalan otomatis)
  try {
    var props = PropertiesService.getScriptProperties();
    var cachedB64 = String(props.getProperty('CACHED_EMAIL_LOGO_B64') || '');
    var cachedMime = String(props.getProperty('CACHED_EMAIL_LOGO_MIME') || 'image/png');
    if (cachedB64) {
      var cachedBytes = Utilities.base64Decode(cachedB64);
      var blobCached = Utilities.newBlob(cachedBytes, cachedMime, 'jalenkuLogo');
      blobCached.setName('jalenkuLogo');
      return blobCached;
    }
  } catch (e) {}

  return null;
}

function applyEmailLogoToHtml(htmlBody, hasInlineBlob, fallbackLogoUrl) {
  var html = String(htmlBody || '');
  var targetSrc = hasInlineBlob ? 'cid:jalenkuLogo' : escapeHtmlGas(fallbackLogoUrl);

  html = html.replace(/\{\{logo_url\}\}/g, targetSrc);

  // Perbaiki tag img yang memakai data-jalenku-logo="1" (baik src sebelum maupun sesudah atribut)
  html = html.replace(/(<img\b[^>]*data-jalenku-logo="1"[^>]*\bsrc=")[^"]*(")/gi, '$1' + targetSrc + '$2');
  html = html.replace(/(<img\b[^>]*\bsrc=")[^"]*("[^>]*data-jalenku-logo="1")/gi, '$1' + targetSrc + '$2');

  // Perbaiki tag img header lama, path relatif /assets/..., localhost, atau URL Drive
  if (hasInlineBlob) {
    html = html.replace(/(<img\b[^>]*\balt="(?:JALENKU INDONESIA|JK)"[^>]*\bsrc=")[^"]*(")/gi, '$1cid:jalenkuLogo$2');
    html = html.replace(/(<img\b[^>]*\bsrc=")[^"]*("[^>]*\balt="(?:JALENKU INDONESIA|JK)")/gi, '$1cid:jalenkuLogo$2');
    html = html.replace(/(<img\b[^>]*\bsrc=")(?:[^"]*(?:Jalenku_Chat_Bubble_Logo|jalenku-email-logo)[^"]*)(")/gi, '$1cid:jalenkuLogo$2');
    html = html.replace(/(<img\b[^>]*\bsrc=")\/assets\/[^"]*(")/gi, '$1cid:jalenkuLogo$2');
    html = html.replace(/(<img\b[^>]*\bsrc=")https?:\/\/(?:drive\.google\.com|lh3\.googleusercontent\.com)[^"]*(")/gi, '$1cid:jalenkuLogo$2');
  } else {
    html = html.replace(/(<img\b[^>]*\bsrc=")\/assets\/[^"]*(")/gi, '$1' + escapeHtmlGas(fallbackLogoUrl) + '$2');
    html = html.replace(/(<img\b[^>]*\bsrc=")https?:\/\/(?:localhost|127\.0\.0\.1)[^"]*(")/gi, '$1' + escapeHtmlGas(fallbackLogoUrl) + '$2');
  }

  return html;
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
  if (cfgAdmin && cfgAdmin.indexOf('@') !== -1 && cfgAdmin.toLowerCase() !== PLACEHOLDER) {
    resolvedAdmin = cfgAdmin;
  } else if (settingsAdmin && settingsAdmin.indexOf('@') !== -1 && settingsAdmin.toLowerCase() !== PLACEHOLDER) {
    resolvedAdmin = settingsAdmin;
  } else if (cfgAdmin && cfgAdmin.indexOf('@') !== -1) {
    resolvedAdmin = cfgAdmin;
  } else if (settingsAdmin && settingsAdmin.indexOf('@') !== -1) {
    resolvedAdmin = settingsAdmin;
  }

  var recipient = String(payload.recipient || '').trim();
  if (recipientType === 'ADMIN') {
    recipient = resolvedAdmin || recipient;
  }
  if (!recipient || recipient.indexOf('@') === -1) {
    return { ok: false, error: 'Alamat email penerima tidak valid.' };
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
      var hasRealAdmin =
        (cfgAdmin && cfgAdmin.indexOf('@') !== -1 && cfgAdmin.toLowerCase() !== PLACEHOLDER) ||
        (settingsAdmin && settingsAdmin.indexOf('@') !== -1 && settingsAdmin.toLowerCase() !== PLACEHOLDER);
      var recLower = recipient.toLowerCase();
      var matchesAdmin =
        (resolvedAdmin && recLower === resolvedAdmin.toLowerCase() && (!hasRealAdmin || recLower !== PLACEHOLDER)) ||
        (cfgAdmin && recLower === cfgAdmin.toLowerCase() && (!hasRealAdmin || recLower !== PLACEHOLDER)) ||
        (settingsAdmin && recLower === settingsAdmin.toLowerCase() && (!hasRealAdmin || recLower !== PLACEHOLDER));
      if (emailType !== 'TEST_EMAIL' && emailType !== 'ADMIN_MESSAGE' && matchesAdmin) {
        return { ok: true, skipped: true, reason: 'CUSTOMER_RECIPIENT_MATCHES_ADMIN' };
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

  var resolved = resolveEmailContentByType(payload, cfg);
  var subject = typeof formatEmailSubjectGas === 'function'
    ? formatEmailSubjectGas(resolved.subject)
    : resolved.subject;
  var rawLogoSetting = (payload && payload.emailLogoUrl) || (cfg && cfg.emailLogoUrl) || '';
  var fallbackLogoUrl = resolveGasLogoUrl(rawLogoSetting, payload && payload.appUrl);
  var logoBlob = resolveEmailLogoBlob(payload, cfg, fallbackLogoUrl);
  var htmlBody = applyEmailLogoToHtml(resolved.htmlBody, Boolean(logoBlob), fallbackLogoUrl);

  try {
    var mailOptions = {
      to: recipient,
      subject: subject,
      htmlBody: htmlBody,
      name: payload.senderName || cfg.senderName || 'JALENKU INDONESIA'
    };
    if (logoBlob && htmlBody.indexOf('cid:jalenkuLogo') !== -1) {
      mailOptions.inlineImages = { jalenkuLogo: logoBlob };
    }
    var replyTo = payload.replyTo || cfg.replyToEmail || '';
    if (replyTo && replyTo.indexOf('@') !== -1) {
      mailOptions.replyTo = replyTo;
    }

    MailApp.sendEmail(mailOptions);

    var emailId = recordEmailLog({
      recipient: recipient,
      recipientType: recipientType,
      emailType: payload.emailType || '',
      relatedId: payload.relatedId || '',
      subject: subject,
      scheduledDate: payload.scheduledDate,
      status: 'SENT',
      errorMessage: '',
      uniqueKey: payload.uniqueKey || ''
    }, ssId);

    return { ok: true, emailId: emailId, remainingQuota: MailApp.getRemainingDailyQuota() };
  } catch (err) {
    var msg = err && err.message ? err.message : String(err);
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
