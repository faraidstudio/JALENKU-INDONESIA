import { google, drive_v3 } from 'googleapis';
import { Readable } from 'stream';
import { getBannersConfig, getEmailConfig, upsertSheetRow, readSheet } from './googleSheets.js';
import {
  createOAuthClientFromToken,
  getRequestGoogleAccessToken,
  getWorkspaceResourceConfig,
  isGasBridgeConfigured,
  saveWorkspaceResourceConfig,
} from './workspaceContext.js';
import { callGasWebApp } from './gasBridge.js';
import type { CategoryRecord, ProductRecord, SettingRecord } from '../../src/types/index.js';

export const DRIVE_SUBFOLDERS = [
  'Product Images',
  'Category Images',
  'Digital Products',
  'Transaction Documents',
  'Email Assets',
  'Application Assets',
] as const;

export type DriveFolderName = (typeof DRIVE_SUBFOLDERS)[number];

const PRIVATE_FOLDERS = new Set<DriveFolderName>([
  'Digital Products',
  'Transaction Documents',
]);

export function getActiveRootFolderId(): string {
  return getWorkspaceResourceConfig().rootFolderId;
}

export function hasServiceAccountDrive(): boolean {
  return Boolean(
    getActiveRootFolderId() &&
      process.env.GOOGLE_CLIENT_EMAIL &&
      process.env.GOOGLE_PRIVATE_KEY
  );
}

function shouldUseGasDriveBridge(): boolean {
  if (getRequestGoogleAccessToken()) return false;
  if (process.env.GOOGLE_CLIENT_EMAIL && process.env.GOOGLE_PRIVATE_KEY) return false;
  return isGasBridgeConfigured();
}

export function isDriveConfigured(): boolean {
  const rootId = getActiveRootFolderId();
  if (!rootId) return false;
  if (getRequestGoogleAccessToken()) return true;
  if (process.env.GOOGLE_CLIENT_EMAIL && process.env.GOOGLE_PRIVATE_KEY) return true;
  return isGasBridgeConfigured();
}

let cachedServiceAccountDriveClient: drive_v3.Drive | null = null;
function getDriveClient(): drive_v3.Drive {
  const oauthToken = getRequestGoogleAccessToken();
  if (oauthToken) {
    return google.drive({
      version: 'v3',
      auth: createOAuthClientFromToken(oauthToken),
    });
  }
  if (cachedServiceAccountDriveClient) return cachedServiceAccountDriveClient;
  const privateKey = (process.env.GOOGLE_PRIVATE_KEY || '').replace(/\\n/g, '\n');
  const auth = new google.auth.JWT({
    email: process.env.GOOGLE_CLIENT_EMAIL,
    key: privateKey,
    scopes: ['https://www.googleapis.com/auth/drive'],
  });
  cachedServiceAccountDriveClient = google.drive({ version: 'v3', auth });
  return cachedServiceAccountDriveClient;
}

export interface DriveFileMeta {
  id: string;
  name: string;
  folder: string;
  mimeType: string;
  size: number;
  url: string;
  isPublic: boolean;
  createdTime: string;
}

const PREVIEW_FILES_KEY = 'drive_preview_files_json';

