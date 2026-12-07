import { isSafeHttpUrl } from './crypto.js';

export interface DetectedImageAsset {
  format: string;
  ext: string;
  mimeType: string;
}

const SAFE_RASTER_DATA_URI_RE =
  /^data:image\/(jpeg|jpg|pjpeg|png|apng|webp|gif|bmp|x-icon|vnd\.microsoft\.icon|avif|heic|heif|tiff|jxl);base64,[A-Za-z0-9+/=]+$/i;

const DANGEROUS_SVG_PATTERNS: RegExp[] = [
  /<\s*script\b/i,
  /<\s*\/\s*script\s*>/i,
  /<\s*foreignObject\b/i,
  /<\s*iframe\b/i,
  /<\s*object\b/i,
  /<\s*embed\b/i,
  /<\s*applet\b/i,
  /\bon[a-z]+\s*=/i,
  /javascript\s*:/i,
  /vbscript\s*:/i,
  /data\s*:\s*text\/html/i,
  /xlink:href\s*=\s*["']\s*https?:/i,
  /\bhref\s*=\s*["']\s*https?:/i,
];

export function isSafeSvgBuffer(buf: Buffer): boolean {
  if (!buf || buf.length < 10) return false;
  const text = buf.toString('utf8').replace(/^\uFEFF/, '').trim();
  if (!text) return false;
  const looksLikeSvg =
    /^<\?xml[\s\S]*?<svg\b/i.test(text) ||
    /^<!--[\s\S]*?-->\s*<svg\b/i.test(text) ||
    /^<!doctype\s+svg\b[\s\S]*?<svg\b/i.test(text) ||
    /^<svg\b/i.test(text);
  if (!looksLikeSvg || !/<\/\s*svg\s*>/i.test(text)) {
    return false;
  }
  for (const pattern of DANGEROUS_SVG_PATTERNS) {
    if (pattern.test(text)) {
      return false;
    }
  }
  return true;
}

function hasDangerousBinaryOrHtmlSignature(buf: Buffer): boolean {
  if (!buf || buf.length < 4) return true;
  // MZ (PE executable), ELF, Mach-O
  if (buf[0] === 0x4d && buf[1] === 0x5a) return true;
  if (buf[0] === 0x7f && buf[1] === 0x45 && buf[2] === 0x4c && buf[3] === 0x46) return true;
  if (buf[0] === 0x23 && buf[1] === 0x21) return true; // #! script
  const head = buf.subarray(0, 256).toString('utf8').trimStart().toLowerCase();
  if (
    head.startsWith('<!doctype html') ||
    head.startsWith('<html') ||
    head.startsWith('<script') ||
    head.startsWith('<?php')
  ) {
    return true;
  }
  return false;
}

const IMAGE_EXT_MIME_FALLBACK: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  jfif: 'image/jpeg',
  pjpeg: 'image/jpeg',
  png: 'image/png',
  apng: 'image/apng',
  webp: 'image/webp',
  gif: 'image/gif',
  bmp: 'image/bmp',
  ico: 'image/x-icon',
  cur: 'image/x-icon',
  tif: 'image/tiff',
  tiff: 'image/tiff',
  avif: 'image/avif',
  heic: 'image/heic',
  heif: 'image/heif',
  jxl: 'image/jxl',
};

export function detectImageAsset(
  buf: Buffer,
  rawMimeType?: string,
  originalName?: string
): DetectedImageAsset | null {
  if (!buf || buf.length < 4) return null;

  // JPEG
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { format: 'jpeg', ext: 'jpg', mimeType: 'image/jpeg' };
  }

  // PNG / APNG
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    const ext = /\.apng$/i.test(originalName || '') ? 'apng' : 'png';
    return {
      format: ext,
      ext,
      mimeType: ext === 'apng' ? 'image/apng' : 'image/png',
    };
  }

  // WEBP
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { format: 'webp', ext: 'webp', mimeType: 'image/webp' };
  }

  // GIF (GIF87a / GIF89a)
  if (buf.length >= 6) {
    const gifHeader = buf.subarray(0, 6).toString('ascii');
    if (gifHeader === 'GIF87a' || gifHeader === 'GIF89a') {
      return { format: 'gif', ext: 'gif', mimeType: 'image/gif' };
    }
  }

  // BMP
  if (buf.length >= 14 && buf[0] === 0x42 && buf[1] === 0x4d) {
    return { format: 'bmp', ext: 'bmp', mimeType: 'image/bmp' };
  }

  // ICO / CUR
  if (
    buf.length >= 6 &&
    buf[0] === 0x00 &&
    buf[1] === 0x00 &&
    (buf[2] === 0x01 || buf[2] === 0x02) &&
    buf[3] === 0x00
  ) {
    return { format: 'ico', ext: 'ico', mimeType: 'image/x-icon' };
  }

  // TIFF (Little-endian II*\0 or Big-endian MM\0*)
  if (
    (buf[0] === 0x49 && buf[1] === 0x49 && buf[2] === 0x2a && buf[3] === 0x00) ||
    (buf[0] === 0x4d && buf[1] === 0x4d && buf[2] === 0x00 && buf[3] === 0x2a)
  ) {
    return { format: 'tiff', ext: 'tiff', mimeType: 'image/tiff' };
  }

  // JPEG XL (JXL codestream FF 0A or ISO container)
  if (
    (buf[0] === 0xff && buf[1] === 0x0a) ||
    (buf.length >= 12 &&
      buf[0] === 0x00 &&
      buf[1] === 0x00 &&
      buf[2] === 0x00 &&
      buf[3] === 0x0c &&
      buf.subarray(4, 8).toString('ascii') === 'JXL ')
  ) {
    return { format: 'jxl', ext: 'jxl', mimeType: 'image/jxl' };
  }

  // ISO BMFF (AVIF / HEIC / HEIF) via ftyp box
  if (buf.length >= 12 && buf.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brandHeader = buf.subarray(8, Math.min(buf.length, 32)).toString('ascii').toLowerCase();
    if (brandHeader.includes('avif') || brandHeader.includes('avis')) {
      return { format: 'avif', ext: 'avif', mimeType: 'image/avif' };
    }
    if (
      brandHeader.includes('heic') ||
      brandHeader.includes('heix') ||
      brandHeader.includes('hevc') ||
      brandHeader.includes('hevx') ||
      brandHeader.includes('heif') ||
      brandHeader.includes('mif1') ||
      brandHeader.includes('msf1')
    ) {
      const isHeif = /\.heif$/i.test(originalName || '') || rawMimeType?.toLowerCase() === 'image/heif';
      return {
        format: isHeif ? 'heif' : 'heic',
        ext: isHeif ? 'heif' : 'heic',
        mimeType: isHeif ? 'image/heif' : 'image/heic',
      };
    }
  }

  // SVG (XML validated free of scripts/event handlers)
  const mimeLower = String(rawMimeType || '').toLowerCase().trim();
  const extMatch = String(originalName || '').toLowerCase().match(/\.([a-z0-9]+)$/);
  const fileExt = extMatch?.[1] || '';

  if (mimeLower === 'image/svg+xml' || fileExt === 'svg') {
    if (isSafeSvgBuffer(buf)) {
      return { format: 'svg', ext: 'svg', mimeType: 'image/svg+xml' };
    }
    return null;
  }
  if (isSafeSvgBuffer(buf)) {
    return { format: 'svg', ext: 'svg', mimeType: 'image/svg+xml' };
  }

  // Fallback for other legitimate image/* types (non-HTML, non-executable, non-SVG)
  if (!hasDangerousBinaryOrHtmlSignature(buf)) {
    if (mimeLower.startsWith('image/') && mimeLower !== 'image/svg+xml') {
      const safeExt =
        fileExt && IMAGE_EXT_MIME_FALLBACK[fileExt]
          ? fileExt
          : mimeLower.split('/')[1]?.replace(/[^a-z0-9]/g, '').slice(0, 10) || 'img';
      return {
        format: safeExt,
        ext: safeExt,
        mimeType: mimeLower,
      };
    }
    if (fileExt && IMAGE_EXT_MIME_FALLBACK[fileExt]) {
      return {
        format: fileExt,
        ext: fileExt,
        mimeType: IMAGE_EXT_MIME_FALLBACK[fileExt],
      };
    }
  }

  return null;
}

export function isSafeImageAssetUrl(raw: string): boolean {
  const s = raw.trim();
  if (!s) return false;
  if (s.startsWith('/assets/') || s.startsWith('/src/assets/')) return true;
  if (SAFE_RASTER_DATA_URI_RE.test(s)) return true;
  if (/^data:image\/svg\+xml;base64,[A-Za-z0-9+/=]+$/i.test(s)) {
    try {
      const b64 = s.slice(s.indexOf(',') + 1);
      return isSafeSvgBuffer(Buffer.from(b64, 'base64'));
    } catch {
      return false;
    }
  }
  return isSafeHttpUrl(s);
}
