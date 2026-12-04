/**
 * Config.gs — Konfigurasi Pusat JALENKU INDONESIA (GAS Bridge + Email & Scheduler)
 *
 * Cara atur di Google Apps Script:
 * Project Settings -> Script Properties:
 *   - SHARED_SECRET    : Wajib sama persis dengan GAS Shared Secret di Panel Admin
 *   - APP_URL          : URL website aplikasi Anda (contoh: https://jalenkuindonesia.vercel.app)
 *   - SPREADSHEET_ID   : (Otomatis diisi saat Admin menyimpan ID Spreadsheet di aplikasi)
 *   - ROOT_FOLDER_ID   : (Otomatis diisi saat Admin menyimpan ID Folder Drive di aplikasi)
 *   - VAPID_PUBLIC_KEY : (Otomatis disinkronkan dari aplikasi / Admin Panel untuk Web Push)
 *   - VAPID_PRIVATE_KEY: (Otomatis disinkronkan dari aplikasi / Admin Panel untuk Web Push)
 *   - VAPID_SUBJECT    : (Contoh: mailto:admin@jalenku.id — otomatis terisi jika kosong)
 */

var TIMEZONE = 'Asia/Jakarta';
var DEFAULT_SPREADSHEET_NAME = 'JALENKU INDONESIA DATABASE';
var DEFAULT_ROOT_FOLDER_NAME = 'JALENKU INDONESIA';
var DRIVE_SUBFOLDERS = [
  'Product Images',
  'Category Images',
  'Digital Products',
  'Transaction Documents',
  'Email Assets',
  'Application Assets'
];

function getScriptConfig() {
  var props = PropertiesService.getScriptProperties();
  var all = props.getProperties();
  var rawSsId = String(all.SPREADSHEET_ID || '').trim();
  var rawFolderId = String(all.ROOT_FOLDER_ID || '').trim();
  return {
    spreadsheetId: rawSsId === '__CLEARED__' ? '' : rawSsId,
    spreadsheetCleared: rawSsId === '__CLEARED__',
    rootFolderId: rawFolderId === '__CLEARED__' ? '' : rawFolderId,
    rootFolderCleared: rawFolderId === '__CLEARED__',
    sharedSecret: String(all.SHARED_SECRET || '').trim(),
    appUrl: String(all.APP_URL || 'https://jalenkuindonesia.vercel.app').trim().replace(/\/+$/, ''),
    vapidPublicKey: String(all.VAPID_PUBLIC_KEY || '').trim(),
    vapidPrivateKey: String(all.VAPID_PRIVATE_KEY || '').trim(),
    vapidSubject: String(all.VAPID_SUBJECT || '').trim()
  };
}

function getDatabaseSpreadsheet(overrideId) {
  var props = PropertiesService.getScriptProperties();
  var cleanOverride = String(overrideId || '').trim();
  if (cleanOverride && cleanOverride !== '__CLEARED__') {
    return SpreadsheetApp.openById(cleanOverride);
  }

  var cfg = getScriptConfig();
  if (cfg.spreadsheetCleared && !cleanOverride) {
    throw new Error('ID Spreadsheet sudah dihapus oleh Admin. Masukkan ID Spreadsheet baru di Panel Admin.');
  }
  if (cfg.spreadsheetId) {
    return SpreadsheetApp.openById(cfg.spreadsheetId);
  }

  var files = DriveApp.getFilesByName(DEFAULT_SPREADSHEET_NAME);
  while (files.hasNext()) {
    var file = files.next();
    if (!file.isTrashed() && file.getMimeType() === MimeType.GOOGLE_SHEETS) {
      var foundId = file.getId();
      props.setProperty('SPREADSHEET_ID', foundId);
      return SpreadsheetApp.openById(foundId);
    }
  }

  var created = SpreadsheetApp.create(DEFAULT_SPREADSHEET_NAME);
  props.setProperty('SPREADSHEET_ID', created.getId());
  return created;
}

