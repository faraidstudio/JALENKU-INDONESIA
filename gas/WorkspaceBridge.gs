/**
 * WorkspaceBridge.gs — Bridge Google Sheets & Google Drive JALENKU INDONESIA via GAS
 * Dioptimalkan dengan CacheService (baca kilat tanpa buka ulang Spreadsheet pada cache hit),
 * batch read, single-row upsert, dan folder ID caching.
 */

var PRIVATE_DRIVE_FOLDERS = {
  'Digital Products': true,
  'Transaction Documents': true
};

var GAS_SHEET_CACHE_TTL_SEC = 60;
var GAS_MAX_CACHE_VALUE_CHARS = 85000;
var GAS_MAX_CACHE_CHUNKS = 12;
var GAS_RAM_SHEET_CACHE = {};

function gasSheetCacheKey(ssId, sheetName) {
  return 'JLKS:' + String(ssId || '') + ':' + String(sheetName || '');
}

function getGasSheetCached(ssId, sheetName) {
  var key = gasSheetCacheKey(ssId, sheetName);
  if (Object.prototype.hasOwnProperty.call(GAS_RAM_SHEET_CACHE, key)) {
    return GAS_RAM_SHEET_CACHE[key];
  }
  try {
    var cache = CacheService.getScriptCache();
    var metaRaw = cache.get(key + ':M');
    if (metaRaw) {
      var chunkCount = Number(metaRaw);
      if (chunkCount > 0 && chunkCount <= GAS_MAX_CACHE_CHUNKS) {
        var chunkKeys = [];
        for (var i = 0; i < chunkCount; i++) {
          chunkKeys.push(key + ':C' + i);
        }
        var map = cache.getAll(chunkKeys);
        var parts = [];
        for (var j = 0; j < chunkCount; j++) {
          var part = map[chunkKeys[j]];
          if (part === undefined || part === null) return null;
          parts.push(part);
        }
        var parsedChunked = JSON.parse(parts.join(''));
        GAS_RAM_SHEET_CACHE[key] = parsedChunked;
        return parsedChunked;
      }
    }
    var direct = cache.get(key);
    if (direct) {
      var parsed = JSON.parse(direct);
      GAS_RAM_SHEET_CACHE[key] = parsed;
      return parsed;
    }
  } catch (e) {}
  return null;
}

function getGasSheetsBatchCached(ssId, cleanNames) {
  var sheetsData = {};
  var missing = [];
  var cache = CacheService.getScriptCache();
  var singleKeys = [];
  var metaKeys = [];
  var pendingNames = [];

  for (var i = 0; i < cleanNames.length; i++) {
    var name = cleanNames[i];
    var key = gasSheetCacheKey(ssId, name);
    if (Object.prototype.hasOwnProperty.call(GAS_RAM_SHEET_CACHE, key)) {
      sheetsData[name] = GAS_RAM_SHEET_CACHE[key];
      continue;
    }
    pendingNames.push(name);
    singleKeys.push(key);
    metaKeys.push(key + ':M');
  }

  if (pendingNames.length === 0) {
    return { sheetsData: sheetsData, missing: [] };
  }

  try {
    var cachedMap = cache.getAll(singleKeys.concat(metaKeys));
    var chunkedFetchNames = [];
    var allChunkKeys = [];

    for (var j = 0; j < pendingNames.length; j++) {
      var pName = pendingNames[j];
      var pKey = gasSheetCacheKey(ssId, pName);
      var directHit = cachedMap[pKey];
      if (directHit) {
        var parsedDirect = JSON.parse(directHit);
        GAS_RAM_SHEET_CACHE[pKey] = parsedDirect;
        sheetsData[pName] = parsedDirect;
        continue;
      }
      var metaHit = cachedMap[pKey + ':M'];
      var chunkCount = metaHit ? Number(metaHit) : 0;
      if (chunkCount > 0 && chunkCount <= GAS_MAX_CACHE_CHUNKS) {
        chunkedFetchNames.push({ name: pName, key: pKey, count: chunkCount });
        for (var c = 0; c < chunkCount; c++) {
          allChunkKeys.push(pKey + ':C' + c);
        }
      } else {
        missing.push(pName);
      }
    }

    if (chunkedFetchNames.length > 0) {
      var chunksMap = cache.getAll(allChunkKeys);
      for (var k = 0; k < chunkedFetchNames.length; k++) {
        var item = chunkedFetchNames[k];
        var parts = [];
        var okAll = true;
        for (var ci = 0; ci < item.count; ci++) {
          var part = chunksMap[item.key + ':C' + ci];
          if (part === undefined || part === null) {
            okAll = false;
            break;
          }
          parts.push(part);
        }
        if (okAll) {
          var parsedChunks = JSON.parse(parts.join(''));
          GAS_RAM_SHEET_CACHE[item.key] = parsedChunks;
          sheetsData[item.name] = parsedChunks;
        } else {
          missing.push(item.name);
        }
      }
    }
  } catch (e) {
    return { sheetsData: {}, missing: cleanNames.slice() };
  }

  return { sheetsData: sheetsData, missing: missing };
}

