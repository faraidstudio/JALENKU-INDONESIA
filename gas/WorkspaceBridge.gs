/**
 * WorkspaceBridge.gs — Bridge Google Sheets & Google Drive JALENKU INDONESIA via GAS
 * Memungkinkan aplikasi & Vercel membaca/menulis 19 sheet & mengelola 6 folder Drive
 * langsung melalui GAS Web App tanpa memerlukan GOOGLE_CLIENT_EMAIL atau GOOGLE_PRIVATE_KEY.
 */

var PRIVATE_DRIVE_FOLDERS = {
  'Digital Products': true,
  'Transaction Documents': true
};

function extractGoogleIdGas(raw, kind) {
  var str = String(raw || '').trim();
  if (!str) return '';
  if (kind === 'spreadsheet') {
    var m1 = str.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
    if (m1 && m1[1]) return m1[1];
  } else {
    var m2 = str.match(/\/folders\/([a-zA-Z0-9-_]+)/);
    if (m2 && m2[1]) return m2[1];
    var m3 = str.match(/[?&]id=([a-zA-Z0-9-_]+)/);
    if (m3 && m3[1]) return m3[1];
  }
  return str;
}

function normalizeSheetCellValue(val) {
  if (val === null || val === undefined) return '';
  if (val instanceof Date) {
    return Utilities.formatDate(val, TIMEZONE, "yyyy-MM-dd'T'HH:mm:ss+07:00");
  }
  if (typeof val === 'boolean') return val ? 'true' : 'false';
  return String(val);
}

function writeRangeAsText(sheet, values) {
  if (!values || values.length === 0) return;
  var numRows = values.length;
  var numCols = values[0].length;
  if (numCols === 0) return;
  var normalized = [];
  for (var r = 0; r < numRows; r++) {
    var row = [];
    for (var c = 0; c < numCols; c++) {
      var v = values[r][c];
      row.push(v === null || v === undefined ? '' : String(v));
    }
    normalized.push(row);
  }
  var range = sheet.getRange(1, 1, numRows, numCols);
  range.setNumberFormat('@');
  range.setValues(normalized);
}

function getWorkspaceBridgeConfig() {
  var props = PropertiesService.getScriptProperties();
  var rawSs = String(props.getProperty('SPREADSHEET_ID') || '').trim();
  var rawFolder = String(props.getProperty('ROOT_FOLDER_ID') || '').trim();
  return {
    ok: true,
    spreadsheetId: rawSs === '__CLEARED__' ? '' : rawSs,
    rootFolderId: rawFolder === '__CLEARED__' ? '' : rawFolder,
    spreadsheetCleared: rawSs === '__CLEARED__',
    rootFolderCleared: rawFolder === '__CLEARED__',
    updatedAt: String(props.getProperty('WORKSPACE_UPDATED_AT') || '')
  };
}

function saveWorkspaceBridgeConfig(payload) {
  var props = PropertiesService.getScriptProperties();
  var updatedAt = formatWibIso(new Date());

  if (payload.clearedSheet) {
    props.setProperty('SPREADSHEET_ID', '__CLEARED__');
  } else if (payload.spreadsheetId !== undefined) {
    var cleanSs = extractGoogleIdGas(payload.spreadsheetId, 'spreadsheet');
    if (cleanSs) {
      props.setProperty('SPREADSHEET_ID', cleanSs);
    }
  }

  if (payload.clearedFolder) {
    props.setProperty('ROOT_FOLDER_ID', '__CLEARED__');
  } else if (payload.rootFolderId !== undefined) {
    var cleanFolder = extractGoogleIdGas(payload.rootFolderId, 'folder');
    if (cleanFolder) {
      props.setProperty('ROOT_FOLDER_ID', cleanFolder);
    }
  }

  props.setProperty('WORKSPACE_UPDATED_AT', updatedAt);
  return getWorkspaceBridgeConfig();
}

function openExplicitSpreadsheet(spreadsheetId) {
  var id = extractGoogleIdGas(spreadsheetId, 'spreadsheet');
  if (!id) {
    throw new Error('ID Spreadsheet belum diisi di Panel Admin.');
  }
  return SpreadsheetApp.openById(id);
}

