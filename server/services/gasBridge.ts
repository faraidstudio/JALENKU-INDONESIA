import { getRuntimeGasCredentials } from './workspaceContext.js';
import { isSafeHttpUrl } from '../utils/crypto.js';

export interface GasBridgeBaseResponse {
  ok?: boolean;
  error?: string;
}

const READ_ONLY_GAS_ACTIONS = new Set([
  'readSheet',
  'readSheetsBatch',
  'getWorkspaceConfig',
  'testSheets',
  'testDrive',
  'ping',
]);
const inFlightGasReads = new Map<string, Promise<unknown>>();
const GAS_REQUEST_TIMEOUT_MS = 25_000;

export async function callGasWebApp<T extends GasBridgeBaseResponse>(
  action: string,
  payload: Record<string, unknown> = {},
  overrideCreds?: { webAppUrl?: string; sharedSecret?: string }
): Promise<T> {
  const runtime = getRuntimeGasCredentials();
  const webAppUrl = (overrideCreds?.webAppUrl ?? runtime.webAppUrl).trim();
  const sharedSecret = (overrideCreds?.sharedSecret ?? runtime.sharedSecret).trim();

  if (!webAppUrl || !sharedSecret) {
    throw new Error(
      'URL Web App GAS atau Shared Secret belum diisi pada pengaturan Integrasi Admin.'
    );
  }

  if (!isSafeHttpUrl(webAppUrl)) {
    throw new Error('URL Web App GAS tidak valid. Pastikan memakai https://script.google.com/...');
  }

  const dedupeKey = READ_ONLY_GAS_ACTIONS.has(action)
    ? `${webAppUrl}:${action}:${JSON.stringify(payload)}`
    : '';

  if (dedupeKey) {
    const existing = inFlightGasReads.get(dedupeKey);
    if (existing) {
      return (await existing) as T;
    }
  }

  const execPromise = (async (): Promise<T> => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), GAS_REQUEST_TIMEOUT_MS);
    try {
      const response = await fetch(webAppUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        redirect: 'follow',
        signal: controller.signal,
        body: JSON.stringify({
          ...payload,
          secret: sharedSecret,
          action,
        }),
      });

      const rawText = await response.text();
      const trimmed = rawText.trim();

      if (
        trimmed.startsWith('<') ||
        trimmed.toLowerCase().includes('<!doctype html') ||
        response.url.includes('accounts.google.com')
      ) {
        throw new Error(
          'Google Apps Script mengembalikan halaman HTML/Login alih-alih JSON. Pastikan saat Deploy Web App di Google Apps Script Anda memilih "Execute as: Me" dan "Who has access: Anyone".'
        );
      }

      let parsed: T;
      try {
        parsed = JSON.parse(trimmed) as T;
      } catch {
        throw new Error(
          `Respon Google Apps Script bukan JSON valid (HTTP ${response.status}). Periksa kembali URL deployment /exec Anda.`
        );
      }

      if (!response.ok || parsed.ok === false) {
        throw new Error(parsed.error || `GAS HTTP ${response.status}`);
      }

      return parsed;
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw new Error('Permintaan ke Google Apps Script melebihi batas waktu (25 detik). Silakan coba lagi.');
      }
      throw err;
    } finally {
      clearTimeout(timeoutId);
    }
  })();

  if (dedupeKey) {
    inFlightGasReads.set(dedupeKey, execPromise);
    try {
      return await execPromise;
    } finally {
      if (inFlightGasReads.get(dedupeKey) === execPromise) {
        inFlightGasReads.delete(dedupeKey);
      }
    }
  }

  return execPromise;
}
