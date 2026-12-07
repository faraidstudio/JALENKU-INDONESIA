/**
 * Code.gs — Endpoint Web App Pusat JALENKU INDONESIA (Email, Billing Scheduler, Sheets & Drive Bridge)
 */

function doGet() {
  return jsonResponse({
    ok: true,
    service: 'JALENKU INDONESIA GAS Service (Email, Billing Scheduler, Sheets & Drive Bridge)',
    timezone: TIMEZONE,
    timestamp: formatWibIso(new Date())
  });
}

function doPost(e) {
  try {
    var rawContents = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    var payload = JSON.parse(rawContents);
    var cfg = getScriptConfig();

    if (!cfg.sharedSecret || payload.secret !== cfg.sharedSecret) {
      return jsonResponse({ ok: false, error: 'Unauthorized: SHARED_SECRET di Script Properties tidak cocok dengan Panel Admin.' });
    }

    var action = String(payload.action || '');

    // Health & Email Actions
    if (action === 'ping') {
      var quota = null;
      var emailPermissionError = '';
      try {
        quota = MailApp.getRemainingDailyQuota();
      } catch (mailErr) {
        emailPermissionError = mailErr && mailErr.message ? mailErr.message : String(mailErr);
      }
      if (emailPermissionError) {
        return jsonResponse({
          ok: false,
          error: 'Izin pengiriman email GAS (MailApp) belum diberikan: ' + emailPermissionError + '. Jalankan fungsi setupDatabase() di Google Apps Script Editor, klik Review Permissions -> Allow, lalu Deploy -> Manage deployments -> Edit -> Version: New version -> Deploy.'
        });
      }
      return jsonResponse({
        ok: true,
        service: 'JALENKU GAS Integrated Service',
        timezone: TIMEZONE,
        remainingDailyEmailQuota: quota,
        workspace: getWorkspaceBridgeConfig()
      });
    }
    if (action === 'sendEmail') {
      return jsonResponse(sendTransactionalEmail(payload));
    }
    if (action === 'sendBatchEmails') {
      return jsonResponse(sendBatchEmails(payload));
    }
    if (action === 'runBillingCheck') {
      return jsonResponse({ ok: true, result: checkUpcomingBills(payload.spreadsheetId) });
    }
    if (action === 'processQueue') {
      return jsonResponse({ ok: true, result: processEmailQueue(payload.spreadsheetId) });
    }

    // Google Sheets & Drive Bridge Actions (Tanpa Service Account GOOGLE_CLIENT_EMAIL / GOOGLE_PRIVATE_KEY)
    if (action === 'getWorkspaceConfig') {
      return jsonResponse(getWorkspaceBridgeConfig());
    }
    if (action === 'saveWorkspaceConfig') {
      return jsonResponse(saveWorkspaceBridgeConfig(payload));
    }
    if (action === 'testSheets') {
      return jsonResponse(testSheetsBridge(payload));
    }
    if (action === 'initDatabase') {
      return jsonResponse(initDatabaseBridge(payload));
    }
    if (action === 'readSheet') {
      return jsonResponse(readSheetBridge(payload));
    }
    if (action === 'readSheetsBatch') {
      return jsonResponse(readSheetsBatchBridge(payload));
    }
    if (action === 'appendRow') {
      return jsonResponse(appendRowBridge(payload));
    }
    if (action === 'appendRowsBatch') {
      return jsonResponse(appendRowsBatchBridge(payload));
    }
    if (action === 'upsertRow') {
      return jsonResponse(upsertRowBridge(payload));
    }
    if (action === 'writeAllRows') {
      return jsonResponse(writeAllRowsBridge(payload));
    }
    if (action === 'syncSheets') {
      return jsonResponse(syncSheetsBridge(payload));
    }
    if (action === 'testDrive') {
      return jsonResponse(testDriveBridge(payload));
    }
    if (action === 'initDriveFolders') {
      return jsonResponse(initDriveFoldersBridge(payload));
    }
    if (action === 'listDriveFiles') {
      return jsonResponse(listDriveFilesBridge(payload));
    }
    if (action === 'uploadDriveFile') {
      return jsonResponse(uploadDriveFileBridge(payload));
    }
    if (action === 'downloadDriveFile') {
      return jsonResponse(downloadDriveFileBridge(payload));
    }
    if (action === 'deleteDriveFile') {
      return jsonResponse(deleteDriveFileBridge(payload));
    }
    if (action === 'notifyPush') {
      return jsonResponse(sendDevicePushWebhook(payload));
    }
    if (action === 'getVapidConfig') {
      return jsonResponse(getVapidConfigBridge(payload));
    }
    if (action === 'saveVapidConfig') {
      return jsonResponse(saveVapidConfigBridge(payload));
    }

    return jsonResponse({ ok: false, error: 'Unknown action: ' + action });
  } catch (err) {
    return jsonResponse({ ok: false, error: err && err.message ? err.message : String(err) });
  }
}

/**
 * Jalankan fungsi ini SEKALI di Google Apps Script Editor
 * untuk memberikan izin Gmail/MailApp, SpreadsheetApp, dan DriveApp
 * serta memastikan sheet dasar dan properti VAPID tersedia.
 */
function setupDatabase() {
  var ss = getDatabaseSpreadsheet();
  var required = ['Billing', 'Email_Logs', 'Email_Queue', 'Billing_Reminders', 'Email_Settings', 'Settings', 'Push_Subscriptions'];
  for (var i = 0; i < required.length; i++) {
    if (!ss.getSheetByName(required[i])) {
      ss.insertSheet(required[i]);
    }
  }
  var rootFolder = getRootDriveFolder();
  ensureDriveSubfoldersMap(rootFolder);
  var quota = MailApp.getRemainingDailyQuota();
  var vapidSync = getVapidConfigBridge({ spreadsheetId: ss.getId(), syncSubjectIfMissing: true });

  return {
    ok: true,
    spreadsheetId: ss.getId(),
    spreadsheetName: ss.getName(),
    rootFolderId: rootFolder.getId(),
    rootFolderName: rootFolder.getName(),
    remainingDailyEmailQuota: quota,
    vapidConfigured: Boolean(vapidSync && vapidSync.publicKey && vapidSync.privateKey),
    vapidSubject: vapidSync ? vapidSync.subject : '',
    message: 'Database Spreadsheet, Folder Drive, izin Gmail/MailApp, dan konfigurasi Web Push GAS siap digunakan.'
  };
}

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
