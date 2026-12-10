import {
  appendSheetRow,
  enrichBillingWithMetadata,
  getEmailConfig,
  readSheet,
  saveBillingMetadata,
  upsertSheetRow,
} from './googleSheets.js';
import { dispatchEmail } from './gasEmail.js';
import { getAppBaseUrl } from './workspaceContext.js';
import { createNotification } from './notifications.js';
import { sendAdminPushNotification, sendUserPushNotification } from './webPush.js';
import type {
  BillingRecord,
  BillingReminderRecord,
  ProductRecord,
  SubscriptionRecord,
  UserRecord,
} from '../../src/types/index.js';
import { formatWibDateOnly, generateId, getWibTimeParts } from '../utils/crypto.js';

export function normalizeTimeHhMm(raw?: string): string {
  const m = String(raw || '').trim().match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
  if (!m) return '08:00';
  return `${m[1].padStart(2, '0')}:${m[2]}`;
}

export function resolveBillingEmailCta(
  bill: Pick<BillingRecord, 'billing_id' | 'product_id' | 'product_slug'>,
  appUrl: string,
  products?: ProductRecord[]
): { ctaLabel: string; ctaUrl: string } {
  const cleanBase = appUrl.replace(/\/+$/, '');
  const matchedProd =
    products?.find((p) => bill.product_id && p.product_id === bill.product_id) ||
    products?.find((p) => bill.product_slug && p.slug === bill.product_slug);
  const slugOrId = matchedProd?.slug || bill.product_slug || bill.product_id || '';
  if (slugOrId) {
    return {
      ctaLabel: 'Perpanjang Sekarang',
      ctaUrl: `${cleanBase}/products/${encodeURIComponent(slugOrId)}`,
    };
  }
  return {
    ctaLabel: 'Bayar Sekarang',
    ctaUrl: `${cleanBase}/dashboard?tab=billing&pay=${encodeURIComponent(bill.billing_id)}`,
  };
}

