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

function getBillingMetadataMapGas(overrideSpreadsheetId) {
  var ss = getDatabaseSpreadsheet(overrideSpreadsheetId);
  var sheet = ss.getSheetByName('Settings');
  if (!sheet || sheet.getLastRow() <= 1) return {};
  var rows = readNormalizedSheetValues(sheet);
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][0] || '').trim() === 'billing_metadata_json') {
      try {
        var parsed = JSON.parse(String(rows[i][1] || '{}'));
        return parsed && typeof parsed === 'object' ? parsed : {};
      } catch (e) {
        return {};
      }
    }
  }
  return {};
}

function getProductSlugMapGas(overrideSpreadsheetId) {
  var ss = getDatabaseSpreadsheet(overrideSpreadsheetId);
  var sheet = ss.getSheetByName('Products');
  var map = {};
  if (!sheet || sheet.getLastRow() <= 1) return map;
  var rows = readNormalizedSheetValues(sheet);
  for (var i = 1; i < rows.length; i++) {
    var pid = String(rows[i][0] || '').trim();
    var pslug = String(rows[i][2] || '').trim();
    var pname = String(rows[i][1] || '').trim();
    if (pid) map[pid] = { slug: pslug || pid, name: pname };
  }
  return map;
}

function resolveBillingCtaGas(bill, scriptCfg, prodMap) {
  var baseUrl = String(scriptCfg.appUrl || '').replace(/\/+$/, '');
  var prod = bill.product_id && prodMap[bill.product_id] ? prodMap[bill.product_id] : null;
  var slugOrId = (prod && prod.slug) || bill.product_slug || bill.product_id || '';
  if (slugOrId) {
    return {
      ctaLabel: 'Perpanjang Sekarang',
      ctaUrl: baseUrl + '/products/' + encodeURIComponent(slugOrId)
    };
  }
  return {
    ctaLabel: 'Bayar Sekarang',
    ctaUrl: baseUrl + '/dashboard?tab=billing&pay=' + encodeURIComponent(bill.billing_id)
  };
}

