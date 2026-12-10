import type { MidtransChannelId, MidtransFeeOverrides } from '../types/index.js';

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
  return `${pct % 1 === 0 ? pct.toFixed(0) : pct.toString().replace('.', ',')}%`;
}

export interface MidtransPaymentChannelSpec {
  id: MidtransChannelId;
  label: string;
  shortLabel: string;
  subtitle: string;
  defaultPercentValue: number; // Percentage points, e.g. 0.7 means 0.7%
  defaultFlatFee: number; // In Rupiah (already including VAT/PPN where applicable)
  defaultNote: string;
  enabledPayments: string[];
  sandboxPaymentTypes: string[];
}

export const MIDTRANS_PAYMENT_CHANNELS: MidtransPaymentChannelSpec[] = [
  {
    id: 'qris',
    label: 'QRIS (Semua E-Wallet & Mobile Banking)',
    shortLabel: 'QRIS',
    subtitle: 'Scan QR via GoPay, OVO, DANA, ShopeePay, BCA/BRI/Mandiri Mobile',
    defaultPercentValue: 0.7,
    defaultFlatFee: 0,
    defaultNote: 'Tarif standar Midtrans QRIS 0,7% (inkl. PPN)',
    enabledPayments: ['other_qris', 'qris'],
    sandboxPaymentTypes: ['qris'],
  },
  {
    id: 'bank_transfer',
    label: 'Transfer Bank (Virtual Account)',
    shortLabel: 'Transfer Bank / VA',
    subtitle: 'BCA VA, Mandiri Bill, BNI VA, BRI VA, Permata VA, CIMB Niaga VA',
    defaultPercentValue: 0,
    defaultFlatFee: 4440,
    defaultNote: 'Tarif standar Midtrans VA Rp 4.000 + PPN 11% = Rp 4.440',
    enabledPayments: [
      'bank_transfer',
      'bca_va',
      'bni_va',
      'bri_va',
      'echannel',
      'permata_va',
      'cimb_va',
      'other_va',
    ],
    sandboxPaymentTypes: ['bca_va', 'bni_va', 'bri_va', 'mandiri_bill'],
  },
  {
    id: 'ewallet',
    label: 'E-Wallet (GoPay / ShopeePay)',
    shortLabel: 'GoPay / ShopeePay',
    subtitle: 'Bayar instan melalui aplikasi GoPay atau ShopeePay',
    defaultPercentValue: 2,
    defaultFlatFee: 0,
    defaultNote: 'Tarif standar Midtrans E-Wallet 2% (inkl. PPN)',
    enabledPayments: ['gopay', 'shopeepay'],
    sandboxPaymentTypes: ['gopay'],
  },
  {
    id: 'cstore',
    label: 'Gerai Retail (Alfamart / Indomaret)',
    shortLabel: 'Alfamart / Indomaret',
    subtitle: 'Bayar tunai di kasir Alfamart, Alfamidi, atau Indomaret',
    defaultPercentValue: 0,
    defaultFlatFee: 5550,
    defaultNote: 'Tarif standar Midtrans Retail Rp 5.000 + PPN 11% = Rp 5.550',
    enabledPayments: ['cstore', 'alfamart', 'indomaret'],
    sandboxPaymentTypes: ['cstore'],
  },
  {
    id: 'credit_card',
    label: 'Kartu Kredit / Debit',
    shortLabel: 'Kartu Kredit / Debit',
    subtitle: 'Visa, Mastercard, JCB (termasuk biaya MDR & PPN 11%)',
    defaultPercentValue: 3.219,
    defaultFlatFee: 2220,
    defaultNote: 'Tarif standar Midtrans Kartu 2,9% + Rp 2.000 (+ PPN 11%)',
    enabledPayments: ['credit_card'],
    sandboxPaymentTypes: ['credit_card'],
  },
];

export const DEFAULT_MIDTRANS_FEE_CONFIG: Required<MidtransFeeOverrides> = {
  passThroughEnabled: true,
  qrisPercent: 0.7,
  vaFlatFee: 4440,
  ewalletPercent: 2,
  cstoreFlatFee: 5550,
  creditCardPercent: 3.219,
  creditCardFlatFee: 2220,
};

