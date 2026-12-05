export function extractDriveFileId(rawUrl?: string | null): string {
  const raw = String(rawUrl || '').trim();
  if (!raw) return '';
  if (raw.startsWith('/api/admin/drive/file/')) {
    const idPart = raw.slice('/api/admin/drive/file/'.length).split(/[?#]/)[0];
    return /^[a-zA-Z0-9_-]{5,120}$/.test(idPart) ? decodeURIComponent(idPart) : '';
  }
  if (/^DRV-[A-Z0-9]+$/i.test(raw)) return raw;
  if (!/drive\.google\.com|googleusercontent\.com/i.test(raw)) return '';
  const pathMatch = raw.match(/\/(?:file\/)?d\/([a-zA-Z0-9_-]{10,120})/);
  if (pathMatch?.[1]) return pathMatch[1];
  const queryMatch = raw.match(/[?&]id=([a-zA-Z0-9_-]{10,120})/);
  if (queryMatch?.[1]) return queryMatch[1];
  return '';
}

export function resolveDisplayImageUrl(rawUrl?: string | null, size = 'w1600'): string {
  const raw = String(rawUrl || '').trim();
  if (!raw) return '';
  if (raw.startsWith('data:image/')) return raw;
  const driveId = extractDriveFileId(raw);
  if (driveId && !driveId.startsWith('DRV-') && !raw.startsWith('/api/')) {
    return `https://lh3.googleusercontent.com/d/${encodeURIComponent(driveId)}=${size}`;
  }
  return raw;
}
