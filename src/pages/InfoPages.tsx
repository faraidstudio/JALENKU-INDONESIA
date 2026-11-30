import React from 'react';
import { useAuth } from '../contexts/AuthContext';
import type { AppRoute } from '../components/Navbar';
import { AccentUnderline } from '../components/DecorativeOrnaments';

interface InfoPagesProps {
  route: AppRoute;
  onNavigate: (r: AppRoute) => void;
}

export function InfoPages({ route, onNavigate }: InfoPagesProps) {
  const { appConfig } = useAuth();
  const operationalHours =
    appConfig?.operationalHours ||
    'Senin – Minggu, 08:00 – 22:00 WIB';

  const contentMap: Record<string, { title: string; subtitle: string; sections: Array<{ h: string; p: string }> }> = {
    about: {
      title: 'Tentang JALENKU INDONESIA',
      subtitle: 'Pusat Pembelian Produk Digital Murah, Mudah, Cepat, dan Terpercaya.',
      sections: [
        {
          h: 'Komitmen Layanan',
          p: 'JALENKU INDONESIA hadir sebagai marketplace produk digital terpercaya yang menyediakan top up game, voucher digital, aplikasi produktivitas premium, layanan streaming, hingga lisensi software original dengan verifikasi pembayaran Midtrans dan konfirmasi langsung oleh Admin.',
        },
        {
          h: 'Keamanan & Konfirmasi Admin',
          p: 'Seluruh transaksi diproses dengan verifikasi pembayaran terenkripsi melalui Midtrans, autentikasi akun aman menggunakan Firebase Authentication, serta pemrosesan dan konfirmasi pesanan secara manual oleh Admin dengan notifikasi ke dashboard pelanggan dan email.',
        },
        {
          h: 'Jam Operasional Layanan',
          p: `Layanan pemrosesan, konfirmasi transaksi, dan dukungan CS Admin tersedia pada jam operasional: ${operationalHours}.`,
        },
      ],
    },
    'how-to-buy': {
      title: 'Cara Pembelian Produk Digital',
      subtitle: 'Panduan singkat transaksi aman dan terverifikasi di JALENKU INDONESIA.',
      sections: [
        { h: '1. Pilih Produk & Variasi', p: 'Jelajahi katalog dan pilih produk atau paket durasi langganan yang sesuai dengan kebutuhan Anda.' },
        { h: '2. Masuk & Checkout', p: 'Masuk dengan akun Google Anda, isi data pesanan sesuai kategori produk, dan terapkan kode voucher atau poin loyalitas jika tersedia.' },
        { h: '3. Bayar via Midtrans', p: 'Pilih metode QRIS, GoPay, Virtual Account, atau e-wallet melalui jendela pembayaran resmi Midtrans Snap.' },
        { h: '4. Konfirmasi Admin & Terima Produk', p: 'Setelah pembayaran terverifikasi, Admin akan memproses dan mengonfirmasi pesanan Anda. Rincian pesanan beserta catatan Admin langsung tampil di Riwayat Pembelian dan dikirim ke email Anda.' },
      ],
    },
    terms: {
      title: 'Syarat dan Ketentuan',
      subtitle: 'Ketentuan penggunaan layanan marketplace JALENKU INDONESIA.',
      sections: [
        { h: 'Keakuratan Data Pembelian', p: 'Pembeli bertanggung jawab memastikan User ID game, nomor tujuan, dan alamat email yang dimasukkan pada saat checkout sudah benar.' },
        { h: 'Produk Digital & Pengembalian', p: 'Pesanan yang telah dikonfirmasi dan dikirim oleh Admin tidak dapat dibatalkan kecuali terdapat kendala sistem yang terverifikasi oleh tim admin.' },
      ],
    },
    privacy: {
      title: 'Kebijakan Privasi',
      subtitle: 'Perlindungan data pelanggan pada sistem JALENKU INDONESIA.',
      sections: [
        { h: 'Data yang Dikumpulkan', p: 'Kami hanya menyimpan nama, alamat email, nomor WhatsApp, serta riwayat transaksi dan langganan untuk kebutuhan pengiriman produk, penagihan, dan poin loyalitas.' },
        { h: 'Keamanan Akses', p: 'Kredensial pembayaran diproses langsung oleh Midtrans dan tidak pernah disimpan di server toko. File lisensi privat disimpan terbatasi pada server backend.' },
      ],
    },
    help: {
      title: 'Pusat Bantuan',
      subtitle: 'Jawaban atas pertanyaan yang paling sering diajukan.',
      sections: [
        { h: 'Bagaimana jika pesanan masih menunggu konfirmasi?', p: 'Periksa menu Riwayat Pembelian di Dashboard Pelanggan. Setiap transaksi akan diperiksa dan dikonfirmasi manual oleh Admin pada jam operasional layanan.' },
        { h: 'Bagaimana cara memperpanjang langganan?', p: 'Buka menu Langganan Saya atau Tagihan Saya pada dashboard akun Anda dan klik tombol Perpanjang atau Bayar Sekarang.' },
        { h: 'Kapan Jam Operasional CS & Konfirmasi Admin?', p: `Tim Admin aktif memproses pesanan dan membantu Anda pada jam operasional: ${operationalHours}.` },
      ],
    },
    contact: {
      title: 'Hubungi Kami',
      subtitle: 'Tim dukungan pelanggan JALENKU INDONESIA siap membantu Anda.',
      sections: [
        { h: 'Jam Operasional Layanan', p: operationalHours },
        { h: 'Email Dukungan', p: `Kirimkan pertanyaan atau kendala transaksi Anda ke ${appConfig?.emailAdmin || 'admin@jalenku.id'} dengan menyertakan Nomor Order.` },
        { h: 'WhatsApp Resmi', p: `Hubungi layanan WhatsApp Admin di nomor +${appConfig?.whatsappAdmin || '6281234567890'} atau klik ikon headphone di pojok kanan bawah.` },
      ],
    },
  };

  const doc = contentMap[route] || contentMap.about;

  return (
    <div className="w-full px-4 sm:px-6 lg:px-10 xl:px-14 py-8 sm:py-12 min-w-0">
      <div className="bg-white dark:bg-[#091536] border border-slate-200 dark:border-blue-900/60 rounded-2xl p-6 sm:p-10 space-y-6">
        <div>
          <div className="inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-[#EA580C] dark:text-[#FB923C]">
            <span className="w-1.5 h-1.5 rotate-45 bg-[#F97316] inline-block" aria-hidden="true" />
            <span>Informasi Resmi JALENKU</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold text-[#041954] dark:text-white font-display mt-1">{doc.title}</h1>
          <AccentUnderline className="mt-2 mb-2" />
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">{doc.subtitle}</p>
        </div>

        <div className="space-y-6 pt-4 border-t border-slate-100 dark:border-blue-900/50">
          {doc.sections.map((s) => (
            <div key={s.h}>
              <h2 className="text-base font-bold text-[#041954] dark:text-white">{s.h}</h2>
              <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-300 leading-relaxed break-words">{s.p}</p>
            </div>
          ))}
        </div>

        <div className="pt-4">
          <button
            onClick={() => onNavigate('products')}
            className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#F97316] to-[#EA580C] hover:from-[#EA580C] hover:to-[#C2410C] text-white text-sm font-bold shadow-sm shadow-orange-950/15"
          >
            Jelajahi Katalog Produk
          </button>
        </div>
      </div>
    </div>
  );
}
