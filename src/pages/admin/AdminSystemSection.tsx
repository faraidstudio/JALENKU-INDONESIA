import React, { useCallback, useEffect, useState } from 'react';
import {
  Plus,
  Trash2,
  FolderPlus,
  Upload,
  CheckCircle2,
  AlertCircle,
  Database,
  Play,
  Mail,
  Save,
  ExternalLink,
  RefreshCw,
  FolderOpen,
  FileSpreadsheet,
  Download,
  X,
  CreditCard,
  ShieldCheck,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Code2,
  Check,
  BellRing,
  Send,
  Smartphone,
  Radio,
  Wrench,
  Store,
} from 'lucide-react';
import {
  apiRequest,
  formatDateId,
  formatRupiah,
  getAuthHeaders,
  setGasResourceHints,
  setWorkspaceResourceHints,
} from '../../services/api';
import { fetchAdminCached, invalidateAdminCache } from '../../services/adminCache';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { StoreLogo } from '../../components/StoreLogo';
import { PushNotificationButton } from '../../components/PWAPushControls';
import { usePushNotifications } from '../../hooks/usePushNotifications';
import {
  downloadExcelWorkbook,
  getWibFileDate,
  getWibStampLabel,
} from '../../utils/excelExport';
import { resolveDisplayImageUrl } from '../../utils/imageUrl';
import {
  calculateAdminFee,
  DEFAULT_MIDTRANS_FEE_CONFIG,
  formatAdminFeePercentLabel,
  getMidtransFeeConfigFromSettings,
  normalizeAdminFeePercent,
} from '../../utils/pricing';
import { invalidateStorefrontCache } from '../../services/storeCache';
import { GAS_SCRIPT_FILES } from '../../constants/gasScripts';
import type { AdminLogRecord, PointRecord, StoreStatus, VoucherRecord } from '../../types';

interface PushDeviceView {
  sub_id: string;
  user_id: string;
  role: string;
  device_label: string;
  endpoint_host: string;
  status: string;
  created_at: string;
  updated_at: string;
}

interface VapidAdminView {
  publicKey: string;
  privateKey: string;
  subject: string;
  source?: 'env' | 'gas_and_sheets';
  gasConfigured: boolean;
  gasSynced: boolean;
}

interface DriveFileItem {
  id: string;
  name: string;
  folder: string;
  mimeType: string;
  size: number;
  url: string;
  isPublic: boolean;
}

interface WorkspaceStatusPayload {
  spreadsheetId: string;
  rootFolderId: string;
  spreadsheetOverridden?: boolean;
  rootFolderOverridden?: boolean;
  updatedAt: string | null;
  hasWorkspaceToken: boolean;
  gasBridgeConfigured?: boolean;
  sheetsConfigured: boolean;
  driveConfigured: boolean;
  sheetsConnected?: boolean;
  driveConnected?: boolean;
  sheetsError?: string;
  driveError?: string;
  sheetsCode?: string;
  driveCode?: string;
  spreadsheetTitle?: string;
  sheetCount?: number;
  rootFolderName?: string;
  sheetsServiceAccount: boolean;
  driveServiceAccount: boolean;
  envSpreadsheetIdSet?: boolean;
  envRootFolderIdSet?: boolean;
  spreadsheetUrl: string | null;
  rootFolderUrl: string | null;
}

interface ConfirmDialogState {
  title: string;
  description: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => Promise<void>;
}

interface MidtransConfigView {
  mode: 'sandbox' | 'production';
  isProduction: boolean;
  activeConfigured: boolean;
  sandbox: {
    merchantId: string;
    clientKey: string;
    hasServerKey: boolean;
    serverKeyMask: string;
  };
  production: {
    merchantId: string;
    clientKey: string;
    hasServerKey: boolean;
    serverKeyMask: string;
  };
}

interface GasConfigView {
  webAppUrl: string;
  hasSharedSecret: boolean;
  sharedSecretMask: string;
  configured: boolean;
  source: 'app_settings' | 'env' | 'none';
}