function openExplicitFolder(folderId) {
  var id = extractGoogleIdGas(folderId, 'folder');
  if (!id) {
    throw new Error('ID Folder Google Drive belum diisi di Panel Admin.');
  }
  var folder = DriveApp.getFolderById(id);
  if (folder.isTrashed()) {
    throw new Error('Folder Google Drive tersebut berada di Trash/Sampah.');
  }
  return folder;
}

function testSheetsBridge(payload) {
  try {
    var ss = openExplicitSpreadsheet(payload.spreadsheetId);
    var sheets = ss.getSheets().map(function (s) {
      return s.getName();
    });
    return {
      ok: true,
      connected: true,
      spreadsheetId: ss.getId(),
      spreadsheetUrl: ss.getUrl(),
      spreadsheetTitle: ss.getName(),
      sheetCount: sheets.length,
      sheets: sheets
    };
  } catch (err) {
    return {
      ok: false,
      connected: false,
      error: err && err.message ? err.message : String(err)
    };
  }
}

function initDatabaseBridge(payload) {
  var lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    var ss = openExplicitSpreadsheet(payload.spreadsheetId);
    var schema = payload.schema || {};
    var seedSources = payload.seedSources || {};
    var existingSheets = ss.getSheets().map(function (s) {
      return s.getName();
    });
    var existingMap = {};
    for (var i = 0; i < existingSheets.length; i++) {
      existingMap[existingSheets[i]] = true;
    }

    var createdSheets = [];
    var seededDefaults = [];
    var sheetNames = Object.keys(schema);

    for (var idx = 0; idx < sheetNames.length; idx++) {
      var name = sheetNames[idx];
      var headers = schema[name] || [];
      var sheet = ss.getSheetByName(name);
      if (!sheet) {
        sheet = ss.insertSheet(name);
        createdSheets.push(name);
      }

      var lastRow = sheet.getLastRow();
      var seeds = seedSources[name];
      if (seeds && seeds.length > 0 && lastRow <= 1) {
        var table = [headers];
        for (var r = 0; r < seeds.length; r++) {
          table.push(seeds[r]);
        }
        sheet.clearContents();
        writeRangeAsText(sheet, table);
        seededDefaults.push(name);
      } else if (lastRow === 0 && headers.length > 0) {
        writeRangeAsText(sheet, [headers]);
      }
    }

    return {
      ok: true,
      spreadsheetId: ss.getId(),
      createdSheets: createdSheets,
      existingSheets: existingSheets,
      seededDefaults: seededDefaults
    };
  } finally {
    lock.releaseLock();
  }
}

function readSheetBridge(payload) {
  var ss = openExplicitSpreadsheet(payload.spreadsheetId);
  var sheetName = String(payload.sheetName || '');
  var headers = Array.isArray(payload.headers) ? payload.headers : [];
  var sheet = ss.getSheetByName(sheetName);

  if (!sheet) {
    if (payload.schema) {
      initDatabaseBridge({
        spreadsheetId: ss.getId(),
        schema: payload.schema,
        seedSources: payload.seedSources || {}
      });
      sheet = ss.getSheetByName(sheetName);
    } else if (headers.length > 0) {
      sheet = ss.insertSheet(sheetName);
      writeRangeAsText(sheet, [headers]);
    }
  }

  if (!sheet) {
    return { ok: true, values: [] };
  }

  var lastRow = sheet.getLastRow();
  var lastCol = sheet.getLastColumn();
  if (lastRow === 0 || lastCol === 0) {
    return { ok: true, values: [] };
  }

  var raw = sheet.getRange(1, 1, lastRow, lastCol).getValues();
  var values = [];
  for (var r = 0; r < raw.length; r++) {
    var outRow = [];
    for (var c = 0; c < raw[r].length; c++) {
      outRow.push(normalizeSheetCellValue(raw[r][c]));
    }
    values.push(outRow);
  }
  return { ok: true, values: values };
}

