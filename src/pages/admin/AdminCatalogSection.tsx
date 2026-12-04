import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Trash2, Edit2, Save, Download } from 'lucide-react';
import { apiRequest, formatRupiah } from '../../services/api';
import { fetchAdminCached, invalidateAdminCache } from '../../services/adminCache';
import { invalidateStorefrontCache } from '../../services/storeCache';
import { useToast } from '../../contexts/ToastContext';
import { downloadExcelWorkbook, getWibFileDate, getWibStampLabel } from '../../utils/excelExport';
import type { CategoryRecord, CheckoutFormType, DigitalStockRecord, ProductRecord, ProductVariation } from '../../types';
import {
  CHECKOUT_FORM_OPTIONS,
  getCheckoutFormShortLabel,
  resolveCheckoutFormType,
} from '../../utils/checkoutForm';

export function AdminCatalogSection({ tab }: { tab: 'products' | 'categories' | 'variations' | 'stock' }) {
  const { showToast, confirmAction } = useToast();
  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [categories, setCategories] = useState<CategoryRecord[]>([]);
  const [stock, setStock] = useState<DigitalStockRecord[]>([]);

  const [editingProd, setEditingProd] = useState<Partial<ProductRecord> | null>(null);
  const [editingCat, setEditingCat] = useState<Partial<CategoryRecord> | null>(null);

  // Stock import state
  const [stockProductId, setStockProductId] = useState('');
  const [stockCodesInput, setStockCodesInput] = useState('');

  // Variations editor
  const [varProdId, setVarProdId] = useState('');
  const [newVar, setNewVar] = useState<ProductVariation>({
    id: '',
    nama: '',
    harga_normal: 0,
    harga_jual: 0,
    harga_promo: 0,
    masa_aktif: 30,
    harga_perpanjangan: 0,
    stok: 50,
  });

  const loadData = useCallback(
    async (force = false) => {
      try {
        const applyProducts = (list: ProductRecord[]) => {
          setProducts(list);
          if (list.length > 0) {
            setStockProductId((prev) => prev || list[0].product_id);
            setVarProdId((prev) => prev || list[0].product_id);
          }
        };

        if (tab === 'categories') {
          await fetchAdminCached<{ categories: CategoryRecord[] }>('/api/admin/categories', {
            force,
            onImmediate: (res) => setCategories(res.categories),
            onFresh: (res) => setCategories(res.categories),
          });
        } else if (tab === 'variations') {
          await fetchAdminCached<{ products: ProductRecord[] }>('/api/admin/products', {
            force,
            onImmediate: (res) => applyProducts(res.products),
            onFresh: (res) => applyProducts(res.products),
          });
        } else if (tab === 'stock') {
          await Promise.all([
            fetchAdminCached<{ products: ProductRecord[] }>('/api/admin/products', {
              force,
              onImmediate: (res) => applyProducts(res.products),
              onFresh: (res) => applyProducts(res.products),
            }),
            fetchAdminCached<{ stock: DigitalStockRecord[] }>('/api/admin/stock', {
              force,
              onImmediate: (res) => setStock(res.stock),
              onFresh: (res) => setStock(res.stock),
            }),
          ]);
        } else {
          await Promise.all([
            fetchAdminCached<{ products: ProductRecord[] }>('/api/admin/products', {
              force,
              onImmediate: (res) => applyProducts(res.products),
              onFresh: (res) => applyProducts(res.products),
            }),
            fetchAdminCached<{ categories: CategoryRecord[] }>('/api/admin/categories', {
              force,
              onImmediate: (res) => setCategories(res.categories),
              onFresh: (res) => setCategories(res.categories),
            }),
          ]);
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Gagal memuat katalog admin', 'error');
      }
    },
    [tab, showToast]
  );

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProd) return;
    try {
      await apiRequest('/api/admin/products', {
        method: 'POST',
        body: JSON.stringify(editingProd),
      });
      showToast('Produk berhasil disimpan.', 'success');
      invalidateStorefrontCache();
      invalidateAdminCache('/api/admin/products');
      invalidateAdminCache('/api/admin/stats');
      setEditingProd(null);
      void loadData(true);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menyimpan produk', 'error');
    }
  };

  const handleDeleteProduct = async (id: string) => {
    const ok = await confirmAction({
      title: 'Hapus Produk?',
      message: 'Produk akan dihapus dari katalog Google Sheets.',
      danger: true,
      confirmLabel: 'Hapus',
    });
    if (!ok) return;
    await apiRequest(`/api/admin/products/${id}`, { method: 'DELETE' });
    invalidateStorefrontCache();
    invalidateAdminCache('/api/admin/products');
    invalidateAdminCache('/api/admin/stats');
    showToast('Produk dihapus.', 'success');
    void loadData(true);
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCat) return;
    try {
      await apiRequest('/api/admin/categories', {
        method: 'POST',
        body: JSON.stringify(editingCat),
      });
      invalidateStorefrontCache();
      invalidateAdminCache('/api/admin/categories');
      showToast('Kategori berhasil disimpan.', 'success');
      setEditingCat(null);
      void loadData(true);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menyimpan kategori', 'error');
    }
  };

  const handleAddStock = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ addedCount: number }>('/api/admin/stock', {
        method: 'POST',
        body: JSON.stringify({ product_id: stockProductId, codes: stockCodesInput }),
      });
      invalidateStorefrontCache();
      invalidateAdminCache('/api/admin/stock');
      invalidateAdminCache('/api/admin/products');
      showToast(`${res.addedCount} kode digital berhasil ditambahkan.`, 'success');
      setStockCodesInput('');
      void loadData(true);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menambah stok', 'error');
    }
  };

  const handleAddVariation = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = products.find((p) => p.product_id === varProdId);
    if (!target || !newVar.nama) return;
    const updatedVars = [
      ...(target.variasi || []),
      { ...newVar, id: `var-${Date.now().toString(36)}` },
    ];
    await apiRequest('/api/admin/products', {
      method: 'POST',
      body: JSON.stringify({ ...target, variasi: updatedVars }),
    });
    invalidateStorefrontCache();
    invalidateAdminCache('/api/admin/products');
    showToast('Variasi produk ditambahkan.', 'success');
    setNewVar({ id: '', nama: '', harga_normal: 0, harga_jual: 0, harga_promo: 0, masa_aktif: 30, harga_perpanjangan: 0, stok: 50 });
    void loadData(true);
  };

  if (tab === 'categories') {
    const activeFormType = resolveCheckoutFormType(editingCat);
    const activeFormMeta = CHECKOUT_FORM_OPTIONS.find((opt) => opt.value === activeFormType);

    return (
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-slate-900 dark:text-white font-display">Manajemen Kategori</h2>
          <button
            onClick={() =>
              setEditingCat({
                nama_kategori: '',
                deskripsi: '',
                gambar: '/src/assets/images/cat_premium_apps_1795968735715.jpg',
                status: 'AKTIF',
                urutan: categories.length + 1,
                checkout_form_type: 'NOTES_ONLY',
              })
            }
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-700 text-white text-xs font-semibold"
          >
            <Plus className="w-4 h-4" />
            Tambah Kategori
          </button>
        </div>

        {editingCat && (
          <form onSubmit={handleSaveCategory} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <input
                type="text"
                required
                placeholder="Nama Kategori"
                value={editingCat.nama_kategori || ''}
                onChange={(e) => setEditingCat({ ...editingCat, nama_kategori: e.target.value })}
                className="px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <input
                type="number"
                placeholder="Urutan"
                value={editingCat.urutan || 1}
                onChange={(e) => setEditingCat({ ...editingCat, urutan: Number(e.target.value) })}
                className="px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <select
                value={editingCat.status || 'AKTIF'}
                onChange={(e) => setEditingCat({ ...editingCat, status: e.target.value as 'AKTIF' | 'NONAKTIF' })}
                className="px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="AKTIF">AKTIF</option>
                <option value="NONAKTIF">NONAKTIF</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                Format Form Pengisian Saat Checkout
              </label>
              <select
                value={activeFormType}
                onChange={(e) =>
                  setEditingCat({
                    ...editingCat,
                    checkout_form_type: e.target.value as CheckoutFormType,
                  })
                }
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                {CHECKOUT_FORM_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              {activeFormMeta && (
                <p className="text-[11px] text-slate-500 mt-1">{activeFormMeta.description}</p>
              )}
            </div>

            <input
              type="text"
              placeholder="URL Gambar (Drive atau /src/assets/...)"
              value={editingCat.gambar || ''}
              onChange={(e) => setEditingCat({ ...editingCat, gambar: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <input
              type="text"
              placeholder="Deskripsi singkat"
              value={editingCat.deskripsi || ''}
              onChange={(e) => setEditingCat({ ...editingCat, deskripsi: e.target.value })}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <div className="flex gap-2">
              <button type="submit" className="px-4 py-2 rounded-lg bg-blue-700 text-white text-xs font-semibold">
                Simpan Kategori
              </button>
              <button type="button" onClick={() => setEditingCat(null)} className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs">
                Batal
              </button>
            </div>
          </form>
        )}

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                <th className="p-4">Urutan</th>
                <th className="p-4">Kategori</th>
                <th className="p-4">Form Checkout</th>
                <th className="p-4">Status</th>
                <th className="p-4 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {categories.map((c) => (
                <tr key={c.kategori_id}>
                  <td className="p-4 tabular-nums">{c.urutan}</td>
                  <td className="p-4">
                    <div className="font-semibold text-slate-900 dark:text-white">{c.nama_kategori}</div>
                    <div className="text-xs text-slate-500">{c.deskripsi}</div>
                  </td>
                  <td className="p-4 text-xs font-medium text-blue-700 dark:text-blue-400">
                    {getCheckoutFormShortLabel(resolveCheckoutFormType(c))}
                  </td>
                  <td className="p-4 text-xs font-semibold">{c.status}</td>
                  <td className="p-4 text-right space-x-2 whitespace-nowrap">
                    <button onClick={() => setEditingCat({ ...c, checkout_form_type: resolveCheckoutFormType(c) })} className="p-1.5 text-slate-500 hover:text-blue-700">
                      <Edit2 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      title="Hapus kategori"
                      onClick={async () => {
                        const ok = await confirmAction({
                          title: 'Hapus Kategori?',
                          message: `Kategori "${c.nama_kategori}" akan dihapus dari Google Sheets.`,
                          danger: true,
                          confirmLabel: 'Hapus',
                        });
                        if (!ok) return;
                        try {
                          await apiRequest(`/api/admin/categories/${encodeURIComponent(c.kategori_id)}`, {
                            method: 'DELETE',
                          });
                          invalidateStorefrontCache();
                          invalidateAdminCache('/api/admin/categories');
                          showToast('Kategori dihapus.', 'success');
                          void loadData(true);
                        } catch (err) {
                          showToast(err instanceof Error ? err.message : 'Gagal menghapus kategori', 'error');
                        }
                      }}
                      className="p-1.5 text-slate-500 hover:text-rose-600"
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

  if (tab === 'stock') {
    return (
      <div className="space-y-6">
        <h2 className="text-lg font-bold text-slate-900 dark:text-white font-display">Stok Kode & Lisensi Digital</h2>
        <form onSubmit={handleAddStock} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">Pilih Produk Otomatis</label>
              <select
                value={stockProductId}
                onChange={(e) => setStockProductId(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                {products.map((p) => (
                  <option key={p.product_id} value={p.product_id}>
                    {p.nama_produk} ({p.sistem_pengiriman})
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Masukkan Kode / Lisensi (1 baris = 1 stok)</label>
            <textarea
              rows={4}
              required
              value={stockCodesInput}
              onChange={(e) => setStockCodesInput(e.target.value)}
              placeholder={'KODE-001-ABC\nKODE-002-DEF'}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
            />
          </div>
          <button type="submit" className="px-4 py-2 rounded-lg bg-blue-700 text-white text-xs font-semibold">
            Tambahkan Stok Digital
          </button>
        </form>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                <th className="p-4">ID</th>
                <th className="p-4">Produk</th>
                <th className="p-4">Kode Digital</th>
                <th className="p-4">Status</th>
                <th className="p-4">Order</th>
                <th className="p-4 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {stock.map((s) => (
                <tr key={s.kode_id}>
                  <td className="p-4 font-mono text-xs">{s.kode_id}</td>
                  <td className="p-4 text-xs">{s.product_id}</td>
                  <td className="p-4 font-mono text-xs">{s.kode_digital}</td>
                  <td className="p-4 text-xs font-semibold">{s.status_stok}</td>
                  <td className="p-4 font-mono text-xs">{s.order_id || '-'}</td>
                  <td className="p-4 text-right">
                    <button
                      type="button"
                      title="Hapus stok digital"
                      onClick={async () => {
                        const ok = await confirmAction({
                          title: 'Hapus Stok Digital?',
                          message: `Kode stok "${s.kode_id}" akan dihapus dari Google Sheets.`,
                          danger: true,
                          confirmLabel: 'Hapus',
                        });
                        if (!ok) return;
                        try {
                          await apiRequest(`/api/admin/stock/${encodeURIComponent(s.kode_id)}`, {
                            method: 'DELETE',
                          });
                          invalidateStorefrontCache();
                          invalidateAdminCache('/api/admin/stock');
                          invalidateAdminCache('/api/admin/products');
                          showToast('Stok digital dihapus.', 'success');
                          void loadData(true);
                        } catch (err) {
                          showToast(err instanceof Error ? err.message : 'Gagal menghapus stok', 'error');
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

  if (tab === 'variations') {
    const selectedProduct = products.find((p) => p.product_id === varProdId);
    return (
      <div className="space-y-6">
        <h2 className="text-lg font-bold text-slate-900 dark:text-white font-display">Variasi Produk & Paket Durasi</h2>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <select
            value={varProdId}
            onChange={(e) => setVarProdId(e.target.value)}
            className="w-full sm:w-96 px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
          >
            {products.map((p) => (
              <option key={p.product_id} value={p.product_id}>
                {p.nama_produk}
              </option>
            ))}
          </select>

          {selectedProduct && (
            <div className="space-y-2">
              {(selectedProduct.variasi || []).length === 0 ? (
                <p className="text-xs text-slate-500">Produk ini belum memiliki variasi tambahan.</p>
              ) : (
                (selectedProduct.variasi || []).map((v) => (
                  <div key={v.id} className="flex items-center justify-between p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 text-xs">
                    <div>
                      <span className="font-semibold">{v.nama}</span> · Jual {formatRupiah(v.harga_jual)} · Promo{' '}
                      {formatRupiah(v.harga_promo)} · Masa aktif {v.masa_aktif} hari
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        const ok = await confirmAction({
                          title: 'Hapus Variasi Produk?',
                          message: `Variasi "${v.nama}" akan dihapus dari produk "${selectedProduct.nama_produk}".`,
                          danger: true,
                          confirmLabel: 'Hapus',
                        });
                        if (!ok) return;
                        try {
                          const filtered = (selectedProduct.variasi || []).filter((x) => x.id !== v.id);
                          await apiRequest('/api/admin/products', {
                            method: 'POST',
                            body: JSON.stringify({ ...selectedProduct, variasi: filtered }),
                          });
                          invalidateStorefrontCache();
                          invalidateAdminCache('/api/admin/products');
                          showToast('Variasi produk dihapus.', 'success');
                          void loadData(true);
                        } catch (err) {
                          showToast(err instanceof Error ? err.message : 'Gagal menghapus variasi', 'error');
                        }
                      }}
                      className="inline-flex items-center gap-1 text-rose-600 hover:underline font-semibold"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Hapus
                    </button>
                  </div>
                ))
              )}
            </div>
          )}

          <form onSubmit={handleAddVariation} className="pt-4 border-t border-slate-100 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-6 gap-3">
            <input
              type="text"
              required
              placeholder="Nama Variasi (30 Hari)"
              value={newVar.nama}
              onChange={(e) => setNewVar({ ...newVar, nama: e.target.value })}
              className="col-span-2 px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <input
              type="number"
              required
              placeholder="Harga Jual"
              value={newVar.harga_jual || ''}
              onChange={(e) => setNewVar({ ...newVar, harga_jual: Number(e.target.value) })}
              className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <input
              type="number"
              placeholder="Harga Promo"
              value={newVar.harga_promo || ''}
              onChange={(e) => setNewVar({ ...newVar, harga_promo: Number(e.target.value) })}
              className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <input
              type="number"
              placeholder="Durasi (Hari)"
              value={newVar.masa_aktif || ''}
              onChange={(e) => setNewVar({ ...newVar, masa_aktif: Number(e.target.value) })}
              className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <button type="submit" className="px-3 py-2 rounded-lg bg-blue-700 text-white text-xs font-semibold">
              Tambah Variasi
            </button>
          </form>
        </div>
      </div>
    );
  }

  const exportProductsExcel = async () => {
    const categoryNameMap = new Map(categories.map((c) => [c.kategori_id, c.nama_kategori]));
    await downloadExcelWorkbook({
      fileName: `katalog-produk-jalenku-${getWibFileDate()}.xlsx`,
      sheets: [
        {
          sheetName: 'Katalog Produk',
          title: 'DAFTAR KATALOG PRODUK DIGITAL — JALENKU INDONESIA',
          subtitle: `Total Produk: ${products.length} · Dicetak: ${getWibStampLabel()}`,
          columns: [
            { header: 'ID Produk', key: 'product_id', width: 18, type: 'text' },
            { header: 'Nama Produk', key: 'nama_produk', width: 36, type: 'text' },
            { header: 'Kategori', key: 'kategori', width: 22, type: 'text' },
            { header: 'Tipe', key: 'tipe_produk', width: 14, type: 'text', align: 'center' },
            { header: 'Pengiriman', key: 'sistem_pengiriman', width: 14, type: 'text', align: 'center' },
            { header: 'Harga Normal', key: 'harga_normal', width: 18, type: 'currency' },
            { header: 'Harga Jual', key: 'harga_jual', width: 18, type: 'currency' },
            { header: 'Harga Promo', key: 'harga_promo', width: 18, type: 'currency' },
            { header: 'Stok', key: 'stok', width: 12, type: 'number' },
            { header: 'Status', key: 'status', width: 12, type: 'text', align: 'center' },
          ],
          rows: products.map((p) => ({
            ...p,
            kategori: categoryNameMap.get(p.kategori_id) || p.kategori_id,
          })),
        },
      ],
    });
    showToast('Data produk Excel (.xlsx) berhasil diunduh.', 'success');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-bold text-slate-900 dark:text-white font-display">Katalog Produk Digital</h2>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void exportProductsExcel()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-xs font-semibold hover:bg-emerald-100"
          >
            <Download className="w-3.5 h-3.5" />
            Unduh Excel (.xlsx)
          </button>
          <button
            onClick={() =>
              setEditingProd({
                nama_produk: '',
                kategori_id: categories[0]?.kategori_id || 'CAT-01',
                deskripsi: '',
                gambar: '/src/assets/images/cat_software_cloud_1795968734635.jpg',
                harga_normal: 100000,
                harga_jual: 85000,
                harga_promo: 0,
                tipe_produk: 'OTOMATIS',
                sistem_pengiriman: 'OTOMATIS',
                masa_aktif: 0,
                stok: 50,
                status: 'AKTIF',
                produk_unggulan: true,
                poin_reward: 50,
              })
            }
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-700 text-white text-xs font-semibold"
          >
            <Plus className="w-4 h-4" />
            Tambah Produk
          </button>
        </div>
      </div>

      {editingProd && (
        <form onSubmit={handleSaveProduct} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <input
              type="text"
              required
              placeholder="Nama Produk"
              value={editingProd.nama_produk || ''}
              onChange={(e) => setEditingProd({ ...editingProd, nama_produk: e.target.value })}
              className="px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <select
              value={editingProd.kategori_id || 'CAT-01'}
              onChange={(e) => setEditingProd({ ...editingProd, kategori_id: e.target.value })}
              className="px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              {categories.map((c) => (
                <option key={c.kategori_id} value={c.kategori_id}>
                  {c.nama_kategori}
                </option>
              ))}
            </select>
            <select
              value={editingProd.sistem_pengiriman || 'OTOMATIS'}
              onChange={(e) =>
                setEditingProd({
                  ...editingProd,
                  sistem_pengiriman: e.target.value as 'OTOMATIS' | 'MANUAL',
                })
              }
              className="px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="OTOMATIS">Stok Kode (Konfirmasi Admin)</option>
              <option value="MANUAL">Proses Manual Admin</option>
            </select>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">Tipe Produk</label>
              <select
                value={editingProd.tipe_produk || 'OTOMATIS'}
                onChange={(e) =>
                  setEditingProd({
                    ...editingProd,
                    tipe_produk: e.target.value as ProductRecord['tipe_produk'],
                  })
                }
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="OTOMATIS">OTOMATIS</option>
                <option value="MANUAL">MANUAL</option>
                <option value="LANGGANAN">LANGGANAN</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">Harga Normal</label>
              <input
                type="number"
                value={editingProd.harga_normal || 0}
                onChange={(e) => setEditingProd({ ...editingProd, harga_normal: Number(e.target.value) })}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">Harga Jual</label>
              <input
                type="number"
                required
                value={editingProd.harga_jual || 0}
                onChange={(e) => setEditingProd({ ...editingProd, harga_jual: Number(e.target.value) })}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">Harga Promo</label>
              <input
                type="number"
                value={editingProd.harga_promo || 0}
                onChange={(e) => setEditingProd({ ...editingProd, harga_promo: Number(e.target.value) })}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">Masa Aktif (Hari)</label>
              <input
                type="number"
                value={editingProd.masa_aktif || 0}
                onChange={(e) => setEditingProd({ ...editingProd, masa_aktif: Number(e.target.value) })}
                className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <input
              type="text"
              placeholder="URL Gambar Produk"
              value={editingProd.gambar || ''}
              onChange={(e) => setEditingProd({ ...editingProd, gambar: e.target.value })}
              className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <input
              type="number"
              placeholder="Stok Manual"
              value={editingProd.stok || 0}
              onChange={(e) => setEditingProd({ ...editingProd, stok: Number(e.target.value) })}
              className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <input
              type="number"
              placeholder="Poin Reward"
              value={editingProd.poin_reward || 0}
              onChange={(e) => setEditingProd({ ...editingProd, poin_reward: Number(e.target.value) })}
              className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>

          <textarea
            rows={2}
            placeholder="Deskripsi produk"
            value={editingProd.deskripsi || ''}
            onChange={(e) => setEditingProd({ ...editingProd, deskripsi: e.target.value })}
            className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950"
          />

          <div className="flex gap-2">
            <button type="submit" className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 text-white text-xs font-semibold">
              <Save className="w-3.5 h-3.5" />
              Simpan Produk
            </button>
            <button type="button" onClick={() => setEditingProd(null)} className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs">
              Batal
            </button>
          </div>
        </form>
      )}

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
              <th className="p-4">Produk</th>
              <th className="p-4">Tipe / Kirim</th>
              <th className="p-4 text-right">Harga</th>
              <th className="p-4 text-right">Stok</th>
              <th className="p-4 text-right">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {products.map((p) => (
              <tr key={p.product_id}>
                <td className="p-4">
                  <div className="font-semibold text-slate-900 dark:text-white">{p.nama_produk}</div>
                  <div className="text-xs text-slate-500 font-mono">{p.product_id}</div>
                </td>
                <td className="p-4 text-xs">
                  {p.tipe_produk} · {p.sistem_pengiriman}
                </td>
                <td className="p-4 text-right tabular-nums">
                  <div className="font-semibold">{formatRupiah(p.harga_promo > 0 ? p.harga_promo : p.harga_jual)}</div>
                </td>
                <td className="p-4 text-right tabular-nums">{p.stok}</td>
                <td className="p-4 text-right space-x-2 whitespace-nowrap">
                  <button onClick={() => setEditingProd(p)} className="p-1.5 text-slate-500 hover:text-blue-700">
                    <Edit2 className="w-4 h-4" />
                  </button>
                  <button onClick={() => handleDeleteProduct(p.product_id)} className="p-1.5 text-slate-500 hover:text-rose-600">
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
