import type {
  FulfillmentStatus,
  OrderPaymentDetails,
  OrderRecord,
  PaymentStatus,
  UnifiedOrderStatus,
} from '../types/index.js';

export interface UnifiedOrderStatusMeta {
  status: UnifiedOrderStatus;
  label: string;
  sublabel: string;
  badgeClass: string;
  dotClass: string;
  printTextColor: string;
}

export function getUnifiedOrderStatus(
  order: Pick<OrderRecord, 'payment_status' | 'fulfillment_status'>
): UnifiedOrderStatus {
  const pay = String(order.payment_status || 'PENDING').toUpperCase() as PaymentStatus;
  const ful = String(order.fulfillment_status || 'MENUNGGU_PEMBAYARAN').toUpperCase() as FulfillmentStatus;

  if (
    pay === 'GAGAL' ||
    pay === 'DIBATALKAN' ||
    pay === 'KEDALUWARSA' ||
    pay === 'REFUND' ||
    ful === 'DIBATALKAN'
  ) {
    return 'GAGAL';
  }

  if (pay === 'BERHASIL' && ful === 'SELESAI') {
    return 'SELESAI';
  }

  if (pay === 'BERHASIL' && ful === 'DIPROSES') {
    return 'DIPROSES';
  }

  return 'MENUNGGU';
}

export function getUnifiedOrderStatusMeta(
  order: Pick<OrderRecord, 'payment_status' | 'fulfillment_status'>
): UnifiedOrderStatusMeta {
  const status = getUnifiedOrderStatus(order);
  const pay = String(order.payment_status || 'PENDING').toUpperCase();

  if (status === 'GAGAL') {
    const sublabel =
      pay === 'REFUND'
        ? 'Dana Direfund'
        : pay === 'KEDALUWARSA'
        ? 'Pembayaran Kedaluwarsa'
        : pay === 'GAGAL'
        ? 'Pembayaran Gagal'
        : 'Pesanan Dibatalkan';
    return {
      status,
      label: 'Batal / Gagal',
      sublabel,
      badgeClass:
        'bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800/60',
      dotClass: 'bg-rose-500',
      printTextColor: '#BE123C',
    };
  }

  if (status === 'SELESAI') {
    return {
      status,
      label: 'Selesai',
      sublabel: 'Pesanan Dikonfirmasi Selesai',
      badgeClass:
        'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60',
      dotClass: 'bg-emerald-500',
      printTextColor: '#047857',
    };
  }

  if (status === 'DIPROSES') {
    return {
      status,
      label: 'Sedang Diproses',
      sublabel: 'Pembayaran Terverifikasi · Diproses Admin',
      badgeClass:
        'bg-blue-50 dark:bg-blue-950/60 text-[#033EDD] dark:text-blue-300 border border-blue-200 dark:border-blue-800/60',
      dotClass: 'bg-[#033EDD]',
      printTextColor: '#033EDD',
    };
  }

  const waitingSub =
    pay === 'BERHASIL'
      ? 'Sudah Dibayar · Menunggu Diproses Admin'
      : 'Menunggu Pembayaran';
  return {
    status: 'MENUNGGU',
    label: 'Menunggu',
    sublabel: waitingSub,
    badgeClass:
      'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800/60',
    dotClass: 'bg-amber-500',
    printTextColor: '#B45309',
  };
}

export function formatPaymentMethodLabel(
  rawMethod?: string,
  details?: OrderPaymentDetails
): string {
  if (details?.label && details.label.trim()) {
    return details.label.trim();
  }
  const raw = String(rawMethod || '').trim();
  const bank = String(details?.bank || '').trim().toUpperCase();
  const store = String(details?.store || '').trim();
  const acquirer = String(details?.acquirer || '').trim();
  const lower = raw.toLowerCase();

  if (bank) {
    if (bank === 'BCA') return 'BCA Virtual Account';
    if (bank === 'BNI') return 'BNI Virtual Account';
    if (bank === 'BRI') return 'BRI Virtual Account';
    if (bank === 'CIMB') return 'CIMB Niaga Virtual Account';
    if (bank === 'PERMATA') return 'Permata Virtual Account';
    if (bank === 'MANDIRI') return 'Mandiri Bill Payment';
    return `${bank} Virtual Account`;
  }

  if (lower === 'bca_va') return 'BCA Virtual Account';
  if (lower === 'bni_va') return 'BNI Virtual Account';
  if (lower === 'bri_va') return 'BRI Virtual Account';
  if (lower === 'cimb_va') return 'CIMB Niaga Virtual Account';
  if (lower === 'permata' || lower === 'permata_va') return 'Permata Virtual Account';
  if (lower === 'echannel' || lower === 'mandiri_bill' || lower === 'mandiri_va') {
    return 'Mandiri Bill Payment';
  }
  if (lower === 'bank_transfer') return 'Transfer Bank (Virtual Account)';
  if (lower === 'qris' || lower === 'qris_sandbox') {
    return acquirer ? `QRIS (${acquirer.toUpperCase()})` : 'QRIS';
  }
  if (lower === 'gopay') return 'GoPay';
  if (lower === 'shopeepay') return 'ShopeePay';
  if (lower === 'dana') return 'DANA';
  if (lower === 'ovo') return 'OVO';
  if (lower === 'cstore') {
    if (store) {
      return store.charAt(0).toUpperCase() + store.slice(1).toLowerCase();
    }
    return 'Gerai Retail (Alfamart / Indomaret)';
  }
  if (lower === 'credit_card') return 'Kartu Kredit / Debit';
  if (!raw || lower === 'midtrans snap') return 'Midtrans Snap';
  return raw;
}

