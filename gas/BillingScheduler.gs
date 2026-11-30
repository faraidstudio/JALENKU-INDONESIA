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

function syncBillingData() {
  var ss = getDatabaseSpreadsheet();
  var sheet = ss.getSheetByName('Billing');
  if (!sheet) return [];
  var rows = sheet.getDataRange().getValues();
  if (rows.length <= 1) return [];
  var list = [];
  for (var i = 1; i < rows.length; i++) {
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
      tanggal_jatuh_tempo: String(rows[i][9] || ''),
      status_tagihan: String(rows[i][10] || ''),
      tanggal_pembayaran: String(rows[i][11] || ''),
      keterangan: String(rows[i][12] || '')
    });
  }
  return list;
}

function updateBillingStatus(rowIndex, newStatus) {
  var ss = getDatabaseSpreadsheet();
  var sheet = ss.getSheetByName('Billing');
  if (!sheet) return;
  sheet.getRange(rowIndex, 11).setValue(newStatus);
}

function diffDaysFromDueWib(dueYmd, todayYmd) {
  var d1 = new Date(dueYmd + 'T00:00:00Z').getTime();
  var d2 = new Date(todayYmd + 'T00:00:00Z').getTime();
  return Math.round((d2 - d1) / 86400000);
}

function sendBillingReminder(bill, rule, cfg, todayWib) {
  var scriptCfg = getScriptConfig();
  var uniqueKey = 'REMINDER:' + bill.billing_id + ':' + rule.label + ':' + bill.tanggal_jatuh_tempo;
  if (preventDuplicateEmail(uniqueKey)) return { skipped: true };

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
      { label: 'Nominal', value: 'Rp ' + Number(bill.jumlah_tagihan).toLocaleString('id-ID') },
      { label: 'Tanggal Jatuh Tempo', value: bill.tanggal_jatuh_tempo },
      { label: 'Status', value: bill.status_tagihan }
    ],
    ctaLabel: 'BAYAR SEKARANG',
    ctaUrl: scriptCfg.appUrl + '/dashboard?tab=billing&pay=' + encodeURIComponent(bill.billing_id)
  }, cfg);

  return sendTransactionalEmail({
    recipient: bill.email,
    recipientType: 'CUSTOMER',
    emailType: 'BILLING_REMINDER',
    relatedId: bill.billing_id,
    subject: '[JALENKU INDONESIA] Pengingat (' + rule.label + '): ' + bill.nama_tagihan,
    htmlBody: html,
    scheduledDate: todayWib,
    uniqueKey: uniqueKey
  });
}

function sendOverdueReminder(bill, rule, cfg, todayWib) {
  var scriptCfg = getScriptConfig();
  var uniqueKey = 'REMINDER:' + bill.billing_id + ':' + rule.label + ':' + bill.tanggal_jatuh_tempo;
  if (preventDuplicateEmail(uniqueKey)) return { skipped: true };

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
      { label: 'Nominal', value: 'Rp ' + Number(bill.jumlah_tagihan).toLocaleString('id-ID') },
      { label: 'Tanggal Jatuh Tempo', value: bill.tanggal_jatuh_tempo },
      { label: 'Status', value: 'TERLAMBAT' }
    ],
    ctaLabel: 'BAYAR SEKARANG',
    ctaUrl: scriptCfg.appUrl + '/dashboard?tab=billing&pay=' + encodeURIComponent(bill.billing_id)
  }, cfg);

  return sendTransactionalEmail({
    recipient: bill.email,
    recipientType: 'CUSTOMER',
    emailType: 'BILLING_OVERDUE',
    relatedId: bill.billing_id,
    subject: '[JALENKU INDONESIA] Tagihan TERLAMBAT (' + rule.label + '): ' + bill.billing_id,
    htmlBody: html,
    scheduledDate: todayWib,
    uniqueKey: uniqueKey
  });
}

function processScheduledReminders() {
  var cfg = getEmailSettingsConfig();
  if (!cfg.autoEmailEnabled) return { checked: 0, sent: 0 };

  var bills = syncBillingData();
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
      updateBillingStatus(bill.rowIndex, 'TERLAMBAT');
      bill.status_tagihan = 'TERLAMBAT';
    }

    var rules = cfg.billingScheduleRules || [];
    for (var r = 0; r < rules.length; r++) {
      var rule = rules[r];
      if (!rule.active) continue;
      if (Number(rule.offsetDays) !== offset) continue;

      var ruleMinutes = Number(rule.hour || 8) * 60 + Number(rule.minute || 0);
      if (currentMinutes < ruleMinutes) continue; // Catch-up supported if currentMinutes >= ruleMinutes

      var res = offset > 0
        ? sendOverdueReminder(bill, rule, cfg, nowWib.dateStr)
        : sendBillingReminder(bill, rule, cfg, nowWib.dateStr);

      if (res && res.ok && !res.skipped) {
        sent++;
        // Record in Billing_Reminders sheet
        var ss = getDatabaseSpreadsheet();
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
      }
    }
  }
  return { checked: bills.length, sent: sent };
}

function checkUpcomingBills() {
  var result = processScheduledReminders();
  processEmailQueue();
  return result;
}