function buildGasCacheEntries(ssId, sheetName, values) {
  var entries = {};
  var key = gasSheetCacheKey(ssId, sheetName);
  GAS_RAM_SHEET_CACHE[key] = values;
  try {
    var json = JSON.stringify(values);
    if (json.length <= GAS_MAX_CACHE_VALUE_CHARS) {
      entries[key] = json;
      return entries;
    }
    var chunkCount = Math.ceil(json.length / GAS_MAX_CACHE_VALUE_CHARS);
    if (chunkCount <= GAS_MAX_CACHE_CHUNKS) {
      entries[key + ':M'] = String(chunkCount);
      for (var i = 0; i < chunkCount; i++) {
        entries[key + ':C' + i] = json.slice(i * GAS_MAX_CACHE_VALUE_CHARS, (i + 1) * GAS_MAX_CACHE_VALUE_CHARS);
      }
    }
  } catch (e) {}
  return entries;
}

function putGasSheetCached(ssId, sheetName, values) {
  var entries = buildGasCacheEntries(ssId, sheetName, values);
  try {
    if (Object.keys(entries).length > 0) {
      CacheService.getScriptCache().putAll(entries, GAS_SHEET_CACHE_TTL_SEC);
    }
  } catch (e) {}
}

function invalidateGasSheetCache(ssId, sheetNames) {
  if (!ssId || !sheetNames || !sheetNames.length) return;
  try {
    var cache = CacheService.getScriptCache();
    var keys = [];
    for (var i = 0; i < sheetNames.length; i++) {
      var key = gasSheetCacheKey(ssId, sheetNames[i]);
      delete GAS_RAM_SHEET_CACHE[key];
      keys.push(key, key + ':M');
      for (var c = 0; c < GAS_MAX_CACHE_CHUNKS; c++) {
        keys.push(key + ':C' + c);
      }
    }
    cache.removeAll(keys);
  } catch (e) {}
}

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
  var t = typeof val;
  if (t === 'string') return val;
  if (t === 'number') return String(val);
  if (t === 'boolean') return val ? 'true' : 'false';
  if (val === null || val === undefined) return '';
  if (val instanceof Date) {
    return Utilities.formatDate(val, TIMEZONE, "yyyy-MM-dd'T'HH:mm:ss+07:00");
  }
  return String(val);
}

