import { google, drive_v3, sheets_v4 } from 'googleapis';
import {
  applyCloudHydratedWorkspaceConfig,
  getWorkspaceResourceConfig,
  getWorkspaceResourceOverrideState,
  isGasBridgeConfigured,
} from './workspaceContext.js';
import { invalidateSheetCache } from './googleSheets.js';
import { callGasWebApp } from './gasBridge.js';

const APP_MARKER = 'jalenku-indonesia';
const HYDRATION_TTL_MS = 5 * 60_000;

let lastHydratedAt = 0;
let hydrationInFlight: Promise<void> | null = null;

function hasServiceAccountCredentials(): boolean {
  return Boolean(
    (process.env.GOOGLE_CLIENT_EMAIL || '').trim() &&
      (process.env.GOOGLE_PRIVATE_KEY || '').trim()
  );
}

function createServiceAccountAuth() {
  const privateKey = (process.env.GOOGLE_PRIVATE_KEY || '').replace(/\\n/g, '\n');
  return new google.auth.JWT({
    email: (process.env.GOOGLE_CLIENT_EMAIL || '').trim(),
    key: privateKey,
    scopes: [
      'https://www.googleapis.com/auth/drive',
      'https://www.googleapis.com/auth/spreadsheets',
    ],
  });
}

function getCloudClients(): { drive: drive_v3.Drive; sheets: sheets_v4.Sheets } {
  const auth = createServiceAccountAuth();
  return {
    drive: google.drive({ version: 'v3', auth }),
    sheets: google.sheets({ version: 'v4', auth }),
  };
}

export function invalidateCloudHydrationCache(): void {
  lastHydratedAt = 0;
  hydrationInFlight = null;
}

async function upsertWorkspaceSettingsInSheet(
  sheets: sheets_v4.Sheets,
  spreadsheetId: string,
  entries: Array<{ key: string; value: string; desc: string }>
): Promise<void> {
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: 'Settings!A1:C500',
  });
  const rows = res.data.values || [];
  if (rows.length === 0) return;

  const updatedRows = rows.map((r) => [...r]);
  for (const entry of entries) {
    const idx = updatedRows.findIndex((r, i) => i > 0 && String(r[0] || '').trim() === entry.key);
    if (idx >= 0) {
      updatedRows[idx] = [entry.key, entry.value, updatedRows[idx][2] || entry.desc];
    } else {
      updatedRows.push([entry.key, entry.value, entry.desc]);
    }
  }

  await sheets.spreadsheets.values.update({
    spreadsheetId,
    range: 'Settings!A1',
    valueInputOption: 'RAW',
    requestBody: { values: updatedRows },
  });
}

