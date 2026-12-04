/**
 * BillingScheduler.gs — Penjadwalan Pengingat Tagihan & Jatuh Tempo Otomatis (Asia/Jakarta)
 */

function setupBillingScheduler() {
  var triggers = ScriptApp.getProjectTriggers();
  for (var i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === 'checkUpcomingBills') {
      ScriptApp.deleteTrigger(triggers[i]);
    }
  }
  ScriptApp.newTrigger('checkUpcomingBills')
    .timeBased()
    .everyMinutes(15)
    .create();

  return { ok: true, message: 'Trigger checkUpcomingBills setiap 15 menit aktif (Asia/Jakarta).' };
}

function syncBillingData(overrideSpreadsheetId) {
  var ss = getDatabaseSpreadsheet(overrideSpreadsheetId);
  var sheet = ss.getSheetByName('Billing');
  if (!sheet) return [];
  var rows = sheet.getDataRange().getValues();
  if (rows.length <= 1) return [];
  var list = [];
  for (var i = 1; i < rows.length; i++) {
    var dueVal = rows[i][9];
    var dueStr = dueVal instanceof Date
      ? Utilities.formatDate(dueVal, TIMEZONE, 'yyyy-MM-dd')
      : String(dueVal || '').trim().slice(0, 10);
    list.push({
      rowIndex: i + 1,
      billing_id: String(rows[i][0] || ''),
      user_id: String(rows[i][1] || ''),
      subscription_id: String(rows[i][2] || ''),
      order_id: String(rows[i][3] || ''),
      nama_pelanggan: String(rows[i][4] || ''),
      email: String(rows[i][5] || ''),
      nama_tagihan: String(rows[i][6] || ''),
      jumlah_tagihan: Number(rows[i][7] || 0),
      tanggal_dibuat: String(rows[i][8] || ''),
      tanggal_jatuh_tempo: dueStr,
      status_tagihan: String(rows[i][10] || ''),
      tanggal_pembayaran: String(rows[i][11] || ''),
      keterangan: String(rows[i][12] || '')
    });
  }
  return list;
}

function updateBillingStatus(rowIndex, newStatus, overrideSpreadsheetId) {
  var ss = getDatabaseSpreadsheet(overrideSpreadsheetId);
  var sheet = ss.getSheetByName('Billing');
  if (!sheet) return;
  sheet.getRange(rowIndex, 11).setValue(newStatus);
}

function diffDaysFromDueWib(dueYmd, todayYmd) {
  var d1 = new Date(dueYmd + 'T00:00:00Z').getTime();
  var d2 = new Date(todayYmd + 'T00:00:00Z').getTime();
  return Math.round((d2 - d1) / 86400000);
}

function sendBillingReminder(bill, rule, cfg, todayWib, overrideSpreadsheetId) {
  var scriptCfg = getScriptConfig();
  var uniqueKey = 'REMINDER:' + bill.billing_id + ':' + rule.label + ':' + bill.tanggal_jatuh_tempo;
  if (preventDuplicateEmail(uniqueKey, overrideSpreadsheetId)) return { skipped: true };

  var html = buildBillingEmailHtml({
    title: rule.offsetDays === 0 ? 'Tagihan Jatuh Tempo Hari Ini' : 'Pengingat Jatuh Tempo Tagihan (' + rule.label + ')',
    recipientName: bill.nama_pelanggan,
    bodyLines: [
      'Tagihan Anda untuk layanan ' + bill.nama_tagihan + ' akan jatuh tempo pada ' + bill.tanggal_jatuh_tempo + '.',
      'Silakan selesaikan pembayaran tepat waktu agar layanan Anda tetap aktif.'
    ],
    details: [
      { label: 'Nomor Tagihan', value: bill.billing_id },
      { label: 'Layanan', value: bill.nama_tagihan },
      { label: 'Nominal', value: formatRupiahGas(bill.jumlah_tagihan) },
      { label: 'Tanggal Jatuh Tempo', value: bill.tanggal_jatuh_tempo },
      { label: 'Status', value: bill.status_tagihan }
    ],
    ctaLabel: 'BAYAR SEKARANG',
    ctaUrl: scriptCfg.appUrl + '/dashboard?tab=billing&pay=' + encodeURIComponent(bill.billing_id)
  }, cfg);

  return sendTransactionalEmail({
    spreadsheetId: overrideSpreadsheetId || '',
    recipient: bill.email,
    recipientType: 'CUSTOMER',
    emailType: 'BILLING_REMINDER',
    relatedId: bill.billing_id,
    recipientName: bill.nama_pelanggan,
    subject: '𝗝𝗔𝗟𝗘𝗡𝗞𝗨 𝗜𝗡𝗗𝗢𝗡𝗘𝗦𝗜𝗔 — Pengingat (' + rule.label + '): ' + bill.nama_tagihan,
    htmlBody: html,
    scheduledDate: todayWib,
    uniqueKey: uniqueKey,
    enqueueOnFailure: true
  });
}

