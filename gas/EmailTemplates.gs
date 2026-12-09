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

var BOLD_BRAND_SUBJECT_GAS = 'Jalenku Indonesia';

function normalizeMathUnicodeToAsciiGas(str) {
  return String(str || '').replace(/[\uD835][\uDDD4-\uDDED]/g, function (pair) {
    var low = pair.charCodeAt(1);
    return String.fromCharCode(65 + (low - 0xDDD4));
  });
}

function formatEmailSubjectGas(rawSubject) {
  var clean = normalizeMathUnicodeToAsciiGas(String(rawSubject || '')).replace(/^\s+|\s+$/g, '');
  clean = clean
    .replace(/^\s*\[JALENKU INDONESIA\]\s*/i, BOLD_BRAND_SUBJECT_GAS + ' - ')
    .replace(/^\s*\[ADMIN JALENKU\]\s*/i, 'Admin ' + BOLD_BRAND_SUBJECT_GAS + ' - ')
    .replace(/^\s*\[KONFIRMASI ADMIN\]\s*/i, 'Konfirmasi Admin ' + BOLD_BRAND_SUBJECT_GAS + ' - ')
    .replace(/^\s*\[TEST\]\s*/i, '')
    .replace(/[\[\]]/g, '')
    .replace(/\s*—\s*/g, ' - ')
    .replace(/\s+/g, ' ')
    .replace(/^\s+|\s+$/g, '');

  clean = clean
    .replace(/ADMIN JALENKU(?:\s+INDONESIA)?/gi, 'Admin ' + BOLD_BRAND_SUBJECT_GAS)
    .replace(/JALENKU INDONESIA/gi, BOLD_BRAND_SUBJECT_GAS)
    .replace(/\bTERLAMBAT\b/g, 'Melewati Jatuh Tempo')
    .replace(/!+$/g, '')
    .replace(/^\s+|\s+$/g, '');

  return clean || BOLD_BRAND_SUBJECT_GAS;
}

function highlightBrandHtmlGas(escapedText, colorHex) {
  var hex = colorHex || '#0F172A';
  return String(escapedText || '').replace(
    /JALENKU INDONESIA/gi,
    '<strong style="font-weight:800;color:' + hex + ';">JALENKU INDONESIA</strong>'
  );
}

function extractDriveFileIdGas(rawUrl) {
  var str = String(rawUrl || '').trim();
  if (!str) return '';
  if (!/(drive\.google\.com|googleusercontent\.com)/i.test(str)) return '';
  var mPath = str.match(/\/(?:file\/)?d\/([a-zA-Z0-9_-]{15,})/);
  if (mPath && mPath[1]) return mPath[1];
  var mQuery = str.match(/[?&]id=([a-zA-Z0-9_-]{15,})/);
  if (mQuery && mQuery[1]) return mQuery[1];
  return '';
}

function isLocalhostGasUrl(url) {
  return /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?(\/|$)/i.test(String(url || '').trim());
}

function resolveGasLogoUrl(rawUrl, overrideAppUrl) {
  var pathOrUrl = String(rawUrl || '').trim();
  var cfgUrl = String((typeof getScriptConfig === 'function' && getScriptConfig().appUrl) || '').replace(/\/+$/, '');
  var prefUrl = String(overrideAppUrl || '').trim().replace(/\/+$/, '');
  var base = (prefUrl && !isLocalhostGasUrl(prefUrl)) ? prefUrl : ((cfgUrl && !isLocalhostGasUrl(cfgUrl)) ? cfgUrl : 'https://jalenkuindonesia.vercel.app');

  var driveId = extractDriveFileIdGas(pathOrUrl);
  if (driveId) {
    return 'https://lh3.googleusercontent.com/d/' + encodeURIComponent(driveId) + '=s256';
  }

  var isDefaultPath = !pathOrUrl ||
    pathOrUrl === '/assets/aistudio/Jalenku_Chat_Bubble_Logo_fa183cd9.png' ||
    pathOrUrl === '/assets/jalenku-email-logo.png' ||
    /\/assets\/(?:aistudio\/Jalenku_Chat_Bubble_Logo|jalenku-email-logo)/i.test(pathOrUrl);

  if (isDefaultPath) {
    try {
      var cachedDriveLogo = String(PropertiesService.getScriptProperties().getProperty('DRIVE_EMAIL_LOGO_URL') || '').trim();
      if (cachedDriveLogo && /^https:\/\//i.test(cachedDriveLogo)) {
        return cachedDriveLogo;
      }
    } catch (e) {}
    return base + '/assets/aistudio/Jalenku_Chat_Bubble_Logo_fa183cd9.png';
  }

  if (pathOrUrl.charAt(0) === '/') {
    return base + pathOrUrl;
  }
  return pathOrUrl;
}

