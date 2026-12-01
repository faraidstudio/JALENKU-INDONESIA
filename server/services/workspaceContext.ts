import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AsyncLocalStorage } from 'node:async_hooks';
import { google } from 'googleapis';

interface WorkspaceRequestStore {
  googleAccessToken?: string;
  spreadsheetIdOverride?: string;
  rootFolderIdOverride?: string;
}

const workspaceAls = new AsyncLocalStorage<WorkspaceRequestStore>();

export function runWithGoogleAccessToken<T>(
  token: string | undefined,
  fn: () => T,
  overrides?: { spreadsheetId?: string; rootFolderId?: string }
): T {
  return workspaceAls.run(
    {
      googleAccessToken: token,
      spreadsheetIdOverride: overrides?.spreadsheetId,
      rootFolderIdOverride: overrides?.rootFolderId,
    },
    fn
  );
}

export function getRequestGoogleAccessToken(): string | undefined {
  return workspaceAls.getStore()?.googleAccessToken;
}

export function createOAuthClientFromToken(accessToken: string) {
  const oauth2Client = new google.auth.OAuth2();
  oauth2Client.setCredentials({ access_token: accessToken });
  return oauth2Client;
}

export interface WorkspaceResourceConfig {
  spreadsheetId: string;
  rootFolderId: string;
  updatedAt?: string;
}

const CONFIG_FILE_PATH = process.env.VERCEL
  ? path.join(os.tmpdir(), '.jalenku-workspace.json')
  : path.resolve(process.cwd(), '.jalenku-workspace.json');

let memoryResourceConfig: WorkspaceResourceConfig | null = null;
let hasExplicitResourceOverride = false;

function readDiskConfig(): Partial<WorkspaceResourceConfig> {
  try {
    if (!fs.existsSync(CONFIG_FILE_PATH)) return {};
    const raw = fs.readFileSync(CONFIG_FILE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<WorkspaceResourceConfig>;
    return {
      spreadsheetId: typeof parsed.spreadsheetId === 'string' ? parsed.spreadsheetId.trim() : '',
      rootFolderId: typeof parsed.rootFolderId === 'string' ? parsed.rootFolderId.trim() : '',
      updatedAt: parsed.updatedAt,
    };
  } catch {
    return {};
  }
}

export function extractGoogleResourceId(input: string, kind: 'spreadsheet' | 'folder'): string {
  const trimmed = String(input || '').trim();
  if (!trimmed) return '';
  if (kind === 'spreadsheet') {
    const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
    if (match?.[1]) return match[1];
  } else {
    const match = trimmed.match(/\/folders\/([a-zA-Z0-9-_]+)/);
    if (match?.[1]) return match[1];
    const openMatch = trimmed.match(/[?&]id=([a-zA-Z0-9-_]+)/);
    if (openMatch?.[1]) return openMatch[1];
  }
  return trimmed;
}

export function getWorkspaceResourceConfig(): WorkspaceResourceConfig {
  if (!memoryResourceConfig) {
    const disk = readDiskConfig();
    if (disk.spreadsheetId || disk.rootFolderId) {
      hasExplicitResourceOverride = true;
    }
    memoryResourceConfig = {
      spreadsheetId: disk.spreadsheetId || (process.env.GOOGLE_SPREADSHEET_ID || '').trim(),
      rootFolderId: disk.rootFolderId || (process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID || '').trim(),
      updatedAt: disk.updatedAt,
    };
  }
  const store = workspaceAls.getStore();
  const envSpreadsheetId = (process.env.GOOGLE_SPREADSHEET_ID || '').trim();
  const envRootFolderId = (process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID || '').trim();

  return {
    spreadsheetId:
      store?.spreadsheetIdOverride ||
      (hasExplicitResourceOverride ? memoryResourceConfig.spreadsheetId : '') ||
      envSpreadsheetId ||
      memoryResourceConfig.spreadsheetId ||
      '',
    rootFolderId:
      store?.rootFolderIdOverride ||
      (hasExplicitResourceOverride ? memoryResourceConfig.rootFolderId : '') ||
      envRootFolderId ||
      memoryResourceConfig.rootFolderId ||
      '',
    updatedAt: memoryResourceConfig.updatedAt,
  };
}

export function saveWorkspaceResourceConfig(partial: {
  spreadsheetId?: string;
  rootFolderId?: string;
}): WorkspaceResourceConfig {
  const current = getWorkspaceResourceConfig();
  const next: WorkspaceResourceConfig = {
    spreadsheetId:
      partial.spreadsheetId !== undefined
        ? extractGoogleResourceId(partial.spreadsheetId, 'spreadsheet')
        : current.spreadsheetId,
    rootFolderId:
      partial.rootFolderId !== undefined
        ? extractGoogleResourceId(partial.rootFolderId, 'folder')
        : current.rootFolderId,
    updatedAt: new Date().toISOString(),
  };
  memoryResourceConfig = next;
  hasExplicitResourceOverride = true;
  const store = workspaceAls.getStore();
  if (store) {
    store.spreadsheetIdOverride = next.spreadsheetId || undefined;
    store.rootFolderIdOverride = next.rootFolderId || undefined;
  }
  try {
    fs.writeFileSync(CONFIG_FILE_PATH, JSON.stringify(next, null, 2), 'utf8');
  } catch {
    // Ignore read-only filesystem errors (e.g. serverless /tmp only environments)
  }
  return next;
}

export function clearWorkspaceResourceConfig(): WorkspaceResourceConfig {
  hasExplicitResourceOverride = false;
  memoryResourceConfig = null;
  const store = workspaceAls.getStore();
  if (store) {
    store.spreadsheetIdOverride = undefined;
    store.rootFolderIdOverride = undefined;
  }
  try {
    if (fs.existsSync(CONFIG_FILE_PATH)) {
      fs.unlinkSync(CONFIG_FILE_PATH);
    }
  } catch {
    // Ignore filesystem errors
  }
  return getWorkspaceResourceConfig();
}