export function AdminSystemSection({
  tab,
  onNavigateTab,
}: {
  tab: 'points' | 'vouchers' | 'drive' | 'integrations' | 'gas-scripts' | 'app-settings' | 'logs';
  onNavigateTab?: (
    nextTab: 'points' | 'vouchers' | 'drive' | 'integrations' | 'gas-scripts' | 'app-settings' | 'logs'
  ) => void;
}) {
  const { appConfig, refreshConfig } = useAuth();
  const { showToast, confirmAction } = useToast();

  const [vouchers, setVouchers] = useState<VoucherRecord[]>([]);
  const [points, setPoints] = useState<PointRecord[]>([]);
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [logs, setLogs] = useState<AdminLogRecord[]>([]);
  const [driveFiles, setDriveFiles] = useState<DriveFileItem[]>([]);

  const [workspaceStatus, setWorkspaceStatus] = useState<WorkspaceStatusPayload | null>(null);
  const [spreadsheetIdInput, setSpreadsheetIdInput] = useState('');
  const [rootFolderIdInput, setRootFolderIdInput] = useState('');
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null);

  const [newVoucher, setNewVoucher] = useState<Partial<VoucherRecord>>({
    kode_voucher: '',
    nama_voucher: '',
    jenis_diskon: 'NOMINAL',
    nilai_diskon: 10000,
    minimal_pembelian: 30000,
    maksimal_diskon: 20000,
    biaya_poin: 0,
    masa_berlaku: new Date(Date.now() + 90 * 86400000).toISOString().slice(0, 10),
    kuota: 100,
    status: 'AKTIF',
  });

  const [uploadFolder, setUploadFolder] = useState('Product Images');
  const [diagResult, setDiagResult] = useState<Record<string, unknown> | null>(null);
  const [testEmailTarget, setTestEmailTarget] = useState('');
  const [busy, setBusy] = useState(false);

  const [midtransView, setMidtransView] = useState<MidtransConfigView | null>(null);
  const [midtransMode, setMidtransMode] = useState<'sandbox' | 'production'>('sandbox');
  const [sbxMerchantId, setSbxMerchantId] = useState('');
  const [sbxClientKey, setSbxClientKey] = useState('');
  const [sbxServerKey, setSbxServerKey] = useState('');
  const [clearSbxServerKey, setClearSbxServerKey] = useState(false);
  const [showSbxServerKey, setShowSbxServerKey] = useState(false);
  const [prdMerchantId, setPrdMerchantId] = useState('');
  const [prdClientKey, setPrdClientKey] = useState('');
  const [prdServerKey, setPrdServerKey] = useState('');
  const [clearPrdServerKey, setClearPrdServerKey] = useState(false);
  const [showPrdServerKey, setShowPrdServerKey] = useState(false);
  const [midtransTestRes, setMidtransTestRes] = useState<{
    ok: boolean;
    mode: string;
    message: string;
  } | null>(null);

  const [gasView, setGasView] = useState<GasConfigView | null>(null);
  const [gasWebAppUrlInput, setGasWebAppUrlInput] = useState('');
  const [gasSharedSecretInput, setGasSharedSecretInput] = useState('');
  const [clearGasSharedSecret, setClearGasSharedSecret] = useState(false);
  const [showGasSecret, setShowGasSecret] = useState(false);
  const [gasTestRes, setGasTestRes] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const [syncKeyExported, setSyncKeyExported] = useState('');
  const [syncKeyImportInput, setSyncKeyImportInput] = useState('');
  const [showSyncKey, setShowSyncKey] = useState(false);

  const [activeGasScriptName, setActiveGasScriptName] = useState<string>(GAS_SCRIPT_FILES[0].fileName);
  const [copiedGasScriptName, setCopiedGasScriptName] = useState<string | null>(null);

  const { subscribed: devicePushSubscribed, enablePush, getActiveSubscriptionPayload } =
    usePushNotifications();
  const [storeStatusInput, setStoreStatusInput] = useState<StoreStatus>(
    appConfig?.storeStatus || (appConfig?.maintenanceMode ? 'MAINTENANCE' : 'BUKA')
  );
  const [storeStatusNoteInput, setStoreStatusNoteInput] = useState<string>(
    appConfig?.storeStatusNote || ''
  );
  const [notifyDevicesOnStatus, setNotifyDevicesOnStatus] = useState(true);
  const [statusAudience, setStatusAudience] = useState<'all' | 'customers' | 'admins'>('all');
  const [broadcastTitle, setBroadcastTitle] = useState('');
  const [broadcastBody, setBroadcastBody] = useState('');
  const [broadcastAudience, setBroadcastAudience] = useState<'all' | 'customers' | 'admins'>('all');
  const [pushDevices, setPushDevices] = useState<PushDeviceView[]>([]);
  const [pushBusy, setPushBusy] = useState(false);
  const [vapidInfo, setVapidInfo] = useState<VapidAdminView | null>(null);
  const [vapidSubjectInput, setVapidSubjectInput] = useState('mailto:admin@jalenku.id');
  const [showVapidPrivate, setShowVapidPrivate] = useState(false);
  const [vapidBusy, setVapidBusy] = useState(false);

  const syncHintsFromStatus = useCallback(
    (ws: {
      spreadsheetId?: string | null;
      rootFolderId?: string | null;
      spreadsheetOverridden?: boolean;
      rootFolderOverridden?: boolean;
    }) => {
      const sheetHint = ws.spreadsheetId
        ? ws.spreadsheetId
        : ws.spreadsheetOverridden
          ? ''
          : null;
      const folderHint = ws.rootFolderId
        ? ws.rootFolderId
        : ws.rootFolderOverridden
          ? ''
          : null;
      setWorkspaceResourceHints(sheetHint, folderHint);
    },
    []
  );

  const loadWorkspaceStatus = useCallback(async (verify = true) => {
    try {
      const ws = await apiRequest<WorkspaceStatusPayload>(
        `/api/admin/integrations/status${verify ? '?verify=1' : ''}`
      );
      setWorkspaceStatus(ws);
      setSpreadsheetIdInput(ws.spreadsheetId || '');
      setRootFolderIdInput(ws.rootFolderId || '');
      syncHintsFromStatus(ws);
      return ws;
    } catch {
      return null;
    }
  }, [syncHintsFromStatus]);

  const loadData = useCallback(
    async (force = false) => {
      try {
        if (tab === 'points' || tab === 'vouchers') {
          const applyVouchers = (vRes: { vouchers: VoucherRecord[]; points: PointRecord[] }) => {
            setVouchers(vRes.vouchers);
            setPoints(vRes.points);
          };
          await Promise.all([
            fetchAdminCached<{ vouchers: VoucherRecord[]; points: PointRecord[] }>('/api/admin/vouchers', {
              force,
              onImmediate: applyVouchers,
              onFresh: applyVouchers,
            }),
            fetchAdminCached<{ settings: Record<string, string> }>('/api/admin/settings', {
              force,
              onImmediate: (sRes) => setSettings(sRes.settings),
              onFresh: (sRes) => setSettings(sRes.settings),
            }),
          ]);
        } else if (tab === 'drive') {
          const [dRes] = await Promise.all([
            apiRequest<{ files: DriveFileItem[] }>('/api/admin/drive/files'),
            loadWorkspaceStatus(true),
          ]);
          setDriveFiles(dRes.files);
        } else if (tab === 'gas-scripts') {
          const gRes = await fetchAdminCached<{ gas: GasConfigView }>('/api/admin/integrations/gas', {
            force,
            onImmediate: (res) => {
              if (res?.gas) setGasView(res.gas);
            },
            onFresh: (res) => {
              if (res?.gas) setGasView(res.gas);
            },
          }).catch(() => null);
          if (gRes?.gas) {
            setGasView(gRes.gas);
          }
        } else if (tab === 'integrations') {
          const [, gRes] = await Promise.all([
            loadWorkspaceStatus(true),
            apiRequest<{ gas: GasConfigView }>('/api/admin/integrations/gas').catch(() => null),
          ]);
          if (gRes?.gas) {
            setGasView(gRes.gas);
            setGasWebAppUrlInput(gRes.gas.webAppUrl || '');
            setGasSharedSecretInput('');
            setClearGasSharedSecret(false);
            if (gRes.gas.webAppUrl) {
              setGasResourceHints(gRes.gas.webAppUrl, undefined);
            }
          }
        } else if (tab === 'app-settings' || tab === 'logs') {
          const applySettings = (sRes: { settings: Record<string, string>; logs: AdminLogRecord[] }) => {
            setSettings(sRes.settings);
            setLogs(sRes.logs);
            const rawStatus = String(
              sRes.settings.store_status || (sRes.settings.maintenance_mode === 'true' ? 'MAINTENANCE' : 'BUKA')
            ).toUpperCase();
            if (rawStatus === 'BUKA' || rawStatus === 'SIBUK' || rawStatus === 'TUTUP' || rawStatus === 'MAINTENANCE') {
              setStoreStatusInput(rawStatus);
            }
            setStoreStatusNoteInput(sRes.settings.store_status_note || '');
          };
          const applyMidtrans = (mRes: { midtrans: MidtransConfigView } | null) => {
            if (!mRes?.midtrans) return;
            setMidtransView(mRes.midtrans);
            setMidtransMode(mRes.midtrans.mode);
            setSbxMerchantId(mRes.midtrans.sandbox.merchantId || '');
            setSbxClientKey(mRes.midtrans.sandbox.clientKey || '');
            setPrdMerchantId(mRes.midtrans.production.merchantId || '');
            setPrdClientKey(mRes.midtrans.production.clientKey || '');
            setSbxServerKey('');
            setPrdServerKey('');
            setClearSbxServerKey(false);
            setClearPrdServerKey(false);
          };
          const [, , pushRes, vapidRes] = await Promise.all([
            fetchAdminCached<{ settings: Record<string, string>; logs: AdminLogRecord[] }>('/api/admin/settings', {
              force,
              onImmediate: applySettings,
              onFresh: applySettings,
            }),
            tab === 'app-settings'
              ? fetchAdminCached<{ midtrans: MidtransConfigView }>('/api/admin/integrations/midtrans', {
                  force,
                  onImmediate: applyMidtrans,
                  onFresh: applyMidtrans,
                })
              : Promise.resolve(null),
            tab === 'app-settings'
              ? apiRequest<{ subscriptions: PushDeviceView[] }>('/api/admin/push/subscriptions').catch(() => null)
              : Promise.resolve(null),
            tab === 'app-settings'
              ? apiRequest<{ vapid: VapidAdminView }>('/api/admin/push/vapid').catch(() => null)
              : Promise.resolve(null),
          ]);
          if (pushRes?.subscriptions) {
            setPushDevices(pushRes.subscriptions);
          }
          if (vapidRes?.vapid) {
            setVapidInfo(vapidRes.vapid);
            setVapidSubjectInput(vapidRes.vapid.subject || 'mailto:admin@jalenku.id');
          }
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Gagal memuat data sistem', 'error');
      }
    },
    [tab, showToast, loadWorkspaceStatus]
  );

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({ settings }),
      });
      invalidateStorefrontCache();
      invalidateAdminCache('/api/admin/settings');
      await refreshConfig();
      showToast('Pengaturan aplikasi disimpan.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan aplikasi', 'error');
    }
  };

  const refreshPushDevicesList = async () => {
    const res = await apiRequest<{ subscriptions: PushDeviceView[] }>('/api/admin/push/subscriptions').catch(
      () => null
    );
    if (res?.subscriptions) setPushDevices(res.subscriptions);
  };

  const handleSaveStoreStatus = async (e: React.FormEvent) => {
    e.preventDefault();
    setPushBusy(true);
    try {
      const res = await apiRequest<{
        ok: boolean;
        storeStatus: StoreStatus;
        storeStatusNote: string;
        pushResult: { sent: number; targeted: number; failed: number };
      }>('/api/admin/store-status', {
        method: 'PUT',
        body: JSON.stringify({
          status: storeStatusInput,
          note: storeStatusNoteInput,
          notifyDevices: notifyDevicesOnStatus,
          audience: statusAudience,
        }),
      });
      invalidateAdminCache('/api/admin/settings');
      await Promise.all([refreshConfig(), loadData(true)]);
      const pushSummary = notifyDevicesOnStatus
        ? ` Popup bilah status terkirim ke ${res.pushResult.sent}/${res.pushResult.targeted} perangkat.`
        : '';
      showToast(`Status toko diubah menjadi ${res.storeStatus}.${pushSummary}`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menyimpan status toko', 'error');
    } finally {
      setPushBusy(false);
    }
  };

  const handleSendBroadcastPush = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!broadcastTitle.trim() || !broadcastBody.trim()) {
      showToast('Judul dan isi pengumuman popup wajib diisi.', 'error');
      return;
    }
    setPushBusy(true);
    try {
      const res = await apiRequest<{
        ok: boolean;
        pushResult: { sent: number; targeted: number; failed: number };
      }>('/api/admin/push/broadcast', {
        method: 'POST',
        body: JSON.stringify({
          title: broadcastTitle.trim(),
          body: broadcastBody.trim(),
          audience: broadcastAudience,
          url: '/',
          statusType: 'BROADCAST',
        }),
      });
      setBroadcastTitle('');
      setBroadcastBody('');
      await refreshPushDevicesList();
      showToast(
        `Pengumuman popup terkirim ke ${res.pushResult.sent}/${res.pushResult.targeted} perangkat.`,
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal mengirim popup broadcast', 'error');
    } finally {
      setPushBusy(false);
    }
  };

  const handleTestDevicePush = async () => {
    setPushBusy(true);
    try {
      if (!devicePushSubscribed) {
        const permRes = await enablePush();
        if (!permRes.ok) {
          showToast(permRes.reason || 'Izin notifikasi perangkat belum diaktifkan.', 'error');
          return;
        }
      }
      const subPayload = await getActiveSubscriptionPayload();
      const res = await apiRequest<{
        ok: boolean;
        pushResult: { sent: number; targeted: number; failed: number };
      }>('/api/admin/push/test', {
        method: 'POST',
        body: JSON.stringify({ subscription: subPayload }),
      });
      await refreshPushDevicesList();
      if (res.ok) {
        showToast('Berhasil! Periksa bilah status / pusat notifikasi perangkat Anda.', 'success');
      } else {
        showToast(
          `Notifikasi uji coba belum terkirim (${res.pushResult.sent}/${res.pushResult.targeted}). Pastikan izin notifikasi aktif.`,
          'info'
        );
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal mengirim uji notifikasi perangkat', 'error');
    } finally {
      setPushBusy(false);
    }
  };

  const handleDeletePushDevice = async (subId: string, label: string) => {
    const ok = await confirmAction({
      title: 'Hapus Perangkat Notifikasi?',
      message: `Perangkat "${label}" tidak akan lagi menerima popup bilah status hingga mendaftar ulang.`,
      danger: true,
      confirmLabel: 'Hapus',
    });
    if (!ok) return;
    try {
      await apiRequest(`/api/admin/push/subscriptions/${encodeURIComponent(subId)}`, {
        method: 'DELETE',
      });
      await refreshPushDevicesList();
      showToast('Perangkat notifikasi dihapus.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menghapus perangkat notifikasi', 'error');
    }
  };

  const handleSyncVapidToGas = async (regenerate = false) => {
    if (regenerate) {
      const ok = await confirmAction({
        title: 'Buat Kunci VAPID Baru?',
        message:
          'Membuat ulang kunci VAPID akan memperbarui VAPID_PUBLIC_KEY dan VAPID_PRIVATE_KEY di GAS & Spreadsheet. Pastikan Anda juga memperbarui Environment Variables di Vercel bila menggunakannya.',
        confirmLabel: 'Buat & Simpan ke GAS',
      });
      if (!ok) return;
    }
    setVapidBusy(true);
    try {
      const res = await apiRequest<{ ok: boolean; vapid: VapidAdminView }>('/api/admin/push/vapid/sync', {
        method: 'POST',
        body: JSON.stringify({
          regenerate,
          subject: vapidSubjectInput.trim() || undefined,
        }),
      });
      setVapidInfo(res.vapid);
      setVapidSubjectInput(res.vapid.subject);
      showToast(
        res.vapid.gasSynced
          ? 'VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY & VAPID_SUBJECT berhasil disimpan ke GAS Script Properties & Spreadsheet.'
          : 'Kunci VAPID tersimpan di Spreadsheet. Hubungkan Web App GAS lalu klik sinkronkan agar masuk ke Script Properties GAS.',
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menyinkronkan kunci VAPID ke GAS', 'error');
    } finally {
      setVapidBusy(false);
    }
  };

  const handleCopyVercelVapidEnv = async () => {
    if (!vapidInfo) return;
    const envBlock = [
      `VAPID_PUBLIC_KEY=${vapidInfo.publicKey}`,
      `VAPID_PRIVATE_KEY=${vapidInfo.privateKey}`,
      `VAPID_SUBJECT=${vapidSubjectInput.trim() || vapidInfo.subject}`,
    ].join('\n');
    try {
      await navigator.clipboard.writeText(envBlock);
      showToast('Format Environment Variables (VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT) disalin untuk Vercel.', 'success');
    } catch {
      showToast('Gagal menyalin ke clipboard.', 'error');
    }
  };

  const commitSaveMidtrans = async () => {
    const res = await apiRequest<{ ok: boolean; midtrans: MidtransConfigView }>(
      '/api/admin/integrations/midtrans',
      {
        method: 'PUT',
        body: JSON.stringify({
          mode: midtransMode,
          sandbox: {
            merchantId: sbxMerchantId,
            clientKey: sbxClientKey,
            serverKey: sbxServerKey || undefined,
            clearServerKey: clearSbxServerKey,
          },
          production: {
            merchantId: prdMerchantId,
            clientKey: prdClientKey,
            serverKey: prdServerKey || undefined,
            clearServerKey: clearPrdServerKey,
          },
        }),
      }
    );
    setMidtransView(res.midtrans);
    invalidateAdminCache('/api/admin/integrations/midtrans');
    setMidtransMode(res.midtrans.mode);
    setSbxServerKey('');
    setPrdServerKey('');
    setClearSbxServerKey(false);
    setClearPrdServerKey(false);
    await refreshConfig();
    showToast(`Konfigurasi Midtrans (Mode ${res.midtrans.mode.toUpperCase()}) berhasil disimpan.`, 'success');
  };

  const handleSaveMidtrans = async (e: React.FormEvent) => {
    e.preventDefault();
    if (midtransMode === 'production' && midtransView?.mode !== 'production') {
      setConfirmDialog({
        title: 'Aktifkan Mode Production Midtrans?',
        description:
          'Dalam mode Production, seluruh checkout pelanggan akan menggunakan pembayaran asli Midtrans Live dan simulasi sandbox akan dinonaktifkan. Pastikan Client Key & Server Key Production sudah benar.',
        confirmLabel: 'Aktifkan Production',
        danger: true,
        onConfirm: commitSaveMidtrans,
      });
      return;
    }
    setBusy(true);
    try {
      await commitSaveMidtrans();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menyimpan konfigurasi Midtrans', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleTestMidtrans = async (targetMode: 'sandbox' | 'production') => {
    setBusy(true);
    setMidtransTestRes(null);
    try {
      const res = await apiRequest<{ ok: boolean; mode: string; message: string }>(
        '/api/admin/integrations/midtrans/test',
        {
          method: 'POST',
          body: JSON.stringify({ mode: targetMode }),
        }
      );
      setMidtransTestRes(res);
      showToast(res.message, res.ok ? 'success' : 'error');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menguji koneksi Midtrans', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleWorkspaceFailure = useCallback(
    (err: unknown, fallback: string) => {
      showToast(err instanceof Error ? err.message : fallback, 'error');
    },
    [showToast]
  );

  const handleSaveWorkspaceIds = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const saved = await apiRequest<WorkspaceStatusPayload>('/api/admin/integrations/workspace-config', {
        method: 'PUT',
        body: JSON.stringify({
          spreadsheetId: spreadsheetIdInput.trim(),
          rootFolderId: rootFolderIdInput.trim(),
        }),
      });
      setWorkspaceStatus(saved);
      setSpreadsheetIdInput(saved.spreadsheetId || '');
      setRootFolderIdInput(saved.rootFolderId || '');
      syncHintsFromStatus({
        spreadsheetId: saved.spreadsheetId,
        rootFolderId: saved.rootFolderId,
        spreadsheetOverridden: true,
        rootFolderOverridden: true,
      });
      await refreshConfig();

      const hasSheet = Boolean(saved.spreadsheetId);
      const hasFolder = Boolean(saved.rootFolderId);
      const allConnected =
        (!hasSheet || Boolean(saved.sheetsConnected)) && (!hasFolder || Boolean(saved.driveConnected));

      if (!hasSheet && !hasFolder) {
        showToast('ID Spreadsheet dan Folder Drive berhasil dihapus.', 'info');
      } else if (allConnected) {
        showToast(
          'ID tersimpan! Google Spreadsheet (19 sheet) & Google Drive (6 subfolder) berhasil terhubung.',
          'success'
        );
      } else if (!saved.gasBridgeConfigured && !saved.sheetsServiceAccount && !saved.driveServiceAccount) {
        showToast(
          'ID berhasil disimpan. Lengkapi GAS Web App URL & Shared Secret pada form di bawah agar Google Sheets & Drive langsung terhubung.',
          'info'
        );
      } else {
        const firstErr =
          (hasSheet && !saved.sheetsConnected ? saved.sheetsError : '') ||
          (hasFolder && !saved.driveConnected ? saved.driveError : '') ||
          'ID disimpan, namun gagal memverifikasi akses ke Google.';
        showToast(firstErr, 'error');
      }
    } catch (err) {
      handleWorkspaceFailure(err, 'Gagal menyimpan ID Spreadsheet & Drive');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteSingleWorkspaceId = async (kind: 'spreadsheet' | 'folder') => {
    setBusy(true);
    try {
      const payload =
        kind === 'spreadsheet' ? { spreadsheetId: '' } : { rootFolderId: '' };
      const saved = await apiRequest<WorkspaceStatusPayload>('/api/admin/integrations/workspace-config', {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      setWorkspaceStatus(saved);
      setSpreadsheetIdInput(kind === 'spreadsheet' ? '' : saved.spreadsheetId || '');
      setRootFolderIdInput(kind === 'folder' ? '' : saved.rootFolderId || '');
      syncHintsFromStatus({
        spreadsheetId: saved.spreadsheetId,
        rootFolderId: saved.rootFolderId,
        spreadsheetOverridden: saved.spreadsheetOverridden ?? kind === 'spreadsheet',
        rootFolderOverridden: saved.rootFolderOverridden ?? kind === 'folder',
      });
      await refreshConfig();
      showToast(
        kind === 'spreadsheet'
          ? 'ID Google Spreadsheet berhasil dihapus.'
          : 'ID Folder Root Google Drive berhasil dihapus.',
        'info'
      );
    } catch (err) {
      handleWorkspaceFailure(err, 'Gagal menghapus ID Google Workspace');
    } finally {
      setBusy(false);
    }
  };

  const handleClearWorkspaceIds = async () => {
    setBusy(true);
    try {
      const saved = await apiRequest<WorkspaceStatusPayload>('/api/admin/integrations/workspace-config', {
        method: 'PUT',
        body: JSON.stringify({ spreadsheetId: '', rootFolderId: '' }),
      });
      setWorkspaceStatus(saved);
      setSpreadsheetIdInput('');
      setRootFolderIdInput('');
      setWorkspaceResourceHints('', '');
      await refreshConfig();
      showToast('ID Google Spreadsheet dan Folder Google Drive berhasil dihapus.', 'info');
    } catch (err) {
      handleWorkspaceFailure(err, 'Gagal menghapus ID Google Workspace');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveGas = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const nextUrl = gasWebAppUrlInput.trim();
      const nextSecret = gasSharedSecretInput.trim();
      const res = await apiRequest<{
        ok: boolean;
        gas: GasConfigView;
        restoredFromCloud?: boolean;
        workspace?: { spreadsheetId?: string; rootFolderId?: string };
      }>('/api/admin/integrations/gas', {
        method: 'PUT',
        body: JSON.stringify({
          webAppUrl: nextUrl,
          sharedSecret: nextSecret || undefined,
          clearSharedSecret: clearGasSharedSecret,
        }),
      });
      setGasResourceHints(
        res.gas.webAppUrl || '',
        clearGasSharedSecret ? '' : nextSecret ? nextSecret : undefined
      );
      setGasView(res.gas);
      setGasWebAppUrlInput(res.gas.webAppUrl || '');
      setGasSharedSecretInput('');
      setClearGasSharedSecret(false);
      await loadWorkspaceStatus(true);
      await refreshConfig();
      if (res.restoredFromCloud) {
        showToast(
          'GAS tersimpan dan ID Spreadsheet & Folder Drive otomatis dipulihkan dari Google Apps Script!',
          'success'
        );
      } else {
        showToast(
          res.gas.configured
            ? 'Konfigurasi Google Apps Script (GAS) disimpan dan aktif untuk Email, Sheets & Drive.'
            : 'Pengaturan GAS disimpan.',
          'success'
        );
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menyimpan konfigurasi GAS', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleExportSyncKey = async () => {
    setBusy(true);
    try {
      const res = await apiRequest<{
        ok: boolean;
        syncKey: string;
        summary: { hasGas: boolean; hasSpreadsheet: boolean; hasRootFolder: boolean };
      }>('/api/admin/integrations/sync-bundle/export', { method: 'POST' });
      setSyncKeyExported(res.syncKey);
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(res.syncKey).catch(() => {});
      }
      showToast(
        'Kunci Sinkronisasi berhasil dibuat & disalin ke clipboard. Tempelkan di perangkat lain untuk memulihkan semua integrasi.',
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal membuat kunci sinkronisasi', 'error');
    } finally {
      setBusy(false);
    }
  };

  const extractGasSecretFromSyncKey = (raw: string): string | undefined => {
    try {
      const trimmed = raw.trim();
      let jsonText = trimmed;
      if (trimmed.startsWith('JLK1.')) {
        const b64 = trimmed.slice(5).replace(/-/g, '+').replace(/_/g, '/');
        const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
        const bin = atob(b64 + pad);
        const bytes = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
        jsonText = new TextDecoder().decode(bytes);
      }
      const parsed = JSON.parse(jsonText) as { gasSharedSecret?: unknown };
      return typeof parsed.gasSharedSecret === 'string' && parsed.gasSharedSecret.trim()
        ? parsed.gasSharedSecret.trim()
        : undefined;
    } catch {
      return undefined;
    }
  };

  const handleImportSyncKey = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = syncKeyImportInput.trim();
    if (!trimmed) {
      showToast('Tempelkan Kunci Sinkronisasi terlebih dahulu.', 'error');
      return;
    }
    setBusy(true);
    try {
      const localSecretHint = extractGasSecretFromSyncKey(trimmed);
      const res = await apiRequest<{
        ok: boolean;
        gas: GasConfigView;
        gasConnected: boolean;
        sheetsConnected: boolean;
        driveConnected: boolean;
        sheetsError?: string;
        driveError?: string;
        restoredHints: {
          gasWebAppUrl: string;
          spreadsheetId: string;
          rootFolderId: string;
        };
      }>('/api/admin/integrations/sync-bundle/import', {
        method: 'POST',
        body: JSON.stringify({ syncKey: trimmed }),
      });

      setGasResourceHints(res.restoredHints.gasWebAppUrl || '', localSecretHint);
      setWorkspaceResourceHints(
        res.restoredHints.spreadsheetId || null,
        res.restoredHints.rootFolderId || null
      );
      setGasView(res.gas);
      setGasWebAppUrlInput(res.gas.webAppUrl || '');
      setSpreadsheetIdInput(res.restoredHints.spreadsheetId || '');
      setRootFolderIdInput(res.restoredHints.rootFolderId || '');
      setSyncKeyImportInput('');
      await Promise.all([loadWorkspaceStatus(true), refreshConfig()]);

      if (res.gasConnected && res.sheetsConnected && res.driveConnected) {
        showToast(
          'Semua integrasi (GAS, Spreadsheet, Drive, Midtrans & Pengaturan Toko) berhasil dipulihkan dan terhubung!',
          'success'
        );
      } else {
        showToast(
          res.sheetsError || res.driveError || 'Kunci sinkronisasi diterapkan. Sebagian koneksi masih perlu diperiksa.',
          res.gasConnected || res.sheetsConnected || res.driveConnected ? 'info' : 'error'
        );
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memulihkan kunci sinkronisasi', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleTestGas = async () => {
    setBusy(true);
    setGasTestRes(null);
    try {
      const res = await apiRequest<{ ok: boolean; message: string }>('/api/admin/integrations/gas/test', {
        method: 'POST',
      });
      setGasTestRes(res);
      showToast(res.message, res.ok ? 'success' : 'error');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menguji koneksi GAS', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateGasSecret = () => {
    const bytes = new Uint8Array(24);
    if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
      window.crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    }
    const token = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    setGasSharedSecretInput(token);
    setClearGasSharedSecret(false);
    setShowGasSecret(true);
  };

  const runConfirmed = async () => {
    if (!confirmDialog) return;
    setBusy(true);
    try {
      await confirmDialog.onConfirm();
      setConfirmDialog(null);
    } catch (err) {
      setConfirmDialog(null);
      handleWorkspaceFailure(err, 'Operasi gagal dijalankan');
    } finally {
      setBusy(false);
    }
  };

  const confirmationModalEl = confirmDialog ? (
    <div
      className="fixed inset-0 z-[105] flex items-center justify-center bg-[#020B2B]/70 backdrop-blur-md p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) setConfirmDialog(null);
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="animate-modal-in w-full max-w-md bg-white dark:bg-[#091536] border border-slate-200/90 dark:border-blue-800/60 rounded-2xl shadow-2xl shadow-[#020B2B]/40 overflow-hidden"
      >
        <div
          className={`h-1 w-full bg-gradient-to-r ${
            confirmDialog.danger
              ? 'from-rose-500 via-amber-500 to-rose-600'
              : 'from-[#033EDD] via-[#38BDF8] to-[#F59E0B]'
          }`}
        />
        <div className="p-6 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#033EDD] dark:text-blue-400">
                Konfirmasi Sistem
              </div>
              <h3 className="text-base font-bold text-[#041954] dark:text-white font-display mt-0.5">
                {confirmDialog.title}
              </h3>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => setConfirmDialog(null)}
              aria-label="Tutup dialog"
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-blue-950/60 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <p className="text-xs sm:text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            {confirmDialog.description}
          </p>
        </div>
        <div className="px-6 py-4 bg-slate-50/90 dark:bg-[#050C24]/70 border-t border-slate-100 dark:border-blue-900/50 flex items-center justify-end gap-2.5">
          <button
            type="button"
            disabled={busy}
            onClick={() => setConfirmDialog(null)}
            className="px-4 py-2 rounded-xl border border-slate-200 dark:border-blue-900/70 bg-white dark:bg-[#091536] text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-blue-950/60"
          >
            Batal
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void runConfirmed()}
            className={`px-4 py-2 rounded-xl text-xs font-semibold text-white disabled:opacity-60 shadow-sm ${
              confirmDialog.danger
                ? 'bg-rose-600 hover:bg-rose-700'
                : 'bg-gradient-to-r from-[#033EDD] to-[#041954] hover:from-[#0334BE] hover:to-[#021244]'
            }`}
          >
            {busy ? 'Memproses...' : confirmDialog.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  ) : null;

  if (tab === 'points') {
    const exportPointsExcel = async () => {
      await downloadExcelWorkbook({
        fileName: `riwayat-poin-jalenku-${getWibFileDate()}.xlsx`,
        sheets: [
          {
            sheetName: 'Riwayat Poin',
            title: 'JALENKU INDONESIA — RIWAYAT MUTASI POIN LOYALITAS',
            subtitle: `Diekspor pada ${getWibStampLabel()} · Total Catatan: ${points.length}`,
            columns: [
              { header: 'ID Poin', key: 'id', width: 18 },
              { header: 'Tanggal', key: 'tanggal', width: 22 },
              { header: 'User ID', key: 'userId', width: 24 },
              { header: 'Tipe', key: 'tipe', width: 16, align: 'center' },
              { header: 'Keterangan', key: 'keterangan', width: 38 },
              { header: 'Order Terkait', key: 'orderId', width: 22 },
              { header: 'Jumlah Poin', key: 'jumlah', type: 'number', width: 15 },
            ],
            rows: points.map((p) => ({
              id: p.point_id,
              tanggal: formatDateId(p.tanggal),
              userId: p.user_id,
              tipe: p.tipe,
              keterangan: p.keterangan,
              orderId: p.order_id || '-',
              jumlah: p.jumlah_poin,
            })),
            totalsRow: {
              id: 'TOTAL',
              tanggal: `${points.length} mutasi`,
              userId: '',
              tipe: '',
              keterangan: '',
              orderId: '',
              jumlah: points.reduce((sum, p) => sum + Number(p.jumlah_poin || 0), 0),
            },
          },
        ],
      });
      showToast('File Excel Riwayat Poin (.xlsx) berhasil diunduh.', 'success');
    };

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-bold text-slate-900 dark:text-white font-display">Aturan & Riwayat Poin Loyalitas</h2>
          <button
            type="button"
            onClick={() => void exportPointsExcel()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-sm"
          >
            <Download className="w-4 h-4" />
            Unduh Excel (.xlsx)
          </button>
        </div>

        <form onSubmit={handleSaveSettings} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">Persentase Poin (%)</label>
              <input
                type="number"
                value={settings.point_rate_percent || '1'}
                onChange={(e) => setSettings({ ...settings, point_rate_percent: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Bonus Poin Tetap</label>
              <input
                type="number"
                value={settings.point_fixed_bonus || '0'}
                onChange={(e) => setSettings({ ...settings, point_fixed_bonus: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Minimal Transaksi (Rp)</label>
              <input
                type="number"
                value={settings.point_min_transaction || '10000'}
                onChange={(e) => setSettings({ ...settings, point_min_transaction: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">Nilai Tukar 1 Poin (Rp)</label>
              <input
                type="number"
                value={settings.point_value_rupiah || '100'}
                onChange={(e) => setSettings({ ...settings, point_value_rupiah: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div className="flex items-end pb-2">
              <label className="flex items-center gap-2 text-xs font-semibold">
                <input
                  type="checkbox"
                  checked={settings.point_cancel_on_refund !== 'false'}
                  onChange={(e) => setSettings({ ...settings, point_cancel_on_refund: e.target.checked ? 'true' : 'false' })}
                />
                Batalkan Poin Otomatis Saat Transaksi Refund
              </label>
            </div>
          </div>
          <button type="submit" className="px-4 py-2 rounded-lg bg-blue-700 text-white text-xs font-semibold">
            Simpan Aturan Poin
          </button>
        </form>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                <th className="p-4">Tanggal</th>
                <th className="p-4">User ID</th>
                <th className="p-4">Tipe</th>
                <th className="p-4">Keterangan</th>
                <th className="p-4 text-right">Jumlah</th>
                <th className="p-4 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {points.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-xs text-slate-500">Belum ada mutasi poin.</td>
                </tr>
              ) : (
                points.map((p) => (
                  <tr key={p.point_id}>
                    <td className="p-4 text-xs">{formatDateId(p.tanggal)}</td>
                    <td className="p-4 font-mono text-xs">{p.user_id}</td>
                    <td className="p-4 text-xs font-semibold">{p.tipe}</td>
                    <td className="p-4 text-xs">{p.keterangan}</td>
                    <td className="p-4 text-right font-bold tabular-nums text-xs">{p.jumlah_poin}</td>
                    <td className="p-4 text-right">
                      <button
                        type="button"
                        title="Hapus mutasi poin"
                        onClick={async () => {
                          const ok = await confirmAction({
                            title: 'Hapus Catatan Mutasi Poin?',
                            message: `Catatan poin "${p.point_id}" (${p.keterangan || p.tipe}) akan dihapus dari Google Sheets.`,
                            danger: true,
                            confirmLabel: 'Hapus',
                          });
                          if (!ok) return;
                          try {
                            await apiRequest(`/api/admin/points/${encodeURIComponent(p.point_id)}`, {
                              method: 'DELETE',
                            });
                            invalidateAdminCache('/api/admin/vouchers');
                            showToast('Catatan poin dihapus.', 'success');
                            void loadData(true);
                          } catch (err) {
                            showToast(err instanceof Error ? err.message : 'Gagal menghapus catatan poin', 'error');
                          }
                        }}
                        className="p-1.5 text-slate-400 hover:text-rose-600"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (tab === 'vouchers') {
    const exportVouchersExcel = async () => {
      await downloadExcelWorkbook({
        fileName: `daftar-voucher-jalenku-${getWibFileDate()}.xlsx`,
        sheets: [
          {
            sheetName: 'Voucher',
            title: 'JALENKU INDONESIA — DAFTAR VOUCHER & PENUKARAN POIN',
            subtitle: `Diekspor pada ${getWibStampLabel()} · Total Voucher: ${vouchers.length}`,
            columns: [
              { header: 'ID Voucher', key: 'id', width: 18 },
              { header: 'Kode Voucher', key: 'kode', width: 18 },
              { header: 'Nama Voucher', key: 'nama', width: 28 },
              { header: 'Jenis Diskon', key: 'jenis', width: 16, align: 'center' },
              { header: 'Nilai Diskon', key: 'nilai', type: 'number', width: 16 },
              { header: 'Min. Belanja', key: 'minBelanja', type: 'currency', width: 18 },
              { header: 'Maks. Diskon', key: 'maksDiskon', type: 'currency', width: 18 },
              { header: 'Biaya Poin', key: 'biayaPoin', type: 'number', width: 14 },
              { header: 'Kuota Terpakai', key: 'terpakai', type: 'number', width: 15 },
              { header: 'Total Kuota', key: 'kuota', type: 'number', width: 14 },
              { header: 'Masa Berlaku', key: 'berlaku', width: 16, align: 'center' },
              { header: 'Status', key: 'status', width: 14, align: 'center' },
            ],
            rows: vouchers.map((v) => ({
              id: v.voucher_id,
              kode: v.kode_voucher,
              nama: v.nama_voucher,
              jenis: v.jenis_diskon,
              nilai: v.nilai_diskon,
              minBelanja: v.minimal_pembelian,
              maksDiskon: v.maksimal_diskon,
              biayaPoin: v.biaya_poin,
              terpakai: v.kuota_terpakai,
              kuota: v.kuota,
              berlaku: v.masa_berlaku,
              status: v.status,
            })),
          },
        ],
      });
      showToast('File Excel Daftar Voucher (.xlsx) berhasil diunduh.', 'success');
    };

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-bold text-slate-900 dark:text-white font-display">Manajemen Voucher & Penukaran Poin</h2>
          <button
            type="button"
            onClick={() => void exportVouchersExcel()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-sm"
          >
            <Download className="w-4 h-4" />
            Unduh Excel (.xlsx)
          </button>
        </div>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await apiRequest('/api/admin/vouchers', {
              method: 'POST',
              body: JSON.stringify(newVoucher),
            });
            invalidateAdminCache('/api/admin/vouchers');
            showToast('Voucher disimpan.', 'success');
            void loadData(true);
          }}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
        >
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <input
              type="text"
              required
              placeholder="Kode (JALENKU20)"
              value={newVoucher.kode_voucher || ''}
              onChange={(e) => setNewVoucher({ ...newVoucher, kode_voucher: e.target.value.toUpperCase() })}
              className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono uppercase"
            />
            <input
              type="text"
              required
              placeholder="Nama Voucher"
              value={newVoucher.nama_voucher || ''}
              onChange={(e) => setNewVoucher({ ...newVoucher, nama_voucher: e.target.value })}
              className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <select
              value={newVoucher.jenis_diskon}
              onChange={(e) => setNewVoucher({ ...newVoucher, jenis_diskon: e.target.value as 'NOMINAL' | 'PERSENTASE' })}
              className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="NOMINAL">Diskon Nominal (Rp)</option>
              <option value="PERSENTASE">Diskon Persentase (%)</option>
            </select>
            <input
              type="number"
              required
              placeholder="Nilai Diskon"
              value={newVoucher.nilai_diskon || ''}
              onChange={(e) => setNewVoucher({ ...newVoucher, nilai_diskon: Number(e.target.value) })}
              className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <input
              type="number"
              placeholder="Min. Belanja"
              value={newVoucher.minimal_pembelian || 0}
              onChange={(e) => setNewVoucher({ ...newVoucher, minimal_pembelian: Number(e.target.value) })}
              className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <input
              type="number"
              placeholder="Maks. Diskon"
              value={newVoucher.maksimal_diskon || 0}
              onChange={(e) => setNewVoucher({ ...newVoucher, maksimal_diskon: Number(e.target.value) })}
              className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <input
              type="number"
              placeholder="Biaya Poin (0=Gratis)"
              value={newVoucher.biaya_poin || 0}
              onChange={(e) => setNewVoucher({ ...newVoucher, biaya_poin: Number(e.target.value) })}
              className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <input
              type="date"
              value={newVoucher.masa_berlaku || ''}
              onChange={(e) => setNewVoucher({ ...newVoucher, masa_berlaku: e.target.value })}
              className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <button type="submit" className="inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg bg-blue-700 text-white text-xs font-semibold">
              <Plus className="w-3.5 h-3.5" />
              Buat Voucher
            </button>
          </div>
        </form>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                <th className="p-4">Kode</th>
                <th className="p-4">Nama</th>
                <th className="p-4">Diskon</th>
                <th className="p-4">Biaya Poin</th>
                <th className="p-4">Kuota</th>
                <th className="p-4 text-right">Hapus</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {vouchers.map((v) => (
                <tr key={v.voucher_id}>
                  <td className="p-4 font-mono text-xs font-bold text-blue-700 dark:text-blue-400">{v.kode_voucher}</td>
                  <td className="p-4 text-xs font-semibold">{v.nama_voucher}</td>
                  <td className="p-4 text-xs tabular-nums">
                    {v.jenis_diskon === 'PERSENTASE' ? `${v.nilai_diskon}%` : formatRupiah(v.nilai_diskon)}
                  </td>
                  <td className="p-4 text-xs tabular-nums">{v.biaya_poin} Poin</td>
                  <td className="p-4 text-xs tabular-nums">
                    {v.kuota_terpakai} / {v.kuota}
                  </td>
                  <td className="p-4 text-right">
                    <button
                      type="button"
                      title="Hapus voucher"
                      onClick={async () => {
                        const ok = await confirmAction({
                          title: 'Hapus Voucher?',
                          message: `Voucher "${v.kode_voucher}" (${v.nama_voucher}) akan dihapus dari Google Sheets.`,
                          danger: true,
                          confirmLabel: 'Hapus',
                        });
                        if (!ok) return;
                        try {
                          await apiRequest(`/api/admin/vouchers/${encodeURIComponent(v.voucher_id)}`, {
                            method: 'DELETE',
                          });
                          invalidateAdminCache('/api/admin/vouchers');
                          showToast('Voucher dihapus.', 'success');
                          void loadData(true);
                        } catch (err) {
                          showToast(err instanceof Error ? err.message : 'Gagal menghapus voucher', 'error');
                        }
                      }}
                      className="p-1.5 text-slate-400 hover:text-rose-600"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (tab === 'drive') {
    return (
      <div className="space-y-6">
        {confirmationModalEl}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white font-display">
              Penyimpanan Google Drive (JALENKU INDONESIA)
            </h2>
            <p className="text-xs text-slate-500">
              Kelola gambar produk, kategori, dan file lisensi privat (Digital Products & Transaction Documents tidak dipublikasikan).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {workspaceStatus?.rootFolderUrl && (
              <a
                href={workspaceStatus.rootFolderUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Buka Folder Drive
              </a>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                setConfirmDialog({
                  title: 'Buat Struktur 6 Subfolder Google Drive?',
                  description:
                    'Aplikasi akan membuat atau menyelaraskan 6 subfolder (Product Images, Category Images, Digital Products, Transaction Documents, Email Assets, Application Assets) pada folder root Google Drive Anda.',
                  confirmLabel: 'Buat Subfolder',
                  onConfirm: async () => {
                    const res = await apiRequest<{ folders: Record<string, string>; mode: string }>(
                      '/api/admin/drive/init-folders',
                      { method: 'POST' }
                    );
                    showToast(
                      `Struktur ${Object.keys(res.folders).length} subfolder siap (Mode: ${res.mode}).`,
                      'success'
                    );
                    await loadData();
                  },
                })
              }
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-700 text-white text-xs font-semibold disabled:opacity-60"
            >
              <FolderPlus className="w-4 h-4" />
              Buat Struktur 6 Subfolder
            </button>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <select
              value={uploadFolder}
              onChange={(e) => setUploadFolder(e.target.value)}
              className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="Product Images">Product Images (Publik)</option>
              <option value="Category Images">Category Images (Publik)</option>
              <option value="Digital Products">Digital Products (Privat)</option>
              <option value="Transaction Documents">Transaction Documents (Privat)</option>
              <option value="Email Assets">Email Assets (Publik)</option>
              <option value="Application Assets">Application Assets (Publik)</option>
            </select>

            <label className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-900 dark:bg-slate-800 text-white text-xs font-semibold cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              Unggah File ke Drive
              <input
                type="file"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  const targetFolder = uploadFolder;
                  setConfirmDialog({
                    title: 'Konfirmasi Unggah File ke Google Drive',
                    description: `Apakah Anda yakin ingin mengunggah "${file.name}" (${Math.max(1, Math.round(file.size / 1024))} KB) ke folder "${targetFolder}"?`,
                    confirmLabel: 'Unggah Sekarang',
                    onConfirm: async () => {
                      const fd = new FormData();
                      fd.append('file', file);
                      fd.append('folder', targetFolder);
                      await apiRequest('/api/admin/drive/upload', { method: 'POST', body: fd });
                      showToast(`File ${file.name} berhasil diunggah ke ${targetFolder}.`, 'success');
                      await loadData();
                    },
                  });
                }}
              />
            </label>
          </div>
          <div className="text-[11px] text-slate-500">
            Status Drive:{' '}
            <span className="font-semibold text-slate-800 dark:text-slate-200">
              {workspaceStatus?.driveConfigured
                ? 'Terhubung Langsung (Google Drive)'
                : workspaceStatus?.rootFolderId
                  ? 'ID Tersimpan (Menunggu Konfigurasi GAS Web App)'
                  : 'Mode Preview Lokal'}
            </span>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                <th className="p-4">Nama File</th>
                <th className="p-4">Folder</th>
                <th className="p-4">Akses</th>
                <th className="p-4">URL / File ID</th>
                <th className="p-4 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {driveFiles.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-8 text-center text-xs text-slate-500">
                    Belum ada file di Google Drive. Unggah gambar atau file di atas.
                  </td>
                </tr>
              ) : (
                driveFiles.map((f) => (
                  <tr key={f.id}>
                    <td className="p-4 text-xs font-semibold">
                      <div className="flex items-center gap-2.5">
                        {f.mimeType?.startsWith('image/') && f.isPublic ? (
                          <img
                            src={resolveDisplayImageUrl(f.url, 'w200')}
                            alt={f.name}
                            referrerPolicy="no-referrer"
                            className="w-9 h-9 rounded-lg object-cover bg-slate-100 dark:bg-slate-800 shrink-0 border border-slate-200 dark:border-slate-700"
                          />
                        ) : null}
                        <span className="truncate max-w-[200px]">{f.name}</span>
                      </div>
                    </td>
                    <td className="p-4 text-xs">{f.folder}</td>
                    <td className="p-4 text-xs">{f.isPublic ? 'Publik' : 'Privat'}</td>
                    <td className="p-4 font-mono text-[11px] max-w-xs truncate">{f.url}</td>
                    <td className="p-4 text-right whitespace-nowrap space-x-1">
                      {!f.id.startsWith('DRV-') && (
                        <a
                          href={`/api/admin/drive/file/${encodeURIComponent(f.id)}`}
                          onClick={(ev) => {
                            ev.preventDefault();
                            void (async () => {
                              try {
                                const res = await fetch(`/api/admin/drive/file/${encodeURIComponent(f.id)}`, {
                                  headers: getAuthHeaders(),
                                });
                                if (!res.ok) throw new Error('Gagal mengunduh file');
                                const blob = await res.blob();
                                const link = document.createElement('a');
                                link.href = URL.createObjectURL(blob);
                                link.download = f.name;
                                link.click();
                                URL.revokeObjectURL(link.href);
                              } catch (err) {
                                showToast(err instanceof Error ? err.message : 'Gagal mengunduh file', 'error');
                              }
                            })();
                          }}
                          title="Unduh file"
                          className="inline-flex p-1.5 text-slate-400 hover:text-blue-600"
                        >
                          <Download className="w-4 h-4" />
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmDialog({
                            title: 'Hapus File dari Google Drive?',
                            description: `Apakah Anda yakin ingin menghapus permanen file "${f.name}" dari folder "${f.folder}"? Tindakan ini tidak dapat dibatalkan.`,
                            confirmLabel: 'Hapus Permanen',
                            danger: true,
                            onConfirm: async () => {
                              await apiRequest(`/api/admin/drive/files/${encodeURIComponent(f.id)}`, {
                                method: 'DELETE',
                              });
                              showToast(`File ${f.name} dihapus.`, 'success');
                              await loadData();
                            },
                          })
                        }
                        className="p-1.5 text-slate-400 hover:text-rose-600"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (tab === 'integrations') {
    const integ = appConfig?.integrations;
    const sheetsConfigured = Boolean(workspaceStatus?.sheetsConfigured ?? integ?.sheetsConfigured);
    const driveConfigured = Boolean(workspaceStatus?.driveConfigured ?? integ?.driveConfigured);
    const sheetsReady = workspaceStatus
      ? workspaceStatus.sheetsConnected !== undefined
        ? workspaceStatus.sheetsConnected
        : workspaceStatus.sheetsConfigured
      : Boolean(integ?.sheetsConfigured);
    const driveReady = workspaceStatus
      ? workspaceStatus.driveConnected !== undefined
        ? workspaceStatus.driveConnected
        : workspaceStatus.driveConfigured
      : Boolean(integ?.driveConfigured);
    const checks = [
      {
        name: 'Google Sheets API (Database Utama)',
        ok: sheetsReady,
        detail: sheetsReady
          ? workspaceStatus?.spreadsheetTitle
            ? `Terhubung via GAS: ${workspaceStatus.spreadsheetTitle} (${workspaceStatus.sheetCount ?? 19} sheet)`
            : 'Terhubung ke Google Spreadsheet'
          : workspaceStatus?.sheetsError
            ? workspaceStatus.sheetsError
            : workspaceStatus?.spreadsheetId
              ? 'ID tersimpan — atur GAS Web App URL & Shared Secret di bawah untuk mengaktifkan'
              : 'Masukkan ID Spreadsheet pada form di atas untuk menghubungkan database',
      },
      {
        name: 'Google Drive API (Penyimpanan File)',
        ok: driveReady,
        detail: driveReady
          ? workspaceStatus?.rootFolderName
            ? `Terhubung via GAS: Folder "${workspaceStatus.rootFolderName}"`
            : 'Terhubung ke Folder Google Drive'
          : workspaceStatus?.driveError
            ? workspaceStatus.driveError
            : workspaceStatus?.rootFolderId
              ? 'ID tersimpan — atur GAS Web App URL & Shared Secret di bawah untuk mengaktifkan'
              : 'Masukkan ID Folder Root Drive pada form di atas untuk menghubungkan penyimpanan',
      },
      {
        name: 'Firebase Authentication (Web + Admin SDK)',
        ok: integ?.firebaseWebConfigured && integ?.firebaseAdminConfigured,
        detail: integ?.firebaseWebConfigured
          ? integ.firebaseConfigSource === 'env'
            ? `Aktif dari Environment (${integ.firebaseProjectId || 'Env'})`
            : `Aktif (${integ.firebaseProjectId || 'Default'})`
          : 'Menunggu konfigurasi Environment (VITE_FIREBASE_*)',
      },
      {
        name: 'Midtrans Snap Payment Gateway',
        ok: integ?.midtransConfigured,
        detail: integ?.midtransConfigured
          ? integ?.midtransIsProduction
            ? 'Mode Production (Live) Aktif dari Pengaturan Aplikasi'
            : 'Mode Sandbox (Uji Coba) Aktif dari Pengaturan Aplikasi'
          : 'Belum diatur — isi Client Key, Server Key & Mode di Pengaturan Aplikasi',
      },
      {
        name: 'Google Apps Script Email & Scheduler (WIB)',
        ok: Boolean(gasView?.configured ?? integ?.gasConfigured),
        detail: (gasView?.configured ?? integ?.gasConfigured)
          ? 'Aktif via Pengaturan GAS Admin (MailApp WIB)'
          : 'Atur URL Web App GAS & Shared Secret pada form di bawah',
      },
    ];

    return (
      <div className="space-y-6">
        {confirmationModalEl}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white font-display">
              Integrasi Google Sheets, Drive, Midtrans & Pengujian Sistem
            </h2>
            <p className="text-xs text-slate-500">
              Mode penyimpanan saat ini:{' '}
              <span className="font-semibold">
                {sheetsReady ? 'google_sheets' : integ?.storageMode}
              </span>
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {onNavigateTab && (
              <button
                type="button"
                onClick={() => onNavigateTab('gas-scripts')}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 text-white text-xs font-semibold"
              >
                <Code2 className="w-3.5 h-3.5" />
                Kode Integrasi GAS (6 File)
              </button>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                setConfirmDialog({
                  title: 'Inisialisasi 19 Sheet Database?',
                  description:
                    'Aplikasi akan memastikan seluruh 19 sheet database JALENKU INDONESIA tersedia pada Google Spreadsheet yang terhubung dan mengisi header serta data awal hanya pada sheet yang masih kosong.',
                  confirmLabel: 'Inisialisasi Sheet',
                  onConfirm: async () => {
                    const res = await apiRequest<{ mode: string; createdSheets: string[] }>(
                      '/api/admin/integrations/init-db',
                      { method: 'POST' }
                    );
                    showToast(`Inisialisasi database selesai (Mode: ${res.mode}).`, 'success');
                    await refreshConfig();
                    await loadWorkspaceStatus();
                  },
                })
              }
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold disabled:opacity-60"
            >
              <Database className="w-3.5 h-3.5" />
              Inisialisasi 19 Sheet Database
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  const trimmedSheet = spreadsheetIdInput.trim();
                  const trimmedFolder = rootFolderIdInput.trim();
                  if (
                    trimmedSheet !== (workspaceStatus?.spreadsheetId || '') ||
                    trimmedFolder !== (workspaceStatus?.rootFolderId || '')
                  ) {
                    const savedFirst = await apiRequest<WorkspaceStatusPayload>(
                      '/api/admin/integrations/workspace-config',
                      {
                        method: 'PUT',
                        body: JSON.stringify({
                          spreadsheetId: trimmedSheet,
                          rootFolderId: trimmedFolder,
                        }),
                      }
                    );
                    setWorkspaceStatus(savedFirst);
                    setSpreadsheetIdInput(savedFirst.spreadsheetId || '');
                    setRootFolderIdInput(savedFirst.rootFolderId || '');
                    syncHintsFromStatus({
                      spreadsheetId: savedFirst.spreadsheetId,
                      rootFolderId: savedFirst.rootFolderId,
                      spreadsheetOverridden: savedFirst.spreadsheetOverridden ?? true,
                      rootFolderOverridden: savedFirst.rootFolderOverridden ?? true,
                    });
                  }

                  const res = await apiRequest<{
                    sheets?: { connected?: boolean; error?: string };
                    drive?: { connected?: boolean; error?: string };
                    gas?: { connected?: boolean; error?: string };
                  }>('/api/admin/integrations/test', {
                    method: 'POST',
                  });
                  setDiagResult(res as Record<string, unknown>);
                  await refreshConfig();
                  await loadWorkspaceStatus(true);
                  if (res.sheets?.connected && res.drive?.connected) {
                    showToast('Koneksi Google Sheets & Google Drive aktif dan terhubung!', 'success');
                  } else {
                    const reason =
                      (!res.sheets?.connected ? res.sheets?.error : '') ||
                      (!res.drive?.connected ? res.drive?.error : '') ||
                      'Sebagian koneksi belum terhubung.';
                    showToast(reason, 'error');
                  }
                } catch (err) {
                  handleWorkspaceFailure(err, 'Gagal menguji koneksi sistem');
                } finally {
                  setBusy(false);
                }
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-700 text-white text-xs font-semibold disabled:opacity-60"
            >
              <Play className="w-3.5 h-3.5" />
              Uji Koneksi Sheets, Drive & GAS
            </button>
          </div>
        </div>

        {/* Form Input ID Google Spreadsheet & Google Drive (Aplikasi & Vercel) */}
        <form
          onSubmit={handleSaveWorkspaceIds}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white font-display">
                Integrasi Google Spreadsheet &amp; Google Drive (Form Input ID)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                Tempelkan <strong>ID atau tautan URL</strong> Google Spreadsheet dan Root Folder Google Drive Anda untuk menghubungkan database toko (19 sheet) &amp; penyimpanan file (6 subfolder).
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {workspaceStatus?.gasBridgeConfigured || gasView?.configured ? (
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Terhubung via GAS Web App
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-900 text-xs font-semibold text-amber-700 dark:text-amber-300">
                  Menunggu GAS Web App
                </span>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                  <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
                  ID atau URL Google Spreadsheet
                </label>
                <div className="flex items-center gap-2.5">
                  {workspaceStatus?.spreadsheetUrl && (
                    <a
                      href={workspaceStatus.spreadsheetUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                    >
                      Buka Sheets <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                  {(spreadsheetIdInput.trim() || workspaceStatus?.spreadsheetId) && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleDeleteSingleWorkspaceId('spreadsheet')}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:underline disabled:opacity-50"
                    >
                      <Trash2 className="w-3 h-3" />
                      Hapus ID
                    </button>
                  )}
                </div>
              </div>
              <input
                type="text"
                value={spreadsheetIdInput}
                onChange={(e) => setSpreadsheetIdInput(e.target.value)}
                placeholder="Tempel ID atau https://docs.google.com/spreadsheets/d/..."
                className="w-full px-3.5 py-2.5 text-xs font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              <p className="text-[11px] text-slate-500">
                Tersimpan otomatis di sistem &amp; aktif di Vercel tanpa perlu input Env manual.
              </p>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                  <FolderOpen className="w-3.5 h-3.5 text-blue-600" />
                  ID atau URL Folder Root Google Drive
                </label>
                <div className="flex items-center gap-2.5">
                  {workspaceStatus?.rootFolderUrl && (
                    <a
                      href={workspaceStatus.rootFolderUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                    >
                      Buka Drive <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                  {(rootFolderIdInput.trim() || workspaceStatus?.rootFolderId) && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleDeleteSingleWorkspaceId('folder')}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:underline disabled:opacity-50"
                    >
                      <Trash2 className="w-3 h-3" />
                      Hapus ID
                    </button>
                  )}
                </div>
              </div>
              <input
                type="text"
                value={rootFolderIdInput}
                onChange={(e) => setRootFolderIdInput(e.target.value)}
                placeholder="Tempel ID atau https://drive.google.com/drive/folders/..."
                className="w-full px-3.5 py-2.5 text-xs font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              <p className="text-[11px] text-slate-500">
                Tersimpan otomatis di sistem &amp; aktif di Vercel tanpa perlu input Env manual.
              </p>
            </div>
          </div>

          {(spreadsheetIdInput.trim() || rootFolderIdInput.trim()) &&
            !(workspaceStatus?.gasBridgeConfigured || gasView?.configured || (workspaceStatus?.sheetsServiceAccount && workspaceStatus?.driveServiceAccount)) && (
              <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/30 p-3.5 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-100">
                <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <strong>ID tersimpan, menunggu Google Apps Script (GAS):</strong> lengkapi{' '}
                  <span className="font-semibold">GAS Web App URL</span> &amp;{' '}
                  <span className="font-semibold">Shared Secret</span> pada form di bawah agar Google Sheets, Google Drive, dan seluruh Email Otomatis aktif langsung menggunakan akun Google Anda.
                </div>
              </div>
            )}

          {/* Primary Save & Workspace Action Toolbar */}
          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              Simpan ID Drive &amp; Spreadsheet
            </button>

            <button
              type="button"
              disabled={!driveConfigured || busy}
              onClick={() =>
                setConfirmDialog({
                  title: 'Buat 6 Subfolder di Google Drive?',
                  description:
                    'Aplikasi akan memastikan 6 subfolder (Product Images, Category Images, Digital Products, Transaction Documents, Email Assets, Application Assets) tersedia di Folder Drive yang ID-nya Anda masukkan.',
                  confirmLabel: 'Buat Subfolder',
                  onConfirm: async () => {
                    const res = await apiRequest<{ folders: Record<string, string> }>(
                      '/api/admin/drive/init-folders',
                      { method: 'POST' }
                    );
                    showToast(`${Object.keys(res.folders || {}).length} subfolder Drive siap digunakan.`, 'success');
                    await refreshConfig();
                    await loadWorkspaceStatus(true);
                  },
                })
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
            >
              <FolderPlus className="w-3.5 h-3.5" />
              Buat 6 Subfolder Drive
            </button>

            <button
              type="button"
              disabled={!sheetsConfigured || busy}
              onClick={() =>
                setConfirmDialog({
                  title: 'Dorong Data Toko ke Google Sheets?',
                  description:
                    'Seluruh 19 tabel data toko saat ini (Kategori, Produk, Stok Digital, Voucher, Pesanan, Tagihan, dan Pengaturan) akan ditulis ulang ke Google Spreadsheet yang terhubung.',
                  confirmLabel: 'Sinkronkan (Push)',
                  onConfirm: async () => {
                    const res = await apiRequest<{ syncedSheets: number }>(
                      '/api/admin/integrations/sync-sheets',
                      {
                        method: 'POST',
                        body: JSON.stringify({ direction: 'push' }),
                      }
                    );
                    showToast(`${res.syncedSheets} sheet berhasil disinkronkan ke Google Sheets.`, 'success');
                  },
                })
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold disabled:opacity-50"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Dorong Data ke Sheets
            </button>

            <button
              type="button"
              disabled={!sheetsConfigured || busy}
              onClick={() =>
                setConfirmDialog({
                  title: 'Muat Ulang Data dari Google Sheets?',
                  description:
                    'Aplikasi akan membaca seluruh 19 sheet terbaru dari Google Spreadsheet yang terhubung dan menyegarkan cache data toko.',
                  confirmLabel: 'Muat Data (Pull)',
                  onConfirm: async () => {
                    const res = await apiRequest<{ syncedSheets: number }>(
                      '/api/admin/integrations/sync-sheets',
                      {
                        method: 'POST',
                        body: JSON.stringify({ direction: 'pull' }),
                      }
                    );
                    invalidateStorefrontCache();
                    invalidateAdminCache();
                    showToast(`${res.syncedSheets} sheet berhasil dimuat dari Google Sheets.`, 'success');
                    await refreshConfig();
                  },
                })
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold disabled:opacity-50"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Muat Data dari Sheets
            </button>

            {(spreadsheetIdInput.trim() ||
              rootFolderIdInput.trim() ||
              workspaceStatus?.spreadsheetId ||
              workspaceStatus?.rootFolderId) && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleClearWorkspaceIds()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-rose-200 dark:border-rose-900/60 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Hapus Semua ID
              </button>
            )}
          </div>
        </form>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {checks.map((c) => (
            <div key={c.name} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex items-center gap-3">
              {c.ok ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
              ) : (
                <AlertCircle className="w-5 h-5 text-amber-500 shrink-0" />
              )}
              <div>
                <div className="text-xs font-bold text-slate-900 dark:text-white">{c.name}</div>
                <div className="text-[11px] text-slate-500 mt-0.5">{c.detail}</div>
              </div>
            </div>
          ))}
        </div>

        {diagResult && (
          <div className="bg-slate-900 text-slate-100 rounded-xl p-5 font-mono text-xs overflow-x-auto">
            <div className="text-blue-400 font-bold mb-2">Hasil Pengujian Langsung API Backend:</div>
            <pre>{JSON.stringify(diagResult, null, 2)}</pre>
          </div>
        )}

        {/* Konfigurasi Google Apps Script (GAS Web App URL & Shared Secret) */}
        <form
          onSubmit={handleSaveGas}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white font-display">
                Konfigurasi Google Apps Script (GAS Web App URL &amp; Secret)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Atur URL Web App GAS dan Shared Secret langsung dari panel Admin ini tanpa perlu mengisi Env di Vercel.
              </p>
            </div>
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold border ${
                gasView?.configured
                  ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-900'
                  : 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-900'
              }`}
            >
              {gasView?.configured ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertCircle className="w-3.5 h-3.5" />}
              {gasView?.configured ? 'GAS Terkonfigurasi' : 'Belum Dikonfigurasi'}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-800 dark:text-slate-200">
                GAS Web App URL
              </label>
              <input
                type="url"
                value={gasWebAppUrlInput}
                onChange={(e) => setGasWebAppUrlInput(e.target.value)}
                placeholder="https://script.google.com/macros/s/.../exec"
                className="w-full px-3.5 py-2.5 text-xs font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              <p className="text-[11px] text-slate-500">
                Salin dari hasil Deploy Web App di Google Apps Script Anda.
              </p>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  GAS Shared Secret
                </label>
                {gasView?.hasSharedSecret && !clearGasSharedSecret && (
                  <span className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
                    Tersimpan ({gasView.sharedSecretMask})
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <div className="relative flex-1">
                  <input
                    type={showGasSecret ? 'text' : 'password'}
                    value={gasSharedSecretInput}
                    onChange={(e) => {
                      setGasSharedSecretInput(e.target.value);
                      setClearGasSharedSecret(false);
                    }}
                    placeholder={
                      gasView?.hasSharedSecret && !clearGasSharedSecret
                        ? 'Biarkan kosong jika tidak mengubah Shared Secret'
                        : 'Masukkan atau buat Shared Secret yang sama dengan GAS'
                    }
                    autoComplete="new-password"
                    className="w-full pr-9 pl-3.5 py-2.5 text-xs font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                  <button
                    type="button"
                    onClick={() => setShowGasSecret((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    aria-label="Tampilkan GAS Shared Secret"
                  >
                    {showGasSecret ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={handleGenerateGasSecret}
                  className="px-2.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
                >
                  Buat Acak
                </button>
                {gasSharedSecretInput.trim() && (
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(gasSharedSecretInput.trim());
                      showToast('GAS Shared Secret disalin ke clipboard.', 'success');
                    }}
                    title="Salin Shared Secret"
                    className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                )}
                {gasView?.hasSharedSecret && !clearGasSharedSecret && (
                  <button
                    type="button"
                    onClick={() => {
                      setClearGasSharedSecret(true);
                      setGasSharedSecretInput('');
                    }}
                    className="px-2.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 shrink-0"
                  >
                    Reset
                  </button>
                )}
              </div>
              <p className="text-[11px] text-slate-500">
                Samakan nilainya dengan properti <code className="font-mono font-semibold">SHARED_SECRET</code> di Script Properties Google Apps Script.
              </p>
              {clearGasSharedSecret && (
                <p className="text-[10px] text-amber-600">
                  Shared Secret akan dikosongkan saat Anda klik Simpan.
                </p>
              )}
            </div>
          </div>

          {gasTestRes && (
            <div
              className={`rounded-xl p-3.5 border text-xs flex items-center gap-2.5 ${
                gasTestRes.ok
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300'
                  : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-300'
              }`}
            >
              {gasTestRes.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
              <span>{gasTestRes.message}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              Simpan Konfigurasi GAS
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleTestGas()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
            >
              <Play className="w-3.5 h-3.5" />
              Uji Koneksi GAS
            </button>
            {onNavigateTab && (
              <button
                type="button"
                onClick={() => onNavigateTab('gas-scripts')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 text-white text-xs font-semibold"
              >
                <Code2 className="w-3.5 h-3.5" />
                Lihat Kode Lengkap GAS (6 File)
              </button>
            )}
          </div>
        </form>

        {/* Test GAS Email Dispatch */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Pengiriman Email Otomatis via Google Apps Script (GAS)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Seluruh email transaksi, lisensi, dan pengingat tagihan dikirim langsung melalui Web App Google Apps Script menggunakan Gmail Anda tanpa client_email, dengan zona waktu WIB otomatis (Asia/Jakarta).
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <input
              type="email"
              value={testEmailTarget}
              onChange={(e) => setTestEmailTarget(e.target.value)}
              placeholder="Email penerima uji (kosongkan = email akun / admin)"
              className="w-full sm:flex-1 sm:min-w-[240px] px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <button
              type="button"
              onClick={async () => {
                const res = await apiRequest<{
                  ok: boolean;
                  status: string;
                  error?: string;
                  targetRecipient?: string;
                  diagnostics?: { isPlaceholderAdminEmail?: boolean; resolvedAdminEmail?: string };
                }>('/api/admin/integrations/test-email', {
                  method: 'POST',
                  body: JSON.stringify({ recipient: testEmailTarget, recipientType: 'CUSTOMER' }),
                });
                const sentOk = res.ok && res.status === 'SENT';
                showToast(
                  sentOk
                    ? `Email uji pelanggan terkirim ke ${res.targetRecipient || testEmailTarget || 'penerima'}.`
                    : res.error || `Email uji belum terkirim (${res.status}).`,
                  sentOk ? 'success' : 'error'
                );
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 text-white text-xs font-semibold"
            >
              <Mail className="w-3.5 h-3.5" />
              Uji Email Pelanggan
            </button>
            <button
              type="button"
              onClick={async () => {
                const res = await apiRequest<{
                  ok: boolean;
                  status: string;
                  error?: string;
                  targetRecipient?: string;
                  diagnostics?: { isPlaceholderAdminEmail?: boolean; resolvedAdminEmail?: string };
                }>('/api/admin/integrations/test-email', {
                  method: 'POST',
                  body: JSON.stringify({ recipient: testEmailTarget, recipientType: 'ADMIN' }),
                });
                const sentOk = res.ok && res.status === 'SENT';
                if (sentOk && res.diagnostics?.isPlaceholderAdminEmail && !testEmailTarget.trim()) {
                  showToast(
                    `Email uji dikirim ke placeholder ${res.targetRecipient}. Ubah Email Admin ke Gmail aktif Anda!`,
                    'error'
                  );
                } else {
                  showToast(
                    sentOk
                      ? `Email uji Admin terkirim ke ${res.targetRecipient || 'Admin'}.`
                      : res.error || `Email uji Admin belum terkirim (${res.status}).`,
                    sentOk ? 'success' : 'error'
                  );
                }
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 text-xs font-semibold"
            >
              <Mail className="w-3.5 h-3.5" />
              Uji Email Admin
            </button>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Jika pengujian mengirim ke alamat Gmail yang sama dengan pemilik GAS dan sempat masuk folder Spam, klik <strong>Bukan spam</strong> sekali di Gmail agar pengirim dipercaya.
          </p>
        </div>

        {/* Sinkronisasi Antar Perangkat (Multi-Device) */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
            <div className="flex items-start gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-400 flex items-center justify-center shrink-0">
                <KeyRound className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white font-display">
                  Sinkronisasi Integrasi Antar Perangkat (Multi-Device)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                  Di deployment Vercel tanpa database tambahan, pengaturan di browser tersimpan secara lokal per perangkat.
                  Salin <strong>Kunci Sinkronisasi</strong> untuk memulihkan GAS, Spreadsheet, Drive, Midtrans &amp; seluruh pengaturan toko dalam 1 klik di perangkat lain—atau simpan cukup{' '}
                  <code className="font-mono font-semibold text-slate-700 dark:text-slate-300">GAS_WEB_APP_URL</code> &amp;{' '}
                  <code className="font-mono font-semibold text-slate-700 dark:text-slate-300">GAS_SHARED_SECRET</code> di Environment Vercel agar otomatis aktif di semua perangkat &amp; seluruh pembeli.
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3 bg-slate-50/60 dark:bg-slate-950/40">
              <div className="text-xs font-bold text-slate-900 dark:text-white">
                1. Ekspor dari Perangkat Ini
              </div>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                Buat satu token konfigurasi untuk disalin dan ditempel ke browser, laptop, atau HP lain saat Anda login sebagai Admin.
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleExportSyncKey()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 dark:bg-blue-700 hover:bg-slate-800 dark:hover:bg-blue-800 text-white text-xs font-semibold disabled:opacity-50"
              >
                <Copy className="w-3.5 h-3.5" />
                Buat &amp; Salin Kunci Sinkronisasi
              </button>

              {syncKeyExported && (
                <div className="space-y-1.5 pt-1">
                  <div className="flex items-center gap-1.5">
                    <div className="relative flex-1">
                      <input
                        type={showSyncKey ? 'text' : 'password'}
                        readOnly
                        value={syncKeyExported}
                        className="w-full pr-9 pl-3 py-2 text-[11px] font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200"
                      />
                      <button
                        type="button"
                        onClick={() => setShowSyncKey((v) => !v)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                        aria-label="Tampilkan kunci sinkronisasi"
                      >
                        {showSyncKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(syncKeyExported);
                        showToast('Kunci Sinkronisasi disalin.', 'success');
                      }}
                      className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                      title="Salin kunci"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <p className="text-[10px] text-amber-600 dark:text-amber-400">
                    Jaga kerahasiaan kunci ini karena memuat kredensial penghubung GAS toko Anda.
                  </p>
                </div>
              )}
            </div>

            <form
              onSubmit={handleImportSyncKey}
              className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3 bg-slate-50/60 dark:bg-slate-950/40"
            >
              <div className="text-xs font-bold text-slate-900 dark:text-white">
                2. Pulihkan di Perangkat Baru
              </div>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                Tempelkan Kunci Sinkronisasi (<code className="font-mono">JLK1....</code>) dari perangkat sebelumnya untuk langsung menghubungkan semua integrasi.
              </p>
              <input
                type="password"
                value={syncKeyImportInput}
                onChange={(e) => setSyncKeyImportInput(e.target.value)}
                placeholder="Tempel Kunci Sinkronisasi (JLK1....)"
                className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              <button
                type="submit"
                disabled={busy || !syncKeyImportInput.trim()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Pulihkan Semua Integrasi
              </button>
            </form>
          </div>
        </div>
      </div>
    );
  }

  if (tab === 'gas-scripts') {
    const activeScript =
      GAS_SCRIPT_FILES.find((item) => item.fileName === activeGasScriptName) || GAS_SCRIPT_FILES[0];
    const isCopied = copiedGasScriptName === activeScript.fileName;
    const handleCopyScript = async () => {
      try {
        await navigator.clipboard?.writeText(activeScript.code);
        setCopiedGasScriptName(activeScript.fileName);
        showToast(`Kode ${activeScript.fileName} disalin ke clipboard.`, 'success');
        window.setTimeout(() => {
          setCopiedGasScriptName((prev) => (prev === activeScript.fileName ? null : prev));
        }, 2000);
      } catch {
        showToast('Gagal menyalin ke clipboard.', 'error');
      }
    };
    const handleDownloadScript = () => {
      const blob = new Blob([activeScript.code], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = activeScript.fileName;
      a.click();
      URL.revokeObjectURL(url);
    };

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white font-display">
              Kode Lengkap Integrasi Google Apps Script (GAS)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Selalu sinkron otomatis dengan versi terbaru aplikasi (Batch Read, CacheService, Single-Row Upsert, Email CID &amp; Drive Bridge).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onNavigateTab && (
              <button
                type="button"
                onClick={() => onNavigateTab('integrations')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                Atur URL &amp; Secret GAS
              </button>
            )}
            <a
              href="https://script.google.com"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold"
            >
              Buka Google Apps Script <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>

        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold text-slate-900 dark:text-white">
              Panduan Pemasangan &amp; Update Google Apps Script:
            </span>
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold border ${
                gasView?.configured
                  ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-900'
                  : 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-900'
              }`}
            >
              {gasView?.configured ? <CheckCircle2 className="w-3 h-3" /> : <AlertCircle className="w-3 h-3" />}
              {gasView?.configured ? 'Web App GAS Sudah Terpasang' : 'Atur Web App URL di Menu Integrasi Google'}
            </span>
          </div>
          <ol className="list-decimal pl-4 space-y-1.5">
            <li>
              Buka <strong>script.google.com</strong> lalu buat 6 file script sesuai nama tab di bawah (di editor GAS, masukkan nama tanpa akhiran <code>.gs</code>: <code>Code</code>, <code>Config</code>, <code>WorkspaceBridge</code>, <code>EmailService</code>, <code>EmailTemplates</code>, <code>BillingScheduler</code>).
            </li>
            <li>
              Buka <strong>Project Settings → Script Properties</strong> dan pastikan properti berikut terisi:
              <ul className="list-disc pl-5 mt-1 space-y-0.5 font-mono text-[11px]">
                <li>SHARED_SECRET = samakan dengan GAS Shared Secret pada menu Integrasi Google</li>
                <li>APP_URL = {typeof window !== 'undefined' ? window.location.origin : 'https://jalenkuindonesia.vercel.app'}</li>
                <li>VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT = otomatis terisi oleh sistem saat kunci VAPID disinkronkan dari Pengaturan Aplikasi</li>
              </ul>
            </li>
            <li>
              Jalankan fungsi <code className="font-mono font-semibold">setupDatabase</code> sekali di <code>Code.gs</code> untuk otorisasi izin Gmail/MailApp, Sheets &amp; Drive. Jika muncul error <code>Access denied: DriveApp.</code> saat mengunggah gambar, jalankan ulang <code>setupDatabase</code> → klik <strong>Review Permissions → Allow</strong>, lalu perbarui deployment Web App.
            </li>
            <li>
              Klik <strong>Deploy → Manage deployments → Edit (ikon pensil) → Version: New version → Deploy</strong> dengan pengaturan <em>Execute as: Me</em> dan <em>Who has access: Anyone</em>.
            </li>
          </ol>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {GAS_SCRIPT_FILES.map((item) => {
                const selected = item.fileName === activeScript.fileName;
                return (
                  <button
                    key={item.fileName}
                    type="button"
                    onClick={() => setActiveGasScriptName(item.fileName)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold font-mono transition-colors ${
                      selected
                        ? 'bg-blue-700 text-white shadow-xs'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    {item.fileName}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleDownloadScript}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <Download className="w-3.5 h-3.5" />
                Unduh {activeScript.fileName}
              </button>
              <button
                type="button"
                onClick={() => void handleCopyScript()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-slate-900 dark:bg-blue-700 hover:bg-slate-800 dark:hover:bg-blue-800 text-white text-xs font-semibold"
              >
                {isCopied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                {isCopied ? 'Tersalin!' : `Salin ${activeScript.fileName}`}
              </button>
            </div>
          </div>

          <div className="text-xs text-slate-500 dark:text-slate-400">
            <span className="font-semibold text-slate-700 dark:text-slate-200">{activeScript.fileName}:</span>{' '}
            {activeScript.description}
          </div>

          <div className="rounded-xl overflow-hidden border border-slate-800 bg-slate-950">
            <div className="flex items-center justify-between px-4 py-2 bg-slate-900 border-b border-slate-800 text-[11px] font-mono text-slate-400">
              <span>{activeScript.fileName} ({activeScript.code.split('\n').length} baris)</span>
              <span>Nama file di GAS Editor: {activeScript.scriptName}</span>
            </div>
            <pre className="p-4 text-[11px] leading-relaxed font-mono text-slate-100 overflow-x-auto max-h-[540px] overflow-y-auto select-all">
              {activeScript.code}
            </pre>
          </div>
        </div>
      </div>
    );
  }

  if (tab === 'logs') {
    const exportLogsExcel = async () => {
      await downloadExcelWorkbook({
        fileName: `log-aktivitas-admin-${getWibFileDate()}.xlsx`,
        sheets: [
          {
            sheetName: 'Log Aktivitas',
            title: 'JALENKU INDONESIA — LOG AKTIVITAS ADMIN (AUDIT TRAIL)',
            subtitle: `Diekspor pada ${getWibStampLabel()} · Total Log: ${logs.length}`,
            columns: [
              { header: 'ID Log', key: 'id', width: 18 },
              { header: 'Waktu', key: 'waktu', width: 22 },
              { header: 'Admin UID', key: 'uid', width: 24 },
              { header: 'Aktivitas', key: 'aktivitas', width: 28 },
              { header: 'Detail', key: 'detail', width: 46 },
            ],
            rows: logs.map((l) => ({
              id: l.log_id,
              waktu: formatDateId(l.waktu),
              uid: l.admin_uid,
              aktivitas: l.aktivitas,
              detail: l.detail,
            })),
          },
        ],
      });
      showToast('File Excel Log Aktivitas (.xlsx) berhasil diunduh.', 'success');
    };

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-bold text-slate-900 dark:text-white font-display">Log Aktivitas Admin (Audit Trail)</h2>
          <div className="flex flex-wrap items-center gap-2">
            {logs.length > 0 && (
              <button
                type="button"
                onClick={async () => {
                  const ok = await confirmAction({
                    title: 'Bersihkan Semua Log Aktivitas?',
                    message: `Seluruh catatan log aktivitas (${logs.length} baris) akan dihapus permanen dari Google Sheets.`,
                    danger: true,
                    confirmLabel: 'Hapus Semua Log',
                  });
                  if (!ok) return;
                  try {
                    await apiRequest('/api/admin/logs', { method: 'DELETE' });
                    invalidateAdminCache('/api/admin/settings');
                    showToast('Seluruh log aktivitas dihapus.', 'success');
                    void loadData(true);
                  } catch (err) {
                    showToast(err instanceof Error ? err.message : 'Gagal membersihkan log aktivitas', 'error');
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-rose-200 dark:border-rose-900/60 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 text-xs font-semibold"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Hapus Semua Log
              </button>
            )}
            <button
              type="button"
              onClick={() => void exportLogsExcel()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-sm"
            >
              <Download className="w-4 h-4" />
              Unduh Excel (.xlsx)
            </button>
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                <th className="p-4">Waktu</th>
                <th className="p-4">Admin UID</th>
                <th className="p-4">Aktivitas</th>
                <th className="p-4">Detail</th>
                <th className="p-4 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {logs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-8 text-center text-xs text-slate-500">Belum ada log aktivitas.</td>
                </tr>
              ) : (
                logs.map((l) => (
                  <tr key={l.log_id}>
                    <td className="p-4 text-xs text-slate-500">{formatDateId(l.waktu)}</td>
                    <td className="p-4 font-mono text-xs">{l.admin_uid}</td>
                    <td className="p-4 text-xs font-semibold">{l.aktivitas}</td>
                    <td className="p-4 text-xs">{l.detail}</td>
                    <td className="p-4 text-right">
                      <button
                        type="button"
                        title="Hapus log"
                        onClick={async () => {
                          const ok = await confirmAction({
                            title: 'Hapus Log Aktivitas?',
                            message: `Log "${l.aktivitas}" akan dihapus dari riwayat audit.`,
                            danger: true,
                            confirmLabel: 'Hapus',
                          });
                          if (!ok) return;
                          try {
                            await apiRequest(`/api/admin/logs/${encodeURIComponent(l.log_id)}`, {
                              method: 'DELETE',
                            });
                            invalidateAdminCache('/api/admin/settings');
                            showToast('Log aktivitas dihapus.', 'success');
                            void loadData(true);
                          } catch (err) {
                            showToast(err instanceof Error ? err.message : 'Gagal menghapus log', 'error');
                          }
                        }}
                        className="p-1.5 text-slate-400 hover:text-rose-600"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  // tab === 'app-settings'
  const webhookUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/api/payments/midtrans-notification` : '/api/payments/midtrans-notification';

  return (
    <div className="space-y-6">
      {confirmationModalEl}
      <h2 className="text-lg font-bold text-slate-900 dark:text-white font-display">
        Pengaturan Aplikasi, Status Toko &amp; Payment Gateway
      </h2>

      {/* Store Status & Device Bilah Status Push Notification Panel */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-400 flex items-center justify-center shrink-0">
              <BellRing className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white font-display">
                Status Toko &amp; Notifikasi Bilah Status Perangkat (Web Push + GAS)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Kirim popup notifikasi langsung ke bilah status HP atau desktop saat toko dibuka, ramai, tutup, maintenance, atau pengumuman khusus. Tersinkron dengan sheet <span className="font-mono">Push_Subscriptions</span> &amp; webhook GAS.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={pushBusy}
            onClick={() => void handleTestDevicePush()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/50 text-xs font-semibold text-[#033EDD] dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/60 disabled:opacity-50"
          >
            <Smartphone className="w-3.5 h-3.5" />
            Uji Notif ke Perangkat Ini
          </button>
        </div>

        <PushNotificationButton
          variant="banner"
          label="Aktifkan Notifikasi Bilah Status di Perangkat Admin Ini"
        />

        <form onSubmit={handleSaveStoreStatus} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-2">
              Pilih Status Operasional Toko Saat Ini
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
              {[
                {
                  id: 'BUKA' as StoreStatus,
                  title: 'Toko Buka',
                  desc: 'Pelanggan bebas order dan layanan berjalan normal.',
                  icon: Store,
                  activeClass: 'border-emerald-600 bg-emerald-50/70 dark:bg-emerald-950/40',
                  dotClass: 'bg-emerald-500',
                },
                {
                  id: 'SIBUK' as StoreStatus,
                  title: 'Antrean Ramai',
                  desc: 'Toko tetap buka dengan info estimasi proses sedikit lebih lama.',
                  icon: Radio,
                  activeClass: 'border-amber-500 bg-amber-50/70 dark:bg-amber-950/40',
                  dotClass: 'bg-amber-500',
                },
                {
                  id: 'TUTUP' as StoreStatus,
                  title: 'Toko Tutup',
                  desc: 'Etalase menampilkan status tutup sementara sampai admin buka lagi.',
                  icon: AlertCircle,
                  activeClass: 'border-rose-500 bg-rose-50/70 dark:bg-rose-950/40',
                  dotClass: 'bg-rose-500',
                },
                {
                  id: 'MAINTENANCE' as StoreStatus,
                  title: 'Maintenance',
                  desc: 'Mengunci halaman toko untuk pengunjung sambil menampilkan info update.',
                  icon: Wrench,
                  activeClass: 'border-rose-600 bg-rose-50/80 dark:bg-rose-950/50',
                  dotClass: 'bg-rose-600',
                },
              ].map((opt) => {
                const selected = storeStatusInput === opt.id;
                const IconComp = opt.icon;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setStoreStatusInput(opt.id)}
                    className={`p-3.5 rounded-xl border text-left transition-colors ${
                      selected
                        ? opt.activeClass
                        : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white">
                        <IconComp className="w-3.5 h-3.5 shrink-0" />
                        {opt.title}
                      </span>
                      <span
                        className={`w-2.5 h-2.5 rounded-full ${
                          selected ? opt.dotClass : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      />
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1.5 leading-snug">
                      {opt.desc}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
            <div className="md:col-span-2">
              <label className="block text-xs font-medium mb-1">
                Pesan / Catatan Status untuk Popup &amp; Banner Toko (Opsional)
              </label>
              <input
                type="text"
                value={storeStatusNoteInput}
                onChange={(e) => setStoreStatusNoteInput(e.target.value)}
                placeholder="Contoh: Toko buka kembali hingga 22:00 WIB / Maintenance selesai estimasi 30 menit"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Target Perangkat Popup</label>
              <select
                value={statusAudience}
                onChange={(e) =>
                  setStatusAudience(e.target.value as 'all' | 'customers' | 'admins')
                }
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="all">Semua Perangkat Terdaftar ({pushDevices.length})</option>
                <option value="customers">Pelanggan &amp; Pengunjung</option>
                <option value="admins">Perangkat Admin Saja</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="flex items-center gap-2 text-xs font-semibold">
              <input
                type="checkbox"
                checked={notifyDevicesOnStatus}
                onChange={(e) => setNotifyDevicesOnStatus(e.target.checked)}
              />
              Kirim popup notifikasi ke bilah status HP/perangkat saat status disimpan
            </label>
            <button
              type="submit"
              disabled={pushBusy}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold disabled:opacity-60"
            >
              <Save className="w-4 h-4" />
              Simpan Status &amp; Kirim Notif
            </button>
          </div>
        </form>

        {/* Custom Broadcast & Registered Devices */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 pt-4 border-t border-slate-100 dark:border-slate-800">
          <form onSubmit={handleSendBroadcastPush} className="space-y-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/50 p-4">
            <div className="text-xs font-bold text-slate-900 dark:text-white">
              Kirim Pengumuman Popup Khusus (Jam Buka / Pembaruan / Maintenance / Promo)
            </div>
            <div className="flex flex-wrap gap-1.5">
              {[
                {
                  label: 'Jam Buka Toko',
                  title: 'JALENKU INDONESIA — Info Jam Buka Toko',
                  body: `Toko beroperasi pada jam ${settings.operational_hours || 'Senin – Minggu, 08:00 – 22:00 WIB'}. Silakan pesan kapan saja di jam operasional.`,
                },
                {
                  label: 'Info Pembaruan',
                  title: 'JALENKU INDONESIA — Info Pembaruan Layanan',
                  body: 'Sistem & katalog produk digital baru saja diperbarui dengan peningkatan kecepatan dan produk terbaru!',
                },
                {
                  label: 'Jadwal Maintenance',
                  title: 'JALENKU INDONESIA — Info Pemeliharaan Sistem',
                  body: 'Akan dilakukan pemeliharaan sistem singkat untuk peningkatan performa. Transaksi dapat dilanjutkan setelah maintenance selesai.',
                },
                {
                  label: 'Promo Voucher',
                  title: 'JALENKU INDONESIA — Promo Spesial Hari Ini!',
                  body: 'Jangan lewatkan potongan harga & penukaran poin voucher aktif di katalog produk digital kami.',
                },
              ].map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => {
                    setBroadcastTitle(preset.title);
                    setBroadcastBody(preset.body);
                  }}
                  className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:border-blue-500 hover:text-[#033EDD] dark:hover:text-blue-400 transition-colors"
                >
                  + {preset.label}
                </button>
              ))}
            </div>
            <input
              type="text"
              value={broadcastTitle}
              onChange={(e) => setBroadcastTitle(e.target.value)}
              placeholder="Judul popup (misal: Info Pembaruan / Jam Buka Toko / Promo)"
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <textarea
              rows={2}
              value={broadcastBody}
              onChange={(e) => setBroadcastBody(e.target.value)}
              placeholder="Isi pesan yang tampil di bilah status HP pelanggan..."
              className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <p className="text-[11px] text-slate-500">
              Push otomatis berjalan di latar belakang tanpa klik manual: saat jadwal jam buka/tutup toko berubah, pembayaran Midtrans terverifikasi, status pesanan diperbarui, tagihan terbit/jatuh tempo/terlambat, promo voucher baru aktif, maupun saat pengumuman disimpan. Perangkat yang pernah login tetap terhubung ke akunnya secara otomatis.
            </p>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <select
                value={broadcastAudience}
                onChange={(e) =>
                  setBroadcastAudience(e.target.value as 'all' | 'customers' | 'admins')
                }
                className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="all">Semua Perangkat</option>
                <option value="customers">Pelanggan &amp; Pengunjung</option>
                <option value="admins">Admin Saja</option>
              </select>
              <button
                type="submit"
                disabled={pushBusy}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#033EDD] hover:bg-[#022EA8] text-white text-xs font-semibold disabled:opacity-60"
              >
                <Send className="w-3.5 h-3.5" />
                Kirim Popup Broadcast
              </button>
            </div>
          </form>

          <div className="space-y-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/50 p-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-slate-900 dark:text-white">
                  Perangkat Terdaftar Notif ({pushDevices.length})
                </div>
                <div className="text-[11px] text-slate-500">
                  Menyimpan perangkat Android, Desktop &amp; iOS PWA di sheet <span className="font-mono">Push_Subscriptions</span>.
                </div>
              </div>
              <button
                type="button"
                onClick={() => void refreshPushDevicesList()}
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:text-blue-700"
                title="Muat ulang daftar perangkat"
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </div>

            {pushDevices.length === 0 ? (
              <p className="text-xs text-slate-500 py-4">
                Belum ada perangkat yang mengaktifkan izin notifikasi. Klik tombol lonceng di header atau tombol &ldquo;Uji Notif ke Perangkat Ini&rdquo;.
              </p>
            ) : (
              <div className="max-h-48 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800 pr-1">
                {pushDevices.map((d) => (
                  <div key={d.sub_id} className="py-2 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 dark:text-white truncate">
                        {d.device_label || 'Browser Device'}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">
                        {d.role} · {d.user_id} · {d.endpoint_host}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleDeletePushDevice(d.sub_id, d.device_label)}
                      className="p-1.5 text-slate-400 hover:text-rose-600 shrink-0"
                      title="Hapus perangkat"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <p className="text-[11px] text-slate-500 leading-relaxed">
              Tips: Di iPhone/iPad (iOS 16.4+), pengunjung perlu memilih <strong>Bagikan → Tambah ke Layar Utama</strong> agar popup muncul di bilah status iOS. Di menu <strong>Kode Skrip GAS</strong> juga tersedia fungsi <span className="font-mono">notifyStoreStatusToDevices</span> untuk trigger otomatis langsung dari Google Apps Script.
            </p>
          </div>
        </div>

        {/* VAPID Keys Sync to GAS & Copy for Vercel Env */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[#033EDD] dark:text-blue-400 shrink-0" />
              <div>
                <div className="text-xs font-bold text-slate-900 dark:text-white">
                  Kunci VAPID Web Push (Tersimpan di GAS Script Properties &amp; Siap Salin ke Vercel)
                </div>
                <div className="text-[11px] text-slate-500">
                  {vapidInfo?.gasSynced
                    ? 'Sudah tersimpan di Script Properties GAS & sheet Settings.'
                    : vapidInfo?.gasConfigured
                      ? 'Klik "Simpan & Sinkronkan ke GAS" untuk menulis kunci ke Script Properties GAS.'
                      : 'Tersimpan di server/Spreadsheet. Hubungkan GAS lalu klik sinkronkan untuk menyimpannya di GAS.'}
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={vapidBusy || !vapidInfo}
                onClick={() => void handleCopyVercelVapidEnv()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-blue-200 dark:border-blue-800 bg-white dark:bg-slate-900 text-xs font-semibold text-[#033EDD] dark:text-blue-300 hover:bg-blue-50 disabled:opacity-50"
              >
                <Copy className="w-3.5 h-3.5" />
                Salin Env Vercel
              </button>
              <button
                type="button"
                disabled={vapidBusy}
                onClick={() => void handleSyncVapidToGas(false)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#033EDD] hover:bg-[#022EA8] text-white text-xs font-semibold disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${vapidBusy ? 'animate-spin' : ''}`} />
                Simpan &amp; Sinkronkan ke GAS
              </button>
              <button
                type="button"
                disabled={vapidBusy}
                onClick={() => void handleSyncVapidToGas(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 disabled:opacity-50"
              >
                Buat Kunci Baru
              </button>
            </div>
          </div>

          {vapidInfo && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  VAPID_PUBLIC_KEY
                </label>
                <input
                  type="text"
                  readOnly
                  value={vapidInfo.publicKey}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-[11px]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  VAPID_PRIVATE_KEY
                </label>
                <div className="flex items-center gap-1">
                  <input
                    type={showVapidPrivate ? 'text' : 'password'}
                    readOnly
                    value={vapidInfo.privateKey}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-[11px]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowVapidPrivate((v) => !v)}
                    aria-label="Tampilkan atau sembunyikan private key"
                    className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-500 hover:text-slate-900 dark:hover:text-white shrink-0"
                  >
                    {showVapidPrivate ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  VAPID_SUBJECT
                </label>
                <input
                  type="text"
                  value={vapidSubjectInput}
                  onChange={(e) => setVapidSubjectInput(e.target.value)}
                  placeholder="mailto:admin@jalenku.id"
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono text-[11px]"
                />
              </div>
            </div>
          )}
        </div>
      </div>

      <form onSubmit={handleSaveSettings} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
        <div className="border-b border-slate-100 dark:border-slate-800 pb-3">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white font-display">
            Identitas &amp; Tampilan Toko
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Atur nama toko, kontak admin, logo, dan teks pengumuman di bagian atas aplikasi.
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium mb-1">Nama Aplikasi</label>
            <input
              type="text"
              value={settings.app_name || ''}
              onChange={(e) => setSettings({ ...settings, app_name: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Tagline</label>
            <input
              type="text"
              value={settings.tagline || ''}
              onChange={(e) => setSettings({ ...settings, tagline: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Email Admin</label>
            <input
              type="email"
              value={settings.email_admin || ''}
              onChange={(e) => setSettings({ ...settings, email_admin: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            {(!settings.email_admin || settings.email_admin.trim().toLowerCase() === 'admin@jalenku.id') && (
              <p className="mt-1 text-[11px] text-amber-600 dark:text-amber-400">
                Masih memakai alamat bawaan <span className="font-mono">admin@jalenku.id</span>. Ganti ke alamat Gmail aktif Anda agar notifikasi Admin masuk ke kotak masuk Anda.
              </p>
            )}
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Nomor WhatsApp Admin</label>
            <input
              type="text"
              value={settings.whatsapp_admin || ''}
              onChange={(e) => setSettings({ ...settings, whatsapp_admin: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
          <div>
            <label className="block text-xs font-medium mb-1">URL Logo Toko</label>
            <input
              type="text"
              value={settings.logo_url || ''}
              onChange={(e) => setSettings({ ...settings, logo_url: e.target.value })}
              placeholder="/assets/aistudio/Jalenku_Chat_Bubble_Logo_fa183cd9.png"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
            />
          </div>
          <div className="flex items-center gap-3 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
            <StoreLogo src={settings.logo_url} alt={settings.app_name || 'JALENKU'} size="lg" />
            <div className="text-xs text-slate-600 dark:text-slate-300">
              Pratinjau Logo Toko (Logo Bawaan Aplikasi)
            </div>
          </div>
        </div>
        <div>
          <label className="block text-xs font-medium mb-1">Pengumuman Toko (Running Text Atas)</label>
          <input
            type="text"
            value={settings.announcement ?? ''}
            onChange={(e) => setSettings({ ...settings, announcement: e.target.value })}
            placeholder="Selamat datang di JALENKU INDONESIA! Belanja produk digital favoritmu dengan harga terjangkau, proses terverifikasi, dan konfirmasi admin cepat."
            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
          />
        </div>
        <div>
          <label className="block text-xs font-medium mb-1">Jam Operasional Layanan</label>
          <input
            type="text"
            value={settings.operational_hours ?? ''}
            onChange={(e) => setSettings({ ...settings, operational_hours: e.target.value })}
            placeholder="Senin – Minggu, 08:00 – 22:00 WIB"
            className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
          />
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            Status Toko Buka / Toko Tutup pada running text otomatis menyesuaikan hari &amp; jam operasional ini (WIB).
          </p>
        </div>

        {/* Percentage-based Admin / Service Fee Setting */}
        <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <label htmlFor="admin-fee-percent-input" className="block text-xs font-bold text-slate-900 dark:text-white">
                Biaya Admin / Layanan (% dari Harga Produk)
              </label>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                Diterapkan dan diakumulasikan otomatis ke total pembelian setiap produk saat checkout. Isi 0 jika tanpa biaya admin.
              </p>
            </div>
            <span className="px-2.5 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 text-xs font-bold text-[#033EDD] dark:text-blue-300 tabular-nums">
              Aktif: {formatAdminFeePercentLabel(normalizeAdminFeePercent(settings.admin_fee_percent))}
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
            <div className="relative">
              <input
                id="admin-fee-percent-input"
                type="number"
                min="0"
                max="100"
                step="0.1"
                value={settings.admin_fee_percent ?? '0'}
                onChange={(e) => setSettings({ ...settings, admin_fee_percent: e.target.value })}
                placeholder="0"
                className="w-full pr-9 pl-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 tabular-nums"
              />
              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">%</span>
            </div>
            <div className="text-xs text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 tabular-nums">
              {(() => {
                const pct = normalizeAdminFeePercent(settings.admin_fee_percent);
                const sampleBase = 100000;
                const sampleFee = calculateAdminFee(sampleBase, pct);
                return pct > 0 ? (
                  <>
                    Simulasi produk {formatRupiah(sampleBase)} + {formatAdminFeePercentLabel(pct)} (
                    <strong className="text-[#033EDD] dark:text-blue-300">{formatRupiah(sampleFee)}</strong>) ={' '}
                    <strong className="text-slate-900 dark:text-white">{formatRupiah(sampleBase + sampleFee)}</strong>
                  </>
                ) : (
                  'Simulasi: Tidak ada tambahan biaya layanan (0%).'
                );
              })()}
            </div>
          </div>
        </div>

        {/* Midtrans Pass-Through Fee Settings */}
        <div className="p-4 rounded-xl bg-blue-50/60 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800/60 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-xs font-bold text-[#041954] dark:text-white">
                Biaya Admin Midtrans Otomatis (Dibebankan ke Pembeli)
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                Saat aktif, potongan Midtrans (MDR + PPN 11%) dihitung otomatis sesuai metode pembayaran yang dipilih agar dana bersih yang masuk ke Midtrans tetap utuh.
              </p>
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-bold text-[#033EDD] dark:text-blue-300 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.midtrans_pass_through_enabled !== 'false'}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    midtrans_pass_through_enabled: e.target.checked ? 'true' : 'false',
                  })
                }
              />
              Aktifkan Otomatis
            </label>
          </div>

          {settings.midtrans_pass_through_enabled !== 'false' && (() => {
            const feeCfg = getMidtransFeeConfigFromSettings(settings);
            return (
              <div className="space-y-3 pt-1">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      QRIS (% inkl. PPN)
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="50"
                      step="0.01"
                      value={settings.midtrans_fee_qris_percent ?? String(DEFAULT_MIDTRANS_FEE_CONFIG.qrisPercent)}
                      onChange={(e) => setSettings({ ...settings, midtrans_fee_qris_percent: e.target.value })}
                      className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      Transfer Bank / VA (Rp inkl. PPN)
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="100000"
                      step="10"
                      value={settings.midtrans_fee_va_flat ?? String(DEFAULT_MIDTRANS_FEE_CONFIG.vaFlatFee)}
                      onChange={(e) => setSettings({ ...settings, midtrans_fee_va_flat: e.target.value })}
                      className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      GoPay / ShopeePay (% inkl. PPN)
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="50"
                      step="0.1"
                      value={settings.midtrans_fee_ewallet_percent ?? String(DEFAULT_MIDTRANS_FEE_CONFIG.ewalletPercent)}
                      onChange={(e) => setSettings({ ...settings, midtrans_fee_ewallet_percent: e.target.value })}
                      className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      Alfamart / Indomaret (Rp inkl. PPN)
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="100000"
                      step="10"
                      value={settings.midtrans_fee_cstore_flat ?? String(DEFAULT_MIDTRANS_FEE_CONFIG.cstoreFlatFee)}
                      onChange={(e) => setSettings({ ...settings, midtrans_fee_cstore_flat: e.target.value })}
                      className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      Kartu Kredit (% inkl. PPN 11%)
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="50"
                      step="0.001"
                      value={settings.midtrans_fee_cc_percent ?? String(DEFAULT_MIDTRANS_FEE_CONFIG.creditCardPercent)}
                      onChange={(e) => setSettings({ ...settings, midtrans_fee_cc_percent: e.target.value })}
                      className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                      Kartu Kredit Biaya Tetap (Rp inkl. PPN)
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="100000"
                      step="10"
                      value={settings.midtrans_fee_cc_flat ?? String(DEFAULT_MIDTRANS_FEE_CONFIG.creditCardFlatFee)}
                      onChange={(e) => setSettings({ ...settings, midtrans_fee_cc_flat: e.target.value })}
                      className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 tabular-nums"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300">
                  <span>
                    Aktif: QRIS {feeCfg.qrisPercent}% · VA {formatRupiah(feeCfg.vaFlatFee)} · E-Wallet {feeCfg.ewalletPercent}%
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setSettings({
                        ...settings,
                        midtrans_pass_through_enabled: 'true',
                        midtrans_fee_qris_percent: String(DEFAULT_MIDTRANS_FEE_CONFIG.qrisPercent),
                        midtrans_fee_va_flat: String(DEFAULT_MIDTRANS_FEE_CONFIG.vaFlatFee),
                        midtrans_fee_ewallet_percent: String(DEFAULT_MIDTRANS_FEE_CONFIG.ewalletPercent),
                        midtrans_fee_cstore_flat: String(DEFAULT_MIDTRANS_FEE_CONFIG.cstoreFlatFee),
                        midtrans_fee_cc_percent: String(DEFAULT_MIDTRANS_FEE_CONFIG.creditCardPercent),
                        midtrans_fee_cc_flat: String(DEFAULT_MIDTRANS_FEE_CONFIG.creditCardFlatFee),
                      })
                    }
                    className="text-xs font-semibold text-[#033EDD] dark:text-blue-400 hover:underline"
                  >
                    Reset ke Tarif Resmi Midtrans
                  </button>
                </div>
              </div>
            );
          })()}
        </div>

        <label className="flex items-center gap-2 text-xs font-semibold">
          <input
            type="checkbox"
            checked={settings.maintenance_mode === 'true'}
            onChange={(e) => setSettings({ ...settings, maintenance_mode: e.target.checked ? 'true' : 'false' })}
          />
          Aktifkan Mode Pemeliharaan (Maintenance Mode)
        </label>
        <button type="submit" className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold">
          <Save className="w-4 h-4" />
          Simpan Pengaturan Aplikasi
        </button>
      </form>

      {/* Midtrans Payment Gateway Configuration (Sandbox & Production) */}
      <form onSubmit={handleSaveMidtrans} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-400 flex items-center justify-center shrink-0">
              <CreditCard className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white font-display">
                Konfigurasi Midtrans Payment Gateway (Sandbox &amp; Production)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Simpan Client Key, Server Key, dan pilih mode aktif (Sandbox/Production) langsung di sini — otomatis berlaku untuk seluruh checkout &amp; webhook tanpa perlu Env Vercel.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold border ${
                midtransView?.isProduction
                  ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-900'
                  : 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-900'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              {midtransView?.isProduction ? 'Mode Aktif: PRODUCTION' : 'Mode Aktif: SANDBOX'}
            </span>
          </div>
        </div>

        {/* Mode Selector */}
        <div>
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-2">
            Pilih Mode Midtrans Aktif
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setMidtransMode('sandbox')}
              className={`p-3.5 rounded-xl border text-left transition-colors ${
                midtransMode === 'sandbox'
                  ? 'border-blue-700 bg-blue-50/70 dark:bg-blue-950/40'
                  : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-900 dark:text-white">
                  Mode Sandbox (Uji Coba)
                </span>
                <span
                  className={`w-3.5 h-3.5 rounded-full border-2 ${
                    midtransMode === 'sandbox'
                      ? 'border-blue-700 bg-blue-700'
                      : 'border-slate-300 dark:border-slate-600'
                  }`}
                />
              </div>
              <p className="text-[11px] text-slate-500 mt-1">
                Untuk pengujian transaksi menggunakan endpoint app.sandbox.midtrans.com atau simulasi preview.
              </p>
            </button>

            <button
              type="button"
              onClick={() => setMidtransMode('production')}
              className={`p-3.5 rounded-xl border text-left transition-colors ${
                midtransMode === 'production'
                  ? 'border-emerald-600 bg-emerald-50/70 dark:bg-emerald-950/40'
                  : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-900 dark:text-white">
                  Mode Production (Live)
                </span>
                <span
                  className={`w-3.5 h-3.5 rounded-full border-2 ${
                    midtransMode === 'production'
                      ? 'border-emerald-600 bg-emerald-600'
                      : 'border-slate-300 dark:border-slate-600'
                  }`}
                />
              </div>
              <p className="text-[11px] text-slate-500 mt-1">
                Untuk menerima pembayaran nyata pelanggan melalui app.midtrans.com (QRIS, VA, E-Wallet, Kartu).
              </p>
            </button>
          </div>
        </div>

        {/* Sandbox & Production Credential Panels */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Sandbox Panel */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/50 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-slate-900 dark:text-white">
                  Kredensial Mode Sandbox
                </div>
                <div className="text-[11px] text-slate-500">
                  Prefix key umumnya <span className="font-mono">SB-Mid-client-...</span> &amp; <span className="font-mono">SB-Mid-server-...</span>
                </div>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleTestMidtrans('sandbox')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
              >
                <Play className="w-3 h-3" />
                Uji Sandbox
              </button>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                Merchant ID Sandbox (Opsional)
              </label>
              <input
                type="text"
                value={sbxMerchantId}
                onChange={(e) => setSbxMerchantId(e.target.value)}
                placeholder="G000000000"
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                Client Key Sandbox
              </label>
              <input
                type="text"
                value={sbxClientKey}
                onChange={(e) => setSbxClientKey(e.target.value)}
                placeholder="SB-Mid-client-..."
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  Server Key Sandbox
                </label>
                {midtransView?.sandbox.hasServerKey && !clearSbxServerKey && (
                  <span className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
                    Tersimpan ({midtransView.sandbox.serverKeyMask})
                  </span>
                )}
              </div>
              <div className="relative flex items-center gap-1.5">
                <div className="relative flex-1">
                  <input
                    type={showSbxServerKey ? 'text' : 'password'}
                    value={sbxServerKey}
                    onChange={(e) => {
                      setSbxServerKey(e.target.value);
                      setClearSbxServerKey(false);
                    }}
                    placeholder={
                      midtransView?.sandbox.hasServerKey && !clearSbxServerKey
                        ? 'Biarkan kosong jika tidak ingin mengubah Server Key'
                        : 'SB-Mid-server-...'
                    }
                    autoComplete="new-password"
                    className="w-full pr-9 pl-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setShowSbxServerKey((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    aria-label="Tampilkan Server Key Sandbox"
                  >
                    {showSbxServerKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
                {midtransView?.sandbox.hasServerKey && !clearSbxServerKey && (
                  <button
                    type="button"
                    onClick={() => {
                      setClearSbxServerKey(true);
                      setSbxServerKey('');
                    }}
                    className="px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                  >
                    Reset
                  </button>
                )}
              </div>
              {clearSbxServerKey && (
                <p className="text-[10px] text-amber-600 mt-1">
                  Server Key Sandbox akan dikosongkan saat Anda klik Simpan.
                </p>
              )}
            </div>
          </div>

          {/* Production Panel */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/50 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-slate-900 dark:text-white">
                  Kredensial Mode Production
                </div>
                <div className="text-[11px] text-slate-500">
                  Prefix key umumnya <span className="font-mono">Mid-client-...</span> &amp; <span className="font-mono">Mid-server-...</span>
                </div>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleTestMidtrans('production')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50"
              >
                <Play className="w-3 h-3" />
                Uji Production
              </button>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                Merchant ID Production (Opsional)
              </label>
              <input
                type="text"
                value={prdMerchantId}
                onChange={(e) => setPrdMerchantId(e.target.value)}
                placeholder="G000000000"
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1">
                Client Key Production
              </label>
              <input
                type="text"
                value={prdClientKey}
                onChange={(e) => setPrdClientKey(e.target.value)}
                placeholder="Mid-client-..."
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  Server Key Production
                </label>
                {midtransView?.production.hasServerKey && !clearPrdServerKey && (
                  <span className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
                    Tersimpan ({midtransView.production.serverKeyMask})
                  </span>
                )}
              </div>
              <div className="relative flex items-center gap-1.5">
                <div className="relative flex-1">
                  <input
                    type={showPrdServerKey ? 'text' : 'password'}
                    value={prdServerKey}
                    onChange={(e) => {
                      setPrdServerKey(e.target.value);
                      setClearPrdServerKey(false);
                    }}
                    placeholder={
                      midtransView?.production.hasServerKey && !clearPrdServerKey
                        ? 'Biarkan kosong jika tidak ingin mengubah Server Key'
                        : 'Mid-server-...'
                    }
                    autoComplete="new-password"
                    className="w-full pr-9 pl-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPrdServerKey((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    aria-label="Tampilkan Server Key Production"
                  >
                    {showPrdServerKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
                {midtransView?.production.hasServerKey && !clearPrdServerKey && (
                  <button
                    type="button"
                    onClick={() => {
                      setClearPrdServerKey(true);
                      setPrdServerKey('');
                    }}
                    className="px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                  >
                    Reset
                  </button>
                )}
              </div>
              {clearPrdServerKey && (
                <p className="text-[10px] text-amber-600 mt-1">
                  Server Key Production akan dikosongkan saat Anda klik Simpan.
                </p>
              )}
            </div>
          </div>
        </div>

        {/* Webhook URL info */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
              Payment Notification URL (Tempel di Midtrans Dashboard &rarr; Settings &rarr; Payment)
            </div>
            <div className="text-xs font-mono text-blue-700 dark:text-blue-400 truncate mt-0.5">
              {webhookUrl}
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard?.writeText(webhookUrl);
              showToast('Notification URL disalin.', 'success');
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
          >
            <Copy className="w-3.5 h-3.5" />
            Salin URL
          </button>
        </div>

        {midtransTestRes && (
          <div
            className={`rounded-xl p-3.5 border text-xs flex items-center gap-2.5 ${
              midtransTestRes.ok
                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300'
                : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-300'
            }`}
          >
            {midtransTestRes.ok ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{midtransTestRes.message}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <p className="text-[11px] text-slate-500">
            Server Key disimpan aman di sisi server dan tidak pernah dikirim ulang ke browser.
          </p>
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold disabled:opacity-60"
          >
            <Save className="w-4 h-4" />
            {busy ? 'Menyimpan...' : 'Simpan Konfigurasi Midtrans'}
          </button>
        </div>
      </form>
    </div>
  );
}