function appendRowBridge(payload) {
  var lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    var ss = openExplicitSpreadsheet(payload.spreadsheetId);
    var sheetName = String(payload.sheetName || '');
    var headers = Array.isArray(payload.headers) ? payload.headers : [];
    var row = Array.isArray(payload.row) ? payload.row : [];
    var sheet = ss.getSheetByName(sheetName);

    if (!sheet) {
      sheet = ss.insertSheet(sheetName);
    }
    if (sheet.getLastRow() === 0 && headers.length > 0) {
      writeRangeAsText(sheet, [headers]);
    }

    var targetRow = sheet.getLastRow() + 1;
    var numCols = row.length;
    if (numCols > 0) {
      var strRow = row.map(function (v) {
        return v === null || v === undefined ? '' : String(v);
      });
      var range = sheet.getRange(targetRow, 1, 1, numCols);
      range.setNumberFormat('@');
      range.setValues([strRow]);
    }
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

function writeAllRowsBridge(payload) {
  var lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    var ss = openExplicitSpreadsheet(payload.spreadsheetId);
    var sheetName = String(payload.sheetName || '');
    var values = Array.isArray(payload.values) ? payload.values : [];
    var sheet = ss.getSheetByName(sheetName);
    if (!sheet) {
      sheet = ss.insertSheet(sheetName);
    }
    sheet.clearContents();
    if (values.length > 0 && values[0].length > 0) {
      writeRangeAsText(sheet, values);
    }
    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

function syncSheetsBridge(payload) {
  var lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    var ss = openExplicitSpreadsheet(payload.spreadsheetId);
    var direction = payload.direction === 'pull' ? 'pull' : 'push';
    var schema = payload.schema || {};
    var sheetNames = Object.keys(schema);

    if (direction === 'pull') {
      var sheetsData = {};
      for (var i = 0; i < sheetNames.length; i++) {
        var name = sheetNames[i];
        var sheet = ss.getSheetByName(name);
        if (!sheet) {
          sheet = ss.insertSheet(name);
          if (schema[name] && schema[name].length > 0) {
            writeRangeAsText(sheet, [schema[name]]);
          }
          sheetsData[name] = [schema[name] || []];
          continue;
        }
        var lastRow = sheet.getLastRow();
        var lastCol = sheet.getLastColumn();
        if (lastRow === 0 || lastCol === 0) {
          sheetsData[name] = [];
          continue;
        }
        var raw = sheet.getRange(1, 1, lastRow, lastCol).getValues();
        var out = [];
        for (var r = 0; r < raw.length; r++) {
          var rowOut = [];
          for (var c = 0; c < raw[r].length; c++) {
            rowOut.push(normalizeSheetCellValue(raw[r][c]));
          }
          out.push(rowOut);
        }
        sheetsData[name] = out;
      }
      return {
        ok: true,
        direction: 'pull',
        spreadsheetId: ss.getId(),
        syncedSheets: sheetNames.length,
        sheetsData: sheetsData
      };
    }

    // push mode
    var pushData = payload.sheetsData || {};
    for (var j = 0; j < sheetNames.length; j++) {
      var sName = sheetNames[j];
      var s = ss.getSheetByName(sName);
      if (!s) {
        s = ss.insertSheet(sName);
      }
      var vals = pushData[sName] || [schema[sName] || []];
      s.clearContents();
      if (vals.length > 0 && vals[0].length > 0) {
        writeRangeAsText(s, vals);
      }
    }

    return {
      ok: true,
      direction: 'push',
      spreadsheetId: ss.getId(),
      syncedSheets: sheetNames.length
    };
  } finally {
    lock.releaseLock();
  }
}

function testDriveBridge(payload) {
  try {
    var folder = openExplicitFolder(payload.rootFolderId);
    return {
      ok: true,
      connected: true,
      rootFolderId: folder.getId(),
      rootFolderName: folder.getName(),
      rootFolderUrl: 'https://drive.google.com/drive/folders/' + folder.getId()
    };
  } catch (err) {
    return {
      ok: false,
      connected: false,
      error: err && err.message ? err.message : String(err)
    };
  }
}

function ensureDriveSubfoldersMap(rootFolder) {
  var existingByName = {};
  var foldersIter = rootFolder.getFolders();
  while (foldersIter.hasNext()) {
    var sub = foldersIter.next();
    if (!sub.isTrashed()) {
      existingByName[sub.getName()] = sub;
    }
  }

  var folderMap = {};
  for (var i = 0; i < DRIVE_SUBFOLDERS.length; i++) {
    var name = DRIVE_SUBFOLDERS[i];
    var target = existingByName[name];
    if (!target) {
      target = rootFolder.createFolder(name);
    }
    folderMap[name] = target;
  }
  return folderMap;
}

function initDriveFoldersBridge(payload) {
  var lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    var rootFolder = openExplicitFolder(payload.rootFolderId);
    var map = ensureDriveSubfoldersMap(rootFolder);
    var ids = {};
    for (var k in map) {
      if (Object.prototype.hasOwnProperty.call(map, k)) {
        ids[k] = map[k].getId();
      }
    }
    return {
      ok: true,
      rootFolderId: rootFolder.getId(),
      folders: ids
    };
  } finally {
    lock.releaseLock();
  }
}

