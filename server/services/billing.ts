import {
  appendSheetRow,
  getEmailConfig,
  readSheet,
  upsertSheetRow,
} from './googleSheets.js';
import { dispatchEmail } from './gasEmail.js';
import { getAppBaseUrl } from './workspaceContext.js';
import { createNotification } from './notifications.js';
import { sendAdminPushNotification, sendUserPushNotification } from './webPush.js';
import type {
  BillingRecord,
  BillingReminderRecord,
  SubscriptionRecord,
  UserRecord,
} from '../../src/types/index.js';
import { formatWibDateOnly, generateId, getWibTimeParts, nowWibIso } from '../utils/crypto.js';

export async function createBillingRecord(params: {
  userId: string;
  subscriptionId?: string;
  orderId?: string;
  namaPelanggan: string;
  email: string;
  namaTagihan: string;
  jumlahTagihan: number;
  tanggalJatuhTempo: string;
  statusTagihan?: BillingRecord['status_tagihan'];
  keterangan?: string;
}): Promise<BillingRecord> {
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
  };

  await upsertSheetRow<BillingRecord>('Billing', 'billing_id', bill);

  if (bill.status_tagihan !== 'DRAFT') {
  const appUrl = getAppBaseUrl();
    const emailConfig = await getEmailConfig();
    await createNotification({
      userId: bill.user_id,
      judul: `Tagihan Baru: ${bill.nama_tagihan}`,
      pesan: `Tagihan ${bill.billing_id} sebesar Rp ${bill.jumlah_tagihan.toLocaleString('id-ID')} jatuh tempo pada ${bill.tanggal_jatuh_tempo}.`,
      jenis: 'TAGIHAN',
    });

    void sendUserPushNotification({
      userId: bill.user_id,
      title: `Tagihan Baru: ${bill.nama_tagihan}`,
      body: `Tagihan ${bill.billing_id} senilai Rp ${bill.jumlah_tagihan.toLocaleString('id-ID')} jatuh tempo ${bill.tanggal_jatuh_tempo}.`,
      url: `/dashboard?tab=billing&pay=${bill.billing_id}`,
      tag: `bill-${bill.billing_id}`,
      statusType: 'BILLING_NEW',
    });

    await dispatchEmail({
      recipient: bill.email,
      recipientType: 'CUSTOMER',
      emailType: 'BILLING_NEW',
      relatedId: bill.billing_id,
      subject: `𝗝𝗔𝗟𝗘𝗡𝗞𝗨 𝗜𝗡𝗗𝗢𝗡𝗘𝗦𝗜𝗔 — Tagihan Baru ${bill.billing_id} — ${bill.nama_tagihan}`,
      title: 'Tagihan Baru Anda Telah Terbit',
      recipientName: bill.nama_pelanggan,
      bodyLines: [
        `Tagihan baru untuk layanan ${bill.nama_tagihan} telah dibuat. Silakan lakukan pembayaran sebelum tanggal jatuh tempo.`,
      ],
      details: [
        { label: 'Nomor Tagihan', value: bill.billing_id },
        { label: 'Layanan', value: bill.nama_tagihan },
        { label: 'Nominal', value: `Rp ${bill.jumlah_tagihan.toLocaleString('id-ID')}` },
        { label: 'Jatuh Tempo', value: bill.tanggal_jatuh_tempo },
        { label: 'Status', value: bill.status_tagihan },
      ],
      ctaLabel: 'BAYAR SEKARANG',
      ctaUrl: `${appUrl}/dashboard?tab=billing&pay=${bill.billing_id}`,
      uniqueKey: `BILL_NEW:${bill.billing_id}:${bill.tanggal_jatuh_tempo}`,
    });

    if (emailConfig.adminBillingEvents.onCreated && emailConfig.adminEmail) {
      await dispatchEmail({
        recipient: emailConfig.adminEmail,
        recipientType: 'ADMIN',
        emailType: 'BILLING_NEW',
        relatedId: bill.billing_id,
        subject: `Admin 𝗝𝗔𝗟𝗘𝗡𝗞𝗨 𝗜𝗡𝗗𝗢𝗡𝗘𝗦𝗜𝗔 — Tagihan Baru ${bill.billing_id}`,
        title: 'Notifikasi Tagihan Baru',
        recipientName: 'Admin JALENKU',
        bodyLines: [`Tagihan baru diterbitkan untuk pelanggan ${bill.nama_pelanggan} (${bill.email}).`],
        details: [
          { label: 'Nomor Tagihan', value: bill.billing_id },
          { label: 'Nominal', value: `Rp ${bill.jumlah_tagihan.toLocaleString('id-ID')}` },
          { label: 'Jatuh Tempo', value: bill.tanggal_jatuh_tempo },
        ],
        uniqueKey: `ADMIN_BILL_NEW:${bill.billing_id}`,
      });
    }
  }

  return bill;
}

