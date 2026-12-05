import type { StoreStatus } from '../types/index.js';

const DAY_NAME_MAP: Record<string, number> = {
  minggu: 0,
  ahad: 0,
  sunday: 0,
  sun: 0,
  senin: 1,
  monday: 1,
  mon: 1,
  selasa: 2,
  tuesday: 2,
  tue: 2,
  rabu: 3,
  wednesday: 3,
  wed: 3,
  kamis: 4,
  thursday: 4,
  thu: 4,
  jumat: 5,
  "jum'at": 5,
  friday: 5,
  fri: 5,
  sabtu: 6,
  saturday: 6,
  sat: 6,
};

const WEEKDAY_SHORT_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

export interface ScheduleEvaluation {
  isOpen: boolean;
  parsed: boolean;
  timezone: 'Asia/Jakarta' | 'Asia/Makassar' | 'Asia/Jayapura';
}

function detectIndonesiaTimeZone(raw: string): 'Asia/Jakarta' | 'Asia/Makassar' | 'Asia/Jayapura' {
  const upper = raw.toUpperCase();
  if (/\bWITA\b/.test(upper)) return 'Asia/Makassar';
  if (/\bWIT\b/.test(upper)) return 'Asia/Jayapura';
  return 'Asia/Jakarta';
}

function getZonedDayAndMinutes(
  date: Date,
  timeZone: 'Asia/Jakarta' | 'Asia/Makassar' | 'Asia/Jayapura'
): { day: number; minutes: number } {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(date);

    let weekdayStr = 'Mon';
    let hour = 0;
    let minute = 0;
    for (const p of parts) {
      if (p.type === 'weekday') weekdayStr = p.value;
      else if (p.type === 'hour') hour = Number(p.value) % 24;
      else if (p.type === 'minute') minute = Number(p.value) % 60;
    }
    const day = WEEKDAY_SHORT_MAP[weekdayStr] ?? date.getUTCDay();
    return { day, minutes: hour * 60 + minute };
  } catch {
    // Fallback to UTC+7 (WIB)
    const wib = new Date(date.getTime() + 7 * 3600 * 1000);
    return {
      day: wib.getUTCDay(),
      minutes: wib.getUTCHours() * 60 + wib.getUTCMinutes(),
    };
  }
}

function expandDayRange(startDay: number, endDay: number): number[] {
  const out: number[] = [];
  let cur = startDay;
  for (let i = 0; i < 7; i++) {
    out.push(cur);
    if (cur === endDay) break;
    cur = (cur + 1) % 7;
  }
  return out;
}

function parseDaysFromSegment(segmentLower: string): number[] | null {
  if (/\b(setiap\s+hari|tiap\s+hari|all\s+days?|daily)\b/.test(segmentLower)) {
    return [0, 1, 2, 3, 4, 5, 6];
  }
  if (/\b(hari\s+kerja|weekdays?)\b/.test(segmentLower)) {
    return [1, 2, 3, 4, 5];
  }
  if (/\b(akhir\s+pekan|weekends?)\b/.test(segmentLower)) {
    return [0, 6];
  }

  const dayKeywords = Object.keys(DAY_NAME_MAP)
    .map((k) => k.replace("'", "\\'"))
    .join('|');
  const rangeRegex = new RegExp(
    `\\b(${dayKeywords})\\b\\s*(?:-|–|—|s\\/d|s\\.d\\.?|sd|sampai(?:\\s+dengan)?|hingga|to)\\s*\\b(${dayKeywords})\\b`,
    'gi'
  );

  const days = new Set<number>();
  let m: RegExpExecArray | null;
  while ((m = rangeRegex.exec(segmentLower)) !== null) {
    const start = DAY_NAME_MAP[m[1].toLowerCase()];
    const end = DAY_NAME_MAP[m[2].toLowerCase()];
    if (start !== undefined && end !== undefined) {
      for (const d of expandDayRange(start, end)) days.add(d);
    }
  }

  const singleRegex = new RegExp(`\\b(${dayKeywords})\\b`, 'gi');
  while ((m = singleRegex.exec(segmentLower)) !== null) {
    const d = DAY_NAME_MAP[m[1].toLowerCase()];
    if (d !== undefined) days.add(d);
  }

  return days.size > 0 ? Array.from(days) : null;
}