export async function createBillingRecord(params: {
  userId: string;
  subscriptionId?: string;
  orderId?: string;
  namaPelanggan: string;
  email: string;
  namaTagihan: string;
  jumlahTagihan: number;
  tanggalJatuhTempo: string;
  waktuJatuhTempo?: string;
  reminderOffsetDays?: number;
  useCustomSchedule?: boolean;
  productId?: string;
  productSlug?: string;
  productName?: string;
  sendImmediateEmail?: boolean;
  statusTagihan?: BillingRecord['status_tagihan'];
  keterangan?: string;
}): Promise<BillingRecord> {
  const dueTime = normalizeTimeHhMm(params.waktuJatuhTempo);
  const offsetDays =
    params.reminderOffsetDays !== undefined && Number.isFinite(Number(params.reminderOffsetDays))
      ? Math.max(0, Math.min(365, Math.round(Number(params.reminderOffsetDays))))
      : 7;

  const bill: BillingRecord = {
    billing_id: generateId('INV'),
    user_id: params.userId,
    subscription_id: params.subscriptionId || '',
    order_id: params.orderId || '',
    nama_pelanggan: params.namaPelanggan,
    email: params.email,
    nama_tagihan: params.namaTagihan,
    jumlah_tagihan: Number(params.jumlahTagihan),
    tanggal_dibuat: formatWibDateOnly(),
    tanggal_jatuh_tempo: params.tanggalJatuhTempo,
    status_tagihan: params.statusTagihan || 'BELUM DIBAYAR',
    tanggal_pembayaran: '',
    keterangan: params.keterangan || '',
    product_id: params.productId || undefined,
    product_slug: params.productSlug || undefined,
    product_name: params.productName || undefined,
    waktu_jatuh_tempo: dueTime,
    reminder_offset_days: offsetDays,
    use_custom_schedule: params.useCustomSchedule !== false,
  };

  await upsertSheetRow<BillingRecord>('Billing', 'billing_id', bill);
  await saveBillingMetadata(bill.billing_id, {
    product_id: bill.product_id,
    product_slug: bill.product_slug,
    product_name: bill.product_name,
    waktu_jatuh_tempo: dueTime,
    reminder_offset_days: offsetDays,
    use_custom_schedule: params.useCustomSchedule !== false,
  });

  if (bill.status_tagihan !== 'DRAFT') {
    const appUrl = getAppBaseUrl();
    const emailConfig = await getEmailConfig();
    const cta = resolveBillingEmailCta(bill, appUrl);
    const dueDisplay = `${bill.tanggal_jatuh_tempo} pukul ${dueTime} WIB`;

    if (bill.user_id && bill.user_id !== 'MANUAL') {
      await createNotification({
        userId: bill.user_id,
        judul: `Tagihan Baru: ${bill.nama_tagihan}`,
        pesan: `Tagihan ${bill.billing_id} sebesar Rp ${bill.jumlah_tagihan.toLocaleString('id-ID')} jatuh tempo pada ${dueDisplay}.`,
        jenis: 'TAGIHAN',
      });

      void sendUserPushNotification({
        userId: bill.user_id,
        title: `Tagihan Baru: ${bill.nama_tagihan}`,
        body: `Tagihan ${bill.billing_id} senilai Rp ${bill.jumlah_tagihan.toLocaleString('id-ID')} jatuh tempo ${dueDisplay}.`,
        url: bill.product_slug ? `/products/${encodeURIComponent(bill.product_slug)}` : `/dashboard?tab=billing&pay=${bill.billing_id}`,
        tag: `bill-${bill.billing_id}`,
        statusType: 'BILLING_NEW',
      });
    }

    if (params.sendImmediateEmail !== false) {
      await dispatchEmail({
        recipient: bill.email,
        recipientType: 'CUSTOMER',
        emailType: 'BILLING_NEW',
        relatedId: bill.billing_id,
        subject: `Jalenku Indonesia — Tagihan Perpanjangan ${bill.billing_id} — ${bill.nama_tagihan}`,
        title: 'Tagihan Perpanjangan Langganan Anda Telah Terbit',
        recipientName: bill.nama_pelanggan,
        bodyLines: [
          `Tagihan perpanjangan untuk ${bill.nama_tagihan} telah dijadwalkan dengan jatuh tempo pada ${dueDisplay}.`,
          bill.product_name
            ? `Klik tombol Perpanjang Sekarang di bawah ini untuk langsung menuju halaman produk ${bill.product_name}.`
            : 'Silakan lakukan pembayaran sebelum tanggal jatuh tempo agar layanan tetap aktif.',
        ],
        details: [
          { label: 'Nomor Tagihan', value: bill.billing_id },
          { label: 'Produk / Layanan', value: bill.product_name || bill.nama_tagihan },
          { label: 'Nominal', value: `Rp ${bill.jumlah_tagihan.toLocaleString('id-ID')}` },
          { label: 'Jatuh Tempo', value: dueDisplay },
          { label: 'Jadwal Pengingat', value: offsetDays === 0 ? 'Hari H' : `H-${offsetDays}` },
          { label: 'Status', value: bill.status_tagihan },
        ],
        ctaLabel: cta.ctaLabel,
        ctaUrl: cta.ctaUrl,
        uniqueKey: `BILL_NEW:${bill.billing_id}:${bill.tanggal_jatuh_tempo}`,
      });
    }

    if (emailConfig.adminBillingEvents.onCreated) {
      await dispatchEmail({
        recipient: emailConfig.adminEmail || '',
        recipientType: 'ADMIN',
        emailType: 'BILLING_NEW',
        relatedId: bill.billing_id,
        subject: `Admin Jalenku Indonesia — Jadwal Tagihan ${bill.billing_id}`,
        title: 'Notifikasi Jadwal Tagihan Baru',
        recipientName: 'Admin JALENKU',
        bodyLines: [`Tagihan dijadwalkan untuk ${bill.nama_pelanggan} (${bill.email}) dengan pengingat ${offsetDays === 0 ? 'Hari H' : `H-${offsetDays}`}.`],
        details: [
          { label: 'Nomor Tagihan', value: bill.billing_id },
          { label: 'Produk / Layanan', value: bill.product_name || bill.nama_tagihan },
          { label: 'Nominal', value: `Rp ${bill.jumlah_tagihan.toLocaleString('id-ID')}` },
          { label: 'Jatuh Tempo', value: dueDisplay },
        ],
        uniqueKey: `ADMIN_BILL_NEW:${bill.billing_id}`,
      });
    }

    // Check immediately if scheduled H-N falls right now
    try {
      await runBillingReminderScheduler(false);
    } catch {
      // Non-fatal
    }
  }

  return bill;
}