function readNormalizedSheetValues(sheet) {
  var lastRow = sheet.getLastRow();
  if (lastRow === 0) return [];
  var lastCol = sheet.getLastColumn();
  if (lastCol === 0) return [];

  var raw = sheet.getRange(1, 1, lastRow, lastCol).getValues();
  if (!raw || raw.length === 0 || (raw.length === 1 && raw[0].length === 1 && raw[0][0] === '')) {
    return [];
  }
  var values = [];
  for (var r = 0; r < raw.length; r++) {
    var row = raw[r];
    var outRow = [];
    for (var c = 0; c < row.length; c++) {
      var cell = row[c];
      outRow.push(typeof cell === 'string' ? cell : normalizeSheetCellValue(cell));
    }
    values.push(outRow);
  }
  return values;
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
  var all = props.getProperties();
  var rawSs = String(all.SPREADSHEET_ID || '').trim();
  var rawFolder = String(all.ROOT_FOLDER_ID || '').trim();
  var sheetCleared = rawSs === '__CLEARED__';
  var folderCleared = rawFolder === '__CLEARED__';
  var resolvedSs = sheetCleared ? '' : rawSs;
  var resolvedFolder = folderCleared ? '' : rawFolder;

  if (!sheetCleared && !resolvedSs && typeof DEFAULT_SPREADSHEET_NAME !== 'undefined') {
    try {
      var ssFiles = DriveApp.getFilesByName(DEFAULT_SPREADSHEET_NAME);
      while (ssFiles.hasNext()) {
        var f = ssFiles.next();
        if (!f.isTrashed() && f.getMimeType() === MimeType.GOOGLE_SHEETS) {
          resolvedSs = f.getId();
          props.setProperty('SPREADSHEET_ID', resolvedSs);
          break;
        }
      }
    } catch (e) {}
  }

  if (!folderCleared && !resolvedFolder && typeof DEFAULT_ROOT_FOLDER_NAME !== 'undefined') {
    try {
      var folders = DriveApp.getFoldersByName(DEFAULT_ROOT_FOLDER_NAME);
      while (folders.hasNext()) {
        var fd = folders.next();
        if (!fd.isTrashed()) {
          resolvedFolder = fd.getId();
          props.setProperty('ROOT_FOLDER_ID', resolvedFolder);
          break;
        }
      }
    } catch (e) {}
  }

  return {
    ok: true,
    spreadsheetId: resolvedSs,
    rootFolderId: resolvedFolder,
    spreadsheetCleared: sheetCleared,
    rootFolderCleared: folderCleared,
    updatedAt: String(all.WORKSPACE_UPDATED_AT || '')
  };
}

function saveWorkspaceBridgeConfig(payload) {
  var props = PropertiesService.getScriptProperties();
  var updatedAt = formatWibIso(new Date());
  var updates = { WORKSPACE_UPDATED_AT: updatedAt };

  if (payload.clearedSheet) {
    updates.SPREADSHEET_ID = '__CLEARED__';
  } else if (payload.spreadsheetId !== undefined) {
    var cleanSs = extractGoogleIdGas(payload.spreadsheetId, 'spreadsheet');
    if (cleanSs) {
      updates.SPREADSHEET_ID = cleanSs;
    }
  }

  if (payload.clearedFolder) {
    updates.ROOT_FOLDER_ID = '__CLEARED__';
  } else if (payload.rootFolderId !== undefined) {
    var cleanFolder = extractGoogleIdGas(payload.rootFolderId, 'folder');
    if (cleanFolder) {
      updates.ROOT_FOLDER_ID = cleanFolder;
    }
  }

  props.setProperties(updates, false);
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
    var allSheets = ss.getSheets();
    var sheetByName = {};
    var existingSheets = [];
    for (var i = 0; i < allSheets.length; i++) {
      var title = allSheets[i].getName();
      existingSheets.push(title);
      sheetByName[title] = allSheets[i];
    }

    var createdSheets = [];
    var seededDefaults = [];
    var sheetNames = Object.keys(schema);

    for (var idx = 0; idx < sheetNames.length; idx++) {
      var name = sheetNames[idx];
      var headers = schema[name] || [];
      var sheet = sheetByName[name];
      if (!sheet) {
        sheet = ss.insertSheet(name);
        sheetByName[name] = sheet;
        createdSheets.push(name);
      }

      var lastRow = sheet.getLastRow();
      var seeds = seedSources[name];
      if (seeds && seeds.length > 0 && lastRow <= 1) {
        var table = [headers];
        for (var r = 0; r < seeds.length; r++) {
          table.push(seeds[r]);
        }
        if (lastRow > 0) sheet.clearContents();
        writeRangeAsText(sheet, table);
        seededDefaults.push(name);
      } else if (lastRow === 0 && headers.length > 0) {
        writeRangeAsText(sheet, [headers]);
      }
    }

    invalidateGasSheetCache(ss.getId(), sheetNames);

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
  var ssId = extractGoogleIdGas(payload.spreadsheetId, 'spreadsheet');
  var sheetName = String(payload.sheetName || '');
  if (!ssId) {
    throw new Error('ID Spreadsheet belum diisi di Panel Admin.');
  }

  var cachedValues = getGasSheetCached(ssId, sheetName);
  if (cachedValues !== null) {
    return { ok: true, values: cachedValues, fromGasCache: true };
  }

  var ss = openExplicitSpreadsheet(ssId);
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
    } else if (payload.requireInitIfMissing) {
      return { ok: true, needsInit: true, missingSheet: sheetName };
    } else if (headers.length > 0) {
      sheet = ss.insertSheet(sheetName);
      writeRangeAsText(sheet, [headers]);
    }
  }

  if (!sheet) {
    return { ok: true, values: [] };
  }

  var values = readNormalizedSheetValues(sheet);
  putGasSheetCached(ssId, sheetName, values);

  return { ok: true, values: values };
}

