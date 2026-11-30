import { appendSheetRow, readSheet, upsertSheetRow } from './googleSheets.js';
import type { AdminLogRecord, NotificationRecord } from '../../src/types/index.js';
import { generateId, nowWibIso } from '../utils/crypto.js';

export async function createNotification(params: {
  userId: string;
  judul: string;
  pesan: string;
  jenis: NotificationRecord['jenis'];
}): Promise<NotificationRecord> {
  const notif: NotificationRecord = {
    notification_id: generateId('NTF'),
    user_id: params.userId,
    judul: params.judul,
    pesan: params.pesan,
    jenis: params.jenis,
    status_baca: 'BELUM',
    tanggal: nowWibIso(),
  };
  await appendSheetRow<NotificationRecord>('Notifications', notif);
  return notif;
}

export async function markNotificationRead(notificationId: string, userId: string): Promise<boolean> {
  const all = await readSheet<NotificationRecord>('Notifications');
  const found = all.find((n) => n.notification_id === notificationId && n.user_id === userId);
  if (!found) return false;
  await upsertSheetRow<NotificationRecord>('Notifications', 'notification_id', {
    ...found,
    status_baca: 'DIBACA',
  });
  return true;
}

export async function recordAdminLog(adminUid: string, aktivitas: string, detail: string): Promise<void> {
  const entry: AdminLogRecord = {
    log_id: generateId('LOG'),
    admin_uid: adminUid,
    aktivitas,
    detail,
    waktu: nowWibIso(),
  };
  await appendSheetRow<AdminLogRecord>('Admin_Logs', entry);
}