function listDriveFilesBridge(payload) {
  var rootFolder = openExplicitFolder(payload.rootFolderId);
  var map = ensureDriveSubfoldersMap(rootFolder);
  var filesList = [];

  for (var i = 0; i < DRIVE_SUBFOLDERS.length; i++) {
    var folderName = DRIVE_SUBFOLDERS[i];
    var folder = map[folderName];
    if (!folder) continue;
    var isPublic = !PRIVATE_DRIVE_FOLDERS[folderName];
    var filesIter = folder.getFiles();
    while (filesIter.hasNext()) {
      var f = filesIter.next();
      if (f.isTrashed()) continue;
      var fileId = f.getId();
      filesList.push({
        id: fileId,
        name: f.getName(),
        folder: folderName,
        mimeType: f.getMimeType() || 'application/octet-stream',
        size: f.getSize() || 0,
        url: isPublic
          ? 'https://drive.google.com/uc?export=view&id=' + encodeURIComponent(fileId)
          : '/api/admin/drive/file/' + encodeURIComponent(fileId),
        isPublic: isPublic,
        createdTime: f.getDateCreated ? formatWibIso(f.getDateCreated()) : ''
      });
    }
  }

  return { ok: true, files: filesList };
}

function uploadDriveFileBridge(payload) {
  var lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    var rootFolder = openExplicitFolder(payload.rootFolderId);
    var map = ensureDriveSubfoldersMap(rootFolder);
    var folderName = String(payload.folderName || 'Product Images');
    var targetFolder = map[folderName] || rootFolder;
    var isPublic = !PRIVATE_DRIVE_FOLDERS[folderName];

    var bytes = Utilities.base64Decode(String(payload.base64Data || ''));
    var blob = Utilities.newBlob(
      bytes,
      String(payload.mimeType || 'application/octet-stream'),
      String(payload.fileName || 'upload.bin')
    );

    var created = targetFolder.createFile(blob);
    if (isPublic) {
      created.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    }

    var fileId = created.getId();
    return {
      ok: true,
      file: {
        id: fileId,
        name: created.getName(),
        folder: folderName,
        mimeType: created.getMimeType() || String(payload.mimeType || 'application/octet-stream'),
        size: created.getSize() || bytes.length,
        url: isPublic
          ? 'https://drive.google.com/uc?export=view&id=' + encodeURIComponent(fileId)
          : '/api/admin/drive/file/' + encodeURIComponent(fileId),
        isPublic: isPublic,
        createdTime: formatWibIso(new Date())
      }
    };
  } finally {
    lock.releaseLock();
  }
}

function downloadDriveFileBridge(payload) {
  var fileId = String(payload.fileId || '').trim();
  if (!fileId) {
    throw new Error('ID file tidak valid.');
  }
  var file = DriveApp.getFileById(fileId);
  var blob = file.getBlob();
  return {
    ok: true,
    name: file.getName() || 'file',
    mimeType: blob.getContentType() || file.getMimeType() || 'application/octet-stream',
    base64Data: Utilities.base64Encode(blob.getBytes())
  };
}

function deleteDriveFileBridge(payload) {
  var fileId = String(payload.fileId || '').trim();
  if (!fileId) {
    throw new Error('ID file tidak valid.');
  }
  var file = DriveApp.getFileById(fileId);
  file.setTrashed(true);
  return { ok: true };
}
