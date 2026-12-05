export function normalizeAdminFeePercent(raw: unknown): number {
  const cleaned = typeof raw === 'string' ? raw.replace(',', '.').trim() : raw;
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.min(100, Math.round(num * 100) / 100);
}

export function calculateAdminFee(baseProductAmount: number, adminFeePercent: number): number {
  const base = Math.max(0, Number(baseProductAmount) || 0);
  const pct = normalizeAdminFeePercent(adminFeePercent);
  if (base <= 0 || pct <= 0) return 0;
  return Math.round((base * pct) / 100);
}

export function formatAdminFeePercentLabel(adminFeePercent: number): string {
  const pct = normalizeAdminFeePercent(adminFeePercent);
  if (pct <= 0) return '0%';
  return `${pct % 1 === 0 ? pct.toFixed(0) : pct.toString()}%`;
}