export async function persistWorkspaceConfigToCloud(params: {
  prevSpreadsheetId?: string;
  prevRootFolderId?: string;
  spreadsheetId: string;
  rootFolderId: string;
  clearedSheet?: boolean;
  clearedFolder?: boolean;
}): Promise<void> {
  lastHydratedAt = Date.now();

  if (isGasBridgeConfigured()) {
    try {
      await callGasWebApp('saveWorkspaceConfig', {
        spreadsheetId: params.spreadsheetId,
        rootFolderId: params.rootFolderId,
        clearedSheet: Boolean(params.clearedSheet),
        clearedFolder: Boolean(params.clearedFolder),
      });
    } catch {
      // Non-fatal if GAS ScriptProperties temporarily unreachable
    }
  }

  if (!hasServiceAccountCredentials()) return;

  const updatedAt = new Date().toISOString();
  const { drive, sheets } = getCloudClients();

  const targetSheetId = params.spreadsheetId || params.prevSpreadsheetId || '';
  if (targetSheetId) {
    try {
      await upsertWorkspaceSettingsInSheet(sheets, targetSheetId, [
        {
          key: 'workspace_spreadsheet_id',
          value: params.clearedSheet ? '__CLEARED__' : params.spreadsheetId,
          desc: 'ID Spreadsheet aktif (disimpan otomatis dari Panel Admin)',
        },
        {
          key: 'workspace_root_folder_id',
          value: params.clearedFolder ? '__CLEARED__' : params.rootFolderId,
          desc: 'ID Root Folder Drive aktif (disimpan otomatis dari Panel Admin)',
        },
        {
          key: 'workspace_updated_at',
          value: updatedAt,
          desc: 'Waktu pembaruan konfigurasi Workspace dari Panel Admin',
        },
      ]);
    } catch {
      // Ignore if sheet is not initialized or inaccessible
    }

    try {
      await drive.files.update({
        fileId: targetSheetId,
        supportsAllDrives: true,
        requestBody: {
          appProperties: {
            jalenkuApp: APP_MARKER,
            jalenkuRole: 'spreadsheet',
            jalenkuSpreadsheetId: params.clearedSheet ? '' : params.spreadsheetId,
            jalenkuRootFolderId: params.clearedFolder ? '' : params.rootFolderId,
            jalenkuClearedSheet: params.clearedSheet ? '1' : '',
            jalenkuClearedFolder: params.clearedFolder ? '1' : '',
            jalenkuUpdatedAt: updatedAt,
          },
        },
      });
    } catch {
      // Ignore if metadata update is not permitted
    }
  }

  const targetFolderId = params.rootFolderId || params.prevRootFolderId || '';
  if (targetFolderId) {
    try {
      await drive.files.update({
        fileId: targetFolderId,
        supportsAllDrives: true,
        requestBody: {
          appProperties: {
            jalenkuApp: APP_MARKER,
            jalenkuRole: 'root_folder',
            jalenkuSpreadsheetId: params.clearedSheet ? '' : params.spreadsheetId,
            jalenkuRootFolderId: params.clearedFolder ? '' : params.rootFolderId,
            jalenkuClearedSheet: params.clearedSheet ? '1' : '',
            jalenkuClearedFolder: params.clearedFolder ? '1' : '',
            jalenkuUpdatedAt: updatedAt,
          },
        },
      });
    } catch {
      // Ignore if metadata update is not permitted
    }
  }
}