function getRootDriveFolder(overrideId) {
  var props = PropertiesService.getScriptProperties();
  var cleanOverride = String(overrideId || '').trim();
  if (cleanOverride && cleanOverride !== '__CLEARED__') {
    return DriveApp.getFolderById(cleanOverride);
  }

  var cfg = getScriptConfig();
  if (cfg.rootFolderCleared && !cleanOverride) {
    throw new Error('ID Folder Drive sudah dihapus oleh Admin. Masukkan ID Folder Drive baru di Panel Admin.');
  }
  if (cfg.rootFolderId) {
    return DriveApp.getFolderById(cfg.rootFolderId);
  }

  var folders = DriveApp.getFoldersByName(DEFAULT_ROOT_FOLDER_NAME);
  while (folders.hasNext()) {
    var folder = folders.next();
    if (!folder.isTrashed()) {
      props.setProperty('ROOT_FOLDER_ID', folder.getId());
      return folder;
    }
  }

  var createdFolder = DriveApp.createFolder(DEFAULT_ROOT_FOLDER_NAME);
  props.setProperty('ROOT_FOLDER_ID', createdFolder.getId());
  return createdFolder;
}

function getDefaultEmailSettingsConfig() {
  return {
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
    enabledCustomerTypes: [
      'WELCOME', 'ORDER_CREATED', 'PAYMENT_SUCCESS', 'PAYMENT_PENDING', 'PAYMENT_EXPIRED',
      'PRODUCT_DELIVERED', 'ORDER_COMPLETED', 'ORDER_REFUNDED', 'ORDER_CANCELLED',
      'SUBSCRIPTION_REMINDER', 'RENEWAL_CONFIRMED', 'BILLING_NEW', 'BILLING_REMINDER',
      'BILLING_OVERDUE', 'BILLING_PAID', 'VOUCHER_REDEEMED', 'POINTS_AWARDED', 'ADMIN_MESSAGE', 'TEST_EMAIL'
    ],
    enabledAdminTypes: [
      'NEW_CUSTOMER', 'NEW_ORDER', 'PAYMENT_SUCCESS', 'PAYMENT_FAILED', 'MANUAL_ORDER_REQUIRED',
      'NEW_SUBSCRIPTION', 'SUBSCRIPTION_RENEWED', 'BILLING_NEW', 'BILLING_UPCOMING',
      'BILLING_OVERDUE', 'BILLING_PAID', 'EMAIL_ERROR'
    ],
    billingScheduleRules: [
      { id: 'rule-h14', label: 'H-14', offsetDays: -14, hour: 8, minute: 0, active: false },
      { id: 'rule-h7', label: 'H-7', offsetDays: -7, hour: 8, minute: 0, active: true },
      { id: 'rule-h3', label: 'H-3', offsetDays: -3, hour: 8, minute: 0, active: true },
      { id: 'rule-h1', label: 'H-1', offsetDays: -1, hour: 8, minute: 0, active: true },
      { id: 'rule-h0', label: 'Hari H', offsetDays: 0, hour: 8, minute: 0, active: true },
      { id: 'rule-hp1', label: 'H+1', offsetDays: 1, hour: 9, minute: 0, active: true },
      { id: 'rule-hp3', label: 'H+3', offsetDays: 3, hour: 9, minute: 0, active: false },
      { id: 'rule-hp7', label: 'H+7', offsetDays: 7, hour: 9, minute: 0, active: false }
    ],
    adminBillingEvents: {
      onCreated: true,
      onUpcoming: true,
      onOverdue: true,
      onPaid: true,
      onCancelled: true
    },
    customTemplates: {}
  };
}

function getEmailSettingsConfig(overrideSpreadsheetId) {
  var defaults = getDefaultEmailSettingsConfig();
  try {
    var ss = getDatabaseSpreadsheet(overrideSpreadsheetId);
    var sheet = ss.getSheetByName('Email_Settings');
    if (!sheet) return defaults;
    var rows = sheet.getDataRange().getValues();
    for (var i = 1; i < rows.length; i++) {
      if (String(rows[i][0]) === 'email_config_json' && rows[i][1]) {
        var parsed = JSON.parse(String(rows[i][1]));
        for (var k in parsed) {
          if (Object.prototype.hasOwnProperty.call(parsed, k)) {
            defaults[k] = parsed[k];
          }
        }
      }
    }
  } catch (e) {}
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