export interface PaymentInstructionField {
  label: string;
  value: string;
  copyable?: boolean;
}

export function extractPaymentInstructionRows(
  order: Pick<OrderRecord, 'payment_method' | 'payment_details' | 'midtrans_transaction_id'>
): PaymentInstructionField[] {
  const details = order.payment_details;
  const rows: PaymentInstructionField[] = [];
  const methodLabel = formatPaymentMethodLabel(order.payment_method, details);
  rows.push({ label: 'Metode Pembayaran', value: methodLabel });

  if (!details) return rows;

  if (details.va_number) {
    const bankPrefix = details.bank ? `${details.bank.toUpperCase()} ` : '';
    rows.push({
      label: `Nomor Rekening / VA ${bankPrefix}`.trim(),
      value: details.va_number,
      copyable: true,
    });
  }

  if (details.permata_va_number) {
    rows.push({
      label: 'Nomor Virtual Account Permata',
      value: details.permata_va_number,
      copyable: true,
    });
  }

  if (details.biller_code || details.bill_key) {
    if (details.biller_code) {
      rows.push({
        label: 'Kode Perusahaan (Biller Code Mandiri)',
        value: details.biller_code,
        copyable: true,
      });
    }
    if (details.bill_key) {
      rows.push({
        label: 'Kode Pembayaran (Bill Key Mandiri)',
        value: details.bill_key,
        copyable: true,
      });
    }
  }

  if (details.payment_code) {
    rows.push({
      label: details.store ? `Kode Bayar (${details.store})` : 'Kode Pembayaran',
      value: details.payment_code,
      copyable: true,
    });
  }

  if (details.masked_card) {
    rows.push({
      label: 'Nomor Kartu',
      value: details.masked_card,
    });
  }

  if (details.acquirer && !details.va_number && !details.payment_code) {
    rows.push({
      label: 'Penyelenggara',
      value: details.acquirer.toUpperCase(),
    });
  }

  if (details.expiry_time) {
    rows.push({
      label: 'Batas Waktu Pembayaran',
      value: details.expiry_time,
    });
  }

  return rows;
}

export interface ParsedOrderNotes {
  adminNotes: string[];
  customerNotes: string[];
  deliveredNotes: string[];
  cancellationNotes: string[];
  systemRefs: string[];
}

export function parseOrderNotes(rawCatatan?: string): ParsedOrderNotes {
  const result: ParsedOrderNotes = {
    adminNotes: [],
    customerNotes: [],
    deliveredNotes: [],
    cancellationNotes: [],
    systemRefs: [],
  };
  if (!rawCatatan) return result;

  const segments = rawCatatan
    .split('|')
    .map((s) => s.trim())
    .filter(Boolean);

  for (const seg of segments) {
    if (seg.startsWith('CATATAN ADMIN:')) {
      const cleaned = seg.replace(/^CATATAN ADMIN:\s*/i, '').trim();
      if (cleaned) result.adminNotes.push(cleaned);
    } else if (/^HASIL ADMIN\s*\([^)]*\):/i.test(seg)) {
      const cleaned = seg.replace(/^HASIL ADMIN\s*\([^)]*\):\s*/i, '').trim();
      if (cleaned) result.adminNotes.push(cleaned);
    } else if (/^DELIVERED:/i.test(seg)) {
      const cleaned = seg.replace(/^DELIVERED:\s*/i, '').trim();
      if (cleaned) result.deliveredNotes.push(cleaned);
    } else if (/^(?:DIBATALKAN ADMIN|REFUND [^:]*|PEMBATALAN [^:]*):/i.test(seg)) {
      result.cancellationNotes.push(seg);
    } else if (/^(?:RENEW_SUB|PAY_BILL):/i.test(seg)) {
      result.systemRefs.push(seg);
    } else {
      result.customerNotes.push(seg);
    }
  }

  return result;
}