function parsePositiveNumberOrDefault(raw: unknown, fallback: number, max: number): number {
  if (raw === undefined || raw === null || String(raw).trim() === '') return fallback;
  const parsed = Number(String(raw).replace(',', '.').trim());
  if (!Number.isFinite(parsed) || parsed < 0) return fallback;
  return Math.min(max, Math.round(parsed * 1000) / 1000);
}

export function getMidtransFeeConfigFromSettings(
  settings: Record<string, string | undefined>
): Required<MidtransFeeOverrides> {
  return {
    passThroughEnabled: settings.midtrans_pass_through_enabled === 'false' ? false : true,
    qrisPercent: parsePositiveNumberOrDefault(
      settings.midtrans_fee_qris_percent,
      DEFAULT_MIDTRANS_FEE_CONFIG.qrisPercent,
      50
    ),
    vaFlatFee: Math.round(
      parsePositiveNumberOrDefault(
        settings.midtrans_fee_va_flat,
        DEFAULT_MIDTRANS_FEE_CONFIG.vaFlatFee,
        100000
      )
    ),
    ewalletPercent: parsePositiveNumberOrDefault(
      settings.midtrans_fee_ewallet_percent,
      DEFAULT_MIDTRANS_FEE_CONFIG.ewalletPercent,
      50
    ),
    cstoreFlatFee: Math.round(
      parsePositiveNumberOrDefault(
        settings.midtrans_fee_cstore_flat,
        DEFAULT_MIDTRANS_FEE_CONFIG.cstoreFlatFee,
        100000
      )
    ),
    creditCardPercent: parsePositiveNumberOrDefault(
      settings.midtrans_fee_cc_percent,
      DEFAULT_MIDTRANS_FEE_CONFIG.creditCardPercent,
      50
    ),
    creditCardFlatFee: Math.round(
      parsePositiveNumberOrDefault(
        settings.midtrans_fee_cc_flat,
        DEFAULT_MIDTRANS_FEE_CONFIG.creditCardFlatFee,
        100000
      )
    ),
  };
}

export function parseMidtransChannelId(raw: unknown): MidtransChannelId {
  const val = String(raw || '').trim().toLowerCase();
  if (
    val === 'qris' ||
    val === 'bank_transfer' ||
    val === 'ewallet' ||
    val === 'cstore' ||
    val === 'credit_card'
  ) {
    return val;
  }
  if (val === 'bca_va' || val === 'bni_va' || val === 'bri_va' || val === 'mandiri_bill' || val === 'echannel' || val === 'permata_va' || val === 'cimb_va') {
    return 'bank_transfer';
  }
  if (val === 'gopay' || val === 'shopeepay') {
    return 'ewallet';
  }
  return 'qris';
}

export function getMidtransChannelSpec(channelId: MidtransChannelId): MidtransPaymentChannelSpec {
  return MIDTRANS_PAYMENT_CHANNELS.find((c) => c.id === channelId) || MIDTRANS_PAYMENT_CHANNELS[0];
}

