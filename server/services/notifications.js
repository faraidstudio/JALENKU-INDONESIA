import { appendSheetRow, readSheet, upsertSheetRow } from './googleSheets.js';
import { generateId, nowWibIso } from '../utils/crypto.js';
export async function createNotification(params) {
    const notif = {
        notification_id: generateId('NTF'),
        user_id: params.userId,
        judul: params.judul,
        pesan: params.pesan,
        jenis: params.jenis,
        status_baca: 'BELUM',
        tanggal: nowWibIso(),
    };
    await appendSheetRow('Notifications', notif);
    return notif;
}
export async function markNotificationRead(notificationId, userId) {
    const all = await readSheet('Notifications');
    const found = all.find((n) => n.notification_id === notificationId && n.user_id === userId);
    if (!found)
        return false;
    await upsertSheetRow('Notifications', 'notification_id', {
        ...found,
        status_baca: 'DIBACA',
    });
    return true;
}
export async function recordAdminLog(adminUid, aktivitas, detail) {
    const entry = {
        log_id: generateId('LOG'),
        admin_uid: adminUid,
        aktivitas,
        detail,
        waktu: nowWibIso(),
    };
    await appendSheetRow('Admin_Logs', entry);
}
