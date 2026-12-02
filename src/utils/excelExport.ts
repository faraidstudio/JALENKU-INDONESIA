import ExcelJS from 'exceljs';

export type ExcelColumnType = 'text' | 'number' | 'currency' | 'date';

export interface ExcelColumnDef {
  header: string;
  key: string;
  width?: number;
  type?: ExcelColumnType;
  align?: 'left' | 'center' | 'right';
}

export interface ExcelSheetInput {
  sheetName: string;
  title: string;
  subtitle?: string;
  columns: ExcelColumnDef[];
  rows: Array<Record<string, unknown>>;
  totalsRow?: Record<string, unknown>;
  rowValueTypes?: Array<ExcelColumnType | undefined>;
}

const CURRENCY_FMT = '"Rp "#,##0;-"Rp "#,##0;"Rp "0';
const NUMBER_FMT = '#,##0';

const THIN_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
  right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
};

const HEADER_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'thin', color: { argb: 'FF1E3A8A' } },
  left: { style: 'thin', color: { argb: 'FF1E40AF' } },
  bottom: { style: 'medium', color: { argb: 'FF041954' } },
  right: { style: 'thin', color: { argb: 'FF1E40AF' } },
};

const TOTAL_BORDER: Partial<ExcelJS.Borders> = {
  top: { style: 'medium', color: { argb: 'FF033EDD' } },
  left: { style: 'thin', color: { argb: 'FFBFDBFE' } },
  bottom: { style: 'double', color: { argb: 'FF033EDD' } },
  right: { style: 'thin', color: { argb: 'FFBFDBFE' } },
};