export function resolveMidtransChannelRates(
  channelId: MidtransChannelId,
  config?: MidtransFeeOverrides
): {
  channel: MidtransPaymentChannelSpec;
  passThroughEnabled: boolean;
  percentValue: number;
  percentRate: number;
  flatFee: number;
  feeSummary: string;
  enabledPayments: string[];
} {
  const channel = getMidtransChannelSpec(channelId);
  const passThroughEnabled = config?.passThroughEnabled !== false;

  if (!passThroughEnabled) {
    return {
      channel,
      passThroughEnabled: false,
      percentValue: 0,
      percentRate: 0,
      flatFee: 0,
      feeSummary: 'Gratis (Ditanggung Toko)',
      enabledPayments: channel.enabledPayments,
    };
  }

  let percentValue = channel.defaultPercentValue;
  let flatFee = channel.defaultFlatFee;

  if (channel.id === 'qris' && config?.qrisPercent !== undefined) {
    percentValue = Math.max(0, Math.min(50, config.qrisPercent));
  } else if (channel.id === 'bank_transfer' && config?.vaFlatFee !== undefined) {
    flatFee = Math.max(0, Math.round(config.vaFlatFee));
  } else if (channel.id === 'ewallet' && config?.ewalletPercent !== undefined) {
    percentValue = Math.max(0, Math.min(50, config.ewalletPercent));
  } else if (channel.id === 'cstore' && config?.cstoreFlatFee !== undefined) {
    flatFee = Math.max(0, Math.round(config.cstoreFlatFee));
  } else if (channel.id === 'credit_card') {
    if (config?.creditCardPercent !== undefined) {
      percentValue = Math.max(0, Math.min(50, config.creditCardPercent));
    }
    if (config?.creditCardFlatFee !== undefined) {
      flatFee = Math.max(0, Math.round(config.creditCardFlatFee));
    }
  }

  const pctStr = `${(Math.round(percentValue * 100) / 100).toString().replace('.', ',')}%`;
  let feeSummary = '';
  if (percentValue > 0 && flatFee > 0) {
    feeSummary = `${pctStr} + Rp ${flatFee.toLocaleString('id-ID')}`;
  } else if (percentValue > 0) {
    feeSummary =
      channel.id === 'qris' || channel.id === 'ewallet'
        ? `${pctStr} (Inkl. PPN)`
        : `${pctStr}`;
  } else if (flatFee > 0) {
    feeSummary =
      channel.id === 'bank_transfer' && flatFee === 4440
        ? 'Rp 4.440 (VA Rp 4.000 + PPN 11%)'
        : channel.id === 'cstore' && flatFee === 5550
        ? 'Rp 5.550 (Retail Rp 5.000 + PPN 11%)'
        : `Rp ${flatFee.toLocaleString('id-ID')}`;
  } else {
    feeSummary = 'Rp 0';
  }

  return {
    channel,
    passThroughEnabled: true,
    percentValue,
    percentRate: percentValue / 100,
    flatFee,
    feeSummary,
    enabledPayments: channel.enabledPayments,
  };
}

export interface MidtransGatewayFeeCalculation {
  channel: MidtransPaymentChannelSpec;
  passThroughEnabled: boolean;
  netAmount: number;
  gatewayFee: number;
  grossAmount: number;
  percentValue: number;
  percentRate: number;
  flatFee: number;
  feeSummary: string;
  enabledPayments: string[];
}

/**
 * Menghitung biaya admin Midtrans dengan metode Gross-Up agar nominal bersih yang
 * diterima merchant setelah potongan MDR + PPN 11% tetap utuh >= netAmountTarget.
 */
export function calculateMidtransGatewayFee(
  netAmountTarget: number,
  channelId: MidtransChannelId,
  config?: MidtransFeeOverrides
): MidtransGatewayFeeCalculation {
  const rates = resolveMidtransChannelRates(channelId, config);
  const safeNet = Math.max(1000, Math.round(Number(netAmountTarget) || 0));

  if (!rates.passThroughEnabled) {
    return {
      channel: rates.channel,
      passThroughEnabled: false,
      netAmount: safeNet,
      gatewayFee: 0,
      grossAmount: safeNet,
      percentValue: 0,
      percentRate: 0,
      flatFee: 0,
      feeSummary: rates.feeSummary,
      enabledPayments: rates.enabledPayments,
    };
  }

  const rate = Math.min(0.5, Math.max(0, rates.percentRate));
  const flat = Math.max(0, Math.round(rates.flatFee));
  const grossAmount =
    rate <= 0
      ? Math.max(1000, safeNet + flat)
      : Math.max(1000, Math.ceil((safeNet + flat) / (1 - rate) - 1e-9));
  const gatewayFee = Math.max(0, grossAmount - safeNet);

  return {
    channel: rates.channel,
    passThroughEnabled: true,
    netAmount: safeNet,
    gatewayFee,
    grossAmount,
    percentValue: rates.percentValue,
    percentRate: rate,
    flatFee: flat,
    feeSummary: rates.feeSummary,
    enabledPayments: rates.enabledPayments,
  };
}
