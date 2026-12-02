import React, { useCallback, useEffect, useRef, useState } from 'react';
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
  Sparkles,
  Download,
  LogOut,
  X,
  CreditCard,
  ShieldCheck,
  Copy,
  Eye,
  EyeOff,
} from 'lucide-react';
import {
  ApiError,
  apiRequest,
  formatDateId,
  formatRupiah,
  getAuthHeaders,
  setWorkspaceResourceHints,
} from '../../services/api';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { StoreLogo } from '../../components/StoreLogo';
import { GoogleWorkspaceButton } from '../../components/GoogleWorkspaceButton';
import {
  downloadExcelWorkbook,
  getWibFileDate,
  getWibStampLabel,
} from '../../utils/excelExport';
import type { AdminLogRecord, PointRecord, VoucherRecord } from '../../types';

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

interface WorkspaceBrowsePayload {
  userEmail?: string;
  userName?: string;
  spreadsheets: Array<{ id: string; name: string; modifiedTime?: string; webViewLink?: string }>;
  folders: Array<{ id: string; name: string; modifiedTime?: string; webViewLink?: string }>;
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

export function AdminSystemSection({
  tab,
}: {
  tab: 'points' | 'vouchers' | 'drive' | 'integrations' | 'app-settings' | 'logs';
}) {
  const {
    appConfig,
    refreshConfig,
    workspaceConnected,
    workspaceUserEmail,
    authBusy,
    connectGoogleWorkspace,
    disconnectGoogleWorkspace,
  } = useAuth();
  const { showToast } = useToast();

  const [vouchers, setVouchers] = useState<VoucherRecord[]>([]);
  const [points, setPoints] = useState<PointRecord[]>([]);
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [logs, setLogs] = useState<AdminLogRecord[]>([]);
  const [driveFiles, setDriveFiles] = useState<DriveFileItem[]>([]);

  const [workspaceStatus, setWorkspaceStatus] = useState<WorkspaceStatusPayload | null>(null);
  const [spreadsheetIdInput, setSpreadsheetIdInput] = useState('');
  const [rootFolderIdInput, setRootFolderIdInput] = useState('');
  const [browseData, setBrowseData] = useState<WorkspaceBrowsePayload | null>(null);
  const [browseOpen, setBrowseOpen] = useState(false);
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
  const connectFlowActiveRef = useRef(false);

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

  const loadData = useCallback(async () => {
    try {
      if (tab === 'points' || tab === 'vouchers') {
        const [vRes, sRes] = await Promise.all([
          apiRequest<{ vouchers: VoucherRecord[]; points: PointRecord[] }>('/api/admin/vouchers'),
          apiRequest<{ settings: Record<string, string> }>('/api/admin/settings'),
        ]);
        setVouchers(vRes.vouchers);
        setPoints(vRes.points);
        setSettings(sRes.settings);
      } else if (tab === 'drive') {
        const [dRes] = await Promise.all([
          apiRequest<{ files: DriveFileItem[] }>('/api/admin/drive/files'),
          loadWorkspaceStatus(true),
        ]);
        setDriveFiles(dRes.files);
      } else if (tab === 'integrations') {
        await loadWorkspaceStatus(true);
      } else if (tab === 'app-settings' || tab === 'logs') {
        const [sRes, mRes] = await Promise.all([
          apiRequest<{ settings: Record<string, string>; logs: AdminLogRecord[] }>('/api/admin/settings'),
          tab === 'app-settings'
            ? apiRequest<{ midtrans: MidtransConfigView }>('/api/admin/integrations/midtrans')
            : Promise.resolve(null),
        ]);
        setSettings(sRes.settings);
        setLogs(sRes.logs);
        if (mRes?.midtrans) {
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
        }
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memuat data sistem', 'error');
    }
  }, [tab, showToast, loadWorkspaceStatus]);

  useEffect(() => {
    if (connectFlowActiveRef.current) return;
    loadData();
  }, [loadData, workspaceConnected]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiRequest('/api/admin/settings', {
      method: 'PUT',
      body: JSON.stringify({ settings }),
    });
    await refreshConfig();
    showToast('Pengaturan aplikasi disimpan.', 'success');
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
      const apiErr = err instanceof ApiError ? err : null;
      const code = apiErr?.code || (err as { code?: string })?.code || '';
      if (
        code === 'WORKSPACE_TOKEN_EXPIRED' ||
        code === 'WORKSPACE_TOKEN_MISSING' ||
        code === 'WORKSPACE_INSUFFICIENT_SCOPE'
      ) {
        disconnectGoogleWorkspace();
      }
      showToast(err instanceof Error ? err.message : fallback, 'error');
    },
    [disconnectGoogleWorkspace, showToast]
  );

  const handleConnectWorkspace = async () => {
    connectFlowActiveRef.current = true;
    try {
      const currentSheet = spreadsheetIdInput.trim();
      const currentFolder = rootFolderIdInput.trim();
      const hasConfiguredIds = Boolean(currentSheet || currentFolder);
      const wasIntentionallyCleared = Boolean(
        !hasConfiguredIds &&
          (workspaceStatus?.spreadsheetOverridden || workspaceStatus?.rootFolderOverridden)
      );

      await connectGoogleWorkspace();

      if (hasConfiguredIds || wasIntentionallyCleared) {
        const synced = await apiRequest<WorkspaceStatusPayload>('/api/admin/integrations/workspace-config', {
          method: 'PUT',
          body: JSON.stringify({
            spreadsheetId: currentSheet,
            rootFolderId: currentFolder,
          }),
        });
        setWorkspaceStatus(synced);
        setSpreadsheetIdInput(synced.spreadsheetId || '');
        setRootFolderIdInput(synced.rootFolderId || '');
        syncHintsFromStatus(synced);
        await refreshConfig();

        if (!hasConfiguredIds) {
          showToast(
            'Akun Google terhubung! Masukkan ID di form, klik "Pilih dari Drive", atau klik "Buat Otomatis Baru" untuk menautkan Spreadsheet & Drive.',
            'info'
          );
          return;
        }

        const sheetIssue = currentSheet && !synced.sheetsConnected ? synced.sheetsError : '';
        const driveIssue = currentFolder && !synced.driveConnected ? synced.driveError : '';
        if (sheetIssue || driveIssue) {
          showToast(sheetIssue || driveIssue || 'Sebagian koneksi Google perlu diperiksa.', 'error');
        } else {
          showToast(
            'Akun Google terhubung, 19 sheet & folder Drive berhasil diverifikasi dan siap digunakan!',
            'success'
          );
        }
        return;
      }

      let detected: {
        needsProvisioning: boolean;
        spreadsheetId: string;
        rootFolderId: string;
        sheetsFound: boolean;
        driveFound: boolean;
        sheetsConnected?: boolean;
        driveConnected?: boolean;
        sheetsError?: string;
        driveError?: string;
      } | null = null;

      try {
        detected = await apiRequest<{
          needsProvisioning: boolean;
          spreadsheetId: string;
          rootFolderId: string;
          sheetsFound: boolean;
          driveFound: boolean;
          sheetsConnected?: boolean;
          driveConnected?: boolean;
          sheetsError?: string;
          driveError?: string;
        }>('/api/admin/integrations/auto-detect', { method: 'POST' });
        setWorkspaceResourceHints(detected.spreadsheetId || null, detected.rootFolderId || null);
      } catch (detectErr) {
        const apiErr = detectErr instanceof ApiError ? detectErr : null;
        if (
          apiErr &&
          (apiErr.code === 'WORKSPACE_TOKEN_EXPIRED' ||
            apiErr.code === 'WORKSPACE_INSUFFICIENT_SCOPE' ||
            apiErr.code === 'GOOGLE_API_DISABLED' ||
            apiErr.status === 401 ||
            apiErr.status === 403)
        ) {
          handleWorkspaceFailure(detectErr, 'Gagal mengakses Google Drive & Sheets.');
          return;
        }
      }

      await refreshConfig();
      await loadWorkspaceStatus(true);
      if (tab === 'drive') {
        await loadData();
      }

      if (detected && !detected.needsProvisioning) {
        if (detected.sheetsConnected && detected.driveConnected) {
          showToast(
            'Akun Google terhubung! Folder Drive (6 subfolder) & Spreadsheet (19 sheet) otomatis terdeteksi dan siap digunakan.',
            'success'
          );
        } else {
          showToast(
            detected.sheetsError || detected.driveError || 'Akun Google terhubung, periksa izin resource Drive/Sheets.',
            'error'
          );
        }
      } else if (detected && detected.needsProvisioning) {
        setConfirmDialog({
          title: 'Buat Otomatis Folder Google Drive & Spreadsheet Toko?',
          description:
            'ID Spreadsheet atau Folder Drive belum diisi dan belum ditemukan di Google Drive Anda. Ingin membuat folder Drive (6 subfolder) & Spreadsheet (19 sheet) baru secara otomatis sekarang?',
          confirmLabel: 'Buat Sekarang',
          onConfirm: async () => {
            const provRes = await apiRequest<{
              spreadsheetId?: string;
              rootFolderId?: string;
            }>('/api/admin/integrations/provision-workspace', {
              method: 'POST',
              body: JSON.stringify({ createDrive: true, createSheets: true }),
            });
            setWorkspaceResourceHints(provRes.spreadsheetId || null, provRes.rootFolderId || null);
            showToast('Folder Drive & Spreadsheet 19 sheet berhasil dibuat dan ID-nya diisi ke form!', 'success');
            await refreshConfig();
            await loadWorkspaceStatus(true);
          },
        });
      } else {
        showToast('Akun Google Workspace (Sheets & Drive) berhasil dihubungkan.', 'success');
      }
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        return;
      }
      handleWorkspaceFailure(err, 'Gagal menghubungkan akun Google');
    } finally {
      connectFlowActiveRef.current = false;
    }
  };

