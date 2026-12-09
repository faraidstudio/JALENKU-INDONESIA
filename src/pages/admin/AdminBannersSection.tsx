import React, { useCallback, useEffect, useState } from 'react';
import {
  Plus,
  Trash2,
  Edit2,
  Save,
  Upload,
  RotateCcw,
  HardDrive,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Loader2,
  AlertCircle,
} from 'lucide-react';
import { apiRequest } from '../../services/api';
import { fetchAdminCached, invalidateAdminCache } from '../../services/adminCache';
import { invalidateStorefrontCache } from '../../services/storeCache';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { extractDriveFileId, resolveDisplayImageUrl } from '../../utils/imageUrl';
import type { BannerSlideRecord } from '../../types';

interface UploadedDriveFileMeta {
  id: string;
  name: string;
  url: string;
  mimeType: string;
  folder: string;
}

export function AdminBannersSection() {
  const { appConfig } = useAuth();
  const { showToast, confirmAction } = useToast();
  const [banners, setBanners] = useState<BannerSlideRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<Partial<BannerSlideRecord> | null>(null);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [previewErrors, setPreviewErrors] = useState<Record<string, boolean>>({});

  const loadBanners = useCallback(
    async (force = false) => {
      try {
        await fetchAdminCached<{ banners: BannerSlideRecord[] }>('/api/admin/banners', {
          force,
          onImmediate: (res) => {
            setBanners(res.banners || []);
            setLoading(false);
          },
          onFresh: (res) => {
            setBanners(res.banners || []);
            setLoading(false);
          },
        });
      } catch (err) {
        setLoading(false);
        showToast(err instanceof Error ? err.message : 'Gagal memuat daftar banner', 'error');
      }
    },
    [showToast]
  );

  useEffect(() => {
    void loadBanners();
  }, [loadBanners]);

  const handleUploadBannerImage = async (file: File) => {
    const isImage =
      /^image\//i.test(file.type) ||
      /\.(jpe?g|jfif|pjpeg|png|apng|webp|gif|bmp|avif|heic|heif|ico|cur|tiff?|svg|jxl)$/i.test(file.name);
    if (!isImage) {
      showToast(
        'File harus berupa gambar (JPG, PNG, WEBP, GIF, BMP, AVIF, HEIC, ICO, TIFF, SVG, dll.).',
        'error'
      );
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      showToast('Ukuran gambar maksimal 5 MB.', 'error');
      return;
    }
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('kind', 'banner');
      if (editing?.gambar) {
        fd.append('previousUrl', editing.gambar);
      }
      const res = await apiRequest<{ file: UploadedDriveFileMeta }>('/api/admin/upload-image', {
        method: 'POST',
        body: fd,
      });
      setEditing((prev) => ({
        ...prev,
        gambar: res.file.url,
        drive_file_id: res.file.id,
      }));
      showToast(`Gambar banner berhasil diunggah ke Google Drive (${res.file.name}).`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal mengunggah gambar banner ke Drive', 'error');
    } finally {
      setUploading(false);
    }
  };

  const handleSaveBanner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    if (!editing.title?.trim()) {
      showToast('Judul banner wajib diisi.', 'error');
      return;
    }
    if (!editing.gambar?.trim()) {
      showToast('Unggah gambar banner ke Google Drive terlebih dahulu.', 'error');
      return;
    }

    setSaving(true);
    try {
      await apiRequest('/api/admin/banners', {
        method: 'POST',
        body: JSON.stringify(editing),
      });
      invalidateStorefrontCache();
      invalidateAdminCache('/api/admin/banners');
      showToast('Banner slide berhasil disimpan.', 'success');
      setEditing(null);
      await loadBanners(true);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menyimpan banner slide', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (banner: BannerSlideRecord) => {
    try {
      await apiRequest('/api/admin/banners', {
        method: 'POST',
        body: JSON.stringify({
          ...banner,
          status: banner.status === 'AKTIF' ? 'NONAKTIF' : 'AKTIF',
        }),
      });
      invalidateStorefrontCache();
      invalidateAdminCache('/api/admin/banners');
      showToast(
        `Banner "${banner.title}" diubah menjadi ${banner.status === 'AKTIF' ? 'NONAKTIF' : 'AKTIF'}.`,
        'success'
      );
      await loadBanners(true);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal mengubah status banner', 'error');
    }
  };

  const handleDeleteBanner = async (banner: BannerSlideRecord) => {
    const hasDrive = Boolean(banner.drive_file_id || extractDriveFileId(banner.gambar));
    const ok = await confirmAction({
      title: 'Hapus Banner Slide?',
      message: hasDrive
        ? `Banner "${banner.title}" dan file gambarnya di Google Drive akan dihapus permanen.`
        : `Banner "${banner.title}" akan dihapus dari daftar slide beranda.`,
      danger: true,
      confirmLabel: 'Hapus Permanen',
    });
    if (!ok) return;
    try {
      await apiRequest(`/api/admin/banners/${encodeURIComponent(banner.banner_id)}`, {
        method: 'DELETE',
      });
      invalidateStorefrontCache();
      invalidateAdminCache('/api/admin/banners');
      showToast('Banner slide & file gambar Drive dihapus.', 'success');
      await loadBanners(true);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menghapus banner slide', 'error');
    }
  };

  const handleResetDefault = async () => {
    const ok = await confirmAction({
      title: 'Reset ke 5 Banner Bawaan?',
      message:
        'Semua slide saat ini akan diganti dengan 5 banner bawaan toko dan file gambar banner yang tersimpan di Google Drive akan ikut dibersihkan.',
      danger: true,
      confirmLabel: 'Reset Default',
    });
    if (!ok) return;
    try {
      await apiRequest('/api/admin/banners/reset', { method: 'POST' });
      invalidateStorefrontCache();
      invalidateAdminCache('/api/admin/banners');
      showToast('Banner beranda dikembalikan ke 5 slide bawaan.', 'success');
      await loadBanners(true);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal mereset banner default', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white font-display">
            Manajemen Banner Slide Beranda
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Unggah gambar banner (JPG, PNG, WEBP, GIF, AVIF, SVG, atau format gambar lainnya) ke Google Drive, atur urutan &amp; preview setiap slide. Saat banner diganti atau dihapus, file di Google Drive ikut terhapus otomatis.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleResetDefault()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset 5 Banner Default
          </button>
          <button
            type="button"
            onClick={() =>
              setEditing({
                eyebrow: 'Promo Spesial JALENKU',
                title: '',
                subtitle: '',
                alt: '',
                gambar: '',
                urutan: banners.length + 1,
                status: 'AKTIF',
              })
            }
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold"
          >
            <Plus className="w-4 h-4" />
            Tambah Banner Slide
          </button>
        </div>
      </div>

      {appConfig?.integrations?.storageMode === 'memory_preview' && (
        <div className="rounded-xl border border-amber-200 dark:border-amber-800/60 bg-amber-50 dark:bg-amber-950/30 p-3.5 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
          <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <div>
            <span className="font-bold">Mode Memori Preview Aktif:</span> Koneksi Google Sheets belum aktif di server ini, sehingga perubahan banner tidak akan bertahan saat server restart atau dibuka dari browser baru pada instance berbeda. Hubungkan Google Spreadsheet &amp; GAS di menu{' '}
            <span className="font-semibold">Integrasi Google</span> (serta isi <code className="font-mono">GAS_WEB_APP_URL</code> &amp; <code className="font-mono">GAS_SHARED_SECRET</code> di Environment hosting/Vercel bila men-deploy secara serverless).
          </div>
        </div>
      )}

      {editing && (
        <form
          onSubmit={handleSaveBanner}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-5"
        >
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {editing.banner_id ? `Edit / Ganti Banner (${editing.banner_id})` : 'Tambah Banner Slide Baru'}
            </h3>
            <span className="text-[11px] font-medium text-blue-700 dark:text-blue-400">
              Semua Format Gambar · Maks 5 MB · Google Drive
            </span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-7 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Judul Banner *</label>
                  <input
                    type="text"
                    required
                    placeholder="Contoh: Diskon Top Up Game Hingga 30%"
                    value={editing.title || ''}
                    onChange={(e) => setEditing({ ...editing, title: e.target.value })}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Label Atas (Eyebrow)</label>
                  <input
                    type="text"
                    placeholder="Marketplace Digital Resmi"
                    value={editing.eyebrow || ''}
                    onChange={(e) => setEditing({ ...editing, eyebrow: e.target.value })}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">Subjudul / Deskripsi Singkat</label>
                <textarea
                  rows={2}
                  placeholder="Keterangan singkat di atas banner beranda..."
                  value={editing.subtitle || ''}
                  onChange={(e) => setEditing({ ...editing, subtitle: e.target.value })}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Teks Alt Gambar</label>
                  <input
                    type="text"
                    placeholder="Deskripsi gambar"
                    value={editing.alt || ''}
                    onChange={(e) => setEditing({ ...editing, alt: e.target.value })}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Urutan Slide</label>
                  <input
                    type="number"
                    min={1}
                    value={editing.urutan || 1}
                    onChange={(e) => setEditing({ ...editing, urutan: Number(e.target.value) })}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Status</label>
                  <select
                    value={editing.status || 'AKTIF'}
                    onChange={(e) =>
                      setEditing({ ...editing, status: e.target.value as 'AKTIF' | 'NONAKTIF' })
                    }
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="AKTIF">AKTIF</option>
                    <option value="NONAKTIF">NONAKTIF</option>
                  </select>
                </div>
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-medium">
                  Unggah Gambar Banner (Semua Format ke Google Drive) *
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#033EDD] hover:bg-[#022EA8] text-white text-xs font-semibold cursor-pointer">
                    {uploading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Upload className="w-3.5 h-3.5" />
                    )}
                    {uploading
                      ? 'Mengunggah ke Drive...'
                      : editing.gambar
                        ? 'Ganti Gambar (Drive)'
                        : 'Pilih & Unggah Gambar ke Drive'}
                    <input
                      type="file"
                      accept="image/*,.jpg,.jpeg,.jfif,.png,.apng,.webp,.gif,.bmp,.avif,.heic,.heif,.ico,.tiff,.tif,.svg"
                      disabled={uploading}
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (file) void handleUploadBannerImage(file);
                      }}
                    />
                  </label>
                  <input
                    type="text"
                    placeholder="Atau URL gambar Google Drive / lokal..."
                    value={editing.gambar || ''}
                    onChange={(e) => setEditing({ ...editing, gambar: e.target.value })}
                    className="flex-1 min-w-[220px] px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                  />
                </div>
                {(editing.drive_file_id || extractDriveFileId(editing.gambar)) && (
                  <p className="inline-flex items-center gap-1.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                    <HardDrive className="w-3.5 h-3.5" />
                    Tersimpan di Google Drive (ID: {editing.drive_file_id || extractDriveFileId(editing.gambar)})
                  </p>
                )}
              </div>
            </div>

            {/* Live Hero Slide Preview */}
            <div className="lg:col-span-5 space-y-2">
              <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Preview Tampilan Banner Beranda (16:9)
              </div>
              <div className="relative aspect-[16/9] w-full rounded-xl overflow-hidden border border-slate-200 dark:border-blue-900/60 bg-gradient-to-br from-[#021244] via-[#07267D] to-[#033EDD]">
                {editing.gambar ? (
                  <img
                    src={resolveDisplayImageUrl(editing.gambar, 'w1200')}
                    alt={editing.alt || editing.title || 'Preview banner'}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center text-blue-200/80 gap-2 p-4 text-center">
                    <ImageIcon className="w-8 h-8" />
                    <span className="text-xs">Belum ada gambar diunggah</span>
                  </div>
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-[#020E36]/95 via-[#020E36]/35 to-transparent flex flex-col justify-end p-4">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[#FB923C]">
                    {editing.eyebrow || 'Promo Pilihan JALENKU'}
                  </div>
                  <div className="mt-0.5 text-sm font-bold text-white leading-snug line-clamp-1">
                    {editing.title || 'Judul Banner Slide'}
                  </div>
                  <div className="mt-0.5 text-[11px] text-blue-100/90 line-clamp-2">
                    {editing.subtitle || 'Subjudul keterangan banner akan tampil di sini.'}
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="submit"
              disabled={saving || uploading}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold disabled:opacity-60"
            >
              <Save className="w-3.5 h-3.5" />
              {saving ? 'Menyimpan...' : 'Simpan Banner Slide'}
            </button>
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium"
            >
              Batal
            </button>
          </div>
        </form>
      )}

      {/* Preview Cards of Uploaded Banners */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {Array.from({ length: 3 }).map((_, i) => (
            <div
              key={i}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden animate-pulse"
            >
              <div className="aspect-[16/9] bg-slate-200 dark:bg-slate-800" />
              <div className="p-4 space-y-2">
                <div className="h-4 bg-slate-200 dark:bg-slate-800 rounded w-2/3" />
                <div className="h-3 bg-slate-200 dark:bg-slate-800 rounded w-full" />
              </div>
            </div>
          ))}
        </div>
      ) : banners.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-3">
          <ImageIcon className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto" />
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
            Belum ada banner slide khusus
          </p>
          <p className="text-xs text-slate-500">
            Klik "Tambah Banner Slide" untuk mengunggah gambar ke Google Drive atau "Reset 5 Banner Default".
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {banners.map((b) => {
            const driveId = b.drive_file_id || extractDriveFileId(b.gambar);
            const displayUrl = resolveDisplayImageUrl(b.gambar, 'w800');
            const errKey = `${b.banner_id}:${b.gambar}`;
            return (
              <div
                key={b.banner_id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden flex flex-col"
              >
                <div className="relative aspect-[16/9] bg-slate-100 dark:bg-slate-950 overflow-hidden">
                  {!previewErrors[errKey] && displayUrl ? (
                    <img
                      src={displayUrl}
                      alt={b.alt || b.title}
                      referrerPolicy="no-referrer"
                      onError={() => setPreviewErrors((p) => ({ ...p, [errKey]: true }))}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-slate-400">
                      <ImageIcon className="w-8 h-8" />
                    </div>
                  )}
                  <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5">
                    <span className="px-2 py-0.5 rounded-md bg-[#021244]/85 text-white text-[10px] font-bold tabular-nums">
                      Slide #{b.urutan}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                        b.status === 'AKTIF'
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-600 text-white'
                      }`}
                    >
                      {b.status}
                    </span>
                  </div>
                  {driveId && (
                    <span className="absolute top-2.5 right-2.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-700/90 text-white text-[10px] font-semibold">
                      <HardDrive className="w-3 h-3" />
                      Drive
                    </span>
                  )}
                </div>

                <div className="p-4 flex-1 flex flex-col gap-2">
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-wider text-orange-600 dark:text-orange-400">
                      {b.eyebrow}
                    </div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white line-clamp-1 mt-0.5">
                      {b.title}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2 mt-1">
                      {b.subtitle || '-'}
                    </p>
                  </div>

                  <div className="mt-auto pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => void handleToggleStatus(b)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-blue-700 dark:hover:text-blue-400"
                    >
                      {b.status === 'AKTIF' ? (
                        <>
                          <EyeOff className="w-3.5 h-3.5" />
                          Nonaktifkan
                        </>
                      ) : (
                        <>
                          <Eye className="w-3.5 h-3.5" />
                          Aktifkan
                        </>
                      )}
                    </button>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setEditing({ ...b })}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                        Ganti / Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteBanner(b)}
                        title="Hapus banner & file di Google Drive"
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