function readSheetsBatchBridge(payload) {
  var ssId = extractGoogleIdGas(payload.spreadsheetId, 'spreadsheet');
  if (!ssId) {
    throw new Error('ID Spreadsheet belum diisi di Panel Admin.');
  }

  var sheetNames = Array.isArray(payload.sheetNames) ? payload.sheetNames : [];
  var cleanNames = [];
  for (var i = 0; i < sheetNames.length; i++) {
    var n = String(sheetNames[i] || '').trim();
    if (n) cleanNames.push(n);
  }
  if (cleanNames.length === 0) {
    return { ok: true, sheetsData: {} };
  }

  var batchCache = getGasSheetsBatchCached(ssId, cleanNames);
  var sheetsData = batchCache.sheetsData;
  var missingFromCache = batchCache.missing;

  if (missingFromCache.length === 0) {
    return { ok: true, sheetsData: sheetsData, fromGasCache: true };
  }

  var ss = openExplicitSpreadsheet(ssId);
  var schema = payload.schema || {};
  var sheetByName = {};
  var allSheets = ss.getSheets();
  for (var sIdx = 0; sIdx < allSheets.length; sIdx++) {
    sheetByName[allSheets[sIdx].getName()] = allSheets[sIdx];
  }

  var missingSheetInDb = false;
  for (var chk = 0; chk < missingFromCache.length; chk++) {
    if (!sheetByName[missingFromCache[chk]]) {
      missingSheetInDb = true;
      break;
    }
  }

  if (missingSheetInDb) {
    if (payload.schema) {
      initDatabaseBridge({
        spreadsheetId: ss.getId(),
        schema: schema,
        seedSources: payload.seedSources || {}
      });
      sheetByName = {};
      allSheets = ss.getSheets();
      for (var j = 0; j < allSheets.length; j++) {
        sheetByName[allSheets[j].getName()] = allSheets[j];
      }
    } else if (payload.requireInitIfMissing) {
      return { ok: true, needsInit: true };
    }
  }

  var toPutCache = {};
  for (var k = 0; k < missingFromCache.length; k++) {
    var sName = missingFromCache[k];
    var sheet = sheetByName[sName];
    if (!sheet) {
      var headers = Array.isArray(schema[sName]) ? schema[sName] : [];
      if (headers.length > 0) {
        sheet = ss.insertSheet(sName);
        writeRangeAsText(sheet, [headers]);
      }
    }
    if (!sheet) {
      sheetsData[sName] = [];
      continue;
    }
    var values = readNormalizedSheetValues(sheet);
    sheetsData[sName] = values;
    var cacheEntries = buildGasCacheEntries(ssId, sName, values);
    for (var ck in cacheEntries) {
      if (Object.prototype.hasOwnProperty.call(cacheEntries, ck)) {
        toPutCache[ck] = cacheEntries[ck];
      }
    }
  }

  try {
    if (Object.keys(toPutCache).length > 0) {
      CacheService.getScriptCache().putAll(toPutCache, GAS_SHEET_CACHE_TTL_SEC);
    }
  } catch (e) {}

  return { ok: true, sheetsData: sheetsData };
}

