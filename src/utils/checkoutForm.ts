import type { CategoryRecord, CheckoutFormType } from '../types/index.js';

export const CHECKOUT_FORM_OPTIONS: Array<{
  value: CheckoutFormType;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  {
    value: 'GAME_USER_SERVER',
    label: 'Top Up Game (Nomor User ID + Region Server + Catatan Opsional)',
    shortLabel: 'User ID + Server + Catatan',
    description: 'Menampilkan input Nomor User ID, Region/Server, dan Catatan Opsional.',
  },
  {
    value: 'NOTES_ONLY',
    label: 'Hanya Catatan Opsional (Voucher Game / Voucher Digital)',
    shortLabel: 'Hanya Catatan Opsional',
    description: 'Hanya menampilkan kolom Catatan Opsional saat checkout.',
  },
  {
    value: 'CHOICE_EMAIL_OR_NOTES',
    label: 'Pilihan Pembeli: Email + Catatan atau Catatan Saja (Aplikasi Premium / Streaming)',
    shortLabel: 'Pilih Email+Catatan / Catatan',
    description: 'Pembeli dapat memilih mengisi Email + Catatan Opsional atau cukup Catatan Saja.',
  },
  {
    value: 'EMAIL_AND_NOTES',
    label: 'Form Email + Catatan Opsional',
    shortLabel: 'Email + Catatan Opsional',
    description: 'Menampilkan input Email tujuan dan Catatan Opsional.',
  },
  {
    value: 'PHONE_NUMBER',
    label: 'Nomor HP + Catatan Opsional (Pulsa & Paket Data)',
    shortLabel: 'Nomor HP + Catatan',
    description: 'Menampilkan input Nomor HP dan Catatan Opsional.',
  },
];

const VALID_TYPES = new Set<CheckoutFormType>([
  'GAME_USER_SERVER',
  'NOTES_ONLY',
  'EMAIL_AND_NOTES',
  'CHOICE_EMAIL_OR_NOTES',
  'PHONE_NUMBER',
]);

export function resolveCheckoutFormType(category?: Partial<CategoryRecord> | null): CheckoutFormType {
  if (category?.checkout_form_type && VALID_TYPES.has(category.checkout_form_type)) {
    return category.checkout_form_type;
  }

  const id = (category?.kategori_id || '').toUpperCase();
  const slug = (category?.slug || '').toLowerCase();
  const name = (category?.nama_kategori || '').toLowerCase();

  if (id === 'CAT-01' || slug.includes('top-up') || name.includes('top up') || name.includes('topup')) {
    return 'GAME_USER_SERVER';
  }
  if (
    id === 'CAT-02' ||
    id === 'CAT-06' ||
    slug.includes('voucher') ||
    name.includes('voucher')
  ) {
    return 'NOTES_ONLY';
  }
  if (
    id === 'CAT-03' ||
    id === 'CAT-04' ||
    slug.includes('aplikasi-premium') ||
    slug.includes('streaming') ||
    name.includes('aplikasi premium') ||
    name.includes('streaming')
  ) {
    return 'CHOICE_EMAIL_OR_NOTES';
  }
  if (
    id === 'CAT-05' ||
    slug.includes('pulsa') ||
    slug.includes('paket') ||
    name.includes('pulsa') ||
    name.includes('paket')
  ) {
    return 'PHONE_NUMBER';
  }
  if (id === 'CAT-07' || slug.includes('software') || name.includes('software')) {
    return 'EMAIL_AND_NOTES';
  }

  return 'NOTES_ONLY';
}

export function getCheckoutFormShortLabel(type?: CheckoutFormType): string {
  const found = CHECKOUT_FORM_OPTIONS.find((opt) => opt.value === type);
  return found ? found.shortLabel : 'Hanya Catatan Opsional';
}