function sanitizeSheetName(raw: string, fallbackIndex: number): string {
  const cleaned = raw.replace(/[\\/*?:[\]]/g, ' ').replace(/\s+/g, ' ').trim();
  const base = cleaned || `Sheet ${fallbackIndex}`;
  return base.slice(0, 31);
}

export function getWibStampLabel(): string {
  try {
    return `${new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date())} WIB`;
  } catch {
    return new Date().toISOString().slice(0, 16).replace('T', ' ');
  }
}

export function getWibFileDate(): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date());
    const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
    return `${map.year}-${map.month}-${map.day}`;
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

function formatCellValue(
  raw: unknown,
  colType: ExcelColumnType | undefined
): string | number {
  if (colType === 'currency' || colType === 'number') {
    const n = Number(raw);
    return Number.isFinite(n) ? n : 0;
  }
  if (raw === null || raw === undefined) return '';
  return String(raw);
}

function estimateDisplayLength(val: string | number, colType?: ExcelColumnType): number {
  if (typeof val === 'number') {
    const formatted = Math.round(val).toLocaleString('id-ID');
    return colType === 'currency' ? formatted.length + 4 : formatted.length + 2;
  }
  const lines = String(val).split('\n');
  return Math.max(...lines.map((l) => l.length), 0);
}

export async function downloadExcelWorkbook(params: {
  fileName: string;
  sheets: ExcelSheetInput[];
}): Promise<void> {
  const ns = ExcelJS as unknown as {
    Workbook?: typeof ExcelJS.Workbook;
    default?: { Workbook?: typeof ExcelJS.Workbook };
  };
  const globalNs =
    typeof globalThis !== 'undefined'
      ? (globalThis as unknown as { ExcelJS?: { Workbook?: typeof ExcelJS.Workbook } }).ExcelJS
      : undefined;
  const WorkbookCtor = ns?.Workbook || ns?.default?.Workbook || globalNs?.Workbook;
  if (!WorkbookCtor) {
    throw new Error('Modul ExcelJS tidak dapat dimuat di browser.');
  }
  const workbook = new WorkbookCtor();
  workbook.creator = 'JALENKU INDONESIA';
  workbook.created = new Date();
  workbook.modified = new Date();

  const usedNames = new Set<string>();

  params.sheets.forEach((sheetSpec, idx) => {
    let sheetName = sanitizeSheetName(sheetSpec.sheetName, idx + 1);
    let suffix = 2;
    while (usedNames.has(sheetName)) {
      const tag = ` (${suffix++})`;
      sheetName = `${sheetName.slice(0, 31 - tag.length)}${tag}`;
    }
    usedNames.add(sheetName);

    const colCount = Math.max(sheetSpec.columns.length, 1);
    const worksheet = workbook.addWorksheet(sheetName, {
      views: [{ state: 'frozen', ySplit: 4, showGridLines: true }],
      pageSetup: {
        paperSize: 9,
        orientation: colCount > 6 ? 'landscape' : 'portrait',
        fitToPage: true,
        fitToWidth: 1,
        fitToHeight: 0,
      },
    });

    // Row 1: Title Banner
    const titleRow = worksheet.getRow(1);
    titleRow.height = 28;
    worksheet.mergeCells(1, 1, 1, colCount);
    const titleCell = titleRow.getCell(1);
    titleCell.value = sheetSpec.title;
    titleCell.font = { name: 'Calibri', size: 13, bold: true, color: { argb: 'FFFFFFFF' } };
    titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF041954' } };
    titleCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };

    // Row 2: Subtitle / Print Metadata
    const subRow = worksheet.getRow(2);
    subRow.height = 20;
    worksheet.mergeCells(2, 1, 2, colCount);
    const subCell = subRow.getCell(1);
    subCell.value = sheetSpec.subtitle || `Diekspor dari JALENKU INDONESIA pada ${getWibStampLabel()}`;
    subCell.font = { name: 'Calibri', size: 9.5, italic: true, color: { argb: 'FF334155' } };
    subCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEFF6FF' } };
    subCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };

    // Row 3: Spacer
    worksheet.getRow(3).height = 8;

    // Row 4: Column Headers
    const headerRow = worksheet.getRow(4);
    headerRow.height = 26;
    const maxLengths = sheetSpec.columns.map((c) => c.header.length);

    sheetSpec.columns.forEach((col, colIdx) => {
      const cell = headerRow.getCell(colIdx + 1);
      cell.value = col.header;
      cell.font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF033EDD' } };
      cell.border = HEADER_BORDER;
      const defaultAlign =
        col.align || (col.type === 'currency' || col.type === 'number' ? 'right' : 'left');
      cell.alignment = {
        vertical: 'middle',
        horizontal: defaultAlign,
        wrapText: true,
      };
    });

    worksheet.autoFilter = {
      from: { row: 4, column: 1 },
      to: { row: 4, column: colCount },
    };

    // Data Rows (Row 5+)
    if (sheetSpec.rows.length === 0) {
      const emptyRow = worksheet.getRow(5);
      emptyRow.height = 24;
      worksheet.mergeCells(5, 1, 5, colCount);
      const cell = emptyRow.getCell(1);
      cell.value = 'Belum ada data untuk ditampilkan pada periode ini.';
      cell.font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF64748B' } };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
      cell.border = THIN_BORDER;
    } else {
      sheetSpec.rows.forEach((rec, rowIndex) => {
        const excelRow = worksheet.getRow(5 + rowIndex);
        const isStriped = rowIndex % 2 === 1;
        let maxLineCount = 1;

        sheetSpec.columns.forEach((col, colIdx) => {
          const overrideType =
            colIdx === sheetSpec.columns.length - 1 && sheetSpec.rowValueTypes?.[rowIndex]
              ? sheetSpec.rowValueTypes[rowIndex]
              : col.type;
          const val = formatCellValue(rec[col.key], overrideType);
          const cell = excelRow.getCell(colIdx + 1);
          cell.value = val;
          cell.font = { name: 'Calibri', size: 10, color: { argb: 'FF0F172A' } };
          if (isStriped) {
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FAFC' } };
          }
          cell.border = THIN_BORDER;

          if (overrideType === 'currency') {
            cell.numFmt = CURRENCY_FMT;
          } else if (overrideType === 'number') {
            cell.numFmt = NUMBER_FMT;
          }

          const align =
            col.align || (overrideType === 'currency' || overrideType === 'number' ? 'right' : 'left');
          cell.alignment = {
            vertical: 'middle',
            horizontal: align,
            wrapText: true,
          };

          const strVal = String(val);
          const lines = strVal.split('\n').length;
          if (lines > maxLineCount) maxLineCount = lines;

          const len = estimateDisplayLength(val, overrideType);
          if (len > maxLengths[colIdx]) {
            maxLengths[colIdx] = len;
          }
        });

        excelRow.height = Math.max(21, Math.min(60, maxLineCount * 16 + 6));
      });
    }

    // Optional Totals Row
    if (sheetSpec.totalsRow) {
      const totalRowNumber = 5 + Math.max(sheetSpec.rows.length, 1);
      const totalRow = worksheet.getRow(totalRowNumber);
      totalRow.height = 24;
      sheetSpec.columns.forEach((col, colIdx) => {
        const raw = sheetSpec.totalsRow?.[col.key];
        const cell = totalRow.getCell(colIdx + 1);
        const hasValue = raw !== undefined && raw !== '';
        const val = hasValue ? formatCellValue(raw, col.type) : '';
        cell.value = val;
        cell.font = { name: 'Calibri', size: 10.5, bold: true, color: { argb: 'FF041954' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDBEAFE' } };
        cell.border = TOTAL_BORDER;
        if (hasValue && col.type === 'currency') {
          cell.numFmt = CURRENCY_FMT;
        } else if (hasValue && col.type === 'number') {
          cell.numFmt = NUMBER_FMT;
        }
        const align =
          col.align || (col.type === 'currency' || col.type === 'number' ? 'right' : 'left');
        cell.alignment = { vertical: 'middle', horizontal: align };

        const len = estimateDisplayLength(val, col.type);
        if (len > maxLengths[colIdx]) {
          maxLengths[colIdx] = len;
        }
      });
    }

    // Auto-fit column widths
    sheetSpec.columns.forEach((col, colIdx) => {
      const targetWidth = col.width ?? Math.min(Math.max(maxLengths[colIdx] + 4, 13), 46);
      worksheet.getColumn(colIdx + 1).width = targetWidth;
    });
  });

  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const cleanFileName = params.fileName.toLowerCase().endsWith('.xlsx')
    ? params.fileName
    : `${params.fileName}.xlsx`;
  link.href = url;
  link.download = cleanFileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