function syncBillingData(overrideSpreadsheetId) {
  var ss = getDatabaseSpreadsheet(overrideSpreadsheetId);
  var sheet = ss.getSheetByName('Billing');
  if (!sheet) return [];
  var rows = sheet.getDataRange().getValues();
  if (rows.length <= 1) return [];
  var metaMap = getBillingMetadataMapGas(overrideSpreadsheetId);
  var prodMap = getProductSlugMapGas(overrideSpreadsheetId);
  var list = [];
  for (var i = 1; i < rows.length; i++) {
    var dueVal = rows[i][9];
    var dueStr = dueVal instanceof Date
      ? Utilities.formatDate(dueVal, TIMEZONE, 'yyyy-MM-dd')
      : String(dueVal || '').trim().slice(0, 10);
    var billingId = String(rows[i][0] || '');
    var meta = metaMap[billingId] || {};
    var pid = String(meta.product_id || '');
    var prod = pid && prodMap[pid] ? prodMap[pid] : null;
    list.push({
      rowIndex: i + 1,
      billing_id: billingId,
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
      keterangan: String(rows[i][12] || ''),
      product_id: pid,
      product_slug: String(meta.product_slug || (prod && prod.slug) || ''),
      product_name: String(meta.product_name || (prod && prod.name) || ''),
      waktu_jatuh_tempo: String(meta.waktu_jatuh_tempo || '08:00'),
      reminder_offset_days: meta.reminder_offset_days !== undefined ? Number(meta.reminder_offset_days) : undefined,
      use_custom_schedule: Boolean(meta.use_custom_schedule)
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

function sendBillingReminder(bill, rule, cfg, todayWib, overrideSpreadsheetId, prodMap) {
  var scriptCfg = getScriptConfig();
  var dueTime = String(bill.waktu_jatuh_tempo || '08:00');
  var dueDisplay = bill.tanggal_jatuh_tempo + ' pukul ' + dueTime + ' WIB';
  var uniqueKey = 'REMINDER:' + bill.billing_id + ':' + rule.label + ':' + bill.tanggal_jatuh_tempo + ':' + dueTime;
  if (preventDuplicateEmail(uniqueKey, overrideSpreadsheetId)) return { skipped: true };

  var cta = resolveBillingCtaGas(bill, scriptCfg, prodMap || {});
  var html = buildBillingEmailHtml({
    title: rule.offsetDays === 0 ? 'Tagihan Jatuh Tempo Hari Ini' : 'Pengingat Perpanjangan Langganan (' + rule.label + ')',
    recipientName: bill.nama_pelanggan,
    bodyLines: [
      'Langganan Anda untuk ' + bill.nama_tagihan + ' akan jatuh tempo pada ' + dueDisplay + '.',
      bill.product_name || bill.product_id
        ? 'Klik tombol Perpanjang Sekarang di bawah untuk langsung menuju halaman produk ' + (bill.product_name || bill.nama_tagihan) + '.'
        : 'Silakan selesaikan pembayaran tepat waktu agar layanan Anda tetap aktif.'
    ],
    details: [
      { label: 'Nomor Tagihan', value: bill.billing_id },
      { label: 'Produk / Layanan', value: bill.product_name || bill.nama_tagihan },
      { label: 'Nominal', value: formatRupiahGas(bill.jumlah_tagihan) },
      { label: 'Jatuh Tempo', value: dueDisplay },
      { label: 'Status', value: bill.status_tagihan }
    ],
    ctaLabel: cta.ctaLabel,
    ctaUrl: cta.ctaUrl
  }, cfg);

  return sendTransactionalEmail({
    spreadsheetId: overrideSpreadsheetId || '',
    recipient: bill.email,
    recipientType: 'CUSTOMER',
    emailType: 'BILLING_REMINDER',
    relatedId: bill.billing_id,
    recipientName: bill.nama_pelanggan,
    subject: 'Jalenku Indonesia — Pengingat Perpanjangan (' + rule.label + '): ' + bill.nama_tagihan,
    htmlBody: html,
    scheduledDate: todayWib,
    uniqueKey: uniqueKey,
    enqueueOnFailure: true
  });
}

function sendOverdueReminder(bill, rule, cfg, todayWib, overrideSpreadsheetId, prodMap) {
  var scriptCfg = getScriptConfig();
  var dueTime = String(bill.waktu_jatuh_tempo || '08:00');
  var dueDisplay = bill.tanggal_jatuh_tempo + ' pukul ' + dueTime + ' WIB';
  var uniqueKey = 'REMINDER:' + bill.billing_id + ':' + rule.label + ':' + bill.tanggal_jatuh_tempo + ':' + dueTime;
  if (preventDuplicateEmail(uniqueKey, overrideSpreadsheetId)) return { skipped: true };

  var cta = resolveBillingCtaGas(bill, scriptCfg, prodMap || {});
  var html = buildBillingEmailHtml({
    title: 'Pemberitahuan Tagihan Melewati Jatuh Tempo (' + rule.label + ')',
    recipientName: bill.nama_pelanggan,
    bodyLines: [
      'Tagihan langganan Anda untuk ' + bill.nama_tagihan + ' telah melewati jatuh tempo (' + dueDisplay + ').',
      bill.product_name || bill.product_id
        ? 'Klik tombol Perpanjang Sekarang di bawah untuk langsung memperpanjang produk Anda.'
        : 'Mohon segera melakukan pembayaran.'
    ],
    details: [
      { label: 'Nomor Tagihan', value: bill.billing_id },
      { label: 'Produk / Layanan', value: bill.product_name || bill.nama_tagihan },
      { label: 'Nominal', value: formatRupiahGas(bill.jumlah_tagihan) },
      { label: 'Jatuh Tempo', value: dueDisplay },
      { label: 'Status', value: 'Melewati Jatuh Tempo' }
    ],
    ctaLabel: cta.ctaLabel,
    ctaUrl: cta.ctaUrl
  }, cfg);

  return sendTransactionalEmail({
    spreadsheetId: overrideSpreadsheetId || '',
    recipient: bill.email,
    recipientType: 'CUSTOMER',
    emailType: 'BILLING_OVERDUE',
    relatedId: bill.billing_id,
    recipientName: bill.nama_pelanggan,
    subject: 'Jalenku Indonesia - Tagihan Melewati Jatuh Tempo (' + rule.label + '): ' + bill.billing_id,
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

  var dueTime = String(bill.waktu_jatuh_tempo || '08:00');
  var dueDisplay = bill.tanggal_jatuh_tempo + ' pukul ' + dueTime + ' WIB';
  var uniqueKey = 'ADMIN_REMINDER:' + bill.billing_id + ':' + rule.label + ':' + bill.tanggal_jatuh_tempo + ':' + dueTime;
  if (preventDuplicateEmail(uniqueKey, overrideSpreadsheetId)) return { skipped: true };

  var scriptCfg = getScriptConfig();
  return sendTransactionalEmail({
    spreadsheetId: overrideSpreadsheetId || '',
    recipient: cfg.adminEmail,
    recipientType: 'ADMIN',
    emailType: isOverdue ? 'BILLING_OVERDUE' : 'BILLING_UPCOMING',
    relatedId: bill.billing_id,
    subject: isOverdue
      ? 'Admin Jalenku Indonesia — Tagihan Terlambat (' + rule.label + '): ' + bill.billing_id
      : 'Admin Jalenku Indonesia — Pengingat Tagihan (' + rule.label + '): ' + bill.billing_id,
    title: isOverdue ? 'Tagihan Pelanggan Melewati Jatuh Tempo' : 'Tagihan Pelanggan Mendekati Jatuh Tempo',
    recipientName: 'Admin JALENKU',
    bodyLines: [
      'Pelanggan ' + bill.nama_pelanggan + ' (' + bill.email + ') memiliki tagihan ' + bill.nama_tagihan +
        (isOverdue ? ' yang berstatus TERLAMBAT.' : ' yang akan jatuh tempo pada ' + dueDisplay + '.')
    ],
    details: [
      { label: 'Nomor Tagihan', value: bill.billing_id },
      { label: 'Pelanggan', value: bill.nama_pelanggan + ' (' + bill.email + ')' },
      { label: 'Produk / Layanan', value: bill.product_name || bill.nama_tagihan },
      { label: 'Nominal', value: formatRupiahGas(bill.jumlah_tagihan) },
      { label: 'Jatuh Tempo', value: dueDisplay },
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
  var prodMap = getProductSlugMapGas(overrideSpreadsheetId);
  var nowWib = getWibHourMinute();
  var currentMinutes = nowWib.hour * 60 + nowWib.minute;
  var sent = 0;

  for (var i = 0; i < bills.length; i++) {
    var bill = bills[i];
    if (bill.status_tagihan === 'LUNAS' || bill.status_tagihan === 'DIBATALKAN' || bill.status_tagihan === 'DRAFT') {
      continue;
    }
    if (!bill.email || !bill.tanggal_jatuh_tempo) continue;

    var dueParts = String(bill.waktu_jatuh_tempo || '08:00').split(':');
    var dueHour = Number(dueParts[0] || 8);
    var dueMinute = Number(dueParts[1] || 0);
    var dueMinutes = dueHour * 60 + dueMinute;

    var offset = diffDaysFromDueWib(bill.tanggal_jatuh_tempo, nowWib.dateStr);
    if ((offset > 0 || (offset === 0 && currentMinutes > dueMinutes)) && bill.status_tagihan !== 'TERLAMBAT') {
      updateBillingStatus(bill.rowIndex, 'TERLAMBAT', overrideSpreadsheetId);
      bill.status_tagihan = 'TERLAMBAT';
    }

    var globalRules = cfg.billingScheduleRules || [];
    var rules = [];
    if (bill.use_custom_schedule || bill.reminder_offset_days !== undefined) {
      var daysBefore = Math.max(0, Number(bill.reminder_offset_days !== undefined ? bill.reminder_offset_days : 7));
      rules.push({
        id: 'custom-' + bill.billing_id,
        label: daysBefore === 0 ? 'Hari H' : 'H-' + daysBefore,
        offsetDays: -daysBefore,
        hour: dueHour,
        minute: dueMinute,
        active: true
      });
      for (var g = 0; g < globalRules.length; g++) {
        if (globalRules[g].active && Number(globalRules[g].offsetDays) > 0) {
          rules.push(globalRules[g]);
        }
      }
    } else {
      rules = globalRules;
    }

    for (var r = 0; r < rules.length; r++) {
      var rule = rules[r];
      if (!rule.active) continue;
      if (Number(rule.offsetDays) !== offset) continue;

      var ruleHour = (rule.hour !== undefined && rule.hour !== null && rule.hour !== '') ? Number(rule.hour) : 8;
      var ruleMinute = (rule.minute !== undefined && rule.minute !== null && rule.minute !== '') ? Number(rule.minute) : 0;
      if (isNaN(ruleHour)) ruleHour = 8;
      if (isNaN(ruleMinute)) ruleMinute = 0;
      var ruleMinutes = ruleHour * 60 + ruleMinute;
      if (currentMinutes < ruleMinutes) continue;

      var paddedTime = ('0' + Math.max(0, Math.min(23, Math.floor(ruleHour)))).slice(-2) + ':' + ('0' + Math.max(0, Math.min(59, Math.floor(ruleMinute)))).slice(-2);
      var isOverdue = offset > 0;
      var res = isOverdue
        ? sendOverdueReminder(bill, rule, cfg, nowWib.dateStr, overrideSpreadsheetId, prodMap)
        : sendBillingReminder(bill, rule, cfg, nowWib.dateStr, overrideSpreadsheetId, prodMap);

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
                paddedTime,
                'SENT',
                res.emailId || '',
                'REMINDER:' + bill.billing_id + ':' + rule.label + ':' + bill.tanggal_jatuh_tempo + ':' + String(bill.waktu_jatuh_tempo || '08:00')
              ]);
            }
          } catch (e) {}
        }

        if (!res.skipped) {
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