export async function generateBillingFromSubscriptions(): Promise<{ createdCount: number; bills: BillingRecord[] }> {
  const [subs, users, existingBills, products] = await Promise.all([
    readSheet<SubscriptionRecord>('Subscriptions'),
    readSheet<UserRecord>('Users'),
    readSheet<BillingRecord>('Billing'),
    readSheet<ProductRecord>('Products'),
  ]);
  const created: BillingRecord[] = [];

  for (const sub of subs) {
    if (sub.status_langganan === 'DIBATALKAN') continue;
    const hasOpenBill = existingBills.some(
      (b) =>
        b.subscription_id === sub.subscription_id &&
        b.tanggal_jatuh_tempo === sub.tanggal_berakhir &&
        b.status_tagihan !== 'DIBATALKAN'
    );
    if (hasOpenBill) continue;

    const user = users.find((u) => u.user_id === sub.user_id);
    if (!user) continue;
    const prod = products.find((p) => p.product_id === sub.product_id);

    const bill = await createBillingRecord({
      userId: user.user_id,
      subscriptionId: sub.subscription_id,
      orderId: sub.order_id,
      namaPelanggan: user.nama,
      email: user.email,
      namaTagihan: `Perpanjangan ${sub.nama_produk}`,
      jumlahTagihan: sub.harga_perpanjangan,
      tanggalJatuhTempo: sub.tanggal_berakhir,
      waktuJatuhTempo: '08:00',
      reminderOffsetDays: 7,
      useCustomSchedule: true,
      productId: prod?.product_id || sub.product_id,
      productSlug: prod?.slug,
      productName: prod?.nama_produk || sub.nama_produk,
      sendImmediateEmail: false,
      statusTagihan: 'BELUM DIBAYAR',
      keterangan: `Tagihan otomatis langganan ${sub.subscription_id}`,
    });
    created.push(bill);
  }

  return { createdCount: created.length, bills: created };
}

function diffDaysYmd(targetYmd: string, todayYmd: string): number {
  const t = new Date(`${targetYmd}T00:00:00Z`).getTime();
  const c = new Date(`${todayYmd}T00:00:00Z`).getTime();
  return Math.round((c - t) / 86_400_000); // negative = H-N (before due), 0 = Hari H, positive = H+N (overdue)
}