function formatRupiahGas(amount) {
  var n = Math.round(Number(amount || 0));
  return 'Rp ' + n.toLocaleString('id-ID');
}

function buildJalenkuEmailHtml(params, cfg, overrideAppUrl) {
  var color = (cfg && cfg.primaryColor) || '#033EDD';
  var resolvedLogoUrl = resolveGasLogoUrl(cfg && cfg.emailLogoUrl, overrideAppUrl);
  var logoHtml =
    '<div style="display:inline-block;background:#033EDD;padding:6px;border-radius:14px;border:1px solid rgba(255,255,255,0.16);box-shadow:0 4px 12px rgba(0,0,0,0.14);margin:0 auto;">' +
    '<img data-jalenku-logo="1" src="' + escapeHtmlGas(resolvedLogoUrl) + '" alt="Jalenku Indonesia" width="64" height="64" style="display:block;width:64px;height:64px;margin:0 auto;border:0;outline:none;border-radius:10px;" />' +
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
    return '<p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#334155;">' + highlightBrandHtmlGas(escapeHtmlGas(line), '#0F172A') + '</p>';
  }).join('');

  var noteBox = params.highlightBox
    ? '<div style="margin:18px 0;padding:14px 16px;border-radius:10px;background:#EFF6FF;border:1px solid #BFDBFE;font-size:13px;line-height:1.6;color:#1E3A8A;">' +
        '<div style="font-weight:700;margin-bottom:4px;">' + escapeHtmlGas(params.highlightTitle || 'Informasi Penting') + '</div>' +
        '<div>' + highlightBrandHtmlGas(escapeHtmlGas(params.highlightBox), '#1E3A8A') + '</div>' +
      '</div>'
    : '';

  return '<!doctype html><html><body style="margin:0;padding:24px;background:#F1F5F9;font-family:\'Plus Jakarta Sans\',Arial,sans-serif;color:#0F172A;">' +
    '<div style="max-width:600px;margin:0 auto;background:#FFFFFF;border-radius:12px;overflow:hidden;border:1px solid #E2E8F0;">' +
    '<div style="background:' + color + ';padding:28px 24px;text-align:center;color:#FFFFFF;">' + logoHtml +
    '<div style="font-size:17px;font-weight:800;letter-spacing:0.04em;color:#FFFFFF;margin-top:14px;">JALENKU INDONESIA</div>' +
    '<div style="font-size:12px;color:#DBEAFE;margin-top:4px;">Pusat Produk Digital Terpercaya</div></div>' +
    '<div style="padding:28px 24px;">' +
    '<h2 style="margin:0 0 12px;font-size:20px;font-weight:700;color:#0F172A;">' + highlightBrandHtmlGas(escapeHtmlGas(params.title), '#0F172A') + '</h2>' +
    '<p style="margin:0 0 16px;font-size:14px;color:#334155;">Halo ' + escapeHtmlGas(params.recipientName || 'Pelanggan') + ',</p>' +
    bodyParagraphs +
    noteBox +
    (detailsRows ? '<table style="width:100%;border-collapse:collapse;margin:18px 0;">' + detailsRows + '</table>' : '') +
    cta +
    '</div>' +
    '<div style="background:#F8FAFC;padding:18px 24px;border-top:1px solid #E2E8F0;font-size:12px;line-height:1.5;color:#64748B;">' +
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
  var overrideAppUrl = String(payload.appUrl || '').trim().replace(/\/+$/, '');
  var appUrl = (overrideAppUrl && !isLocalhostGasUrl(overrideAppUrl)) ? overrideAppUrl : (scriptCfg.appUrl || 'https://jalenkuindonesia.vercel.app');

  // 1. Cek Custom Template Override dari sheet Email_Settings (khusus sesuai peran)
  var customTplKey = recipientType === 'ADMIN' ? ('ADMIN_' + emailType) : emailType;
  var customTpl = cfg && cfg.customTemplates && cfg.customTemplates[customTplKey];
  if (customTpl && customTpl.bodyHtml) {
    var customSubject = formatEmailSubjectGas(customTpl.subject || payload.subject || (BOLD_BRAND_SUBJECT_GAS + ' — ' + emailType));
    var resolvedCustomLogo = resolveGasLogoUrl(cfg && cfg.emailLogoUrl, appUrl);
    var adminNoteVal = String(payload.highlightBox || (payload.templateData && payload.templateData.catatan) || '');
    var customBody = String(customTpl.bodyHtml)
      .replace(/\{\{nama\}\}/g, escapeHtmlGas(recipientName))
      .replace(/\{\{related_id\}\}/g, escapeHtmlGas(relatedId))
      .replace(/\{\{order_id\}\}/g, escapeHtmlGas(relatedId))
      .replace(/\{\{billing_id\}\}/g, escapeHtmlGas(relatedId))
      .replace(/\{\{catatan_admin\}\}/g, escapeHtmlGas(adminNoteVal))
      .replace(/\{\{admin_note\}\}/g, escapeHtmlGas(adminNoteVal))
      .replace(/\{\{logo_url\}\}/g, escapeHtmlGas(resolvedCustomLogo));
    return {
      subject: customSubject,
      htmlBody: customBody
    };
  }

  // 2. Jika backend sudah mengirimkan htmlBody lengkap, gunakan langsung
  if (payload.htmlBody && String(payload.htmlBody).trim() !== '') {
    return {
      subject: formatEmailSubjectGas(payload.subject || (BOLD_BRAND_SUBJECT_GAS + ' — ' + emailType)),
      htmlBody: String(payload.htmlBody)
    };
  }

  // 3. Fallback template engine lengkap di GAS (jika dipanggil dengan emailType + templateData)
  var d = payload.templateData || {};
  var map = {
    WELCOME: {
      subject: 'Selamat Datang di ' + BOLD_BRAND_SUBJECT_GAS,
      title: 'Akun Anda Berhasil Terdaftar',
      bodyLines: [
        'Terima kasih telah bergabung di Jalenku Indonesia, pusat pembelian produk digital yang mudah, cepat, dan terpercaya.',
        'Anda kini dapat berbelanja produk digital, mengumpulkan poin loyalitas, dan memantau riwayat transaksi secara langsung.'
      ],
      ctaLabel: 'Mulai Belanja Sekarang',
      ctaUrl: appUrl + '/products'
    },
    NEW_CUSTOMER: {
      subject: 'Admin ' + BOLD_BRAND_SUBJECT_GAS + ' — Pelanggan Baru: ' + (recipientName || relatedId),
      title: 'Registrasi Pelanggan Baru',
      bodyLines: ['Pelanggan baru telah mendaftar di JALENKU INDONESIA.'],
      ctaLabel: 'Buka Panel Admin',
      ctaUrl: appUrl + '/admin?tab=customers'
    },
    ORDER_CREATED: {
      subject: BOLD_BRAND_SUBJECT_GAS + ' — Konfirmasi Pesanan ' + relatedId,
      title: 'Pesanan Anda Telah Dibuat',
      bodyLines: ['Pesanan Anda berhasil dibuat dan menunggu penyelesaian pembayaran.'],
      ctaLabel: 'Selesaikan Pembayaran',
      ctaUrl: appUrl + '/dashboard?tab=orders&order=' + encodeURIComponent(relatedId)
    },
    NEW_ORDER: {
      subject: 'Admin ' + BOLD_BRAND_SUBJECT_GAS + ' — Pesanan Baru ' + relatedId,
      title: 'Pesanan Baru Masuk',
      bodyLines: ['Terdapat pesanan baru masuk dengan nomor ' + relatedId + '.'],
      ctaLabel: 'Lihat Pesanan',
      ctaUrl: appUrl + '/admin?tab=orders-all'
    },
    PAYMENT_SUCCESS: {
      subject: BOLD_BRAND_SUBJECT_GAS + ' — Pembayaran Berhasil — ' + relatedId,
      title: 'Pembayaran Anda Berhasil Diterima',
      bodyLines: [
        'Pembayaran Anda telah terverifikasi. Pesanan Anda saat ini menunggu proses dan konfirmasi manual oleh tim Admin kami.',
        'Anda akan menerima email lanjutan beserta rincian produk setelah pesanan diselesaikan.'
      ],
      ctaLabel: 'Pantau Status Pesanan',
      ctaUrl: appUrl + '/dashboard?tab=orders&order=' + encodeURIComponent(relatedId)
    },
    MANUAL_ORDER_REQUIRED: {
      subject: 'Konfirmasi Admin ' + BOLD_BRAND_SUBJECT_GAS + ' — Pesanan Baru ' + relatedId,
      title: 'Pesanan Menunggu Konfirmasi Admin',
      bodyLines: ['Pesanan ' + relatedId + ' telah dibayar dan menunggu konfirmasi serta pengiriman dari Admin.'],
      ctaLabel: 'Konfirmasi di Admin',
      ctaUrl: appUrl + '/admin?tab=orders-pending'
    },
    PAYMENT_EXPIRED: {
      subject: BOLD_BRAND_SUBJECT_GAS + ' — Pembayaran Kedaluwarsa / Dibatalkan — ' + relatedId,
      title: 'Status Pembayaran Diperbarui',
      bodyLines: ['Batas waktu pembayaran untuk pesanan ' + relatedId + ' telah berakhir atau dibatalkan. Anda dapat membuat pesanan baru kapan saja.'],
      ctaLabel: 'Belanja Lagi',
      ctaUrl: appUrl + '/products'
    },
    ORDER_COMPLETED: {
      subject: BOLD_BRAND_SUBJECT_GAS + ' — Pesanan Selesai — ' + relatedId,
      title: 'Pesanan Anda Telah Selesai Diproses',
      bodyLines: ['Pesanan ' + relatedId + ' telah dikonfirmasi selesai oleh Admin JALENKU INDONESIA.'],
      highlightTitle: 'Catatan / Akses Produk',
      highlightBox: d.catatan || '',
      ctaLabel: 'Lihat Riwayat Transaksi',
      ctaUrl: appUrl + '/dashboard?tab=orders&order=' + encodeURIComponent(relatedId)
    },
    PRODUCT_DELIVERED: {
      subject: BOLD_BRAND_SUBJECT_GAS + ' — Produk Digital Dikirim — ' + relatedId,
      title: 'Produk Digital Anda Siap Digunakan',
      bodyLines: ['Detail akses atau lisensi produk untuk pesanan ' + relatedId + ' telah dikirimkan.'],
      ctaLabel: 'Buka Dashboard Pelanggan',
      ctaUrl: appUrl + '/dashboard?tab=orders&order=' + encodeURIComponent(relatedId)
    },
    ORDER_REFUNDED: {
      subject: BOLD_BRAND_SUBJECT_GAS + ' — Pembatalan & Refund — ' + relatedId,
      title: 'Transaksi Dibatalkan & Pengembalian Dana Diproses',
      bodyLines: ['Transaksi ' + relatedId + ' telah dibatalkan dan proses refund telah dicatat oleh Admin.'],
      ctaLabel: 'Lihat Riwayat Transaksi',
      ctaUrl: appUrl + '/dashboard?tab=orders&order=' + encodeURIComponent(relatedId)
    },
    ORDER_CANCELLED: {
      subject: BOLD_BRAND_SUBJECT_GAS + ' — Pesanan Dibatalkan — ' + relatedId,
      title: 'Pesanan Anda Telah Dibatalkan',
      bodyLines: ['Pesanan ' + relatedId + ' telah dibatalkan sebelum pembayaran diselesaikan.'],
      ctaLabel: 'Belanja Lagi',
      ctaUrl: appUrl + '/products'
    },
    SUBSCRIPTION_REMINDER: {
      subject: BOLD_BRAND_SUBJECT_GAS + ' — Pengingat Masa Aktif Langganan — ' + relatedId,
      title: 'Masa Aktif Langganan Mendekati Berakhir',
      bodyLines: ['Layanan langganan Anda akan segera berakhir. Segera perpanjang agar akses tetap lancar tanpa terputus.'],
      ctaLabel: 'Perpanjang Sekarang',
      ctaUrl: appUrl + '/dashboard?tab=subscriptions'
    },
    RENEWAL_CONFIRMED: {
      subject: BOLD_BRAND_SUBJECT_GAS + ' — Perpanjangan Langganan Berhasil — ' + relatedId,
      title: 'Langganan Anda Berhasil Diperpanjang',
      bodyLines: ['Terima kasih! Masa aktif langganan Anda telah berhasil diperpanjang.'],
      ctaLabel: 'Lihat Langganan',
      ctaUrl: appUrl + '/dashboard?tab=subscriptions'
    },
    VOUCHER_REDEEMED: {
      subject: BOLD_BRAND_SUBJECT_GAS + ' — Penukaran Poin Voucher Berhasil',
      title: 'Penukaran Poin Berhasil',
      bodyLines: ['Selamat! Poin loyalitas Anda berhasil ditukarkan menjadi kode voucher diskon JALENKU INDONESIA.'],
      ctaLabel: 'Gunakan Voucher Sekarang',
      ctaUrl: appUrl + '/products'
    },
    BILLING_NEW: {
      subject: BOLD_BRAND_SUBJECT_GAS + ' — Tagihan Baru — ' + relatedId,
      title: 'Tagihan Layanan Baru',
      bodyLines: ['Terdapat tagihan baru dengan nomor ' + relatedId + ' untuk akun Anda.'],
      ctaLabel: 'Bayar Tagihan',
      ctaUrl: appUrl + '/dashboard?tab=billing&pay=' + encodeURIComponent(relatedId)
    },
    BILLING_REMINDER: {
      subject: BOLD_BRAND_SUBJECT_GAS + ' - Pengingat Tagihan Jatuh Tempo - ' + relatedId,
      title: 'Pengingat Jatuh Tempo Tagihan',
      bodyLines: ['Tagihan ' + relatedId + ' akan segera jatuh tempo. Mohon selesaikan pembayaran tepat waktu.'],
      ctaLabel: 'Bayar Sekarang',
      ctaUrl: appUrl + '/dashboard?tab=billing&pay=' + encodeURIComponent(relatedId)
    },
    BILLING_OVERDUE: {
      subject: BOLD_BRAND_SUBJECT_GAS + ' - Pemberitahuan Keterlambatan Tagihan - ' + relatedId,
      title: 'Tagihan Melewati Tanggal Jatuh Tempo',
      bodyLines: ['Tagihan ' + relatedId + ' telah melewati batas waktu jatuh tempo. Mohon segera lakukan pembayaran.'],
      ctaLabel: 'Bayar Sekarang',
      ctaUrl: appUrl + '/dashboard?tab=billing&pay=' + encodeURIComponent(relatedId)
    },
    BILLING_UPCOMING: {
      subject: 'Admin ' + BOLD_BRAND_SUBJECT_GAS + ' — Pengingat Tagihan Pelanggan — ' + relatedId,
      title: 'Tagihan Pelanggan Mendekati Jatuh Tempo',
      bodyLines: ['Tagihan ' + relatedId + ' telah dikirimkan pengingat jatuh tempo kepada pelanggan.'],
      ctaLabel: 'Lihat Daftar Tagihan',
      ctaUrl: appUrl + '/admin?tab=billing'
    },
    BILLING_PAID: {
      subject: BOLD_BRAND_SUBJECT_GAS + ' — Konfirmasi Tagihan Lunas — ' + relatedId,
      title: 'Pembayaran Tagihan Lunas',
      bodyLines: ['Terima kasih, tagihan ' + relatedId + ' telah kami terima dan berstatus LUNAS.'],
      ctaLabel: 'Lihat Riwayat Tagihan',
      ctaUrl: appUrl + '/dashboard?tab=billing'
    },
    ADMIN_MESSAGE: {
      subject: payload.subject || (BOLD_BRAND_SUBJECT_GAS + ' — Pesan dari Admin'),
      title: payload.title || 'Pesan Resmi dari Tim Admin',
      bodyLines: payload.bodyLines || [String(d.message || 'Terdapat pembaruan dari Admin JALENKU INDONESIA.')],
      ctaLabel: 'Buka Dashboard',
      ctaUrl: appUrl + '/dashboard'
    },
    TEST_EMAIL: {
      subject: BOLD_BRAND_SUBJECT_GAS + ' - Konfirmasi Pengaturan Email Akun',
      title: 'Pengiriman Email Otomatis Sudah Aktif',
      bodyLines: [
        'Pengaturan pengiriman email otomatis untuk toko Jalenku Indonesia telah aktif dan berjalan normal dengan zona waktu Asia/Jakarta (WIB).'
      ]
    }
  };

  var tpl = map[emailType] || {
    subject: payload.subject || (BOLD_BRAND_SUBJECT_GAS + ' — Informasi Akun'),
    title: payload.title || 'Pemberitahuan Sistem JALENKU INDONESIA',
    bodyLines: payload.bodyLines || ['Terdapat pembaruan status pada akun Anda di JALENKU INDONESIA.']
  };

  return {
    subject: formatEmailSubjectGas(payload.subject || tpl.subject),
    htmlBody: buildJalenkuEmailHtml({
      title: payload.title || tpl.title,
      recipientName: recipientName,
      bodyLines: payload.bodyLines || tpl.bodyLines,
      details: payload.details || d.details || [],
      highlightTitle: payload.highlightTitle || tpl.highlightTitle,
      highlightBox: payload.highlightBox || tpl.highlightBox,
      ctaLabel: payload.ctaLabel || tpl.ctaLabel,
      ctaUrl: payload.ctaUrl || tpl.ctaUrl
    }, cfg, appUrl)
  };
}
