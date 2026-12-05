import type { ProductRecord } from '../types/index.js';

export const SHARE_PRODUCT_EVENT = 'jalenku:share-product';

export function getProductActivePrice(product: ProductRecord): number {
  if (product.harga_promo > 0 && product.harga_promo < product.harga_jual) {
    return product.harga_promo;
  }
  return product.harga_jual;
}

export function getStoreShareSlug(storeName?: string): string {
  const cleaned = String(storeName || 'JALENKU INDONESIA')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
  return cleaned || 'jalenkuindonesia';
}

export function getProductSharePath(product: ProductRecord, storeName?: string): string {
  const storeSlug = getStoreShareSlug(storeName);
  const slugOrId = encodeURIComponent(product.slug || product.product_id);
  return `/${storeSlug}/${slugOrId}`;
}

export function getProductShareUrl(product: ProductRecord, storeName?: string): string {
  const path = getProductSharePath(product, storeName);
  if (typeof window === 'undefined' || !window.location?.origin) {
    return path;
  }
  return `${window.location.origin}${path}`;
}

export function buildProductShareText(product: ProductRecord): string {
  const price = `Rp ${Math.round(getProductActivePrice(product)).toLocaleString('id-ID')}`;
  return `${product.nama_produk} — Hanya ${price} di JALENKU INDONESIA. Cek detail & beli sekarang:`;
}

export function openProductShare(product: ProductRecord): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<ProductRecord>(SHARE_PRODUCT_EVENT, { detail: product }));
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below
    }
  }
  if (typeof document === 'undefined') return false;
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    document.body.appendChild(textarea);
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    const copied = document.execCommand('copy');
    document.body.removeChild(textarea);
    return copied;
  } catch {
    return false;
  }
}
