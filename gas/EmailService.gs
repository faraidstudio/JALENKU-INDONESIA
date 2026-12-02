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
  } catch (e) {}
}

function sendTransactionalEmail(payload) {
  var ssId = payload.spreadsheetId || '';
  var forceResend = Boolean(payload.forceResend);

  if (!forceResend && preventDuplicateEmail(payload.uniqueKey, ssId)) {
    return { ok: true, skipped: true, reason: 'DUPLICATE_UNIQUE_KEY' };
  }

  var cfg = getEmailSettingsConfig(ssId);
  var recipientType = String(payload.recipientType || 'CUSTOMER').toUpperCase();
  var recipient = String(payload.recipient || '').trim();
  if (!recipient && recipientType === 'ADMIN') {
    recipient = String(cfg.adminEmail || '').trim();
  }
  if (!recipient || recipient.indexOf('@') === -1) {
    return { ok: false, error: 'Alamat email penerima tidak valid.' };
  }

  if (!forceResend) {
    if (cfg.autoEmailEnabled === false) {
      return { ok: false, skipped: true, error: 'Email otomatis dinonaktifkan di pengaturan.' };
    }
    if (recipientType === 'CUSTOMER' && cfg.customerEmailEnabled === false) {
      return { ok: false, skipped: true, error: 'Email pelanggan dinonaktifkan di pengaturan.' };
    }
    if (recipientType === 'ADMIN' && cfg.adminEmailEnabled === false) {
      return { ok: false, skipped: true, error: 'Email admin dinonaktifkan di pengaturan.' };
    }
  }

  var resolved = resolveEmailContentByType(payload, cfg);
  var subject = resolved.subject;
  var htmlBody = resolved.htmlBody;

  try {
    var mailOptions = {
      to: recipient,
      subject: subject,
      htmlBody: htmlBody,
      name: payload.senderName || cfg.senderName || 'JALENKU INDONESIA'
    };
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
