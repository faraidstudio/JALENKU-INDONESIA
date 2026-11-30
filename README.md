# JALENKU INDONESIA — Full-Stack Digital Marketplace

**Tagline:** Pusat Pembelian Produk Digital Murah, Mudah, Cepat, dan Terpercaya.

## Arsitektur Sistem

- **Frontend:** React + TypeScript + Vite + Tailwind CSS v4 + Recharts + Lucide Icons
- **Backend:** Express + TypeScript (`server.ts` untuk lokal/AI Studio, `api/index.ts` untuk Vercel Serverless Functions)
- **Database Utama:** Google Sheets (`JALENKU INDONESIA DATABASE`, 19 sheet — dibuat & dihubungkan otomatis lewat Sign in with Google)
- **Penyimpanan File:** Google Drive (`JALENKU INDONESIA` + 6 subfolder — dibuat & dihubungkan otomatis tanpa input ID manual)
- **Autentikasi:** Firebase Authentication (Google Sign-In 1 klik, tanpa Storage Bucket & Messaging Sender ID)
- **Pembayaran:** Midtrans Snap (verifikasi SHA512 signature, refund otomatis, & konfirmasi pesanan manual Admin)
- **Email & Penjadwalan Tagihan Otomatis:** Google Apps Script (`gas/`) langsung memakai akun Gmail via GAS Web App (tanpa `client_email` Service Account), beroperasi otomatis pada zona waktu `Asia/Jakarta` (WIB)

---

## Panduan Konfigurasi Environment Variables

Salin `.env.example` ke `.env` (lokal) atau masukkan ke **Project Settings → Environment Variables** di Vercel:

| Variabel | Keterangan |
|---|---|
| `VITE_FIREBASE_API_KEY` | Web API Key dari Firebase Project Settings |
| `VITE_FIREBASE_AUTH_DOMAIN` | Auth domain Firebase (contoh `jalenku-indonesia-web.firebaseapp.com`) |
| `VITE_FIREBASE_PROJECT_ID` | Project ID Firebase Anda |
| `VITE_FIREBASE_APP_ID` | (Opsional) Web App ID Firebase |
| `ADMIN_FIREBASE_UIDS` | (Opsional) Daftar Firebase UID admin tambahan |
| `ADMIN_EMAILS` | Daftar email Google yang otomatis mendapat akses Admin |
| `MIDTRANS_SERVER_KEY`, `MIDTRANS_CLIENT_KEY` | Kunci Midtrans Sandbox atau Production |
| `MIDTRANS_IS_PRODUCTION` | `false` untuk Sandbox, `true` untuk Production |
| `GAS_WEB_APP_URL` | URL Web App hasil deploy Google Apps Script |
| `GAS_SHARED_SECRET` | Secret acak panjang yang sama antara Vercel dan GAS Script Properties |
| `APP_URL` | URL publik aplikasi di Vercel (contoh `https://nama-project.vercel.app`) |

> **Catatan:** Anda **tidak perlu** memasukkan `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `FIREBASE_CLIENT_EMAIL`, `APP_TIMEZONE`, ID Spreadsheet, maupun ID Folder Google Drive secara manual.

---

## Panduan Deploy ke Vercel via GitHub

1. **Push kode ke GitHub Repository** (pastikan `.env` tidak ikut ter-commit; sudah dilindungi `.gitignore`).
2. Buka [vercel.com](https://vercel.com) → **Add New Project** → pilih repository GitHub Anda.
3. Konfigurasi build otomatis terbaca dari `vercel.json`:
   - **Framework Preset:** `Vite`
   - **Build Command:** `vite build`
   - **Output Directory:** `dist`
4. Masukkan seluruh **Environment Variables** dari tabel di atas pada **Project Settings → Environment Variables**, lalu klik **Deploy**.
5. Setelah mendapatkan domain Vercel (misalnya `nama-project.vercel.app`), buka **Firebase Console → Authentication → Settings → Authorized domains** dan tambahkan domain Vercel tersebut agar Login Google langsung berfungsi.
6. Perbarui `APP_URL` di Vercel & GAS Script Properties dengan domain Vercel Anda.

---

## Panduan Instalasi Google Apps Script (GAS Email & Scheduler)

1. Buka [script.google.com](https://script.google.com) dan buat project baru bernama **JALENKU GAS Service**.
2. Salin seluruh file dari folder `gas/`:
   - `Config.gs`
   - `EmailTemplates.gs`
   - `EmailService.gs`
   - `BillingScheduler.gs`
   - `Code.gs`
3. Buka **Project Settings → Script Properties**, tambahkan:
   - `SHARED_SECRET`: sama persis dengan `GAS_SHARED_SECRET` di Vercel
   - `APP_URL`: URL aplikasi Vercel Anda
4. Jalankan fungsi `setupDatabase()` sekali untuk mendeteksi Spreadsheet `JALENKU INDONESIA DATABASE` secara otomatis dan memberikan izin Gmail, Drive, & Spreadsheet.
5. Jalankan fungsi `setupBillingScheduler()` sekali untuk mengaktifkan pengingat otomatis setiap 15 menit (WIB).
6. Klik **Deploy → New deployment → Web app**:
   - Execute as: **Me**
   - Who has access: **Anyone**
7. Salin URL Web App ke `GAS_WEB_APP_URL`.
8. Uji koneksi dari menu **Admin → Integrasi Google → Uji Koneksi & Kirim Email Uji**.