function appendRowBridge(payload) {
  return appendRowsBatchBridge({
    spreadsheetId: payload.spreadsheetId,
    sheetName: payload.sheetName,
    headers: payload.headers,
    rows: Array.isArray(payload.row) ? [payload.row] : []
  });
}

function appendRowsBatchBridge(payload) {
  var lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    var ss = openExplicitSpreadsheet(payload.spreadsheetId);
    var sheetName = String(payload.sheetName || '');
    var headers = Array.isArray(payload.headers) ? payload.headers : [];
    var rows = Array.isArray(payload.rows) ? payload.rows : [];
    var sheet = ss.getSheetByName(sheetName);

    if (!sheet) {
      sheet = ss.insertSheet(sheetName);
    }
    if (sheet.getLastRow() === 0 && headers.length > 0) {
      writeRangeAsText(sheet, [headers]);
    }

    if (rows.length > 0 && rows[0] && rows[0].length > 0) {
      var targetRow = sheet.getLastRow() + 1;
      var numCols = rows[0].length;
      var strRows = [];
      for (var r = 0; r < rows.length; r++) {
        var cur = rows[r] || [];
        var out = [];
        for (var c = 0; c < numCols; c++) {
          var v = cur[c];
          out.push(v === null || v === undefined ? '' : String(v));
        }
        strRows.push(out);
      }
      var range = sheet.getRange(targetRow, 1, strRows.length, numCols);
      range.setNumberFormat('@');
      range.setValues(strRows);
    }

    invalidateGasSheetCache(ss.getId(), [sheetName]);
    return { ok: true, appendedCount: rows.length };
  } finally {
    lock.releaseLock();
  }
}

