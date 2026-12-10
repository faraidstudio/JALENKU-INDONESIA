import { getSettingsMap, readSheet, upsertSheetRow, withLock } from './googleSheets.js';
import { isMidtransConfigured, syncPendingOrderFromMidtrans } from './midtrans.js';
import { runBillingReminderScheduler } from './billing.js';
import { broadcastStoreStatusNotification } from './webPush.js';
import { resolveEffectiveStoreState } from '../../src/utils/storeHours.js';
import type { OrderRecord, SettingRecord, StoreStatus } from '../../src/types/index.js';
import { nowWibIso } from '../utils/crypto.js';

let schedulerStarted = false;
let lastOpportunisticTickAt = 0;

export async function checkAndBroadcastStoreScheduleTransition(): Promise<{
  checked: boolean;
  transitioned: boolean;
  effectiveStatus?: StoreStatus;
}> {
  return withLock('auto-store-schedule', async () => {
    const settings = await getSettingsMap();
    const maintenanceMode = settings.maintenance_mode === 'true';
    const operationalHours =
      settings.operational_hours || 'Senin – Minggu, 08:00 – 22:00 WIB';
    const rawManual = String(settings.store_status || '').trim().toUpperCase();
    const manualStoreStatus: StoreStatus = maintenanceMode
      ? 'MAINTENANCE'
      : rawManual === 'TUTUP' || rawManual === 'MAINTENANCE' || rawManual === 'SIBUK'
        ? (rawManual as StoreStatus)
        : 'BUKA';

    const effective = resolveEffectiveStoreState({
      operationalHours,
      manualStoreStatus,
      maintenanceMode,
      rawStatusNote: settings.store_status_note,
    });

    const prevAutoStatus = String(settings.auto_last_effective_store_status || '')
      .trim()
      .toUpperCase();

    if (!prevAutoStatus) {
      await upsertSheetRow<SettingRecord>('Settings', 'setting_key', {
        setting_key: 'auto_last_effective_store_status',
        setting_value: effective.storeStatus,
        deskripsi: 'Cache status operasional efektif terakhir untuk auto-push jadwal buka/tutup',
      }).catch(() => {});
      return {
        checked: true,
        transitioned: false,
        effectiveStatus: effective.storeStatus,
      };
    }

    if (prevAutoStatus === effective.storeStatus) {
      return {
        checked: true,
        transitioned: false,
        effectiveStatus: effective.storeStatus,
      };
    }

    await upsertSheetRow<SettingRecord>('Settings', 'setting_key', {
      setting_key: 'auto_last_effective_store_status',
      setting_value: effective.storeStatus,
      deskripsi: 'Cache status operasional efektif terakhir untuk auto-push jadwal buka/tutup',
    }).catch(() => {});

    // Only auto-broadcast open/close schedule transitions when store is not manually locked closed/maintenance
    if ((manualStoreStatus === 'BUKA' || manualStoreStatus === 'SIBUK') && !maintenanceMode) {
      await upsertSheetRow<SettingRecord>('Settings', 'setting_key', {
        setting_key: 'store_status_updated_at',
        setting_value: nowWibIso(),
        deskripsi: 'Waktu terakhir pembaruan status toko',
      }).catch(() => {});

      await broadcastStoreStatusNotification({
        storeStatus: effective.storeStatus,
        note: effective.storeStatusNote,
        audience: 'all',
        sendPush: true,
        recordInApp: true,
      }).catch(() => {});

      return {
        checked: true,
        transitioned: true,
        effectiveStatus: effective.storeStatus,
      };
    }

    return {
      checked: true,
      transitioned: false,
      effectiveStatus: effective.storeStatus,
    };
  });
}

export async function syncRecentPendingMidtransOrders(): Promise<number> {
  return withLock('auto-midtrans-sync', async () => {
    const configured = await isMidtransConfigured();
    if (!configured) return 0;

    const orders = await readSheet<OrderRecord>('Orders');
    const cutoffMs = Date.now() - 48 * 3600 * 1000;
    const recentPending = orders
      .filter((o) => {
        if (o.payment_status !== 'PENDING') return false;
        if (String(o.snap_token || '').startsWith('TEST-SNAP-')) return false;
        const ts = Date.parse(o.tanggal_order);
        return Number.isNaN(ts) || ts >= cutoffMs;
      })
      .sort((a, b) => b.tanggal_order.localeCompare(a.tanggal_order))
      .slice(0, 10);

    if (recentPending.length === 0) return 0;

    for (let i = 0; i < recentPending.length; i += 3) {
      const batch = recentPending.slice(i, i + 3);
      await Promise.all(batch.map((o) => syncPendingOrderFromMidtrans(o).catch(() => o)));
    }
    return recentPending.length;
  });
}

export async function runAutomaticBillingPushCycle(): Promise<void> {
  await withLock('auto-billing-scheduler', async () => {
    await runBillingReminderScheduler(false);
  });
}

export function maybeTriggerLightweightAutomationTick(): void {
  const now = Date.now();
  if (now - lastOpportunisticTickAt < 60_000) return;
  lastOpportunisticTickAt = now;

  void checkAndBroadcastStoreScheduleTransition().catch(() => {});
  void runAutomaticBillingPushCycle().catch(() => {});
}

export function startBackgroundPushAutomation(): void {
  if (schedulerStarted) return;
  schedulerStarted = true;

  const initialTimer = setTimeout(() => {
    void checkAndBroadcastStoreScheduleTransition().catch(() => {});
    void runAutomaticBillingPushCycle().catch(() => {});
  }, 10_000);
  initialTimer.unref?.();

  const storeScheduleTimer = setInterval(() => {
    void checkAndBroadcastStoreScheduleTransition().catch(() => {});
  }, 60_000);
  storeScheduleTimer.unref?.();

  const midtransSyncTimer = setInterval(() => {
    void syncRecentPendingMidtransOrders().catch(() => {});
  }, 120_000);
  midtransSyncTimer.unref?.();

  const billingTimer = setInterval(() => {
    void runAutomaticBillingPushCycle().catch(() => {});
  }, 15 * 60_000);
  billingTimer.unref?.();
}
