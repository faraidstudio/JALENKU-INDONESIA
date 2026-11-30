/**
 * Config.gs — Konfigurasi Google Apps Script JALENKU INDONESIA
 * Atur Script Properties di Project Settings > Script Properties:
 * - SHARED_SECRET: Secret yang sama dengan GAS_SHARED_SECRET di aplikasi
 * - APP_URL: URL aplikasi Anda
 * (SPREADSHEET_ID terdeteksi otomatis dari file "JALENKU INDONESIA DATABASE" di Google Drive Anda)
 */

var TIMEZONE = 'Asia/Jakarta';
var DEFAULT_SPREADSHEET_NAME = 'JALENKU INDONESIA DATABASE';

function getScriptConfig() {
  var props = PropertiesService.getScriptProperties();
  return {
    spreadsheetId: props.getProperty('SPREADSHEET_ID') || '',
    sharedSecret: props.getProperty('SHARED_SECRET') || '',
    appUrl: props.getProperty('APP_URL') || 'https://jalenku.vercel.app'
  };
}

function getDatabaseSpreadsheet() {
  var props = PropertiesService.getScriptProperties();
  var ssId = props.getProperty('SPREADSHEET_ID') || '';
  if (ssId) {
    try {
      return SpreadsheetApp.openById(ssId);
    } catch (e) {}
  }

  var files = DriveApp.getFilesByName(DEFAULT_SPREADSHEET_NAME);
  while (files.hasNext()) {
    var file = files.next();
    if (!file.isTrashed() && file.getMimeType() === MimeType.GOOGLE_SHEETS) {
      ssId = file.getId();
      props.setProperty('SPREADSHEET_ID', ssId);
      return SpreadsheetApp.openById(ssId);
    }
  }

  var created = SpreadsheetApp.create(DEFAULT_SPREADSHEET_NAME);
  ssId = created.getId();
  props.setProperty('SPREADSHEET_ID', ssId);
  return created;
}

function getEmailSettingsConfig() {
  var ss = getDatabaseSpreadsheet();
  var sheet = ss.getSheetByName('Email_Settings');
  var defaults = {
    autoEmailEnabled: true,
    customerEmailEnabled: true,
    adminEmailEnabled: true,
    adminEmail: 'admin@jalenku.id',
    senderName: 'JALENKU INDONESIA',
    replyToEmail: 'support@jalenku.id',
    emailLogoUrl: '/assets/aistudio/Jalenku_Chat_Bubble_Logo_fa183cd9.png',
    primaryColor: '#033EDD',
    footerText: 'JALENKU INDONESIA — Pusat Pembelian Produk Digital Murah, Mudah, Cepat, dan Terpercaya.',
    timezone: 'Asia/Jakarta',
    maxRetries: 3,
    billingScheduleRules: [
      { id: 'rule-h7', label: 'H-7', offsetDays: -7, hour: 8, minute: 0, active: true },
      { id: 'rule-h3', label: 'H-3', offsetDays: -3, hour: 8, minute: 0, active: true },
      { id: 'rule-h1', label: 'H-1', offsetDays: -1, hour: 8, minute: 0, active: true },
      { id: 'rule-h0', label: 'Hari H', offsetDays: 0, hour: 8, minute: 0, active: true },
      { id: 'rule-hp1', label: 'H+1', offsetDays: 1, hour: 9, minute: 0, active: true }
    ],
    adminBillingEvents: {
      onCreated: true,
      onUpcoming: true,
      onOverdue: true,
      onPaid: true,
      onCancelled: true
    }
  };

  if (!sheet) return defaults;
  var rows = sheet.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][0]) === 'email_config_json' && rows[i][1]) {
      try {
        var parsed = JSON.parse(String(rows[i][1]));
        for (var k in parsed) {
          if (parsed.hasOwnProperty(k)) defaults[k] = parsed[k];
        }
      } catch (e) {}
    }
  }
  return defaults;
}

function formatWibDateOnly(dateObj) {
  return Utilities.formatDate(dateObj || new Date(), TIMEZONE, 'yyyy-MM-dd');
}

function formatWibIso(dateObj) {
  return Utilities.formatDate(dateObj || new Date(), TIMEZONE, "yyyy-MM-dd'T'HH:mm:ss+07:00");
}

function getWibHourMinute() {
  var str = Utilities.formatDate(new Date(), TIMEZONE, 'HH:mm');
  var parts = str.split(':');
  return {
    hour: parseInt(parts[0], 10),
    minute: parseInt(parts[1], 10),
    dateStr: formatWibDateOnly(new Date())
  };
}
