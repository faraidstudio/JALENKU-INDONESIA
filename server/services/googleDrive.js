import { google } from 'googleapis';
import { Readable } from 'stream';
import { upsertSheetRow, readSheet } from './googleSheets.js';
import { createOAuthClientFromToken, getRequestGoogleAccessToken, getWorkspaceResourceConfig, saveWorkspaceResourceConfig, } from './workspaceContext.js';
export const DRIVE_SUBFOLDERS = [
    'Product Images',
    'Category Images',
    'Digital Products',
    'Transaction Documents',
    'Email Assets',
    'Application Assets',
];
const PRIVATE_FOLDERS = new Set([
    'Digital Products',
    'Transaction Documents',
]);
export function getActiveRootFolderId() {
    return getWorkspaceResourceConfig().rootFolderId;
}
export function hasServiceAccountDrive() {
    return Boolean(getActiveRootFolderId() &&
        process.env.GOOGLE_CLIENT_EMAIL &&
        process.env.GOOGLE_PRIVATE_KEY);
}
export function isDriveConfigured() {
    const rootId = getActiveRootFolderId();
    if (!rootId)
        return false;
    if (getRequestGoogleAccessToken())
        return true;
    return Boolean(process.env.GOOGLE_CLIENT_EMAIL && process.env.GOOGLE_PRIVATE_KEY);
}
let cachedServiceAccountDriveClient = null;
function getDriveClient() {
    const oauthToken = getRequestGoogleAccessToken();
    if (oauthToken) {
        return google.drive({
            version: 'v3',
            auth: createOAuthClientFromToken(oauthToken),
        });
    }
    if (cachedServiceAccountDriveClient)
        return cachedServiceAccountDriveClient;
    const privateKey = (process.env.GOOGLE_PRIVATE_KEY || '').replace(/\\n/g, '\n');
    const auth = new google.auth.JWT({
        email: process.env.GOOGLE_CLIENT_EMAIL,
        key: privateKey,
        scopes: ['https://www.googleapis.com/auth/drive'],
    });
    cachedServiceAccountDriveClient = google.drive({ version: 'v3', auth });
    return cachedServiceAccountDriveClient;
}
const FOLDER_MAP_KEY = 'drive_subfolder_ids_json';
const PREVIEW_FILES_KEY = 'drive_preview_files_json';
async function getSavedFolderMap() {
    const settings = await readSheet('Settings');
    const row = settings.find((s) => s.setting_key === FOLDER_MAP_KEY);
    if (!row?.setting_value)
        return {};
    try {
        return JSON.parse(row.setting_value);
    }
    catch {
        return {};
    }
}
export async function createFolderStructure() {
    if (!isDriveConfigured()) {
        const mockMap = {};
        for (const f of DRIVE_SUBFOLDERS)
            mockMap[f] = `preview-${f.toLowerCase().replace(/\s+/g, '-')}`;
        return { rootFolderId: 'PREVIEW-ROOT', folders: mockMap, mode: 'memory_preview' };
    }
    const drive = getDriveClient();
    const rootId = getActiveRootFolderId();
    const existingMap = await getSavedFolderMap();
    const res = await drive.files.list({
        q: `'${rootId}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
        fields: 'files(id, name)',
    });
    const existingByName = new Map();
    for (const f of res.data.files || []) {
        if (f.name && f.id)
            existingByName.set(f.name, f.id);
    }
    const folderMap = {};
    for (const name of DRIVE_SUBFOLDERS) {
        if (existingByName.has(name)) {
            folderMap[name] = existingByName.get(name);
        }
        else if (existingMap[name]) {
            // Verify existing mapped folder still belongs to root or reuse/recreate cleanly
            folderMap[name] = existingMap[name];
        }
        else {
            const created = await drive.files.create({
                requestBody: {
                    name,
                    mimeType: 'application/vnd.google-apps.folder',
                    parents: [rootId],
                },
                fields: 'id',
            });
            if (created.data.id)
                folderMap[name] = created.data.id;
        }
    }
    await upsertSheetRow('Settings', 'setting_key', {
        setting_key: FOLDER_MAP_KEY,
        setting_value: JSON.stringify(folderMap),
        deskripsi: 'Mapping ID subfolder Google Drive JALENKU INDONESIA',
    });
    return { rootFolderId: rootId, folders: folderMap, mode: 'google_drive' };
}
export async function createRootDriveFolder(folderName = 'JALENKU INDONESIA') {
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
export function getFileUrl(fileId, isPublic = true) {
    if (!fileId)
        return '';
    if (fileId.startsWith('http') || fileId.startsWith('/'))
        return fileId;
    if (isPublic) {
        return `https://drive.google.com/uc?export=view&id=${encodeURIComponent(fileId)}`;
    }
    return `/api/admin/drive/file/${encodeURIComponent(fileId)}`;
}
export async function uploadFile(params) {
    const isPublic = !PRIVATE_FOLDERS.has(params.folderName);
    if (!isDriveConfigured()) {
        const id = `DRV-${Date.now().toString(36).toUpperCase()}`;
        const url = isPublic && params.mimeType.startsWith('image/')
            ? `data:${params.mimeType};base64,${params.buffer.toString('base64')}`
            : `/api/admin/drive/file/${id}`;
        const meta = {
            id,
            name: params.fileName,
            folder: params.folderName,
            mimeType: params.mimeType,
            size: params.buffer.length,
            url,
            isPublic,
            createdTime: new Date().toISOString(),
        };
        const settings = await readSheet('Settings');
        const row = settings.find((s) => s.setting_key === PREVIEW_FILES_KEY);
        const list = row?.setting_value ? JSON.parse(row.setting_value) : [];
        list.unshift(meta);
        await upsertSheetRow('Settings', 'setting_key', {
            setting_key: PREVIEW_FILES_KEY,
            setting_value: JSON.stringify(list.slice(0, 50)),
            deskripsi: 'Metadata file preview Google Drive',
        });
        return meta;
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
    });
    const fileId = created.data.id;
    if (isPublic) {
        await drive.permissions.create({
            fileId,
            requestBody: { role: 'reader', type: 'anyone' },
        });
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
export async function saveProductImage(buffer, fileName, mimeType) {
    return uploadFile({ buffer, fileName, mimeType, folderName: 'Product Images' });
}
export async function saveCategoryImage(buffer, fileName, mimeType) {
    return uploadFile({ buffer, fileName, mimeType, folderName: 'Category Images' });
}
export async function deleteFile(fileId) {
    if (!isDriveConfigured()) {
        const settings = await readSheet('Settings');
        const row = settings.find((s) => s.setting_key === PREVIEW_FILES_KEY);
        if (!row?.setting_value)
            return false;
        const list = JSON.parse(row.setting_value);
        const filtered = list.filter((f) => f.id !== fileId);
        await upsertSheetRow('Settings', 'setting_key', {
            setting_key: PREVIEW_FILES_KEY,
            setting_value: JSON.stringify(filtered),
            deskripsi: 'Metadata file preview Google Drive',
        });
        return filtered.length < list.length;
    }
    const drive = getDriveClient();
    await drive.files.delete({ fileId });
    return true;
}
export async function listDriveFiles() {
    if (!isDriveConfigured()) {
        const settings = await readSheet('Settings');
        const row = settings.find((s) => s.setting_key === PREVIEW_FILES_KEY);
        if (!row?.setting_value)
            return [];
        try {
            return JSON.parse(row.setting_value);
        }
        catch {
            return [];
        }
    }
    const drive = getDriveClient();
    const { folders } = await createFolderStructure();
    const folderIdToName = new Map();
    for (const [name, id] of Object.entries(folders)) {
        folderIdToName.set(id, name);
    }
    const allFiles = [];
    for (const [folderName, folderId] of Object.entries(folders)) {
        const res = await drive.files.list({
            q: `'${folderId}' in parents and trashed = false`,
            fields: 'files(id, name, mimeType, size, createdTime)',
            pageSize: 50,
        });
        const isPublic = !PRIVATE_FOLDERS.has(folderName);
        for (const f of res.data.files || []) {
            if (!f.id)
                continue;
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
export async function downloadDriveFile(fileId) {
    if (!isDriveConfigured() && !getRequestGoogleAccessToken()) {
        throw new Error('Google Drive belum terhubung.');
    }
    const drive = getDriveClient();
    const meta = await drive.files.get({
        fileId,
        fields: 'id, name, mimeType',
    });
    const media = await drive.files.get({ fileId, alt: 'media' }, { responseType: 'arraybuffer' });
    return {
        name: meta.data.name || 'file',
        mimeType: meta.data.mimeType || 'application/octet-stream',
        data: Buffer.from(media.data),
    };
}
export async function browseUserDriveWorkspace() {
    const oauthToken = getRequestGoogleAccessToken();
    if (!oauthToken && !(process.env.GOOGLE_CLIENT_EMAIL && process.env.GOOGLE_PRIVATE_KEY)) {
        throw new Error('Hubungkan akun Google terlebih dahulu untuk menelusuri Google Drive.');
    }
    const drive = getDriveClient();
    const [aboutRes, sheetsRes, foldersRes] = await Promise.all([
        drive.about.get({ fields: 'user(displayName, emailAddress)' }).catch(() => null),
        drive.files.list({
            q: "mimeType = 'application/vnd.google-apps.spreadsheet' and trashed = false",
            fields: 'files(id, name, modifiedTime, webViewLink)',
            orderBy: 'modifiedTime desc',
            pageSize: 25,
        }),
        drive.files.list({
            q: "mimeType = 'application/vnd.google-apps.folder' and trashed = false",
            fields: 'files(id, name, modifiedTime, webViewLink)',
            orderBy: 'modifiedTime desc',
            pageSize: 25,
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
export async function autoDetectWorkspaceResources() {
    const oauthToken = getRequestGoogleAccessToken();
    if (!oauthToken && !(process.env.GOOGLE_CLIENT_EMAIL && process.env.GOOGLE_PRIVATE_KEY)) {
        throw new Error('Hubungkan akun Google terlebih dahulu.');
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
export async function testDriveConnection() {
    const rootFolderId = getActiveRootFolderId();
    const hasOAuth = Boolean(getRequestGoogleAccessToken());
    const hasSA = Boolean(process.env.GOOGLE_CLIENT_EMAIL && process.env.GOOGLE_PRIVATE_KEY);
    if (!isDriveConfigured()) {
        let googleAccountEmail;
        if (hasOAuth) {
            try {
                const drive = getDriveClient();
                const about = await drive.about.get({ fields: 'user(emailAddress)' });
                googleAccountEmail = about.data.user?.emailAddress || undefined;
            }
            catch {
                // ignore
            }
        }
        return {
            connected: false,
            mode: 'memory_preview',
            authSource: hasOAuth ? 'workspace_oauth' : hasSA ? 'service_account' : 'none',
            rootFolderId: rootFolderId || undefined,
            googleAccountEmail,
            error: !hasOAuth && !hasSA
                ? 'Hubungkan akun Google di menu Integrasi Sistem untuk membuat folder Drive toko otomatis.'
                : 'Folder Google Drive JALENKU INDONESIA belum dibuat otomatis.',
        };
    }
    try {
        const drive = getDriveClient();
        const res = await drive.files.get({
            fileId: rootFolderId,
            fields: 'id, name, mimeType',
        });
        return {
            connected: true,
            mode: 'google_drive',
            authSource: hasOAuth ? 'workspace_oauth' : 'service_account',
            rootFolderId: res.data.id || '',
            rootFolderUrl: res.data.id ? `https://drive.google.com/drive/folders/${res.data.id}` : undefined,
            rootFolderName: res.data.name || 'JALENKU INDONESIA',
        };
    }
    catch (err) {
        return {
            connected: false,
            mode: 'google_drive',
            authSource: hasOAuth ? 'workspace_oauth' : 'service_account',
            rootFolderId,
            error: err instanceof Error ? err.message : 'Gagal terhubung ke Google Drive API',
        };
    }
}
