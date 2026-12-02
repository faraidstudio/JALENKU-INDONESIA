# JALENKU INDONESIA — Full-Stack Digital Marketplace

**Tagline:** Pusat Pembelian Produk Digital Murah, Mudah, Cepat, dan Terpercaya.

## Arsitektur Sistem

- **Frontend:** React + TypeScript + Vite + Tailwind CSS v4 + Recharts + Lucide Icons
- **Backend:** Express + TypeScript (`server.ts` untuk lokal/AI Studio, `api/index.ts` untuk Vercel Serverless Functions)
- **Database Utama & Penyimpanan File:** Google Sheets (`JALENKU INDONESIA DATABASE`, 19 sheet) & Google Drive (6 subfolder) — terhubung otomatis melalui **Google Apps Script (GAS Web App Bridge)** + form Input ID di Panel Admin **tanpa perlu Service Account (`GOOGLE_CLIENT_EMAIL` / `GOOGLE_PRIVATE_KEY`)**
- **Autentikasi:** Firebase Authentication (Google Sign-In 1 klik)
- **Pembayaran:** Midtrans Snap (Client Key, Server Key & mode Sandbox/Production diatur langsung dari Panel Admin)
- **Email & Penjadwalan Tagihan Otomatis:** Google Apps Script (`gas/`) langsung memakai akun Gmail (`MailApp`) via GAS Web App (URL & Secret diatur langsung dari Panel Admin), beroperasi otomatis pada zona waktu `Asia/Jakarta` (WIB)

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
| `APP_URL` | URL publik aplikasi di Vercel (contoh `https://nama-project.vercel.app`) |

> **Catatan:** Anda **tidak perlu** mengisi `GOOGLE_CLIENT_EMAIL`, `GOOGLE_PRIVATE_KEY`, `GOOGLE_SPREADSHEET_ID`, `GOOGLE_DRIVE_ROOT_FOLDER_ID`, `MIDTRANS_CLIENT_KEY`, `MIDTRANS_SERVER_KEY`, `MIDTRANS_IS_PRODUCTION`, maupun `GAS_WEB_APP_URL` di Env / Vercel. Seluruhnya berjalan lewat **Google Apps Script (GAS)** dan diatur langsung dari **Panel Admin** di dalam aplikasi!

---

## Panduan Deploy ke Vercel via GitHub

1. **Push kode ke GitHub Repository** (pastikan `.env` tidak ikut ter-commit; sudah dilindungi `.gitignore`).
2. Buka [vercel.com](https://vercel.com) → **Add New Project** → pilih repository GitHub Anda.
3. Konfigurasi build otomatis terbaca dari `vercel.json`:
   - **Framework Preset:** `Vite`
   - **Build Command:** `vite build`
   - **Output Directory:** `dist`
4. Masukkan **Environment Variables** dari tabel di atas pada **Project Settings → Environment Variables**, lalu klik **Deploy**.
5. Setelah mendapatkan domain Vercel (misalnya `nama-project.vercel.app`), buka **Firebase Console → Authentication → Settings → Authorized domains** dan tambahkan domain Vercel tersebut agar Login Google langsung berfungsi.
6. Perbarui `APP_URL` di Vercel & GAS Script Properties dengan domain Vercel Anda.

---

## Panduan Instalasi Google Apps Script (GAS Email, Scheduler, Sheets & Drive Bridge)

1. Buka [script.google.com](https://script.google.com) dan buat project baru bernama **JALENKU GAS Service**.
2. Buat dan salin seluruh **6 file** dari folder `gas/`:
   - `Config.gs`
   - `EmailTemplates.gs`
   - `EmailService.gs`
   - `BillingScheduler.gs`
   - `WorkspaceBridge.gs`
   - `Code.gs`
3. Buka **Project Settings (ikon roda gigi) → Script Properties**, tambahkan:
   - `SHARED_SECRET`: token acak rahasia (klik **Buat Acak** pada Panel Admin → Integrasi Google agar sama persis)
   - `APP_URL`: URL aplikasi Anda (contoh `https://jalenkuindonesia.vercel.app`)
4. Jalankan fungsi `setupDatabase()` sekali di editor GAS dan berikan izin akses Gmail/MailApp, SpreadsheetApp, serta DriveApp.
5. Jalankan fungsi `setupBillingScheduler()` sekali untuk mengaktifkan pengecekan tagihan jatuh tempo & retry antrean email setiap 15 menit (WIB).
6. Klik **Deploy → New deployment → Web app**:
   - Execute as: **Me**
   - Who has access: **Anyone**
7. Salin URL Web App (`https://script.google.com/macros/s/.../exec`), lalu masuk ke **Panel Admin → Integrasi Google**:
   - Tempel **GAS Web App URL** & **GAS Shared Secret**, klik **Simpan Konfigurasi GAS**.
   - Tempel **ID Google Spreadsheet** & **ID Folder Google Drive**, klik **Simpan ID Drive & Spreadsheet**.
   - Klik **Uji Koneksi Sheets, Drive & GAS** dan **Kirim Email Uji (TEST)**.