function sendOverdueReminder(bill, rule, cfg, todayWib, overrideSpreadsheetId) {
  var scriptCfg = getScriptConfig();
  var uniqueKey = 'REMINDER:' + bill.billing_id + ':' + rule.label + ':' + bill.tanggal_jatuh_tempo;
  if (preventDuplicateEmail(uniqueKey, overrideSpreadsheetId)) return { skipped: true };

  var html = buildBillingEmailHtml({
    title: 'Pemberitahuan Tagihan Melewati Jatuh Tempo (' + rule.label + ')',
    recipientName: bill.nama_pelanggan,
    bodyLines: [
      'Tagihan Anda untuk ' + bill.nama_tagihan + ' telah melewati tanggal jatuh tempo (' + bill.tanggal_jatuh_tempo + ').',
      'Mohon segera melakukan pembayaran.'
    ],
    details: [
      { label: 'Nomor Tagihan', value: bill.billing_id },
      { label: 'Layanan', value: bill.nama_tagihan },
      { label: 'Nominal', value: formatRupiahGas(bill.jumlah_tagihan) },
      { label: 'Tanggal Jatuh Tempo', value: bill.tanggal_jatuh_tempo },
      { label: 'Status', value: 'TERLAMBAT' }
    ],
    ctaLabel: 'BAYAR SEKARANG',
    ctaUrl: scriptCfg.appUrl + '/dashboard?tab=billing&pay=' + encodeURIComponent(bill.billing_id)
  }, cfg);

  return sendTransactionalEmail({
    spreadsheetId: overrideSpreadsheetId || '',
    recipient: bill.email,
    recipientType: 'CUSTOMER',
    emailType: 'BILLING_OVERDUE',
    relatedId: bill.billing_id,
    recipientName: bill.nama_pelanggan,
    subject: '𝗝𝗔𝗟𝗘𝗡𝗞𝗨 𝗜𝗡𝗗𝗢𝗡𝗘𝗦𝗜𝗔 — Tagihan TERLAMBAT (' + rule.label + '): ' + bill.billing_id,
    htmlBody: html,
    scheduledDate: todayWib,
    uniqueKey: uniqueKey,
    enqueueOnFailure: true
  });
}

function sendAdminBillingEventNotification(bill, rule, cfg, isOverdue, todayWib, overrideSpreadsheetId) {
  if (!cfg.adminEmailEnabled || !cfg.adminEmail) return { skipped: true };
  var events = cfg.adminBillingEvents || {};
  if (isOverdue && events.onOverdue === false) return { skipped: true };
  if (!isOverdue && events.onUpcoming === false) return { skipped: true };

  var uniqueKey = 'ADMIN_REMINDER:' + bill.billing_id + ':' + rule.label + ':' + bill.tanggal_jatuh_tempo;
  if (preventDuplicateEmail(uniqueKey, overrideSpreadsheetId)) return { skipped: true };

  var scriptCfg = getScriptConfig();
  return sendTransactionalEmail({
    spreadsheetId: overrideSpreadsheetId || '',
    recipient: cfg.adminEmail,
    recipientType: 'ADMIN',
    emailType: isOverdue ? 'BILLING_OVERDUE' : 'BILLING_UPCOMING',
    relatedId: bill.billing_id,
    subject: isOverdue
      ? 'Admin 𝗝𝗔𝗟𝗘𝗡𝗞𝗨 𝗜𝗡𝗗𝗢𝗡𝗘𝗦𝗜𝗔 — Tagihan Terlambat (' + rule.label + '): ' + bill.billing_id
      : 'Admin 𝗝𝗔𝗟𝗘𝗡𝗞𝗨 𝗜𝗡𝗗𝗢𝗡𝗘𝗦𝗜𝗔 — Pengingat Tagihan (' + rule.label + '): ' + bill.billing_id,
    title: isOverdue ? 'Tagihan Pelanggan Melewati Jatuh Tempo' : 'Tagihan Pelanggan Mendekati Jatuh Tempo',
    recipientName: 'Admin JALENKU',
    bodyLines: [
      'Pelanggan ' + bill.nama_pelanggan + ' (' + bill.email + ') memiliki tagihan ' + bill.nama_tagihan +
        (isOverdue ? ' yang berstatus TERLAMBAT.' : ' yang akan jatuh tempo pada ' + bill.tanggal_jatuh_tempo + '.')
    ],
    details: [
      { label: 'Nomor Tagihan', value: bill.billing_id },
      { label: 'Pelanggan', value: bill.nama_pelanggan + ' (' + bill.email + ')' },
      { label: 'Layanan', value: bill.nama_tagihan },
      { label: 'Nominal', value: formatRupiahGas(bill.jumlah_tagihan) },
      { label: 'Jatuh Tempo', value: bill.tanggal_jatuh_tempo },
      { label: 'Status', value: isOverdue ? 'TERLAMBAT' : bill.status_tagihan }
    ],
    ctaLabel: 'Buka Manajemen Tagihan',
    ctaUrl: scriptCfg.appUrl + '/admin?tab=billing',
    scheduledDate: todayWib,
    uniqueKey: uniqueKey
  });
}