export async function createFolderStructure(): Promise<{
  rootFolderId: string;
  folders: Record<string, string>;
  mode: 'google_drive' | 'memory_preview';
}> {
  if (!isDriveConfigured()) {
    const mockMap: Record<string, string> = {};
    for (const f of DRIVE_SUBFOLDERS) mockMap[f] = `preview-${f.toLowerCase().replace(/\s+/g, '-')}`;
    return { rootFolderId: 'PREVIEW-ROOT', folders: mockMap, mode: 'memory_preview' };
  }

  const rootId = getActiveRootFolderId();

  if (shouldUseGasDriveBridge()) {
    const gasRes = await callGasWebApp<{
      ok?: boolean;
      rootFolderId?: string;
      folders?: Record<string, string>;
    }>('initDriveFolders', { rootFolderId: rootId });
    const folderMap = gasRes.folders || {};
    try {
      await upsertSheetRow<SettingRecord>('Settings', 'setting_key', {
        setting_key: 'drive_subfolder_ids_json',
        setting_value: JSON.stringify(folderMap),
        deskripsi: 'Mapping ID subfolder Google Drive JALENKU INDONESIA',
      });
    } catch {
      // Do not fail Drive folder creation if Sheets metadata is not writable yet
    }
    return { rootFolderId: gasRes.rootFolderId || rootId, folders: folderMap, mode: 'google_drive' };
  }

  const drive = getDriveClient();

  const res = await drive.files.list({
    q: `'${rootId}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
    fields: 'files(id, name)',
    supportsAllDrives: true,
    includeItemsFromAllDrives: true,
  });

  const existingByName = new Map<string, string>();
  for (const f of res.data.files || []) {
    if (f.name && f.id) existingByName.set(f.name, f.id);
  }

  const folderMap: Record<string, string> = {};
  const missingNames: DriveFolderName[] = [];

  for (const name of DRIVE_SUBFOLDERS) {
    if (existingByName.has(name)) {
      folderMap[name] = existingByName.get(name)!;
    } else {
      missingNames.push(name);
    }
  }

  if (missingNames.length > 0) {
    const createdResults = await Promise.all(
      missingNames.map(async (name) => {
        const created = await drive.files.create({
          requestBody: {
            name,
            mimeType: 'application/vnd.google-apps.folder',
            parents: [rootId],
          },
          fields: 'id',
          supportsAllDrives: true,
        });
        return { name, id: created.data.id || '' };
      })
    );
    for (const item of createdResults) {
      if (item.id) folderMap[item.name] = item.id;
    }
  }

  try {
    await upsertSheetRow<SettingRecord>('Settings', 'setting_key', {
      setting_key: 'drive_subfolder_ids_json',
      setting_value: JSON.stringify(folderMap),
      deskripsi: 'Mapping ID subfolder Google Drive JALENKU INDONESIA',
    });
  } catch {
    // Do not fail Drive folder creation if Sheets metadata is not writable yet
  }

  return { rootFolderId: rootId, folders: folderMap, mode: 'google_drive' };
}

export async function createRootDriveFolder(folderName = 'JALENKU INDONESIA'): Promise<{
  rootFolderId: string;
  rootFolderUrl: string;
  folders: Record<string, string>;
}> {
  const oauthToken = getRequestGoogleAccessToken();
  if (!oauthToken) {
    throw new Error('Hubungkan akun Google terlebih dahulu untuk membuat folder root Google Drive.');
  }
  const drive = getDriveClient();
  const created = await drive.files.create({
    requestBody: {
      name: folderName.trim() || 'JALENKU INDONESIA',
      mimeType: 'application/vnd.google-apps.folder',
    },
    fields: 'id, name',
  });

  const rootFolderId = created.data.id;
  if (!rootFolderId) {
    throw new Error('Gagal membuat folder root Google Drive.');
  }

  saveWorkspaceResourceConfig({ rootFolderId });
  const { folders } = await createFolderStructure();
  return {
    rootFolderId,
    rootFolderUrl: `https://drive.google.com/drive/folders/${rootFolderId}`,
    folders,
  };
}

export function getFileUrl(fileId: string, isPublic = true): string {
  if (!fileId) return '';
  if (fileId.startsWith('http') || fileId.startsWith('/')) return fileId;
  if (isPublic) {
    return `https://drive.google.com/uc?export=view&id=${encodeURIComponent(fileId)}`;
  }
  return `/api/admin/drive/file/${encodeURIComponent(fileId)}`;
}

export async function uploadFile(params: {
  buffer: Buffer;
  fileName: string;
  mimeType: string;
  folderName: DriveFolderName;
}): Promise<DriveFileMeta> {
  const isPublic = !PRIVATE_FOLDERS.has(params.folderName);

  if (!isDriveConfigured()) {
    const id = `DRV-${Date.now().toString(36).toUpperCase()}`;
    const url = isPublic && params.mimeType.startsWith('image/')
      ? `data:${params.mimeType};base64,${params.buffer.toString('base64')}`
      : `/api/admin/drive/file/${id}`;
    const meta: DriveFileMeta = {
      id,
      name: params.fileName,
      folder: params.folderName,
      mimeType: params.mimeType,
      size: params.buffer.length,
      url,
      isPublic,
      createdTime: new Date().toISOString(),
    };
    const settings = await readSheet<SettingRecord>('Settings');
    const row = settings.find((s) => s.setting_key === PREVIEW_FILES_KEY);
    const list: DriveFileMeta[] = row?.setting_value ? JSON.parse(row.setting_value) : [];
    list.unshift(meta);
    await upsertSheetRow<SettingRecord>('Settings', 'setting_key', {
      setting_key: PREVIEW_FILES_KEY,
      setting_value: JSON.stringify(list.slice(0, 50)),
      deskripsi: 'Metadata file preview Google Drive',
    });
    return meta;
  }

  if (shouldUseGasDriveBridge()) {
    const res = await callGasWebApp<{ ok?: boolean; file?: DriveFileMeta }>('uploadDriveFile', {
      rootFolderId: getActiveRootFolderId(),
      folderName: params.folderName,
      fileName: params.fileName,
      mimeType: params.mimeType,
      base64Data: params.buffer.toString('base64'),
    });
    if (!res.file) {
      throw new Error('Gagal menerima metadata file hasil unggahan GAS Drive.');
    }
    return res.file;
  }

  const { folders } = await createFolderStructure();
  const parentId = folders[params.folderName] || getActiveRootFolderId();
  const drive = getDriveClient();

  const created = await drive.files.create({
    requestBody: {
      name: params.fileName,
      parents: [parentId],
    },
    media: {
      mimeType: params.mimeType,
      body: Readable.from(params.buffer),
    },
    fields: 'id, name, mimeType, size, createdTime',
    supportsAllDrives: true,
  });

  const fileId = created.data.id!;
  if (isPublic) {
    try {
      await drive.permissions.create({
        fileId,
        supportsAllDrives: true,
        requestBody: { role: 'reader', type: 'anyone' },
      });
    } catch {
      // File already created; ignore sharing override error if domain policy restricts it
    }
  }

  return {
    id: fileId,
    name: created.data.name || params.fileName,
    folder: params.folderName,
    mimeType: created.data.mimeType || params.mimeType,
    size: Number(created.data.size || params.buffer.length),
    url: getFileUrl(fileId, isPublic),
    isPublic,
    createdTime: created.data.createdTime || new Date().toISOString(),
  };
}

export function extractDriveFileIdFromUrl(rawUrl?: string | null): string {
  const raw = String(rawUrl || '').trim();
  if (!raw) return '';
  if (/^DRV-[A-Z0-9]+$/i.test(raw)) return raw;
  if (/^[a-zA-Z0-9_-]{15,120}$/.test(raw)) return raw;
  if (raw.startsWith('/api/admin/drive/file/')) {
    const idPart = raw.slice('/api/admin/drive/file/'.length).split(/[?#]/)[0];
    return /^[a-zA-Z0-9_-]{5,120}$/.test(idPart) ? decodeURIComponent(idPart) : '';
  }
  if (!/drive\.google\.com|googleusercontent\.com/i.test(raw)) return '';
  const pathMatch = raw.match(/\/(?:file\/)?d\/([a-zA-Z0-9_-]{10,120})/);
  if (pathMatch?.[1]) return pathMatch[1];
  const queryMatch = raw.match(/[?&]id=([a-zA-Z0-9_-]{10,120})/);
  if (queryMatch?.[1]) return queryMatch[1];
  return '';
}

export async function saveProductImage(buffer: Buffer, fileName: string, mimeType: string): Promise<DriveFileMeta> {
  return uploadFile({ buffer, fileName, mimeType, folderName: 'Product Images' });
}

export async function saveCategoryImage(buffer: Buffer, fileName: string, mimeType: string): Promise<DriveFileMeta> {
  return uploadFile({ buffer, fileName, mimeType, folderName: 'Category Images' });
}

export async function saveAppAssetImage(buffer: Buffer, fileName: string, mimeType: string): Promise<DriveFileMeta> {
  return uploadFile({ buffer, fileName, mimeType, folderName: 'Application Assets' });
}

export async function saveEmailAssetImage(buffer: Buffer, fileName: string, mimeType: string): Promise<DriveFileMeta> {
  return uploadFile({ buffer, fileName, mimeType, folderName: 'Email Assets' });
}

export async function deleteFile(fileId: string): Promise<boolean> {
  const cleanId = String(fileId || '').trim();
  if (!cleanId || !/^[a-zA-Z0-9_-]{5,120}$/.test(cleanId)) {
    throw new Error('ID file Google Drive tidak valid.');
  }

  if (!isDriveConfigured()) {
    const settings = await readSheet<SettingRecord>('Settings');
    const row = settings.find((s) => s.setting_key === PREVIEW_FILES_KEY);
    if (!row?.setting_value) return false;
    const list: DriveFileMeta[] = JSON.parse(row.setting_value);
    const filtered = list.filter((f) => f.id !== cleanId);
    await upsertSheetRow<SettingRecord>('Settings', 'setting_key', {
      setting_key: PREVIEW_FILES_KEY,
      setting_value: JSON.stringify(filtered),
      deskripsi: 'Metadata file preview Google Drive',
    });
    return filtered.length < list.length;
  }

  if (shouldUseGasDriveBridge()) {
    await callGasWebApp('deleteDriveFile', { fileId: cleanId });
    return true;
  }

  const drive = getDriveClient();
  await drive.files.delete({ fileId: cleanId, supportsAllDrives: true });
  return true;
}

export async function deleteDriveFileByUrlOrId(urlOrId?: string | null): Promise<boolean> {
  const fileId = extractDriveFileIdFromUrl(urlOrId);
  if (!fileId) return false;
  try {
    return await deleteFile(fileId);
  } catch (err) {
    console.warn(
      'Warning deleting Drive file:',
      fileId,
      err instanceof Error ? err.message : err
    );
    return false;
  }
}

export async function cleanupUnusedDriveFile(
  candidateUrlOrId?: string | null,
  exclude?: { productId?: string; categoryId?: string; bannerId?: string }
): Promise<boolean> {
  const targetId = extractDriveFileIdFromUrl(candidateUrlOrId);
  if (!targetId) return false;

  try {
    const [products, categories, banners, settings, emailCfg] = await Promise.all([
      readSheet<ProductRecord>('Products').catch(() => [] as ProductRecord[]),
      readSheet<CategoryRecord>('Categories').catch(() => [] as CategoryRecord[]),
      getBannersConfig(true).catch(() => []),
      readSheet<SettingRecord>('Settings').catch(() => [] as SettingRecord[]),
      getEmailConfig().catch(() => null),
    ]);

    const referencedIds = new Set<string>();
    for (const p of products) {
      if (exclude?.productId && p.product_id === exclude.productId) continue;
      const fid = extractDriveFileIdFromUrl(p.gambar);
      if (fid) referencedIds.add(fid);
    }
    for (const c of categories) {
      if (exclude?.categoryId && c.kategori_id === exclude.categoryId) continue;
      const fid = extractDriveFileIdFromUrl(c.gambar);
      if (fid) referencedIds.add(fid);
    }
    for (const b of banners) {
      if (exclude?.bannerId && b.banner_id === exclude.bannerId) continue;
      const fid = b.drive_file_id || extractDriveFileIdFromUrl(b.gambar);
      if (fid) referencedIds.add(fid);
    }
    const logoSetting = settings.find((s) => s.setting_key === 'logo_url');
    if (logoSetting?.setting_value) {
      const fid = extractDriveFileIdFromUrl(logoSetting.setting_value);
      if (fid) referencedIds.add(fid);
    }
    if (emailCfg?.emailLogoUrl) {
      const fid = extractDriveFileIdFromUrl(emailCfg.emailLogoUrl);
      if (fid) referencedIds.add(fid);
    }

    if (referencedIds.has(targetId)) {
      return false;
    }

    return await deleteDriveFileByUrlOrId(targetId);
  } catch (err) {
    console.warn('cleanupUnusedDriveFile error:', err instanceof Error ? err.message : err);
    return false;
  }
}

export async function listDriveFiles(): Promise<DriveFileMeta[]> {
  if (!isDriveConfigured()) {
    const settings = await readSheet<SettingRecord>('Settings');
    const row = settings.find((s) => s.setting_key === PREVIEW_FILES_KEY);
    if (!row?.setting_value) return [];
    try {
      return JSON.parse(row.setting_value) as DriveFileMeta[];
    } catch {
      return [];
    }
  }

  if (shouldUseGasDriveBridge()) {
    const res = await callGasWebApp<{ ok?: boolean; files?: DriveFileMeta[] }>('listDriveFiles', {
      rootFolderId: getActiveRootFolderId(),
    });
    return res.files || [];
  }

  const drive = getDriveClient();
  const { folders } = await createFolderStructure();
  const folderIdToName = new Map<string, string>();
  for (const [name, id] of Object.entries(folders)) {
    folderIdToName.set(id, name);
  }

  const allFiles: DriveFileMeta[] = [];
  for (const [folderName, folderId] of Object.entries(folders)) {
    const res = await drive.files.list({
      q: `'${folderId}' in parents and trashed = false`,
      fields: 'files(id, name, mimeType, size, createdTime)',
      pageSize: 50,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
    });
    const isPublic = !PRIVATE_FOLDERS.has(folderName as DriveFolderName);
    for (const f of res.data.files || []) {
      if (!f.id) continue;
      allFiles.push({
        id: f.id,
        name: f.name || 'file',
        folder: folderName,
        mimeType: f.mimeType || 'application/octet-stream',
        size: Number(f.size || 0),
        url: getFileUrl(f.id, isPublic),
        isPublic,
        createdTime: f.createdTime || '',
      });
    }
  }
  return allFiles;
}

export async function downloadDriveFile(fileId: string): Promise<{
  name: string;
  mimeType: string;
  data: Buffer;
}> {
  if (!isDriveConfigured() && !getRequestGoogleAccessToken()) {
    throw new Error('Google Drive belum terhubung.');
  }

  if (shouldUseGasDriveBridge()) {
    const res = await callGasWebApp<{
      ok?: boolean;
      name?: string;
      mimeType?: string;
      base64Data?: string;
    }>('downloadDriveFile', { fileId });
    return {
      name: res.name || 'file',
      mimeType: res.mimeType || 'application/octet-stream',
      data: Buffer.from(res.base64Data || '', 'base64'),
    };
  }

  const drive = getDriveClient();
  const meta = await drive.files.get({
    fileId,
    fields: 'id, name, mimeType',
    supportsAllDrives: true,
  });
  const media = await drive.files.get(
    { fileId, alt: 'media', supportsAllDrives: true },
    { responseType: 'arraybuffer' }
  );
  return {
    name: meta.data.name || 'file',
    mimeType: meta.data.mimeType || 'application/octet-stream',
    data: Buffer.from(media.data as ArrayBuffer),
  };
}

export async function browseUserDriveWorkspace(): Promise<{
  userEmail?: string;
  userName?: string;
  spreadsheets: Array<{ id: string; name: string; modifiedTime?: string; webViewLink?: string }>;
  folders: Array<{ id: string; name: string; modifiedTime?: string; webViewLink?: string }>;
}> {
  const oauthToken = getRequestGoogleAccessToken();
  if (!oauthToken && !(process.env.GOOGLE_CLIENT_EMAIL && process.env.GOOGLE_PRIVATE_KEY)) {
    throw new Error('Hubungkan integrasi Google terlebih dahulu.');
  }
  const drive = getDriveClient();
  const [aboutRes, sheetsRes, foldersRes] = await Promise.all([
    drive.about.get({ fields: 'user(displayName, emailAddress)' }).catch(() => null),
    drive.files.list({
      q: "mimeType = 'application/vnd.google-apps.spreadsheet' and trashed = false",
      fields: 'files(id, name, modifiedTime, webViewLink)',
      orderBy: 'modifiedTime desc',
      pageSize: 25,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
    }),
    drive.files.list({
      q: "mimeType = 'application/vnd.google-apps.folder' and trashed = false",
      fields: 'files(id, name, modifiedTime, webViewLink)',
      orderBy: 'modifiedTime desc',
      pageSize: 25,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
    }),
  ]);

  return {
    userEmail: aboutRes?.data?.user?.emailAddress || undefined,
    userName: aboutRes?.data?.user?.displayName || undefined,
    spreadsheets: (sheetsRes.data.files || []).map((f) => ({
      id: f.id || '',
      name: f.name || 'Tanpa Judul',
      modifiedTime: f.modifiedTime || undefined,
      webViewLink: f.webViewLink || undefined,
    })),
    folders: (foldersRes.data.files || []).map((f) => ({
      id: f.id || '',
      name: f.name || 'Tanpa Nama',
      modifiedTime: f.modifiedTime || undefined,
      webViewLink: f.webViewLink || undefined,
    })),
  };
}

export async function autoDetectWorkspaceResources(): Promise<{
  spreadsheetId: string;
  rootFolderId: string;
  sheetsFound: boolean;
  driveFound: boolean;
  spreadsheetUrl: string | null;
  rootFolderUrl: string | null;
}> {
  const oauthToken = getRequestGoogleAccessToken();
  if (!oauthToken && !(process.env.GOOGLE_CLIENT_EMAIL && process.env.GOOGLE_PRIVATE_KEY)) {
    throw new Error('Hubungkan integrasi Google terlebih dahulu.');
  }

  const current = getWorkspaceResourceConfig();
  let spreadsheetId = current.spreadsheetId;
  let rootFolderId = current.rootFolderId;

  const drive = getDriveClient();

  if (!rootFolderId) {
    const folderRes = await drive.files.list({
      q: "name = 'JALENKU INDONESIA' and mimeType = 'application/vnd.google-apps.folder' and trashed = false",
      fields: 'files(id, name)',
      pageSize: 5,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
    });
    const foundFolder = folderRes.data.files?.[0]?.id;
    if (foundFolder) {
      rootFolderId = foundFolder;
    }
  }

  if (!spreadsheetId) {
    const sheetRes = await drive.files.list({
      q: "name = 'JALENKU INDONESIA DATABASE' and mimeType = 'application/vnd.google-apps.spreadsheet' and trashed = false",
      fields: 'files(id, name)',
      pageSize: 5,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
    });
    const foundSheet = sheetRes.data.files?.[0]?.id;
    if (foundSheet) {
      spreadsheetId = foundSheet;
    }
  }

  if (spreadsheetId !== current.spreadsheetId || rootFolderId !== current.rootFolderId) {
    saveWorkspaceResourceConfig({ spreadsheetId, rootFolderId });
  }

  return {
    spreadsheetId,
    rootFolderId,
    sheetsFound: Boolean(spreadsheetId),
    driveFound: Boolean(rootFolderId),
    spreadsheetUrl: spreadsheetId ? `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit` : null,
    rootFolderUrl: rootFolderId ? `https://drive.google.com/drive/folders/${rootFolderId}` : null,
  };
}

export async function testDriveConnection(): Promise<{
  connected: boolean;
  mode: 'google_drive' | 'memory_preview';
  authSource?: 'workspace_oauth' | 'service_account' | 'gas_bridge' | 'none';
  rootFolderName?: string;
  rootFolderId?: string;
  rootFolderUrl?: string;
  googleAccountEmail?: string;
  rawError?: unknown;
  error?: string;
}> {
  const rootFolderId = getActiveRootFolderId();
  const hasOAuth = Boolean(getRequestGoogleAccessToken());
  const hasSA = Boolean(process.env.GOOGLE_CLIENT_EMAIL && process.env.GOOGLE_PRIVATE_KEY);
  const hasGas = isGasBridgeConfigured();

  if (!isDriveConfigured()) {
    let googleAccountEmail: string | undefined;
    if (hasOAuth) {
      try {
        const drive = getDriveClient();
        const about = await drive.about.get({ fields: 'user(emailAddress)' });
        googleAccountEmail = about.data.user?.emailAddress || undefined;
      } catch {
        // ignore
      }
    }
    return {
      connected: false,
      mode: 'memory_preview',
      authSource: hasOAuth ? 'workspace_oauth' : hasSA ? 'service_account' : hasGas ? 'gas_bridge' : 'none',
      rootFolderId: rootFolderId || undefined,
      googleAccountEmail,
      error: !rootFolderId
        ? 'ID Folder Google Drive belum diisi. Masukkan ID atau URL Folder Drive pada form di panel Admin.'
        : 'ID Folder Drive sudah tersimpan. Lengkapi konfigurasi Google Apps Script (GAS Web App URL & Shared Secret) di bawah agar koneksi Google Drive aktif.',
    };
  }

  if (shouldUseGasDriveBridge()) {
    try {
      const res = await callGasWebApp<{
        ok?: boolean;
        connected?: boolean;
        rootFolderId?: string;
        rootFolderName?: string;
        rootFolderUrl?: string;
        error?: string;
      }>('testDrive', { rootFolderId });
      return {
        connected: Boolean(res.connected),
        mode: 'google_drive',
        authSource: 'gas_bridge',
        rootFolderId: res.rootFolderId || rootFolderId,
        rootFolderUrl: res.rootFolderUrl || `https://drive.google.com/drive/folders/${rootFolderId}`,
        rootFolderName: res.rootFolderName || 'JALENKU INDONESIA',
        error: res.error,
      };
    } catch (err) {
      return {
        connected: false,
        mode: 'google_drive',
        authSource: 'gas_bridge',
        rootFolderId,
        rawError: err,
        error: err instanceof Error ? err.message : 'Gagal terhubung ke Google Drive via GAS Web App',
      };
    }
  }

  try {
    const drive = getDriveClient();
    const res = await drive.files.get({
      fileId: rootFolderId,
      fields: 'id, name, mimeType, trashed',
      supportsAllDrives: true,
    });
    if (res.data.trashed) {
      return {
        connected: false,
        mode: 'google_drive',
        authSource: hasOAuth ? 'workspace_oauth' : 'service_account',
        rootFolderId,
        error: 'Folder Google Drive tersebut berada di Trash/Sampah. Pulihkan folder atau buat folder baru.',
      };
    }
    if (res.data.mimeType !== 'application/vnd.google-apps.folder') {
      return {
        connected: false,
        mode: 'google_drive',
        authSource: hasOAuth ? 'workspace_oauth' : 'service_account',
        rootFolderId,
        error: 'ID yang dimasukkan bukan Folder Google Drive (melainkan file/dokumen). Tempelkan ID atau URL Folder Google Drive yang valid.',
      };
    }
    return {
      connected: true,
      mode: 'google_drive',
      authSource: hasOAuth ? 'workspace_oauth' : 'service_account',
      rootFolderId: res.data.id || '',
      rootFolderUrl: res.data.id ? `https://drive.google.com/drive/folders/${res.data.id}` : undefined,
      rootFolderName: res.data.name || 'JALENKU INDONESIA',
    };
  } catch (err) {
    return {
      connected: false,
      mode: 'google_drive',
      authSource: hasOAuth ? 'workspace_oauth' : 'service_account',
      rootFolderId,
      rawError: err,
      error: err instanceof Error ? err.message : 'Gagal terhubung ke Google Drive API',
    };
  }
}