  const handleBrowseWorkspace = async () => {
    setBusy(true);
    try {
      const res = await apiRequest<WorkspaceBrowsePayload>('/api/admin/integrations/workspace-browse');
      setBrowseData(res);
      setBrowseOpen(true);
    } catch (err) {
      handleWorkspaceFailure(err, 'Gagal menelusuri Google Drive');
    } finally {
      setBusy(false);
    }
  };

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
      } else if (!saved.hasWorkspaceToken && !saved.sheetsServiceAccount && !saved.driveServiceAccount) {
        showToast(
          'ID berhasil disimpan. Klik tombol "Sign in with Google" di panel Integrasi agar aplikasi terhubung & bisa menginisialisasi sheet/folder.',
          'info'
        );
      } else {
        const firstErr =
          (hasSheet && !saved.sheetsConnected ? saved.sheetsError : '') ||
          (hasFolder && !saved.driveConnected ? saved.driveError : '') ||
          'ID disimpan, namun gagal memverifikasi akses ke Google.';
        const errCode =
          (hasSheet && !saved.sheetsConnected ? saved.sheetsCode : '') ||
          (hasFolder && !saved.driveConnected ? saved.driveCode : '');
        if (
          errCode === 'WORKSPACE_TOKEN_EXPIRED' ||
          errCode === 'WORKSPACE_INSUFFICIENT_SCOPE'
        ) {
          disconnectGoogleWorkspace();
        }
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

  const handleResetWorkspaceIds = async () => {
    setBusy(true);
    try {
      const resetCfg = await apiRequest<WorkspaceStatusPayload>('/api/admin/integrations/workspace-config', {
        method: 'PUT',
        body: JSON.stringify({ resetToEnv: true }),
      });
      setWorkspaceResourceHints(null, null);
      setWorkspaceStatus(resetCfg);
      setSpreadsheetIdInput(resetCfg.spreadsheetId || '');
      setRootFolderIdInput(resetCfg.rootFolderId || '');
      await refreshConfig();
      await loadWorkspaceStatus(true);
      showToast('Konfigurasi ID dipulihkan dari Environment Variables Vercel/Server.', 'info');
    } catch (err) {
      handleWorkspaceFailure(err, 'Gagal memulihkan konfigurasi ID');
    } finally {
      setBusy(false);
    }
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
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {points.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-8 text-center text-xs text-slate-500">Belum ada mutasi poin.</td>
                </tr>
              ) : (
                points.map((p) => (
                  <tr key={p.point_id}>
                    <td className="p-4 text-xs">{formatDateId(p.tanggal)}</td>
                    <td className="p-4 font-mono text-xs">{p.user_id}</td>
                    <td className="p-4 text-xs font-semibold">{p.tipe}</td>
                    <td className="p-4 text-xs">{p.keterangan}</td>
                    <td className="p-4 text-right font-bold tabular-nums text-xs">{p.jumlah_poin}</td>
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
            showToast('Voucher disimpan.', 'success');
            loadData();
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
                      onClick={async () => {
                        await apiRequest(`/api/admin/vouchers/${v.voucher_id}`, { method: 'DELETE' });
                        loadData();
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
    const driveActive = Boolean(workspaceStatus?.driveConfigured || workspaceConnected);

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

        {!workspaceConnected && !workspaceStatus?.driveServiceAccount && (
          <div className="bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="text-xs font-bold text-slate-900 dark:text-white">
                Hubungkan Akun Google Drive Anda
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                Masuk dengan akun Google untuk langsung mengakses folder, mengunggah aset, dan mengelola file Google Drive toko Anda.
              </p>
            </div>
            <GoogleWorkspaceButton
              onClick={() => void handleConnectWorkspace()}
              disabled={authBusy}
              label={authBusy ? 'Menghubungkan...' : 'Sign in with Google'}
            />
          </div>
        )}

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
                : driveActive
                  ? 'Terhubung (Pilih / Buat Folder Root di tab Integrasi)'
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
                    <td className="p-4 text-xs font-semibold">{f.name}</td>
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
            ? `Terhubung: ${workspaceStatus.spreadsheetTitle} (${workspaceStatus.sheetCount ?? 19} sheet)`
            : 'Terhubung ke Google Spreadsheet'
          : workspaceStatus?.sheetsError
            ? workspaceStatus.sheetsError
            : workspaceStatus?.spreadsheetId
              ? 'ID tersimpan — klik "Sign in with Google" atau atur Service Account'
              : 'Klik "Sign in with Google" atau masukkan ID Spreadsheet di form',
      },
      {
        name: 'Google Drive API (Penyimpanan File)',
        ok: driveReady,
        detail: driveReady
          ? workspaceStatus?.rootFolderName
            ? `Terhubung: Folder "${workspaceStatus.rootFolderName}"`
            : 'Terhubung ke Folder Google Drive'
          : workspaceStatus?.driveError
            ? workspaceStatus.driveError
            : workspaceStatus?.rootFolderId
              ? 'ID tersimpan — klik "Sign in with Google" atau atur Service Account'
              : 'Klik "Sign in with Google" atau masukkan ID Folder Drive di form',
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
            ? 'Mode Production (Live) Aktif'
            : 'Mode Sandbox (Uji Coba) Aktif'
          : 'Mode Sandbox Preview — atur key di menu Pengaturan Aplikasi',
      },
      {
        name: 'Google Apps Script Email & Scheduler (WIB)',
        ok: integ?.gasConfigured,
        detail: integ?.gasConfigured
          ? 'Aktif via GAS MailApp (tanpa client_email)'
          : 'Menunggu GAS_WEB_APP_URL',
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
              {workspaceStatus?.sheetsServiceAccount || workspaceStatus?.driveServiceAccount ? (
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Service Account Aktif
                </span>
              ) : null}
              {workspaceConnected ? (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Google Terhubung{workspaceUserEmail ? `: ${workspaceUserEmail}` : ''}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      disconnectGoogleWorkspace();
                      showToast('Sesi izin Google Workspace diputus.', 'info');
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Putuskan
                  </button>
                </div>
              ) : (
                <GoogleWorkspaceButton
                  onClick={() => void handleConnectWorkspace()}
                  disabled={authBusy}
                  label={authBusy ? 'Menghubungkan...' : 'Sign in with Google'}
                />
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
                Nama variabel Vercel: <code className="font-mono font-semibold">GOOGLE_SPREADSHEET_ID</code>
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
                Nama variabel Vercel: <code className="font-mono font-semibold">GOOGLE_DRIVE_ROOT_FOLDER_ID</code>
              </p>
            </div>
          </div>

          {(spreadsheetIdInput.trim() || rootFolderIdInput.trim()) &&
            !workspaceConnected &&
            !(workspaceStatus?.sheetsServiceAccount && workspaceStatus?.driveServiceAccount) && (
              <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/30 p-3.5 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-100">
                <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <strong>ID sudah tersimpan, menunggu izin akses Google:</strong> klik tombol{' '}
                  <strong>Sign in with Google</strong> di pojok kanan atas panel ini agar aplikasi memiliki izin membaca &amp; menginisialisasi Spreadsheet serta Folder Drive Anda saat ini (atau lengkapi Service Account di Environment Variables Vercel).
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
              disabled={!workspaceConnected || busy}
              onClick={() =>
                setConfirmDialog({
                  title: 'Buat Otomatis Spreadsheet & Folder Drive Baru?',
                  description:
                    'Dengan izin Anda, aplikasi akan membuat folder baru "JALENKU INDONESIA" (6 subfolder) di Google Drive dan spreadsheet baru "JALENKU INDONESIA DATABASE" (19 sheet), lalu mengisi ID-nya ke form.',
                  confirmLabel: 'Buat Sekarang',
                  onConfirm: async () => {
                    const provRes = await apiRequest<{
                      spreadsheetId?: string;
                      rootFolderId?: string;
                    }>('/api/admin/integrations/provision-workspace', {
                      method: 'POST',
                      body: JSON.stringify({ createDrive: true, createSheets: true, forceNew: true }),
                    });
                    syncHintsFromStatus({
                      spreadsheetId: provRes.spreadsheetId || workspaceStatus?.spreadsheetId || null,
                      rootFolderId: provRes.rootFolderId || workspaceStatus?.rootFolderId || null,
                      spreadsheetOverridden: Boolean(provRes.spreadsheetId) || workspaceStatus?.spreadsheetOverridden,
                      rootFolderOverridden: Boolean(provRes.rootFolderId) || workspaceStatus?.rootFolderOverridden,
                    });
                    showToast('Spreadsheet 19 sheet dan Root Folder Drive baru berhasil dibuat & diisi ke form!', 'success');
                    await refreshConfig();
                    await loadWorkspaceStatus(true);
                  },
                })
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Buat Otomatis Baru
            </button>

            <button
              type="button"
              disabled={!workspaceConnected || busy}
              onClick={() => void handleBrowseWorkspace()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              Pilih dari Drive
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

            {(workspaceStatus?.envSpreadsheetIdSet || workspaceStatus?.envRootFolderIdSet) &&
              (workspaceStatus?.spreadsheetOverridden || workspaceStatus?.rootFolderOverridden) && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleResetWorkspaceIds()}
                  className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl text-xs font-semibold text-slate-500 hover:text-blue-600 dark:hover:text-blue-400"
                >
                  Pulihkan dari Env Vercel
                </button>
              )}
          </div>

          {(workspaceStatus?.spreadsheetId || workspaceStatus?.rootFolderId) && (
            <div className="rounded-xl border border-blue-200/80 dark:border-blue-900/50 bg-blue-50/60 dark:bg-blue-950/30 p-3.5 flex flex-col gap-2">
              <div className="text-[11px] font-semibold text-blue-900 dark:text-blue-200">
                Sinkronisasi Permanen Vercel: setelah menyimpan ID di form di atas, salin kedua ID berikut ke Vercel → Project Settings → Environment Variables (agar pelanggan publik &amp; webhook selalu membaca resource yang sama):
              </div>
              <div className="flex flex-wrap gap-2">
                {workspaceStatus.spreadsheetId && (
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(workspaceStatus.spreadsheetId);
                      showToast('GOOGLE_SPREADSHEET_ID disalin.', 'success');
                    }}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-800 text-[11px] font-mono text-slate-700 dark:text-slate-200 hover:bg-blue-50"
                  >
                    <Copy className="w-3 h-3 text-blue-600" />
                    GOOGLE_SPREADSHEET_ID: {workspaceStatus.spreadsheetId}
                  </button>
                )}
                {workspaceStatus.rootFolderId && (
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(workspaceStatus.rootFolderId);
                      showToast('GOOGLE_DRIVE_ROOT_FOLDER_ID disalin.', 'success');
                    }}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-800 text-[11px] font-mono text-slate-700 dark:text-slate-200 hover:bg-blue-50"
                  >
                    <Copy className="w-3 h-3 text-blue-600" />
                    GOOGLE_DRIVE_ROOT_FOLDER_ID: {workspaceStatus.rootFolderId}
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Drive Picker Browser */}
          {browseOpen && browseData && (
            <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-4">
              <div className="flex items-center justify-between">
                <div className="text-xs font-bold text-slate-900 dark:text-white">
                  Pilih Spreadsheet atau Folder Google Drive ({browseData.userEmail || 'Akun Google'})
                </div>
                <button
                  type="button"
                  onClick={() => setBrowseOpen(false)}
                  className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                >
                  Tutup Daftar
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="border border-slate-200 dark:border-slate-800 rounded-xl p-3 space-y-2 max-h-60 overflow-y-auto">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                    <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
                    Google Sheets ({browseData.spreadsheets.length})
                  </div>
                  {browseData.spreadsheets.length === 0 ? (
                    <div className="text-xs text-slate-500 py-2">Belum ada file Google Sheets.</div>
                  ) : (
                    browseData.spreadsheets.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() =>
                          setConfirmDialog({
                            title: `Gunakan Spreadsheet "${s.name}"?`,
                            description: `Aplikasi akan langsung menautkan "${s.name}" sebagai database Google Sheets toko Anda.`,
                            confirmLabel: 'Tautkan Spreadsheet',
                            onConfirm: async () => {
                              const cfgRes = await apiRequest<WorkspaceStatusPayload>(
                                '/api/admin/integrations/workspace-config',
                                {
                                  method: 'PUT',
                                  body: JSON.stringify({ spreadsheetId: s.id }),
                                }
                              );
                              syncHintsFromStatus({
                                spreadsheetId: cfgRes.spreadsheetId || s.id,
                                rootFolderId: cfgRes.rootFolderId ?? workspaceStatus?.rootFolderId ?? null,
                                spreadsheetOverridden: true,
                                rootFolderOverridden:
                                  cfgRes.rootFolderOverridden ?? workspaceStatus?.rootFolderOverridden,
                              });
                              await refreshConfig();
                              await loadWorkspaceStatus();
                              setBrowseOpen(false);
                              showToast(`Spreadsheet "${s.name}" berhasil ditautkan.`, 'success');
                            },
                          })
                        }
                        className="w-full text-left px-3 py-2 rounded-lg border border-slate-100 dark:border-slate-800 hover:border-blue-500 hover:bg-blue-50/50 dark:hover:bg-blue-950/30 transition-colors"
                      >
                        <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">{s.name}</div>
                        <div className="text-[10px] text-slate-500 truncate">Klik untuk menautkan otomatis</div>
                      </button>
                    ))
                  )}
                </div>

                <div className="border border-slate-200 dark:border-slate-800 rounded-xl p-3 space-y-2 max-h-60 overflow-y-auto">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                    <FolderOpen className="w-3.5 h-3.5 text-blue-600" />
                    Folder Google Drive ({browseData.folders.length})
                  </div>
                  {browseData.folders.length === 0 ? (
                    <div className="text-xs text-slate-500 py-2">Belum ada folder di Drive.</div>
                  ) : (
                    browseData.folders.map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() =>
                          setConfirmDialog({
                            title: `Gunakan Folder "${f.name}"?`,
                            description: `Aplikasi akan langsung menautkan folder "${f.name}" sebagai root folder penyimpanan Google Drive toko Anda.`,
                            confirmLabel: 'Tautkan Folder',
                            onConfirm: async () => {
                              const cfgRes = await apiRequest<WorkspaceStatusPayload>(
                                '/api/admin/integrations/workspace-config',
                                {
                                  method: 'PUT',
                                  body: JSON.stringify({ rootFolderId: f.id }),
                                }
                              );
                              syncHintsFromStatus({
                                spreadsheetId: cfgRes.spreadsheetId ?? workspaceStatus?.spreadsheetId ?? null,
                                rootFolderId: cfgRes.rootFolderId || f.id,
                                spreadsheetOverridden:
                                  cfgRes.spreadsheetOverridden ?? workspaceStatus?.spreadsheetOverridden,
                                rootFolderOverridden: true,
                              });
                              await refreshConfig();
                              await loadWorkspaceStatus();
                              setBrowseOpen(false);
                              showToast(`Folder "${f.name}" berhasil ditautkan.`, 'success');
                            },
                          })
                        }
                        className="w-full text-left px-3 py-2 rounded-lg border border-slate-100 dark:border-slate-800 hover:border-blue-500 hover:bg-blue-50/50 dark:hover:bg-blue-950/30 transition-colors"
                      >
                        <div className="text-xs font-semibold text-slate-900 dark:text-white truncate">{f.name}</div>
                        <div className="text-[10px] text-slate-500 truncate">Klik untuk menautkan otomatis</div>
                      </button>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}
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
              placeholder="Email penerima uji (kosongkan = email admin)"
              className="w-full sm:flex-1 sm:min-w-[240px] px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <button
              onClick={async () => {
                const res = await apiRequest<{ ok: boolean; status: string; error?: string }>(
                  '/api/admin/integrations/test-email',
                  {
                    method: 'POST',
                    body: JSON.stringify({ recipient: testEmailTarget }),
                  }
                );
                showToast(
                  res.ok ? `Email uji tercatat (${res.status}).` : res.error || 'Gagal',
                  res.ok ? 'success' : 'error'
                );
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 text-white text-xs font-semibold"
            >
              <Mail className="w-3.5 h-3.5" />
              Kirim Email Uji (TEST)
            </button>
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
          <button
            type="button"
            onClick={() => void exportLogsExcel()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-sm"
          >
            <Download className="w-4 h-4" />
            Unduh Excel (.xlsx)
          </button>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                <th className="p-4">Waktu</th>
                <th className="p-4">Admin UID</th>
                <th className="p-4">Aktivitas</th>
                <th className="p-4">Detail</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {logs.length === 0 ? (
                <tr>
                  <td colSpan={4} className="p-8 text-center text-xs text-slate-500">Belum ada log aktivitas.</td>
                </tr>
              ) : (
                logs.map((l) => (
                  <tr key={l.log_id}>
                    <td className="p-4 text-xs text-slate-500">{formatDateId(l.waktu)}</td>
                    <td className="p-4 font-mono text-xs">{l.admin_uid}</td>
                    <td className="p-4 text-xs font-semibold">{l.aktivitas}</td>
                    <td className="p-4 text-xs">{l.detail}</td>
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
        Pengaturan Aplikasi &amp; Payment Gateway
      </h2>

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
              Pratinjau Logo Toko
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
                Simpan kredensial mode Sandbox (uji coba) dan Production (live), lalu pilih mode aktif tanpa perlu mengubah kode.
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
