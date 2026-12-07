import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AsyncLocalStorage } from 'node:async_hooks';
import { google } from 'googleapis';

interface WorkspaceRequestStore {
  googleAccessToken?: string;
  spreadsheetIdOverride?: string;
  rootFolderIdOverride?: string;
  gasWebAppUrlOverride?: string;
  gasSharedSecretOverride?: string;
  requestOrigin?: string;
}

const workspaceAls = new AsyncLocalStorage<WorkspaceRequestStore>();

export function runWithGoogleAccessToken<T>(
  token: string | undefined,
  fn: () => T,
  overrides?: {
    spreadsheetId?: string;
    rootFolderId?: string;
    gasWebAppUrl?: string;
    gasSharedSecret?: string;
    requestOrigin?: string;
  }
): T {
  return workspaceAls.run(
    {
      googleAccessToken: token,
      spreadsheetIdOverride: overrides?.spreadsheetId,
      rootFolderIdOverride: overrides?.rootFolderId,
      gasWebAppUrlOverride: overrides?.gasWebAppUrl,
      gasSharedSecretOverride: overrides?.gasSharedSecret,
      requestOrigin: overrides?.requestOrigin,
    },
    fn
  );
}

function isLocalhostUrl(url: string): boolean {
  return /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?(\/|$)/i.test(url.trim());
}

function normalizeOriginUrl(raw?: string): string {
  const clean = String(raw || '').trim().replace(/\/+$/, '');
  if (!clean) return '';
  if (!/^https?:\/\/[a-zA-Z0-9.-]+(:\d+)?$/i.test(clean)) return '';
  return clean;
}

export function getAppBaseUrl(): string {
  const envAppUrl = normalizeOriginUrl(process.env.APP_URL);
  if (envAppUrl && !isLocalhostUrl(envAppUrl)) {
    return envAppUrl;
  }

  const reqOrigin = normalizeOriginUrl(workspaceAls.getStore()?.requestOrigin);
  if (reqOrigin && !isLocalhostUrl(reqOrigin)) {
    return reqOrigin;
  }

  const vercelProd = String(process.env.VERCEL_PROJECT_PRODUCTION_URL || '').trim();
  if (vercelProd) {
    return `https://${vercelProd.replace(/^https?:\/\//i, '').replace(/\/+$/, '')}`;
  }

  const vercelUrl = String(process.env.VERCEL_URL || '').trim();
  if (vercelUrl) {
    return `https://${vercelUrl.replace(/^https?:\/\//i, '').replace(/\/+$/, '')}`;
  }

  if (reqOrigin) return reqOrigin;
  if (envAppUrl) return envAppUrl;
  return 'https://jalenkuindonesia.vercel.app';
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
  gasWebAppUrl?: string;
  gasSharedSecret?: string;
  updatedAt?: string;
}

const CONFIG_FILE_PATH = process.env.VERCEL
  ? path.join(os.tmpdir(), '.jalenku-workspace.json')
  : path.resolve(process.cwd(), '.jalenku-workspace.json');

let memoryResourceConfig: WorkspaceResourceConfig | null = null;
let explicitSpreadsheetOverride = false;
let explicitRootFolderOverride = false;
let explicitGasUrlOverride = false;
let explicitGasSecretOverride = false;

interface DiskConfigResult {
  spreadsheetId?: string;
  rootFolderId?: string;
  gasWebAppUrl?: string;
  gasSharedSecret?: string;
  hasSpreadsheetKey: boolean;
  hasRootFolderKey: boolean;
  hasGasUrlKey: boolean;
  hasGasSecretKey: boolean;
  updatedAt?: string;
}

