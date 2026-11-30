/**
 * EmailService.gs — Pengiriman Email, Pencegahan Duplikasi, Log, & Retry Queue
 */

function preventDuplicateEmail(uniqueKey) {
  if (!uniqueKey) return false;
  var ss = getDatabaseSpreadsheet();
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
  return false;
}

function recordEmailLog(entry) {
  var ss = getDatabaseSpreadsheet();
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
}

function sendTransactionalEmail(payload) {
  if (preventDuplicateEmail(payload.uniqueKey)) {
    return { ok: true, skipped: true, reason: 'DUPLICATE_UNIQUE_KEY' };
  }

  var cfg = getEmailSettingsConfig();
  try {
    MailApp.sendEmail({
      to: payload.recipient,
      subject: payload.subject,
      htmlBody: payload.htmlBody,
      name: payload.senderName || cfg.senderName || 'JALENKU INDONESIA',
      replyTo: payload.replyTo || cfg.replyToEmail || ''
    });

    var emailId = recordEmailLog({
      recipient: payload.recipient,
      recipientType: payload.recipientType,
      emailType: payload.emailType,
      relatedId: payload.relatedId,
      subject: payload.subject,
      scheduledDate: payload.scheduledDate,
      status: 'SENT',
      errorMessage: '',
      uniqueKey: payload.uniqueKey
    });
    return { ok: true, emailId: emailId };
  } catch (err) {
    var msg = err && err.message ? err.message : String(err);
    recordEmailLog({
      recipient: payload.recipient,
      recipientType: payload.recipientType,
      emailType: payload.emailType,
      relatedId: payload.relatedId,
      subject: payload.subject,
      scheduledDate: payload.scheduledDate,
      status: 'FAILED',
      errorMessage: msg,
      uniqueKey: payload.uniqueKey
    });
    return { ok: false, error: msg };
  }
}

function processEmailQueue() {
  var ss = getDatabaseSpreadsheet();
  var sheet = ss.getSheetByName('Email_Queue');
  if (!sheet) return { processed: 0 };
  var cfg = getEmailSettingsConfig();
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
        recipient: String(rows[i][1]),
        recipientType: String(rows[i][2]),
        emailType: String(rows[i][3]),
        relatedId: String(rows[i][4]),
        subject: String(rows[i][5]),
        htmlBody: dataObj.htmlBody || '',
        uniqueKey: String(rows[i][11])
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
