const WORKSPACE_SHEET_HINT_KEY = 'jalenku_workspace_spreadsheet_id';
const WORKSPACE_FOLDER_HINT_KEY = 'jalenku_workspace_root_folder_id';
export const WORKSPACE_CLEARED_SENTINEL = '__CLEARED__';

function readStoredHint(key: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const val = window.localStorage.getItem(key);
    if (val === null) return null;
    const trimmed = val.trim();
    return trimmed ? trimmed : null;
  } catch {
    return null;
  }
}

function writeStoredHint(key: string, value: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (value === null) {
      window.localStorage.removeItem(key);
    } else if (value === WORKSPACE_CLEARED_SENTINEL || value.trim() === '') {
      window.localStorage.setItem(key, WORKSPACE_CLEARED_SENTINEL);
    } else {
      window.localStorage.setItem(key, value.trim());
    }
  } catch {
    // Ignore storage quota/private mode errors
  }
}

let memoryBearerToken: string | null = null;
let memoryWorkspaceToken: string | null = null;
let memoryWorkspaceSpreadsheetId: string | null = readStoredHint(WORKSPACE_SHEET_HINT_KEY);
let memoryWorkspaceRootFolderId: string | null = readStoredHint(WORKSPACE_FOLDER_HINT_KEY);
let tokenRefreshFn: (() => Promise<string | null>) | null = null;

export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

export function setAuthToken(token: string | null): void {
  memoryBearerToken = token;
}

export function getAuthToken(): string | null {
  return memoryBearerToken;
}

export function setWorkspaceAccessToken(token: string | null): void {
  memoryWorkspaceToken = token;
}

export function getWorkspaceAccessToken(): string | null {
  return memoryWorkspaceToken;
}

export function setWorkspaceResourceHints(
  spreadsheetId: string | null,
  rootFolderId: string | null
): void {
  const norm = (val: string | null): string | null => {
    if (val === null) return null;
    const trimmed = val.trim();
    return trimmed === '' || trimmed === WORKSPACE_CLEARED_SENTINEL
      ? WORKSPACE_CLEARED_SENTINEL
      : trimmed;
  };
  memoryWorkspaceSpreadsheetId = norm(spreadsheetId);
  memoryWorkspaceRootFolderId = norm(rootFolderId);
  writeStoredHint(WORKSPACE_SHEET_HINT_KEY, memoryWorkspaceSpreadsheetId);
  writeStoredHint(WORKSPACE_FOLDER_HINT_KEY, memoryWorkspaceRootFolderId);
}

export function getAuthHeaders(): Record<string, string> {
  const headers: Record<string, string> = {};
  if (memoryBearerToken) headers.Authorization = `Bearer ${memoryBearerToken}`;
  if (memoryWorkspaceToken) headers['X-Google-Access-Token'] = memoryWorkspaceToken;
  return headers;
}

export function setTokenRefresher(fn: (() => Promise<string | null>) | null): void {
  tokenRefreshFn = fn;
}

export function formatRupiah(amount: number): string {
  return `Rp ${Math.round(Number(amount || 0)).toLocaleString('id-ID')}`;
}

export function formatDateId(isoOrYmd: string): string {
  if (!isoOrYmd) return '-';
  const d = new Date(isoOrYmd.length === 10 ? `${isoOrYmd}T00:00:00+07:00` : isoOrYmd);
  if (Number.isNaN(d.getTime())) return isoOrYmd;
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(d);
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (memoryBearerToken) {
    headers.set('Authorization', `Bearer ${memoryBearerToken}`);
  }
  if (memoryWorkspaceToken) {
    headers.set('X-Google-Access-Token', memoryWorkspaceToken);
  }
  if (path.startsWith('/api/admin')) {
    if (memoryWorkspaceSpreadsheetId !== null) {
      headers.set('X-Workspace-Spreadsheet-Id', memoryWorkspaceSpreadsheetId);
    }
    if (memoryWorkspaceRootFolderId !== null) {
      headers.set('X-Workspace-Root-Folder-Id', memoryWorkspaceRootFolderId);
    }
  }

  let res = await fetch(path, { ...options, headers });

  const method = (options.method || 'GET').toUpperCase();
  const firstType = res.headers.get('content-type') || '';
  if (
    method === 'GET' &&
    res.status >= 500 &&
    !firstType.includes('application/json')
  ) {
    await new Promise((r) => setTimeout(r, 650));
    res = await fetch(path, { ...options, headers });
  }

  if (res.status === 401 && tokenRefreshFn) {
    const refreshed = await tokenRefreshFn();
    if (refreshed) {
      memoryBearerToken = refreshed;
      headers.set('Authorization', `Bearer ${refreshed}`);
      res = await fetch(path, { ...options, headers });
    }
  }

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : await res.text();

  if (!res.ok) {
    const errMsg =
      typeof data === 'object' && data && 'error' in data
        ? String((data as { error: unknown }).error)
        : res.status >= 500
          ? `Koneksi ke server sempat terganggu (${res.status}). Silakan coba muat ulang sebentar lagi.`
          : `Permintaan gagal (${res.status})`;
    const errCode =
      typeof data === 'object' && data && 'code' in data
        ? String((data as { code: unknown }).code)
        : undefined;
    throw new ApiError(errMsg, res.status, errCode);
  }

  return data as T;
}