export async function runBillingReminderScheduler(forceIgnoreTimeWindow = false): Promise<{
  checkedBills: number;
  sentCount: number;
  overdueMarked: number;
  skippedCount: number;
}> {
  const [config, rawBills, products] = await Promise.all([
    getEmailConfig(),
    readSheet<BillingRecord>('Billing'),
    readSheet<ProductRecord>('Products'),
  ]);
  const bills = await enrichBillingWithMetadata(rawBills);
  const { hour, minute, dateStr: todayWib } = getWibTimeParts();
  const currentTotalMinutes = hour * 60 + minute;
  const appUrl = getAppBaseUrl();

  let sentCount = 0;
  let overdueMarked = 0;
  let skippedCount = 0;

  for (const bill of bills) {
    if (bill.status_tagihan === 'LUNAS' || bill.status_tagihan === 'DIBATALKAN' || bill.status_tagihan === 'DRAFT') {
      continue;
    }

    const offsetFromDue = diffDaysYmd(bill.tanggal_jatuh_tempo, todayWib);
    const dueTime = normalizeTimeHhMm(bill.waktu_jatuh_tempo);
    const [dueH, dueM] = dueTime.split(':').map(Number);
    const dueTotalMinutes = dueH * 60 + dueM;

    const isPastDueMoment =
      offsetFromDue > 0 || (offsetFromDue === 0 && currentTotalMinutes > dueTotalMinutes);

    // Update status to TERLAMBAT if past due date & time
    if (isPastDueMoment && bill.status_tagihan !== 'TERLAMBAT') {
      bill.status_tagihan = 'TERLAMBAT';
      await upsertSheetRow<BillingRecord>('Billing', 'billing_id', bill);
      overdueMarked++;

      if (bill.user_id && bill.user_id !== 'MANUAL') {
        const dueDisplayNow = `${bill.tanggal_jatuh_tempo} pukul ${dueTime} WIB`;
        await createNotification({
          userId: bill.user_id,
          judul: `Tagihan Jatuh Tempo: ${bill.nama_tagihan}`,
          pesan: `Tagihan ${bill.billing_id} sebesar Rp ${bill.jumlah_tagihan.toLocaleString('id-ID')} telah melewati jatuh tempo (${dueDisplayNow}).`,
          jenis: 'TAGIHAN',
        }).catch(() => {});
        void sendUserPushNotification({
          userId: bill.user_id,
          title: `Tagihan Melewati Jatuh Tempo: ${bill.nama_tagihan}`,
          body: `Tagihan ${bill.billing_id} sebesar Rp ${bill.jumlah_tagihan.toLocaleString('id-ID')} telah melewati jatuh tempo (${dueDisplayNow}).`,
          url: bill.product_slug ? `/products/${encodeURIComponent(bill.product_slug)}` : `/dashboard?tab=billing&pay=${bill.billing_id}`,
          tag: `bill-overdue-${bill.billing_id}`,
          statusType: 'BILLING_OVERDUE',
        });
      }
    }

    if (!config.autoEmailEnabled) continue;

    // Build effective rules for this bill: per-bill lead time (default H-7 if custom scheduled) + optional overdue rules
    const matchedRules =
      bill.use_custom_schedule || bill.reminder_offset_days !== undefined
        ? [
            {
              id: `custom-${bill.billing_id}`,
              label:
                (bill.reminder_offset_days ?? 7) === 0
                  ? 'Hari H'
                  : `H-${Math.max(0, Number(bill.reminder_offset_days ?? 7))}`,
              offsetDays: -Math.max(0, Number(bill.reminder_offset_days ?? 7)),
              hour: dueH,
              minute: dueM,
              active: true,
            },
            ...config.billingScheduleRules.filter((r) => r.active && r.offsetDays > 0),
          ]
        : config.billingScheduleRules;

    const cta = resolveBillingEmailCta(bill, appUrl, products);
    const dueDisplay = `${bill.tanggal_jatuh_tempo} pukul ${dueTime} WIB`;

    for (const rule of matchedRules) {
      if (!rule.active) continue;
      if (rule.offsetDays !== offsetFromDue) continue;

      const ruleTotalMinutes = rule.hour * 60 + rule.minute;
      // Allow catch-up if scheduler runs late on the same day!
      if (!forceIgnoreTimeWindow && currentTotalMinutes < ruleTotalMinutes) {
        skippedCount++;
        continue;
      }

      const uniqueKey = `REMINDER:${bill.billing_id}:${rule.label}:${bill.tanggal_jatuh_tempo}:${dueTime}`;
      const isOverdue = rule.offsetDays > 0;
      const emailType = isOverdue ? 'BILLING_OVERDUE' : 'BILLING_REMINDER';
      const statusLabel = isOverdue
        ? `Tagihan Melewati Jatuh Tempo (${rule.label})`
        : rule.offsetDays === 0
        ? 'Tagihan Jatuh Tempo Hari Ini'
        : `Pengingat Perpanjangan (${rule.label})`;

      const res = await dispatchEmail({
        recipient: bill.email,
        recipientType: 'CUSTOMER',
        emailType,
        relatedId: bill.billing_id,
        subject: `Jalenku Indonesia - ${statusLabel}: ${bill.nama_tagihan} (${bill.billing_id})`,
        title: isOverdue
          ? 'Pemberitahuan Tagihan Melewati Jatuh Tempo'
          : 'Pengingat Perpanjangan Langganan Anda',
        recipientName: bill.nama_pelanggan,
        bodyLines: [
          isOverdue
            ? `Layanan langganan ${bill.nama_tagihan} telah melewati jatuh tempo (${dueDisplay}). Segera perpanjang agar layanan tetap aktif.`
            : `Langganan Anda untuk ${bill.nama_tagihan} dijadwalkan jatuh tempo pada ${dueDisplay} (${rule.label}).`,
          bill.product_name || bill.product_id
            ? `Klik tombol Perpanjang Sekarang di bawah untuk langsung menuju produk ${bill.product_name || bill.nama_tagihan}.`
            : 'Silakan selesaikan pembayaran tepat waktu.',
        ],
        details: [
          { label: 'Nomor Tagihan', value: bill.billing_id },
          { label: 'Produk / Layanan', value: bill.product_name || bill.nama_tagihan },
          { label: 'Nominal', value: `Rp ${bill.jumlah_tagihan.toLocaleString('id-ID')}` },
          { label: 'Jatuh Tempo', value: dueDisplay },
          { label: 'Status', value: bill.status_tagihan },
        ],
        ctaLabel: cta.ctaLabel,
        ctaUrl: cta.ctaUrl,
        uniqueKey,
        scheduledDate: todayWib,
      });

      if (res.status === 'SKIPPED_DUPLICATE') {
        skippedCount++;
      } else {
        sentCount++;
        await appendSheetRow<BillingReminderRecord>('Billing_Reminders', {
          reminder_id: generateId('RMD'),
          billing_id: bill.billing_id,
          user_id: bill.user_id,
          days_before_due: -rule.offsetDays,
          scheduled_date: todayWib,
          scheduled_time: `${String(rule.hour).padStart(2, '0')}:${String(rule.minute).padStart(2, '0')}`,
          status: res.ok ? 'SENT' : 'FAILED',
          email_log_id: res.emailId,
          unique_key: uniqueKey,
        });

        if (bill.user_id && bill.user_id !== 'MANUAL') {
          void sendUserPushNotification({
            userId: bill.user_id,
            title: `${statusLabel}: ${bill.nama_tagihan}`,
            body: `Tagihan ${bill.billing_id} sebesar Rp ${bill.jumlah_tagihan.toLocaleString('id-ID')} (jatuh tempo ${dueDisplay}).`,
            url: bill.product_slug ? `/products/${encodeURIComponent(bill.product_slug)}` : `/dashboard?tab=billing&pay=${bill.billing_id}`,
            tag: `bill-remind-${bill.billing_id}`,
            statusType: emailType,
          });
        }
      }

      if (res.status !== 'SKIPPED_DUPLICATE') {
        // Admin alert for upcoming or overdue
        const notifyAdmin =
          (isOverdue && config.adminBillingEvents.onOverdue) ||
          (!isOverdue && config.adminBillingEvents.onUpcoming);
        if (notifyAdmin) {
          await dispatchEmail({
            recipient: emailConfigSafe(config.adminEmail),
            recipientType: 'ADMIN',
            emailType: isOverdue ? 'BILLING_OVERDUE' : 'BILLING_UPCOMING',
            relatedId: bill.billing_id,
            subject: `Admin Jalenku Indonesia — ${statusLabel}: ${bill.nama_pelanggan}`,
            title: `Notifikasi Admin — ${statusLabel}`,
            recipientName: 'Admin JALENKU',
            bodyLines: [`Pelanggan ${bill.nama_pelanggan} (${bill.email}) memiliki tagihan ${bill.billing_id}.`],
            details: [
              { label: 'Produk / Tagihan', value: bill.product_name || bill.nama_tagihan },
              { label: 'Nominal', value: `Rp ${bill.jumlah_tagihan.toLocaleString('id-ID')}` },
              { label: 'Jatuh Tempo', value: dueDisplay },
            ],
            uniqueKey: `ADMIN_${uniqueKey}`,
            scheduledDate: todayWib,
          });
          void sendAdminPushNotification({
            title: `Tagihan ${statusLabel}: ${bill.billing_id}`,
            body: `${bill.nama_pelanggan} — ${bill.nama_tagihan} (Rp ${bill.jumlah_tagihan.toLocaleString('id-ID')}).`,
            url: '/admin?tab=billing',
            tag: `admin-bill-${bill.billing_id}`,
            statusType: isOverdue ? 'BILLING_OVERDUE' : 'BILLING_UPCOMING',
          });
        }
      }
    }
  }

  return {
    checkedBills: bills.length,
    sentCount,
    overdueMarked,
    skippedCount,
  };
}

function emailConfigSafe(email: string): string {
  return email || 'admin@jalenku.id';
}
