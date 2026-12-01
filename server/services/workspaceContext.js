import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AsyncLocalStorage } from 'node:async_hooks';
import { google } from 'googleapis';
const workspaceAls = new AsyncLocalStorage();
export function runWithGoogleAccessToken(token, fn) {
    return workspaceAls.run({ googleAccessToken: token }, fn);
}
export function getRequestGoogleAccessToken() {
    return workspaceAls.getStore()?.googleAccessToken;
}
export function createOAuthClientFromToken(accessToken) {
    const oauth2Client = new google.auth.OAuth2();
    oauth2Client.setCredentials({ access_token: accessToken });
    return oauth2Client;
}
const CONFIG_FILE_PATH = process.env.VERCEL
    ? path.join(os.tmpdir(), '.jalenku-workspace.json')
    : path.resolve(process.cwd(), '.jalenku-workspace.json');
let memoryResourceConfig = null;
function readDiskConfig() {
    try {
        if (!fs.existsSync(CONFIG_FILE_PATH))
            return {};
        const raw = fs.readFileSync(CONFIG_FILE_PATH, 'utf8');
        const parsed = JSON.parse(raw);
        return {
            spreadsheetId: typeof parsed.spreadsheetId === 'string' ? parsed.spreadsheetId.trim() : '',
            rootFolderId: typeof parsed.rootFolderId === 'string' ? parsed.rootFolderId.trim() : '',
            updatedAt: parsed.updatedAt,
        };
    }
    catch {
        return {};
    }
}
export function extractGoogleResourceId(input, kind) {
    const trimmed = String(input || '').trim();
    if (!trimmed)
        return '';
    if (kind === 'spreadsheet') {
        const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
        if (match?.[1])
            return match[1];
    }
    else {
        const match = trimmed.match(/\/folders\/([a-zA-Z0-9-_]+)/);
        if (match?.[1])
            return match[1];
        const openMatch = trimmed.match(/[?&]id=([a-zA-Z0-9-_]+)/);
        if (openMatch?.[1])
            return openMatch[1];
    }
    return trimmed;
}
export function getWorkspaceResourceConfig() {
    if (!memoryResourceConfig) {
        const disk = readDiskConfig();
        memoryResourceConfig = {
            spreadsheetId: disk.spreadsheetId || (process.env.GOOGLE_SPREADSHEET_ID || '').trim(),
            rootFolderId: disk.rootFolderId || (process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID || '').trim(),
            updatedAt: disk.updatedAt,
        };
    }
    return {
        spreadsheetId: memoryResourceConfig.spreadsheetId || (process.env.GOOGLE_SPREADSHEET_ID || '').trim(),
        rootFolderId: memoryResourceConfig.rootFolderId || (process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID || '').trim(),
        updatedAt: memoryResourceConfig.updatedAt,
    };
}
export function saveWorkspaceResourceConfig(partial) {
    const current = getWorkspaceResourceConfig();
    const next = {
        spreadsheetId: partial.spreadsheetId !== undefined
            ? extractGoogleResourceId(partial.spreadsheetId, 'spreadsheet')
            : current.spreadsheetId,
        rootFolderId: partial.rootFolderId !== undefined
            ? extractGoogleResourceId(partial.rootFolderId, 'folder')
            : current.rootFolderId,
        updatedAt: new Date().toISOString(),
    };
    memoryResourceConfig = next;
    try {
        fs.writeFileSync(CONFIG_FILE_PATH, JSON.stringify(next, null, 2), 'utf8');
    }
    catch {
        // Ignore read-only filesystem errors (e.g. serverless /tmp only environments)
    }
    return next;
}
