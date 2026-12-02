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
let explicitSpreadsheetOverride = false;
let explicitRootFolderOverride = false;

interface DiskConfigResult {
  spreadsheetId?: string;
  rootFolderId?: string;
  hasSpreadsheetKey: boolean;
  hasRootFolderKey: boolean;
  updatedAt?: string;
}

function readDiskConfig(): DiskConfigResult {
  try {
    if (!fs.existsSync(CONFIG_FILE_PATH)) {
      return { hasSpreadsheetKey: false, hasRootFolderKey: false };
    }
    const raw = fs.readFileSync(CONFIG_FILE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const hasSpreadsheetKey =
      Object.prototype.hasOwnProperty.call(parsed, 'spreadsheetId') &&
      typeof parsed.spreadsheetId === 'string';
    const hasRootFolderKey =
      Object.prototype.hasOwnProperty.call(parsed, 'rootFolderId') &&
      typeof parsed.rootFolderId === 'string';
    return {
      spreadsheetId: hasSpreadsheetKey ? (parsed.spreadsheetId as string).trim() : undefined,
      rootFolderId: hasRootFolderKey ? (parsed.rootFolderId as string).trim() : undefined,
      hasSpreadsheetKey,
      hasRootFolderKey,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : undefined,
    };
  } catch {
    return { hasSpreadsheetKey: false, hasRootFolderKey: false };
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
  const envSpreadsheetId = (process.env.GOOGLE_SPREADSHEET_ID || '').trim();
  const envRootFolderId = (process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID || '').trim();

  if (!memoryResourceConfig) {
    const disk = readDiskConfig();
    if (disk.hasSpreadsheetKey) explicitSpreadsheetOverride = true;
    if (disk.hasRootFolderKey) explicitRootFolderOverride = true;
    memoryResourceConfig = {
      spreadsheetId: disk.hasSpreadsheetKey ? disk.spreadsheetId || '' : envSpreadsheetId,
      rootFolderId: disk.hasRootFolderKey ? disk.rootFolderId || '' : envRootFolderId,
      updatedAt: disk.updatedAt,
    };
  }

  const store = workspaceAls.getStore();

  const spreadsheetId =
    store?.spreadsheetIdOverride !== undefined
      ? store.spreadsheetIdOverride
      : explicitSpreadsheetOverride
        ? memoryResourceConfig.spreadsheetId
        : envSpreadsheetId || memoryResourceConfig.spreadsheetId || '';

  const rootFolderId =
    store?.rootFolderIdOverride !== undefined
      ? store.rootFolderIdOverride
      : explicitRootFolderOverride
        ? memoryResourceConfig.rootFolderId
        : envRootFolderId || memoryResourceConfig.rootFolderId || '';

  return {
    spreadsheetId,
    rootFolderId,
    updatedAt: memoryResourceConfig.updatedAt,
  };
}

export function getWorkspaceResourceOverrideState(): {
  spreadsheetOverridden: boolean;
  rootFolderOverridden: boolean;
} {
  // Ensure disk config has been loaded at least once
  getWorkspaceResourceConfig();
  const store = workspaceAls.getStore();
  return {
    spreadsheetOverridden:
      store?.spreadsheetIdOverride !== undefined || explicitSpreadsheetOverride,
    rootFolderOverridden:
      store?.rootFolderIdOverride !== undefined || explicitRootFolderOverride,
  };
}

export function saveWorkspaceResourceConfig(partial: {
  spreadsheetId?: string;
  rootFolderId?: string;
}): WorkspaceResourceConfig {
  const current = getWorkspaceResourceConfig();
  const nextSheetId =
    partial.spreadsheetId !== undefined
      ? extractGoogleResourceId(partial.spreadsheetId, 'spreadsheet')
      : current.spreadsheetId;
  const nextFolderId =
    partial.rootFolderId !== undefined
      ? extractGoogleResourceId(partial.rootFolderId, 'folder')
      : current.rootFolderId;

  if (partial.spreadsheetId !== undefined) {
    explicitSpreadsheetOverride = true;
  }
  if (partial.rootFolderId !== undefined) {
    explicitRootFolderOverride = true;
  }

  const next: WorkspaceResourceConfig = {
    spreadsheetId: nextSheetId,
    rootFolderId: nextFolderId,
    updatedAt: new Date().toISOString(),
  };
  memoryResourceConfig = next;
  const store = workspaceAls.getStore();
  if (store) {
    if (partial.spreadsheetId !== undefined) {
      store.spreadsheetIdOverride = nextSheetId;
    }
    if (partial.rootFolderId !== undefined) {
      store.rootFolderIdOverride = nextFolderId;
    }
  }
  try {
    fs.writeFileSync(CONFIG_FILE_PATH, JSON.stringify(next, null, 2), 'utf8');
  } catch {
    // Ignore read-only filesystem errors (e.g. serverless /tmp only environments)
  }
  return next;
}

export function clearWorkspaceResourceConfig(): WorkspaceResourceConfig {
  explicitSpreadsheetOverride = false;
  explicitRootFolderOverride = false;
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