function readDiskConfig(): DiskConfigResult {
  try {
    if (!fs.existsSync(CONFIG_FILE_PATH)) {
      return {
        hasSpreadsheetKey: false,
        hasRootFolderKey: false,
        hasGasUrlKey: false,
        hasGasSecretKey: false,
      };
    }
    const raw = fs.readFileSync(CONFIG_FILE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const hasSpreadsheetKey =
      Object.prototype.hasOwnProperty.call(parsed, 'spreadsheetId') &&
      typeof parsed.spreadsheetId === 'string';
    const hasRootFolderKey =
      Object.prototype.hasOwnProperty.call(parsed, 'rootFolderId') &&
      typeof parsed.rootFolderId === 'string';
    const hasGasUrlKey =
      Object.prototype.hasOwnProperty.call(parsed, 'gasWebAppUrl') &&
      typeof parsed.gasWebAppUrl === 'string';
    const hasGasSecretKey =
      Object.prototype.hasOwnProperty.call(parsed, 'gasSharedSecret') &&
      typeof parsed.gasSharedSecret === 'string';
    return {
      spreadsheetId: hasSpreadsheetKey ? (parsed.spreadsheetId as string).trim() : undefined,
      rootFolderId: hasRootFolderKey ? (parsed.rootFolderId as string).trim() : undefined,
      gasWebAppUrl: hasGasUrlKey ? (parsed.gasWebAppUrl as string).trim() : undefined,
      gasSharedSecret: hasGasSecretKey ? (parsed.gasSharedSecret as string).trim() : undefined,
      hasSpreadsheetKey,
      hasRootFolderKey,
      hasGasUrlKey,
      hasGasSecretKey,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : undefined,
    };
  } catch {
    return {
      hasSpreadsheetKey: false,
      hasRootFolderKey: false,
      hasGasUrlKey: false,
      hasGasSecretKey: false,
    };
  }
}

function writeDiskConfig(cfg: WorkspaceResourceConfig): void {
  try {
    const toPersist: Record<string, string> = {};
    if (explicitSpreadsheetOverride || cfg.spreadsheetId) {
      toPersist.spreadsheetId = cfg.spreadsheetId;
    }
    if (explicitRootFolderOverride || cfg.rootFolderId) {
      toPersist.rootFolderId = cfg.rootFolderId;
    }
    if (explicitGasUrlOverride || cfg.gasWebAppUrl) {
      toPersist.gasWebAppUrl = cfg.gasWebAppUrl || '';
    }
    if (explicitGasSecretOverride || cfg.gasSharedSecret) {
      toPersist.gasSharedSecret = cfg.gasSharedSecret || '';
    }
    if (cfg.updatedAt) {
      toPersist.updatedAt = cfg.updatedAt;
    }
    fs.writeFileSync(CONFIG_FILE_PATH, JSON.stringify(toPersist, null, 2), 'utf8');
  } catch {
    // Ignore read-only filesystem errors (e.g. serverless /tmp only environments)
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

function ensureMemoryLoaded(): WorkspaceResourceConfig {
  const envSpreadsheetId = (process.env.GOOGLE_SPREADSHEET_ID || '').trim();
  const envRootFolderId = (process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID || '').trim();
  const envGasUrl = (process.env.GAS_WEB_APP_URL || '').trim();
  const envGasSecret = (process.env.GAS_SHARED_SECRET || '').trim();

  if (!memoryResourceConfig) {
    const disk = readDiskConfig();
    if (disk.hasSpreadsheetKey) explicitSpreadsheetOverride = true;
    if (disk.hasRootFolderKey) explicitRootFolderOverride = true;
    if (disk.hasGasUrlKey) explicitGasUrlOverride = true;
    if (disk.hasGasSecretKey) explicitGasSecretOverride = true;
    memoryResourceConfig = {
      spreadsheetId: disk.hasSpreadsheetKey ? disk.spreadsheetId || '' : envSpreadsheetId,
      rootFolderId: disk.hasRootFolderKey ? disk.rootFolderId || '' : envRootFolderId,
      gasWebAppUrl: disk.hasGasUrlKey ? disk.gasWebAppUrl || '' : envGasUrl,
      gasSharedSecret: disk.hasGasSecretKey ? disk.gasSharedSecret || '' : envGasSecret,
      updatedAt: disk.updatedAt,
    };
  }
  return memoryResourceConfig;
}

export function getWorkspaceResourceConfig(): WorkspaceResourceConfig {
  const mem = ensureMemoryLoaded();
  const envSpreadsheetId = (process.env.GOOGLE_SPREADSHEET_ID || '').trim();
  const envRootFolderId = (process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID || '').trim();
  const store = workspaceAls.getStore();

  const spreadsheetId =
    store?.spreadsheetIdOverride !== undefined
      ? store.spreadsheetIdOverride
      : explicitSpreadsheetOverride
        ? mem.spreadsheetId
        : envSpreadsheetId || mem.spreadsheetId || '';

  const rootFolderId =
    store?.rootFolderIdOverride !== undefined
      ? store.rootFolderIdOverride
      : explicitRootFolderOverride
        ? mem.rootFolderId
        : envRootFolderId || mem.rootFolderId || '';

  return {
    spreadsheetId,
    rootFolderId,
    gasWebAppUrl: mem.gasWebAppUrl,
    gasSharedSecret: mem.gasSharedSecret,
    updatedAt: mem.updatedAt,
  };
}

export function getRuntimeGasCredentials(): {
  webAppUrl: string;
  sharedSecret: string;
  configured: boolean;
  source: 'app_settings' | 'env' | 'none';
} {
  const mem = ensureMemoryLoaded();
  const envUrl = (process.env.GAS_WEB_APP_URL || '').trim();
  const envSecret = (process.env.GAS_SHARED_SECRET || '').trim();
  const store = workspaceAls.getStore();

  const webAppUrl =
    store?.gasWebAppUrlOverride !== undefined
      ? store.gasWebAppUrlOverride
      : explicitGasUrlOverride
        ? (mem.gasWebAppUrl || '').trim()
        : (mem.gasWebAppUrl || envUrl || '').trim();

  const sharedSecret =
    store?.gasSharedSecretOverride !== undefined
      ? store.gasSharedSecretOverride
      : explicitGasSecretOverride
        ? (mem.gasSharedSecret || '').trim()
        : (mem.gasSharedSecret || envSecret || '').trim();

  const configured = Boolean(webAppUrl && sharedSecret);
  const fromApp =
    store?.gasWebAppUrlOverride !== undefined ||
    store?.gasSharedSecretOverride !== undefined ||
    (explicitGasUrlOverride && Boolean(mem.gasWebAppUrl)) ||
    (explicitGasSecretOverride && Boolean(mem.gasSharedSecret));

  const source: 'app_settings' | 'env' | 'none' = fromApp
    ? 'app_settings'
    : envUrl || envSecret
      ? 'env'
      : 'none';

  return {
    webAppUrl,
    sharedSecret,
    configured,
    source,
  };
}

export function isGasBridgeConfigured(): boolean {
  return getRuntimeGasCredentials().configured;
}

export function saveGasCredentialsToWorkspace(partial: {
  webAppUrl?: string;
  sharedSecret?: string;
  clearSharedSecret?: boolean;
}): {
  webAppUrl: string;
  sharedSecret: string;
  configured: boolean;
  source: 'app_settings' | 'env' | 'none';
} {
  const mem = ensureMemoryLoaded();
  const currentGas = getRuntimeGasCredentials();

  const nextUrl =
    partial.webAppUrl !== undefined ? partial.webAppUrl.trim() : currentGas.webAppUrl;
  const nextSecret = partial.clearSharedSecret
    ? ''
    : partial.sharedSecret !== undefined && partial.sharedSecret.trim() !== ''
      ? partial.sharedSecret.trim()
      : currentGas.sharedSecret;

  if (partial.webAppUrl !== undefined) {
    explicitGasUrlOverride = true;
  }
  if (partial.clearSharedSecret || (partial.sharedSecret !== undefined && partial.sharedSecret.trim() !== '')) {
    explicitGasSecretOverride = true;
  }

  const next: WorkspaceResourceConfig = {
    spreadsheetId: mem.spreadsheetId,
    rootFolderId: mem.rootFolderId,
    gasWebAppUrl: nextUrl,
    gasSharedSecret: nextSecret,
    updatedAt: new Date().toISOString(),
  };
  memoryResourceConfig = next;

  const store = workspaceAls.getStore();
  if (store) {
    if (partial.webAppUrl !== undefined) {
      store.gasWebAppUrlOverride = nextUrl;
    }
    if (partial.clearSharedSecret || (partial.sharedSecret !== undefined && partial.sharedSecret.trim() !== '')) {
      store.gasSharedSecretOverride = nextSecret;
    }
  }

  writeDiskConfig(next);
  return getRuntimeGasCredentials();
}

export function getWorkspaceResourceOverrideState(): {
  spreadsheetOverridden: boolean;
  rootFolderOverridden: boolean;
} {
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
    gasWebAppUrl: current.gasWebAppUrl,
    gasSharedSecret: current.gasSharedSecret,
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
  writeDiskConfig(next);
  return next;
}

export function clearWorkspaceResourceConfig(): WorkspaceResourceConfig {
  explicitSpreadsheetOverride = false;
  explicitRootFolderOverride = false;
  const mem = ensureMemoryLoaded();
  memoryResourceConfig = {
    spreadsheetId: (process.env.GOOGLE_SPREADSHEET_ID || '').trim(),
    rootFolderId: (process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID || '').trim(),
    gasWebAppUrl: mem.gasWebAppUrl,
    gasSharedSecret: mem.gasSharedSecret,
    updatedAt: new Date().toISOString(),
  };
  const store = workspaceAls.getStore();
  if (store) {
    store.spreadsheetIdOverride = undefined;
    store.rootFolderIdOverride = undefined;
  }
  writeDiskConfig(memoryResourceConfig);
  return getWorkspaceResourceConfig();
}

export function applyCloudHydratedWorkspaceConfig(params: {
  spreadsheetId?: string;
  rootFolderId?: string;
  spreadsheetCleared?: boolean;
  rootFolderCleared?: boolean;
  updatedAt?: string;
}): WorkspaceResourceConfig {
  const current = getWorkspaceResourceConfig();
  let changed = false;

  let nextSheet = current.spreadsheetId;
  let nextFolder = current.rootFolderId;

  if (params.spreadsheetCleared) {
    explicitSpreadsheetOverride = true;
    nextSheet = '';
    changed = true;
  } else if (params.spreadsheetId && params.spreadsheetId !== current.spreadsheetId) {
    explicitSpreadsheetOverride = true;
    nextSheet = params.spreadsheetId;
    changed = true;
  } else if (params.spreadsheetId) {
    explicitSpreadsheetOverride = true;
  }

  if (params.rootFolderCleared) {
    explicitRootFolderOverride = true;
    nextFolder = '';
    changed = true;
  } else if (params.rootFolderId && params.rootFolderId !== current.rootFolderId) {
    explicitRootFolderOverride = true;
    nextFolder = params.rootFolderId;
    changed = true;
  } else if (params.rootFolderId) {
    explicitRootFolderOverride = true;
  }

  const next: WorkspaceResourceConfig = {
    spreadsheetId: nextSheet,
    rootFolderId: nextFolder,
    gasWebAppUrl: current.gasWebAppUrl,
    gasSharedSecret: current.gasSharedSecret,
    updatedAt: params.updatedAt || current.updatedAt || new Date().toISOString(),
  };
  memoryResourceConfig = next;

  if (changed || explicitSpreadsheetOverride || explicitRootFolderOverride) {
    writeDiskConfig(next);
  }

  return next;
}

export function syncVerifiedAdminHeadersToRuntime(): {
  workspaceChanged: boolean;
  gasChanged: boolean;
} {
  const store = workspaceAls.getStore();
  if (!store) return { workspaceChanged: false, gasChanged: false };

  const mem = ensureMemoryLoaded();
  const envSheet = (process.env.GOOGLE_SPREADSHEET_ID || '').trim();
  const envFolder = (process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID || '').trim();
  const envGasUrl = (process.env.GAS_WEB_APP_URL || '').trim();
  const envGasSecret = (process.env.GAS_SHARED_SECRET || '').trim();

  let workspaceChanged = false;
  let gasChanged = false;

  let nextSheet = mem.spreadsheetId;
  let nextFolder = mem.rootFolderId;
  let nextGasUrl = mem.gasWebAppUrl || '';
  let nextGasSecret = mem.gasSharedSecret || '';

  if (
    store.gasWebAppUrlOverride &&
    store.gasWebAppUrlOverride.trim() &&
    !nextGasUrl.trim() &&
    !envGasUrl
  ) {
    nextGasUrl = store.gasWebAppUrlOverride.trim();
    explicitGasUrlOverride = true;
    gasChanged = true;
  }

  if (
    store.gasSharedSecretOverride &&
    store.gasSharedSecretOverride.trim() &&
    !nextGasSecret.trim() &&
    !envGasSecret
  ) {
    nextGasSecret = store.gasSharedSecretOverride.trim();
    explicitGasSecretOverride = true;
    gasChanged = true;
  }

  if (
    store.spreadsheetIdOverride &&
    store.spreadsheetIdOverride.trim() &&
    !nextSheet.trim() &&
    !envSheet
  ) {
    nextSheet = store.spreadsheetIdOverride.trim();
    explicitSpreadsheetOverride = true;
    workspaceChanged = true;
  }

  if (
    store.rootFolderIdOverride &&
    store.rootFolderIdOverride.trim() &&
    !nextFolder.trim() &&
    !envFolder
  ) {
    nextFolder = store.rootFolderIdOverride.trim();
    explicitRootFolderOverride = true;
    workspaceChanged = true;
  }

  if (workspaceChanged || gasChanged) {
    const next: WorkspaceResourceConfig = {
      spreadsheetId: nextSheet,
      rootFolderId: nextFolder,
      gasWebAppUrl: nextGasUrl,
      gasSharedSecret: nextGasSecret,
      updatedAt: new Date().toISOString(),
    };
    memoryResourceConfig = next;
    writeDiskConfig(next);
  }

  return { workspaceChanged, gasChanged };
}

