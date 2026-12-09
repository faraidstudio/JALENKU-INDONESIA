import { apiRequest } from './api';
import type { BannerSlideRecord, CategoryRecord, ProductRecord, PublicAppConfig } from '../types';

export interface StorefrontBootstrapPayload {
  config: PublicAppConfig;
  categories: CategoryRecord[];
  products: ProductRecord[];
  banners?: BannerSlideRecord[];
}

const SNAPSHOT_STORAGE_KEY = 'jalenku_storefront_snapshot_v1';
const MEMORY_TTL_MS = 15_000;
const SNAPSHOT_MAX_AGE_MS = 10 * 60_000;

let cachedPayload: StorefrontBootstrapPayload | null = null;
let cachedAt = 0;
let inFlightPromise: Promise<StorefrontBootstrapPayload> | null = null;

function readStorageSnapshot(): { payload: StorefrontBootstrapPayload; savedAt: number } | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(SNAPSHOT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { savedAt?: number; payload?: StorefrontBootstrapPayload };
    if (!parsed?.payload?.config || !Array.isArray(parsed.payload.categories) || !Array.isArray(parsed.payload.products)) {
      return null;
    }
    const savedAt = Number(parsed.savedAt || 0);
    if (!savedAt || Date.now() - savedAt > SNAPSHOT_MAX_AGE_MS) {
      return null;
    }
    return { payload: parsed.payload, savedAt };
  } catch {
    return null;
  }
}

function writeStorageSnapshot(payload: StorefrontBootstrapPayload): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      SNAPSHOT_STORAGE_KEY,
      JSON.stringify({
        savedAt: Date.now(),
        payload,
      })
    );
  } catch {
    // Ignore storage quota or private mode errors
  }
}

export function readCachedStorefront(): StorefrontBootstrapPayload | null {
  if (cachedPayload) return cachedPayload;
  const snap = readStorageSnapshot();
  if (snap) {
    cachedPayload = snap.payload;
    cachedAt = Math.min(cachedAt, snap.savedAt);
    return snap.payload;
  }
  return null;
}

export function readCachedPublicConfig(): PublicAppConfig | null {
  return readCachedStorefront()?.config || null;
}

export function invalidateStorefrontCache(): void {
  cachedPayload = null;
  cachedAt = 0;
  inFlightPromise = null;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(SNAPSHOT_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }
}

export async function fetchStorefrontBootstrap(options?: {
  force?: boolean;
}): Promise<StorefrontBootstrapPayload> {
  const force = Boolean(options?.force);

  if (!force && cachedPayload && cachedAt > 0 && Date.now() - cachedAt < MEMORY_TTL_MS) {
    return cachedPayload;
  }

  if (inFlightPromise && !force) {
    return inFlightPromise;
  }

  const request = apiRequest<StorefrontBootstrapPayload>('/api/public/bootstrap', {
    cache: 'no-store',
  })
    .then((data) => {
      cachedPayload = data;
      cachedAt = Date.now();
      writeStorageSnapshot(data);
      return data;
    })
    .finally(() => {
      if (inFlightPromise === request) {
        inFlightPromise = null;
      }
    });

  inFlightPromise = request;
  return request;
}
