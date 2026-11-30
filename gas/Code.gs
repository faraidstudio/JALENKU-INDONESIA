/**
 * Code.gs — Web App Endpoint JALENKU INDONESIA GAS Email & Scheduler Service
 */

function doPost(e) {
  try {
    var payload = JSON.parse(e.postData.contents || '{}');
    var cfg = getScriptConfig();

    if (!cfg.sharedSecret || payload.secret !== cfg.sharedSecret) {
      return jsonResponse({ ok: false, error: 'Unauthorized: invalid shared secret' });
    }

    var action = String(payload.action || '');
    if (action === 'ping') {
      return jsonResponse({ ok: true, service: 'JALENKU GAS Email & Billing Scheduler', timezone: TIMEZONE });
    }

    if (action === 'sendEmail') {
      var res = sendTransactionalEmail(payload);
      return jsonResponse(res);
    }

    if (action === 'runBillingCheck') {
      var schedRes = checkUpcomingBills();
      return jsonResponse({ ok: true, result: schedRes });
    }

    if (action === 'processQueue') {
      var qRes = processEmailQueue();
      return jsonResponse({ ok: true, result: qRes });
    }

    return jsonResponse({ ok: false, error: 'Unknown action: ' + action });
  } catch (err) {
    return jsonResponse({ ok: false, error: err && err.message ? err.message : String(err) });
  }
}

function setupDatabase() {
  var ss = getDatabaseSpreadsheet();
  var required = ['Billing', 'Email_Logs', 'Email_Queue', 'Billing_Reminders', 'Email_Settings'];
  for (var i = 0; i < required.length; i++) {
    if (!ss.getSheetByName(required[i])) {
      ss.insertSheet(required[i]);
    }
  }
  return { ok: true, message: 'Sheet dasar GAS terverifikasi.' };
}

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