export async function generateBillingFromSubscriptions(): Promise<{ createdCount: number; bills: BillingRecord[] }> {
  const subs = await readSheet<SubscriptionRecord>('Subscriptions');
  const users = await readSheet<UserRecord>('Users');
  const existingBills = await readSheet<BillingRecord>('Billing');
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

    const bill = await createBillingRecord({
      userId: user.user_id,
      subscriptionId: sub.subscription_id,
      orderId: sub.order_id,
      namaPelanggan: user.nama,
      email: user.email,
      namaTagihan: `Perpanjangan ${sub.nama_produk}`,
      jumlahTagihan: sub.harga_perpanjangan,
      tanggalJatuhTempo: sub.tanggal_berakhir,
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
  const config = await getEmailConfig();
  const bills = await readSheet<BillingRecord>('Billing');
  const { hour, minute, dateStr: todayWib } = getWibTimeParts();
  const currentTotalMinutes = hour * 60 + minute;
  const appUrl = process.env.APP_URL || 'http://localhost:3000';

  let sentCount = 0;
  let overdueMarked = 0;
  let skippedCount = 0;

  for (const bill of bills) {
    if (bill.status_tagihan === 'LUNAS' || bill.status_tagihan === 'DIBATALKAN' || bill.status_tagihan === 'DRAFT') {
      continue;
    }

    const offsetFromDue = diffDaysYmd(bill.tanggal_jatuh_tempo, todayWib);

    // Update status to TERLAMBAT if past due date
    if (offsetFromDue > 0 && bill.status_tagihan !== 'TERLAMBAT') {
      bill.status_tagihan = 'TERLAMBAT';
      await upsertSheetRow<BillingRecord>('Billing', 'billing_id', bill);
      overdueMarked++;
    }

    if (!config.autoEmailEnabled) continue;

    for (const rule of config.billingScheduleRules) {
      if (!rule.active) continue;
      if (rule.offsetDays !== offsetFromDue) continue;

      const ruleTotalMinutes = rule.hour * 60 + rule.minute;
      // Allow catch-up if scheduler runs late on the same day!
      if (!forceIgnoreTimeWindow && currentTotalMinutes < ruleTotalMinutes) {
        skippedCount++;
        continue;
      }

      const uniqueKey = `REMINDER:${bill.billing_id}:${rule.label}:${bill.tanggal_jatuh_tempo}`;
      const isOverdue = rule.offsetDays > 0;
      const emailType = isOverdue ? 'BILLING_OVERDUE' : 'BILLING_REMINDER';
      const statusLabel = isOverdue
        ? `TERLAMBAT (${rule.label})`
        : rule.offsetDays === 0
        ? 'JATUH TEMPO HARI INI'
        : `PENGINGAT (${rule.label})`;

      const res = await dispatchEmail({
        recipient: bill.email,
        recipientType: 'CUSTOMER',
        emailType,
        relatedId: bill.billing_id,
        subject: `𝗝𝗔𝗟𝗘𝗡𝗞𝗨 𝗜𝗡𝗗𝗢𝗡𝗘𝗦𝗜𝗔 — ${statusLabel}: ${bill.nama_tagihan} (${bill.billing_id})`,
        title: isOverdue ? 'Pemberitahuan Tagihan Melewati Jatuh Tempo' : 'Pengingat Jatuh Tempo Tagihan',
        recipientName: bill.nama_pelanggan,
        bodyLines: [
          isOverdue
            ? `Tagihan Anda untuk ${bill.nama_tagihan} telah melewati tanggal jatuh tempo (${bill.tanggal_jatuh_tempo}). Segera selesaikan pembayaran untuk menjaga layanan tetap aktif.`
            : `Tagihan Anda untuk ${bill.nama_tagihan} dijadwalkan jatuh tempo pada ${bill.tanggal_jatuh_tempo} (${rule.label}).`,
        ],
        details: [
          { label: 'Nomor Tagihan', value: bill.billing_id },
          { label: 'Tagihan', value: bill.nama_tagihan },
          { label: 'Nominal', value: `Rp ${bill.jumlah_tagihan.toLocaleString('id-ID')}` },
          { label: 'Tanggal Jatuh Tempo', value: bill.tanggal_jatuh_tempo },
          { label: 'Status', value: bill.status_tagihan },
        ],
        ctaLabel: 'BAYAR SEKARANG',
        ctaUrl: `${appUrl}/dashboard?tab=billing&pay=${bill.billing_id}`,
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

        void sendUserPushNotification({
          userId: bill.user_id,
          title: `${statusLabel}: ${bill.nama_tagihan}`,
          body: `Tagihan ${bill.billing_id} sebesar Rp ${bill.jumlah_tagihan.toLocaleString('id-ID')} (jatuh tempo ${bill.tanggal_jatuh_tempo}).`,
          url: `/dashboard?tab=billing&pay=${bill.billing_id}`,
          tag: `bill-remind-${bill.billing_id}`,
          statusType: emailType,
        });
      }

      if (
        res.status !== 'SKIPPED_DUPLICATE' ||
        (res.error && res.error.includes('sama dengan email Admin'))
      ) {
        // Admin alert for upcoming or overdue
        const notifyAdmin =
          (isOverdue && config.adminBillingEvents.onOverdue) ||
          (!isOverdue && config.adminBillingEvents.onUpcoming);
        if (notifyAdmin && config.adminEmail) {
          await dispatchEmail({
            recipient: emailConfigSafe(config.adminEmail),
            recipientType: 'ADMIN',
            emailType: isOverdue ? 'BILLING_OVERDUE' : 'BILLING_UPCOMING',
            relatedId: bill.billing_id,
            subject: `Admin 𝗝𝗔𝗟𝗘𝗡𝗞𝗨 𝗜𝗡𝗗𝗢𝗡𝗘𝗦𝗜𝗔 — ${statusLabel}: ${bill.nama_pelanggan}`,
            title: `Notifikasi Admin — ${statusLabel}`,
            recipientName: 'Admin JALENKU',
            bodyLines: [`Pelanggan ${bill.nama_pelanggan} (${bill.email}) memiliki tagihan ${bill.billing_id}.`],
            details: [
              { label: 'Tagihan', value: bill.nama_tagihan },
              { label: 'Nominal', value: `Rp ${bill.jumlah_tagihan.toLocaleString('id-ID')}` },
              { label: 'Jatuh Tempo', value: bill.tanggal_jatuh_tempo },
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