async function performCloudHydration(): Promise<void> {
  const prevSpreadsheetId = getWorkspaceResourceConfig().spreadsheetId;

  if (!hasServiceAccountCredentials() && isGasBridgeConfigured()) {
    try {
      const res = await callGasWebApp<{
        ok?: boolean;
        spreadsheetId?: string;
        rootFolderId?: string;
        spreadsheetCleared?: boolean;
        rootFolderCleared?: boolean;
        updatedAt?: string;
      }>('getWorkspaceConfig');
      const next = applyCloudHydratedWorkspaceConfig({
        spreadsheetId: res.spreadsheetCleared ? '' : res.spreadsheetId || undefined,
        rootFolderId: res.rootFolderCleared ? '' : res.rootFolderId || undefined,
        spreadsheetCleared: Boolean(res.spreadsheetCleared),
        rootFolderCleared: Boolean(res.rootFolderCleared),
        updatedAt: res.updatedAt || undefined,
      });
      if (next.spreadsheetId !== prevSpreadsheetId) {
        invalidateSheetCache();
      }
    } catch {
      // Graceful no-op on transient GAS issues
    }
    return;
  }

  if (!hasServiceAccountCredentials()) return;

  try {
    const { drive, sheets } = getCloudClients();
    const listRes = await drive.files.list({
      q: "trashed = false and (mimeType = 'application/vnd.google-apps.spreadsheet' or mimeType = 'application/vnd.google-apps.folder')",
      fields: 'files(id, name, mimeType, modifiedTime, appProperties)',
      orderBy: 'modifiedTime desc',
      pageSize: 30,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
    });

    const files = listRes.data.files || [];
    if (files.length === 0) return;

    const tagged = files
      .filter((f) => f.appProperties?.jalenkuApp === APP_MARKER)
      .sort((a, b) => {
        const ta = String(a.appProperties?.jalenkuUpdatedAt || a.modifiedTime || '');
        const tb = String(b.appProperties?.jalenkuUpdatedAt || b.modifiedTime || '');
        return tb.localeCompare(ta);
      });

    if (tagged.length > 0) {
      const latest = tagged[0];
      const props = latest.appProperties || {};
      const sheetCleared = props.jalenkuClearedSheet === '1';
      const folderCleared = props.jalenkuClearedFolder === '1';
      const sheetId = String(props.jalenkuSpreadsheetId || '').trim();
      const folderId = String(props.jalenkuRootFolderId || '').trim();

      applyCloudHydratedWorkspaceConfig({
        spreadsheetId: sheetCleared ? '' : sheetId || undefined,
        rootFolderId: folderCleared ? '' : folderId || undefined,
        spreadsheetCleared: sheetCleared,
        rootFolderCleared: folderCleared,
        updatedAt: String(props.jalenkuUpdatedAt || ''),
      });
      return;
    }

    const spreadsheets = files
      .filter((f) => f.mimeType === 'application/vnd.google-apps.spreadsheet' && f.id)
      .slice(0, 3);

    for (const file of spreadsheets) {
      try {
        const res = await sheets.spreadsheets.values.get({
          spreadsheetId: file.id!,
          range: 'Settings!A1:B200',
        });
        const rows = res.data.values || [];
        if (rows.length <= 1) continue;
        const map = new Map<string, string>();
        for (const r of rows.slice(1)) {
          if (r[0]) map.set(String(r[0]).trim(), String(r[1] || '').trim());
        }
        const savedSheet = map.get('workspace_spreadsheet_id');
        const savedFolder = map.get('workspace_root_folder_id');
        const appName = map.get('app_name');

        if (savedSheet !== undefined || savedFolder !== undefined || appName === 'JALENKU INDONESIA') {
          const sheetCleared = savedSheet === '__CLEARED__';
          const folderCleared = savedFolder === '__CLEARED__';
          applyCloudHydratedWorkspaceConfig({
            spreadsheetId: sheetCleared ? '' : savedSheet || file.id!,
            rootFolderId: folderCleared ? '' : savedFolder || undefined,
            spreadsheetCleared: sheetCleared,
            rootFolderCleared: folderCleared,
            updatedAt: map.get('workspace_updated_at'),
          });
          return;
        }
      } catch {
        // Ignore spreadsheets without Settings sheet or unreadable
      }
    }
  } catch {
    // Graceful no-op on transient Drive API issues
  }
}

export async function ensureWorkspaceHydratedFromCloud(): Promise<void> {
  if (!hasServiceAccountCredentials() && !isGasBridgeConfigured()) return;

  const overrides = getWorkspaceResourceOverrideState();
  const cfg = getWorkspaceResourceConfig();
  const isVercel = Boolean(process.env.VERCEL);

  if (lastHydratedAt > 0 && cfg.spreadsheetId && cfg.rootFolderId) {
    return;
  }
  if (Date.now() - lastHydratedAt < HYDRATION_TTL_MS && lastHydratedAt > 0) {
    return;
  }
  if (!isVercel && lastHydratedAt > 0 && overrides.spreadsheetOverridden && overrides.rootFolderOverridden) {
    return;
  }

  if (!hydrationInFlight) {
    hydrationInFlight = performCloudHydration().finally(() => {
      lastHydratedAt = Date.now();
      hydrationInFlight = null;
    });
  }

  // If spreadsheetId is already available from headers/env/workspace file,
  // don't stall the incoming request waiting for an extra GAS getWorkspaceConfig call.
  if (cfg.spreadsheetId) {
    void hydrationInFlight.catch(() => {});
    return;
  }

  await hydrationInFlight;
}