function parseTimeRangesFromSegment(segment: string): Array<{ start: number; end: number }> {
  const ranges: Array<{ start: number; end: number }> = [];
  const timeRangeRegex =
    /(\d{1,2})[:.](\d{2})\s*(?:wib|wita|wit)?\s*(?:-|–|—|s\/d|s\.d\.?|sd|sampai|hingga|to)\s*(\d{1,2})[:.](\d{2})/gi;
  let m: RegExpExecArray | null;
  while ((m = timeRangeRegex.exec(segment)) !== null) {
    const sh = Number(m[1]);
    const sm = Number(m[2]);
    const eh = Number(m[3]);
    const em = Number(m[4]);
    if (sh >= 0 && sh <= 24 && sm >= 0 && sm < 60 && eh >= 0 && eh <= 24 && em >= 0 && em < 60) {
      const start = (sh === 24 ? 0 : sh) * 60 + sm;
      const end = eh === 24 && em === 0 ? 24 * 60 : (eh === 24 ? 0 : eh) * 60 + em;
      ranges.push({ start, end });
    }
  }
  return ranges;
}

function splitScheduleSegments(raw: string): string[] {
  return raw
    .split(/(?:;|\||\n|,\s*(?=(?:senin|selasa|rabu|kamis|jumat|jum'at|sabtu|minggu|ahad|setiap|tiap|hari|weekend|weekday)\b))/i)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function evaluateOperationalHours(
  operationalHours?: string,
  now: Date = new Date()
): ScheduleEvaluation {
  const raw = String(operationalHours || '').trim();
  const timezone = detectIndonesiaTimeZone(raw);
  if (!raw) {
    return { isOpen: true, parsed: false, timezone };
  }

  const { day, minutes } = getZonedDayAndMinutes(now, timezone);
  const prevDay = (day + 6) % 7;

  const segments = splitScheduleSegments(raw);
  let parsedAny = false;
  let explicitlyClosedToday = false;

  for (const seg of segments) {
    const lower = seg.toLowerCase();
    const segDays = parseDaysFromSegment(lower);
    const has24h = /\b24\s*jam\b|\b24\/7\b|\bnon[\s-]?stop\b/i.test(lower);
    const hasClosedKeyword = /\b(tutup|libur|off|closed)\b/i.test(lower);
    const ranges = parseTimeRangesFromSegment(seg);

    if (has24h) {
      parsedAny = true;
      const appliesToday = !segDays || segDays.includes(day);
      if (appliesToday && !hasClosedKeyword) {
        return { isOpen: true, parsed: true, timezone };
      }
    }

    if (hasClosedKeyword && ranges.length === 0) {
      if (segDays) {
        parsedAny = true;
        if (segDays.includes(day)) {
          explicitlyClosedToday = true;
        }
      }
      continue;
    }

    if (ranges.length > 0) {
      parsedAny = true;
      const daysList = segDays || [0, 1, 2, 3, 4, 5, 6];
      for (const r of ranges) {
        if (r.start === r.end) {
          if (daysList.includes(day)) return { isOpen: true, parsed: true, timezone };
        } else if (r.end > r.start) {
          if (daysList.includes(day) && minutes >= r.start && minutes < r.end) {
            return { isOpen: true, parsed: true, timezone };
          }
        } else {
          // Overnight schedule (e.g., 18:00 - 02:00)
          if (
            (daysList.includes(day) && minutes >= r.start) ||
            (daysList.includes(prevDay) && minutes < r.end)
          ) {
            return { isOpen: true, parsed: true, timezone };
          }
        }
      }
    }
  }

  if (explicitlyClosedToday) {
    return { isOpen: false, parsed: true, timezone };
  }

  if (!parsedAny) {
    return { isOpen: true, parsed: false, timezone };
  }

  return { isOpen: false, parsed: true, timezone };
}

function isDefaultOpenNote(note: string): boolean {
  const trimmed = note.trim();
  if (!trimmed) return true;
  return (
    /^toko buka normal\b/i.test(trimmed) ||
    /^toko sedang buka\b/i.test(trimmed) ||
    /^jam buka toko\s*:/i.test(trimmed)
  );
}

function isDefaultClosedNote(note: string): boolean {
  const trimmed = note.trim();
  if (!trimmed) return true;
  return (
    /^toko sedang tutup\b/i.test(trimmed) ||
    /^admin sedang istirahat\b/i.test(trimmed)
  );
}

function isDefaultBusyOrMaintenanceNote(note: string): boolean {
  const trimmed = note.trim();
  if (!trimmed) return true;
  return (
    isDefaultOpenNote(trimmed) ||
    isDefaultClosedNote(trimmed) ||
    /^sistem sedang dalam pemeliharaan\b/i.test(trimmed) ||
    /^toko buka dengan antrean\b/i.test(trimmed)
  );
}

export function resolveEffectiveStoreState(params: {
  operationalHours?: string;
  manualStoreStatus?: string;
  maintenanceMode?: boolean;
  rawStatusNote?: string;
  now?: Date;
}): {
  storeStatus: StoreStatus;
  storeStatusNote: string;
  closedBySchedule: boolean;
} {
  const hours = String(params.operationalHours || '').trim() || 'Senin – Minggu, 08:00 – 22:00 WIB';
  const rawManual = String(params.manualStoreStatus || '').trim().toUpperCase();
  const manual: StoreStatus =
    params.maintenanceMode || rawManual === 'MAINTENANCE'
      ? 'MAINTENANCE'
      : rawManual === 'TUTUP' || rawManual === 'SIBUK'
        ? (rawManual as StoreStatus)
        : 'BUKA';

  const schedule = evaluateOperationalHours(hours, params.now || new Date());
  let storeStatus: StoreStatus = manual;
  let closedBySchedule = false;

  if (manual === 'BUKA' || manual === 'SIBUK') {
    if (schedule.parsed && !schedule.isOpen) {
      storeStatus = 'TUTUP';
      closedBySchedule = true;
    }
  }

  const rawNote = String(params.rawStatusNote || '').trim();
  let storeStatusNote = rawNote;

  if (storeStatus === 'MAINTENANCE') {
    if (!rawNote || isDefaultBusyOrMaintenanceNote(rawNote)) {
      storeStatusNote = 'Sistem sedang dalam pemeliharaan berkala. Silakan kembali beberapa saat lagi.';
    }
  } else if (storeStatus === 'TUTUP') {
    if (!rawNote || isDefaultOpenNote(rawNote)) {
      storeStatusNote = closedBySchedule
        ? `Toko sedang tutup di luar jam operasional (${hours}). Pesanan tetap dapat dibuat dan akan diproses saat toko kembali buka.`
        : `Toko sedang tutup sementara. Pesanan akan diproses saat toko kembali buka (${hours}).`;
    }
  } else if (storeStatus === 'SIBUK') {
    if (!rawNote || isDefaultClosedNote(rawNote)) {
      storeStatusNote = 'Toko buka dengan antrean pesanan tinggi. Estimasi proses sedikit lebih lama.';
    }
  } else {
    if (!rawNote || isDefaultClosedNote(rawNote)) {
      storeStatusNote = 'Toko buka normal. Pesanan diproses otomatis & manual dengan cepat.';
    }
  }

  return { storeStatus, storeStatusNote, closedBySchedule };
}
