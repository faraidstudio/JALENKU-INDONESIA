/**
 * EmailTemplates.gs — Mesin Template Email HTML Lengkap JALENKU INDONESIA
 * Mendukung seluruh jenis email Pelanggan, Notifikasi Admin, Tagihan H-/H+, & Template Kustom.
 */

function escapeHtmlGas(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function resolveGasLogoUrl(rawUrl) {
  var pathOrUrl = String(rawUrl || '').trim() || '/assets/aistudio/Jalenku_Chat_Bubble_Logo_fa183cd9.png';
  if (pathOrUrl.charAt(0) === '/') {
    var base = String((typeof getScriptConfig === 'function' && getScriptConfig().appUrl) || '').replace(/\/+$/, '');
    return base ? base + pathOrUrl : pathOrUrl;
  }
  return pathOrUrl;
}

function formatRupiahGas(amount) {
  var n = Math.round(Number(amount || 0));
  return 'Rp ' + n.toLocaleString('id-ID');
}

function buildJalenkuEmailHtml(params, cfg) {
  var color = (cfg && cfg.primaryColor) || '#033EDD';
  var resolvedLogoUrl = resolveGasLogoUrl(cfg && cfg.emailLogoUrl);
  var logoHtml =
    '<div style="display:inline-block;background:#033EDD;padding:10px;border-radius:12px;margin:0 auto;">' +
    '<img src="' + escapeHtmlGas(resolvedLogoUrl) + '" alt="JALENKU INDONESIA" width="56" height="56" style="display:block;width:56px;height:56px;margin:0 auto;border:0;outline:none;" />' +
    '</div>';

  var footer = (cfg && cfg.footerText) || 'JALENKU INDONESIA — Pusat Pembelian Produk Digital Murah, Mudah, Cepat, dan Terpercaya.';
  var detailsRows = (params.details || []).map(function (d) {
    return '<tr>' +
      '<td style="padding:8px 0;color:#64748B;font-size:13px;border-bottom:1px solid #E2E8F0;">' + escapeHtmlGas(d.label) + '</td>' +
      '<td style="padding:8px 0;color:#0F172A;font-size:13px;font-weight:600;text-align:right;border-bottom:1px solid #E2E8F0;">' + escapeHtmlGas(d.value) + '</td>' +
      '</tr>';
  }).join('');

  var cta = params.ctaUrl
    ? '<div style="margin:24px 0;"><a href="' + escapeHtmlGas(params.ctaUrl) + '" style="display:inline-block;background:' + color + ';color:#FFFFFF;text-decoration:none;font-weight:700;font-size:14px;padding:12px 24px;border-radius:8px;">' + escapeHtmlGas(params.ctaLabel || 'Lihat Detail') + '</a></div>'
    : '';

  var bodyParagraphs = (params.bodyLines || []).map(function (line) {
    return '<p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#334155;">' + escapeHtmlGas(line) + '</p>';
  }).join('');

  var noteBox = params.highlightBox
    ? '<div style="margin:18px 0;padding:14px 16px;border-radius:10px;background:#EFF6FF;border:1px solid #BFDBFE;font-size:13px;line-height:1.6;color:#1E3A8A;">' +
        '<div style="font-weight:700;margin-bottom:4px;">' + escapeHtmlGas(params.highlightTitle || 'Informasi Penting') + '</div>' +
        '<div>' + escapeHtmlGas(params.highlightBox) + '</div>' +
      '</div>'
    : '';

  return '<!doctype html><html><body style="margin:0;padding:24px;background:#F1F5F9;font-family:\'Plus Jakarta Sans\',Arial,sans-serif;color:#0F172A;">' +
    '<div style="max-width:600px;margin:0 auto;background:#FFFFFF;border-radius:12px;overflow:hidden;border:1px solid #E2E8F0;">' +
    '<div style="background:' + color + ';padding:24px 28px;text-align:center;color:#FFFFFF;">' + logoHtml +
    '<div style="font-size:15px;font-weight:800;letter-spacing:0.02em;color:#FFFFFF;margin-top:8px;">JALENKU INDONESIA</div>' +
    '<div style="font-size:12px;color:#DBEAFE;margin-top:3px;">Pusat Produk Digital Terpercaya</div></div>' +
    '<div style="padding:28px;">' +
    '<h2 style="margin:0 0 12px;font-size:20px;color:#0F172A;">' + escapeHtmlGas(params.title) + '</h2>' +
    '<p style="margin:0 0 16px;font-size:14px;color:#334155;">Halo ' + escapeHtmlGas(params.recipientName || 'Pelanggan') + ',</p>' +
    bodyParagraphs +
    noteBox +
    (detailsRows ? '<table style="width:100%;border-collapse:collapse;margin:18px 0;">' + detailsRows + '</table>' : '') +
    cta +
    '</div>' +
    '<div style="background:#F8FAFC;padding:18px 28px;border-top:1px solid #E2E8F0;font-size:12px;color:#64748B;">' +
    escapeHtmlGas(footer) + '</div></div></body></html>';
}

function buildBillingEmailHtml(params, cfg) {
  return buildJalenkuEmailHtml(params, cfg);
}

/**
 * Menghasilkan Subject & HTML otomatis untuk seluruh 20+ jenis email JALENKU INDONESIA.
 * Jika template kustom di Email_Settings diisi Admin, otomatis memakai template kustom.
 */
function resolveEmailContentByType(payload, cfg) {
  var emailType = String(payload.emailType || '');
  var recipientType = String(payload.recipientType || 'CUSTOMER').toUpperCase();
  var recipientName = payload.recipientName || (recipientType === 'ADMIN' ? 'Admin JALENKU' : 'Pelanggan');
  var relatedId = String(payload.relatedId || '');
  var scriptCfg = getScriptConfig();
  var appUrl = scriptCfg.appUrl || 'https://jalenkuindonesia.vercel.app';

  // 1. Cek Custom Template Override dari sheet Email_Settings
  var customTpl = cfg && cfg.customTemplates && cfg.customTemplates[emailType];
  if (customTpl && customTpl.bodyHtml) {
    var customSubject = customTpl.subject || payload.subject || ('[JALENKU INDONESIA] ' + emailType);
    var customBody = String(customTpl.bodyHtml)
      .replace(/\{\{nama\}\}/g, escapeHtmlGas(recipientName))
      .replace(/\{\{related_id\}\}/g, escapeHtmlGas(relatedId))
      .replace(/\{\{order_id\}\}/g, escapeHtmlGas(relatedId))
      .replace(/\{\{billing_id\}\}/g, escapeHtmlGas(relatedId));
    return {
      subject: customSubject,
      htmlBody: customBody
    };
  }

  // 2. Jika backend sudah mengirimkan htmlBody lengkap, gunakan langsung
  if (payload.htmlBody && String(payload.htmlBody).trim() !== '') {
    return {
      subject: payload.subject || ('[JALENKU INDONESIA] ' + emailType),
      htmlBody: String(payload.htmlBody)
    };
  }

  // 3. Fallback template engine lengkap di GAS (jika dipanggil dengan emailType + templateData)
  var d = payload.templateData || {};
  var map = {
    WELCOME: {
      subject: 'Selamat Datang di JALENKU INDONESIA!',
      title: 'Akun Anda Berhasil Terdaftar',
      bodyLines: [
        'Terima kasih telah bergabung di JALENKU INDONESIA — Pusat Pembelian Produk Digital Murah, Mudah, Cepat, dan Terpercaya.',
        'Anda kini dapat berbelanja produk digital, mengumpulkan poin loyalitas, dan memantau riwayat transaksi secara langsung.'
      ],
      ctaLabel: 'Mulai Belanja Sekarang',
      ctaUrl: appUrl + '/products'
    },
    NEW_CUSTOMER: {
      subject: '[ADMIN JALENKU] Pelanggan Baru: ' + (recipientName || relatedId),
      title: 'Registrasi Pelanggan Baru',
      bodyLines: ['Pelanggan baru telah mendaftar di JALENKU INDONESIA.'],
      ctaLabel: 'Buka Panel Admin',
      ctaUrl: appUrl + '/admin?tab=customers'
    },
    ORDER_CREATED: {
      subject: '[JALENKU INDONESIA] Konfirmasi Pesanan ' + relatedId,
      title: 'Pesanan Anda Telah Dibuat',
      bodyLines: ['Pesanan Anda berhasil dibuat dan menunggu penyelesaian pembayaran.'],
      ctaLabel: 'Selesaikan Pembayaran',
      ctaUrl: appUrl + '/dashboard?tab=orders&order=' + encodeURIComponent(relatedId)
    },
    NEW_ORDER: {
      subject: '[ADMIN JALENKU] Pesanan Baru ' + relatedId,
      title: 'Pesanan Baru Masuk',
      bodyLines: ['Terdapat pesanan baru masuk dengan nomor ' + relatedId + '.'],
      ctaLabel: 'Lihat Pesanan',
      ctaUrl: appUrl + '/admin?tab=orders-all'
    },
    PAYMENT_SUCCESS: {
      subject: '[JALENKU INDONESIA] Pembayaran Berhasil — ' + relatedId,
      title: 'Pembayaran Anda Berhasil Diterima',
      bodyLines: [
        'Pembayaran Anda telah terverifikasi. Pesanan Anda saat ini menunggu proses dan konfirmasi manual oleh tim Admin kami.',
        'Anda akan menerima email lanjutan beserta rincian produk setelah pesanan diselesaikan.'
      ],
      ctaLabel: 'Pantau Status Pesanan',
      ctaUrl: appUrl + '/dashboard?tab=orders&order=' + encodeURIComponent(relatedId)
    },
    MANUAL_ORDER_REQUIRED: {
      subject: '[KONFIRMASI ADMIN] Pesanan Baru ' + relatedId,
      title: 'Pesanan Menunggu Konfirmasi Admin',
      bodyLines: ['Pesanan ' + relatedId + ' telah dibayar dan menunggu konfirmasi serta pengiriman dari Admin.'],
      ctaLabel: 'Konfirmasi di Admin',
      ctaUrl: appUrl + '/admin?tab=orders-pending'
    },
    PAYMENT_EXPIRED: {
      subject: '[JALENKU INDONESIA] Pembayaran Kedaluwarsa / Dibatalkan — ' + relatedId,
      title: 'Status Pembayaran Diperbarui',
      bodyLines: ['Batas waktu pembayaran untuk pesanan ' + relatedId + ' telah berakhir atau dibatalkan. Anda dapat membuat pesanan baru kapan saja.'],
      ctaLabel: 'Belanja Lagi',
      ctaUrl: appUrl + '/products'
    },
    ORDER_COMPLETED: {
      subject: '[JALENKU INDONESIA] Pesanan Selesai — ' + relatedId,
      title: 'Pesanan Anda Telah Selesai Diproses',
      bodyLines: ['Pesanan ' + relatedId + ' telah dikonfirmasi selesai oleh Admin JALENKU INDONESIA.'],
      highlightTitle: 'Catatan / Akses Produk',
      highlightBox: d.catatan || '',
      ctaLabel: 'Lihat Riwayat Transaksi',
      ctaUrl: appUrl + '/dashboard?tab=orders&order=' + encodeURIComponent(relatedId)
    },
    PRODUCT_DELIVERED: {
      subject: '[JALENKU INDONESIA] Produk Digital Dikirim — ' + relatedId,
      title: 'Produk Digital Anda Siap Digunakan',
      bodyLines: ['Detail akses atau lisensi produk untuk pesanan ' + relatedId + ' telah dikirimkan.'],
      ctaLabel: 'Buka Dashboard Pelanggan',
      ctaUrl: appUrl + '/dashboard?tab=orders&order=' + encodeURIComponent(relatedId)
    },
    ORDER_REFUNDED: {
      subject: '[JALENKU INDONESIA] Pembatalan & Refund — ' + relatedId,
      title: 'Transaksi Dibatalkan & Pengembalian Dana Diproses',
      bodyLines: ['Transaksi ' + relatedId + ' telah dibatalkan dan proses refund telah dicatat oleh Admin.'],
      ctaLabel: 'Lihat Riwayat Transaksi',
      ctaUrl: appUrl + '/dashboard?tab=orders&order=' + encodeURIComponent(relatedId)
    },
    ORDER_CANCELLED: {
      subject: '[JALENKU INDONESIA] Pesanan Dibatalkan — ' + relatedId,
      title: 'Pesanan Anda Telah Dibatalkan',
      bodyLines: ['Pesanan ' + relatedId + ' telah dibatalkan sebelum pembayaran diselesaikan.'],
      ctaLabel: 'Belanja Lagi',
      ctaUrl: appUrl + '/products'
    },
    SUBSCRIPTION_REMINDER: {
      subject: '[JALENKU INDONESIA] Pengingat Masa Aktif Langganan — ' + relatedId,
      title: 'Masa Aktif Langganan Mendekati Berakhir',
      bodyLines: ['Layanan langganan Anda akan segera berakhir. Segera perpanjang agar akses tetap lancar tanpa terputus.'],
      ctaLabel: 'Perpanjang Sekarang',
      ctaUrl: appUrl + '/dashboard?tab=subscriptions'
    },
    RENEWAL_CONFIRMED: {
      subject: '[JALENKU INDONESIA] Perpanjangan Langganan Berhasil — ' + relatedId,
      title: 'Langganan Anda Berhasil Diperpanjang',
      bodyLines: ['Terima kasih! Masa aktif langganan Anda telah berhasil diperpanjang.'],
      ctaLabel: 'Lihat Langganan',
      ctaUrl: appUrl + '/dashboard?tab=subscriptions'
    },
    VOUCHER_REDEEMED: {
      subject: '[JALENKU INDONESIA] Penukaran Poin Voucher Berhasil',
      title: 'Penukaran Poin Berhasil',
      bodyLines: ['Selamat! Poin loyalitas Anda berhasil ditukarkan menjadi kode voucher diskon JALENKU INDONESIA.'],
      ctaLabel: 'Gunakan Voucher Sekarang',
      ctaUrl: appUrl + '/products'
    },
    BILLING_NEW: {
      subject: '[JALENKU INDONESIA] Tagihan Baru — ' + relatedId,
      title: 'Tagihan Layanan Baru',
      bodyLines: ['Terdapat tagihan baru dengan nomor ' + relatedId + ' untuk akun Anda.'],
      ctaLabel: 'Bayar Tagihan',
      ctaUrl: appUrl + '/dashboard?tab=billing&pay=' + encodeURIComponent(relatedId)
    },
    BILLING_REMINDER: {
      subject: '[JALENKU INDONESIA] Pengingat Tagihan Jatuh Tempo — ' + relatedId,
      title: 'Pengingat Jatuh Tempo Tagihan',
      bodyLines: ['Tagihan ' + relatedId + ' akan segera jatuh tempo. Mohon selesaikan pembayaran tepat waktu.'],
      ctaLabel: 'BAYAR SEKARANG',
      ctaUrl: appUrl + '/dashboard?tab=billing&pay=' + encodeURIComponent(relatedId)
    },
    BILLING_OVERDUE: {
      subject: '[JALENKU INDONESIA] Pemberitahuan Keterlambatan Tagihan — ' + relatedId,
      title: 'Tagihan Melewati Tanggal Jatuh Tempo',
      bodyLines: ['Tagihan ' + relatedId + ' telah melewati batas waktu jatuh tempo. Mohon segera lakukan pembayaran.'],
      ctaLabel: 'BAYAR SEKARANG',
      ctaUrl: appUrl + '/dashboard?tab=billing&pay=' + encodeURIComponent(relatedId)
    },
    BILLING_UPCOMING: {
      subject: '[ADMIN JALENKU] Pengingat Tagihan Pelanggan — ' + relatedId,
      title: 'Tagihan Pelanggan Mendekati Jatuh Tempo',
      bodyLines: ['Tagihan ' + relatedId + ' telah dikirimkan pengingat jatuh tempo kepada pelanggan.'],
      ctaLabel: 'Lihat Daftar Tagihan',
      ctaUrl: appUrl + '/admin?tab=billing'
    },
    BILLING_PAID: {
      subject: '[JALENKU INDONESIA] Konfirmasi Tagihan Lunas — ' + relatedId,
      title: 'Pembayaran Tagihan Lunas',
      bodyLines: ['Terima kasih, tagihan ' + relatedId + ' telah kami terima dan berstatus LUNAS.'],
      ctaLabel: 'Lihat Riwayat Tagihan',
      ctaUrl: appUrl + '/dashboard?tab=billing'
    },
    ADMIN_MESSAGE: {
      subject: payload.subject || '[JALENKU INDONESIA] Pesan dari Admin',
      title: payload.title || 'Pesan Resmi dari Tim Admin',
      bodyLines: payload.bodyLines || [String(d.message || 'Terdapat pembaruan dari Admin JALENKU INDONESIA.')],
      ctaLabel: 'Buka Dashboard',
      ctaUrl: appUrl + '/dashboard'
    },
    TEST_EMAIL: {
      subject: '[TEST] Pengujian Koneksi Email GAS JALENKU INDONESIA',
      title: 'Pengujian Sistem Email GAS Berhasil',
      bodyLines: [
        'Email uji ini membuktikan koneksi Web App Google Apps Script ke sistem JALENKU INDONESIA berjalan normal dengan zona waktu Asia/Jakarta (WIB).'
      ]
    }
  };

  var tpl = map[emailType] || {
    subject: payload.subject || '[JALENKU INDONESIA] Informasi Akun',
    title: payload.title || 'Pemberitahuan Sistem JALENKU INDONESIA',
    bodyLines: payload.bodyLines || ['Terdapat pembaruan status pada akun Anda di JALENKU INDONESIA.']
  };

  return {
    subject: payload.subject || tpl.subject,
    htmlBody: buildJalenkuEmailHtml({
      title: payload.title || tpl.title,
      recipientName: recipientName,
      bodyLines: payload.bodyLines || tpl.bodyLines,
      details: payload.details || d.details || [],
      highlightTitle: tpl.highlightTitle,
      highlightBox: tpl.highlightBox,
      ctaLabel: payload.ctaLabel || tpl.ctaLabel,
      ctaUrl: payload.ctaUrl || tpl.ctaUrl
    }, cfg)
  };
}