function upsertRowBridge(payload) {
  var lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    var ss = openExplicitSpreadsheet(payload.spreadsheetId);
    var sheetName = String(payload.sheetName || '');
    var idKey = String(payload.idKey || '');
    var idValue = String(payload.idValue || '');
    var headers = Array.isArray(payload.headers) ? payload.headers : [];
    var row = Array.isArray(payload.row) ? payload.row : [];
    var sheet = ss.getSheetByName(sheetName);

    if (!sheet) {
      sheet = ss.insertSheet(sheetName);
    }

    var lastRow = sheet.getLastRow();
    if (lastRow === 0 && headers.length > 0) {
      writeRangeAsText(sheet, [headers]);
      lastRow = 1;
    }

    var numCols = row.length || headers.length;
    var strRow = [];
    for (var c = 0; c < row.length; c++) {
      var v = row[c];
      strRow.push(v === null || v === undefined ? '' : String(v));
    }

    var targetRow = lastRow + 1;
    var duplicateRows = [];
    if (idKey && idValue && lastRow > 1) {
      var fileHeaders = sheet.getRange(1, 1, 1, Math.max(sheet.getLastColumn(), headers.length)).getValues()[0];
      var idColIdx = -1;
      for (var h = 0; h < fileHeaders.length; h++) {
        if (String(fileHeaders[h]).trim() === idKey) {
          idColIdx = h;
          break;
        }
      }
      if (idColIdx < 0) {
        idColIdx = headers.indexOf(idKey);
      }
      if (idColIdx >= 0) {
        var idColValues = sheet.getRange(2, idColIdx + 1, lastRow - 1, 1).getValues();
        for (var r = 0; r < idColValues.length; r++) {
          if (String(idColValues[r][0]) === idValue) {
            if (targetRow > lastRow) {
              targetRow = r + 2;
            } else {
              duplicateRows.push(r + 2);
            }
          }
        }
      }
    }

    if (numCols > 0) {
      var range = sheet.getRange(targetRow, 1, 1, numCols);
      range.setNumberFormat('@');
      range.setValues([strRow]);
    }

    for (var d = duplicateRows.length - 1; d >= 0; d--) {
      sheet.deleteRow(duplicateRows[d]);
    }

    invalidateGasSheetCache(ss.getId(), [sheetName]);
    return { ok: true, rowNumber: targetRow, mode: targetRow <= lastRow ? 'updated' : 'appended' };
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

    var prevLastRow = sheet.getLastRow();
    if (values.length === 0 || values[0].length === 0) {
      if (prevLastRow > 0) sheet.clearContents();
    } else {
      if (prevLastRow > values.length) {
        var colsToClear = Math.max(sheet.getLastColumn(), values[0].length);
        sheet.getRange(values.length + 1, 1, prevLastRow - values.length, colsToClear).clearContent();
      }
      writeRangeAsText(sheet, values);
    }

    invalidateGasSheetCache(ss.getId(), [sheetName]);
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
      var allSheets = ss.getSheets();
      var sheetByName = {};
      for (var sIdx = 0; sIdx < allSheets.length; sIdx++) {
        sheetByName[allSheets[sIdx].getName()] = allSheets[sIdx];
      }

      for (var i = 0; i < sheetNames.length; i++) {
        var name = sheetNames[i];
        var sheet = sheetByName[name];
        if (!sheet) {
          sheet = ss.insertSheet(name);
          if (schema[name] && schema[name].length > 0) {
            writeRangeAsText(sheet, [schema[name]]);
          }
          sheetsData[name] = [schema[name] || []];
          continue;
        }
        sheetsData[name] = readNormalizedSheetValues(sheet);
      }

      invalidateGasSheetCache(ss.getId(), sheetNames);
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
    var allPushSheets = ss.getSheets();
    var pushByName = {};
    for (var pIdx = 0; pIdx < allPushSheets.length; pIdx++) {
      pushByName[allPushSheets[pIdx].getName()] = allPushSheets[pIdx];
    }

    for (var j = 0; j < sheetNames.length; j++) {
      var sName = sheetNames[j];
      var s = pushByName[sName];
      if (!s) {
        s = ss.insertSheet(sName);
      }
      var vals = pushData[sName] || [schema[sName] || []];
      var curLast = s.getLastRow();
      if (vals.length === 0 || vals[0].length === 0) {
        if (curLast > 0) s.clearContents();
      } else {
        if (curLast > vals.length) {
          s.getRange(vals.length + 1, 1, curLast - vals.length, Math.max(s.getLastColumn(), vals[0].length)).clearContent();
        }
        writeRangeAsText(s, vals);
      }
    }

    invalidateGasSheetCache(ss.getId(), sheetNames);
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

function ensureDriveSubfoldersMap(rootFolder, useCache) {
  var rootId = rootFolder.getId();
  var cacheKey = 'JLKDRV:' + rootId;
  var cache = CacheService.getScriptCache();

  if (useCache) {
    try {
      var cachedJson = cache.get(cacheKey);
      if (cachedJson) {
        var cachedIds = JSON.parse(cachedJson);
        var cachedMap = {};
        var validAll = true;
        for (var idx = 0; idx < DRIVE_SUBFOLDERS.length; idx++) {
          var cname = DRIVE_SUBFOLDERS[idx];
          var cid = cachedIds[cname];
          if (!cid) {
            validAll = false;
            break;
          }
          cachedMap[cname] = DriveApp.getFolderById(cid);
        }
        if (validAll) return cachedMap;
      }
    } catch (e) {}
  }

  var existingByName = {};
  var foldersIter = rootFolder.getFolders();
  while (foldersIter.hasNext()) {
    var sub = foldersIter.next();
    if (!sub.isTrashed()) {
      existingByName[sub.getName()] = sub;
    }
  }

  var folderMap = {};
  var idMap = {};
  for (var i = 0; i < DRIVE_SUBFOLDERS.length; i++) {
    var name = DRIVE_SUBFOLDERS[i];
    var target = existingByName[name];
    if (!target) {
      target = rootFolder.createFolder(name);
    }
    folderMap[name] = target;
    idMap[name] = target.getId();
  }

  try {
    cache.put(cacheKey, JSON.stringify(idMap), 180);
  } catch (e) {}

  return folderMap;
}

function initDriveFoldersBridge(payload) {
  var lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    var rootFolder = openExplicitFolder(payload.rootFolderId);
    var map = ensureDriveSubfoldersMap(rootFolder, false);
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
  var map = ensureDriveSubfoldersMap(rootFolder, true);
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
    var map = ensureDriveSubfoldersMap(rootFolder, true);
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
      try {
        created.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
      } catch (shareErr) {
        // File sudah tersimpan di folder target; abaikan jika kebijakan domain membatasi setSharing
      }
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

/**
 * Mengirim perintah popup notifikasi ke bilah status HP/perangkat yang login/aktif
 * melalui endpoint webhook aplikasi (/api/webhooks/gas-push).
 * Dapat dipanggil oleh trigger GAS atau langsung oleh Admin dari Script Editor.
 */
function sendDevicePushWebhook(payload) {
  var cfg = getScriptConfig();
  if (!cfg.appUrl || !cfg.sharedSecret) {
    return {
      ok: false,
      error: 'APP_URL atau SHARED_SECRET belum diatur di Script Properties Google Apps Script.'
    };
  }

  var targetEndpoint = cfg.appUrl.replace(/\/+$/, '') + '/api/webhooks/gas-push';
  var bodyObj = {
    audience: String(payload && payload.audience ? payload.audience : 'all'),
    userId: payload && payload.userId ? String(payload.userId) : '',
    title: payload && payload.title ? String(payload.title) : '',
    body: payload && payload.body ? String(payload.body) : '',
    url: payload && payload.url ? String(payload.url) : '/',
    statusType: payload && payload.statusType ? String(payload.statusType) : '',
    storeStatus: payload && payload.storeStatus ? String(payload.storeStatus) : '',
    note: payload && payload.note ? String(payload.note) : '',
    recordInApp: !(payload && payload.recordInApp === false)
  };

  var res = UrlFetchApp.fetch(targetEndpoint, {
    method: 'post',
    contentType: 'application/json',
    headers: {
      'X-Gas-Secret': cfg.sharedSecret
    },
    payload: JSON.stringify(bodyObj),
    muteHttpExceptions: true
  });

  var code = res.getResponseCode();
  var text = res.getContentText() || '{}';
  try {
    var parsed = JSON.parse(text);
    if (code >= 200 && code < 300) {
      return parsed;
    }
    return { ok: false, statusCode: code, error: parsed.error || text };
  } catch (e) {
    return { ok: code >= 200 && code < 300, statusCode: code, raw: text };
  }
}

function notifyStoreStatusToDevices(storeStatus, note, customTitle, audience) {
  var cleanStatus = String(storeStatus || 'BUKA').toUpperCase();
  return sendDevicePushWebhook({
    storeStatus: cleanStatus,
    note: String(note || ''),
    title: customTitle ? String(customTitle) : '',
    audience: audience ? String(audience) : 'all',
    url: '/',
    recordInApp: true
  });
}

function resolveDefaultVapidSubjectGas(overrideSpreadsheetId) {
  try {
    var emailCfg = getEmailSettingsConfig(overrideSpreadsheetId);
    var adminMail = String((emailCfg && emailCfg.adminEmail) || '').trim();
    if (adminMail && adminMail.indexOf('@') > 0) {
      return 'mailto:' + adminMail;
    }
  } catch (e) {}
  return 'mailto:admin@jalenku.id';
}

function getVapidConfigBridge(payload) {
  var props = PropertiesService.getScriptProperties();
  var all = props.getProperties();
  var publicKey = String(all.VAPID_PUBLIC_KEY || '').trim();
  var privateKey = String(all.VAPID_PRIVATE_KEY || '').trim();
  var subject = String(all.VAPID_SUBJECT || '').trim();
  var ssOverride = payload && payload.spreadsheetId ? String(payload.spreadsheetId).trim() : '';

  if ((!publicKey || !privateKey) && (ssOverride || (all.SPREADSHEET_ID && all.SPREADSHEET_ID !== '__CLEARED__'))) {
    try {
      var ss = getDatabaseSpreadsheet(ssOverride);
      var settingsSheet = ss.getSheetByName('Settings');
      if (settingsSheet && settingsSheet.getLastRow() > 1) {
        var vals = readNormalizedSheetValues(settingsSheet);
        var updates = {};
        for (var i = 1; i < vals.length; i++) {
          var k = String(vals[i][0] || '').trim();
          var v = String(vals[i][1] || '').trim();
          if (k === 'vapid_public_key' && v && !publicKey) {
            publicKey = v;
            updates.VAPID_PUBLIC_KEY = v;
          }
          if (k === 'vapid_private_key' && v && !privateKey) {
            privateKey = v;
            updates.VAPID_PRIVATE_KEY = v;
          }
        }
        if (Object.keys(updates).length > 0) {
          props.setProperties(updates, false);
        }
      }
    } catch (e) {}
  }

  if (!subject) {
    subject = resolveDefaultVapidSubjectGas(ssOverride);
    if (payload && payload.syncSubjectIfMissing) {
      props.setProperty('VAPID_SUBJECT', subject);
    }
  }

  return {
    ok: true,
    publicKey: publicKey,
    privateKey: privateKey,
    subject: subject
  };
}

function saveVapidConfigBridge(payload) {
  var props = PropertiesService.getScriptProperties();
  var publicKey = String((payload && payload.publicKey) || '').trim();
  var privateKey = String((payload && payload.privateKey) || '').trim();
  var subject = String((payload && payload.subject) || '').trim();
  var ssOverride = payload && payload.spreadsheetId ? String(payload.spreadsheetId).trim() : '';

  if (!subject || !/^(mailto:|https:\/\/)/i.test(subject)) {
    subject = resolveDefaultVapidSubjectGas(ssOverride);
  }

  var updates = { VAPID_SUBJECT: subject };
  if (publicKey) updates.VAPID_PUBLIC_KEY = publicKey;
  if (privateKey) updates.VAPID_PRIVATE_KEY = privateKey;
  props.setProperties(updates, false);

  if (ssOverride || (props.getProperty('SPREADSHEET_ID') && props.getProperty('SPREADSHEET_ID') !== '__CLEARED__')) {
    try {
      var ss = getDatabaseSpreadsheet(ssOverride);
      var headers = ['setting_key', 'setting_value', 'deskripsi'];
      if (publicKey) {
        upsertRowBridge({
          spreadsheetId: ss.getId(),
          sheetName: 'Settings',
          idKey: 'setting_key',
          idValue: 'vapid_public_key',
          headers: headers,
          row: ['vapid_public_key', publicKey, 'VAPID Public Key untuk Web Push Notifikasi Bilah Status']
        });
      }
      if (privateKey) {
        upsertRowBridge({
          spreadsheetId: ss.getId(),
          sheetName: 'Settings',
          idKey: 'setting_key',
          idValue: 'vapid_private_key',
          headers: headers,
          row: ['vapid_private_key', privateKey, 'VAPID Private Key Web Push (rahasia server)']
        });
      }
    } catch (e) {}
  }

  return {
    ok: true,
    publicKey: publicKey || String(props.getProperty('VAPID_PUBLIC_KEY') || ''),
    privateKey: privateKey || String(props.getProperty('VAPID_PRIVATE_KEY') || ''),
    subject: subject
  };
}