function processScheduledReminders(overrideSpreadsheetId) {
  var cfg = getEmailSettingsConfig(overrideSpreadsheetId);
  if (!cfg.autoEmailEnabled) return { checked: 0, sent: 0 };

  var bills = syncBillingData(overrideSpreadsheetId);
  var nowWib = getWibHourMinute();
  var currentMinutes = nowWib.hour * 60 + nowWib.minute;
  var sent = 0;

  for (var i = 0; i < bills.length; i++) {
    var bill = bills[i];
    if (bill.status_tagihan === 'LUNAS' || bill.status_tagihan === 'DIBATALKAN' || bill.status_tagihan === 'DRAFT') {
      continue;
    }
    if (!bill.email || !bill.tanggal_jatuh_tempo) continue;

    var offset = diffDaysFromDueWib(bill.tanggal_jatuh_tempo, nowWib.dateStr);
    if (offset > 0 && bill.status_tagihan !== 'TERLAMBAT') {
      updateBillingStatus(bill.rowIndex, 'TERLAMBAT', overrideSpreadsheetId);
      bill.status_tagihan = 'TERLAMBAT';
    }

    var rules = cfg.billingScheduleRules || [];
    for (var r = 0; r < rules.length; r++) {
      var rule = rules[r];
      if (!rule.active) continue;
      if (Number(rule.offsetDays) !== offset) continue;

      var ruleMinutes = Number(rule.hour || 8) * 60 + Number(rule.minute || 0);
      if (currentMinutes < ruleMinutes) continue;

      var isOverdue = offset > 0;
      var res = isOverdue
        ? sendOverdueReminder(bill, rule, cfg, nowWib.dateStr, overrideSpreadsheetId)
        : sendBillingReminder(bill, rule, cfg, nowWib.dateStr, overrideSpreadsheetId);

      if (res && res.ok) {
        if (!res.skipped) {
          sent++;
          try {
            var ss = getDatabaseSpreadsheet(overrideSpreadsheetId);
            var rSheet = ss.getSheetByName('Billing_Reminders');
            if (rSheet) {
              rSheet.appendRow([
                'RMD-' + new Date().getTime().toString(36).toUpperCase(),
                bill.billing_id,
                bill.user_id,
                -Number(rule.offsetDays),
                nowWib.dateStr,
                String(rule.hour) + ':' + String(rule.minute),
                'SENT',
                res.emailId || '',
                'REMINDER:' + bill.billing_id + ':' + rule.label + ':' + bill.tanggal_jatuh_tempo
              ]);
            }
          } catch (e) {}
        }

        if (!res.skipped || res.reason === 'CUSTOMER_RECIPIENT_MATCHES_ADMIN') {
          sendAdminBillingEventNotification(bill, rule, cfg, isOverdue, nowWib.dateStr, overrideSpreadsheetId);
        }
      }
    }
  }
  return { checked: bills.length, sent: sent };
}

function checkUpcomingBills(overrideSpreadsheetId) {
  var result = processScheduledReminders(overrideSpreadsheetId);
  var queueRes = processEmailQueue(overrideSpreadsheetId);
  return {
    checked: result.checked,
    sent: result.sent,
    queueProcessed: queueRes.processed || 0
  };
}
