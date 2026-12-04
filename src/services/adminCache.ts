import { apiRequest } from './api';

interface AdminCacheEntry<T> {
  data: T;
  fetchedAt: number;
}

const ADMIN_CACHE_FRESH_MS = 45_000;
const ADMIN_CACHE_MAX_STALE_MS = 5 * 60_000;

const adminCacheMap = new Map<string, AdminCacheEntry<unknown>>();
const inFlightAdminFetches = new Map<string, Promise<unknown>>();

export function getCachedAdminData<T>(key: string): { data: T; isFresh: boolean } | null {
  const entry = adminCacheMap.get(key);
  if (!entry) return null;
  const age = Date.now() - entry.fetchedAt;
  if (age > ADMIN_CACHE_MAX_STALE_MS) {
    adminCacheMap.delete(key);
    return null;
  }
  return {
    data: entry.data as T,
    isFresh: age <= ADMIN_CACHE_FRESH_MS,
  };
}

export function setCachedAdminData<T>(key: string, data: T): void {
  adminCacheMap.set(key, {
    data,
    fetchedAt: Date.now(),
  });
}

export function invalidateAdminCache(prefix?: string): void {
  if (!prefix) {
    adminCacheMap.clear();
    return;
  }
  for (const key of Array.from(adminCacheMap.keys())) {
    if (key.startsWith(prefix)) {
      adminCacheMap.delete(key);
    }
  }
}

export async function fetchAdminCached<T>(
  path: string,
  options?: {
    force?: boolean;
    onImmediate?: (data: T) => void;
    onFresh?: (data: T) => void;
  }
): Promise<T> {
  const force = Boolean(options?.force);
  const cached = !force ? getCachedAdminData<T>(path) : null;

  if (cached) {
    options?.onImmediate?.(cached.data);
    if (cached.isFresh) {
      return cached.data;
    }
  }

  const existing = !force ? inFlightAdminFetches.get(path) : undefined;
  if (existing) {
    const res = (await existing) as T;
    options?.onFresh?.(res);
    return res;
  }

  const req = apiRequest<T>(path, { silent: Boolean(cached) })
    .then((freshData) => {
      setCachedAdminData(path, freshData);
      options?.onFresh?.(freshData);
      return freshData;
    })
    .finally(() => {
      if (inFlightAdminFetches.get(path) === req) {
        inFlightAdminFetches.delete(path);
      }
    });

  inFlightAdminFetches.set(path, req);
  return req;
}
