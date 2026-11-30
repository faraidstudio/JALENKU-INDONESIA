/**
 * EmailTemplates.gs — Template Email HTML Responsif JALENKU INDONESIA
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

function buildBillingEmailHtml(params, cfg) {
  var color = (cfg && cfg.primaryColor) || '#033EDD';
  var resolvedLogoUrl = resolveGasLogoUrl(cfg && cfg.emailLogoUrl);
  var logoHtml =
    '<div style="display:inline-block;background:#033EDD;padding:10px;border-radius:12px;margin:0 auto;">' +
    '<img src="' + escapeHtmlGas(resolvedLogoUrl) + '" alt="JALENKU INDONESIA" width="56" height="56" style="display:block;width:56px;height:56px;margin:0 auto;border:0;outline:none;" />' +
    '</div>';

  var footer = (cfg && cfg.footerText) || 'JALENKU INDONESIA — Pusat Pembelian Produk Digital Terpercaya.';
  var detailsRows = (params.details || []).map(function (d) {
    return '<tr><td style="padding:8px 0;color:#64748B;font-size:13px;border-bottom:1px solid #E2E8F0;">' +
      escapeHtmlGas(d.label) +
      '</td><td style="padding:8px 0;color:#0F172A;font-size:13px;font-weight:600;text-align:right;border-bottom:1px solid #E2E8F0;">' +
      escapeHtmlGas(d.value) + '</td></tr>';
  }).join('');

  var cta = params.ctaUrl
    ? '<div style="margin:24px 0;"><a href="' + escapeHtmlGas(params.ctaUrl) + '" style="display:inline-block;background:' + color + ';color:#FFFFFF;text-decoration:none;font-weight:700;font-size:14px;padding:12px 24px;border-radius:8px;">' + escapeHtmlGas(params.ctaLabel || 'BAYAR SEKARANG') + '</a></div>'
    : '';

  var bodyParagraphs = (params.bodyLines || []).map(function (line) {
    return '<p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#334155;">' + escapeHtmlGas(line) + '</p>';
  }).join('');

  return '<!doctype html><html><body style="margin:0;padding:24px;background:#F1F5F9;font-family:Arial,sans-serif;color:#0F172A;">' +
    '<div style="max-width:600px;margin:0 auto;background:#FFFFFF;border-radius:12px;overflow:hidden;border:1px solid #E2E8F0;">' +
    '<div style="background:' + color + ';padding:24px 28px;text-align:center;color:#FFFFFF;">' + logoHtml +
    '<div style="font-size:15px;font-weight:800;letter-spacing:0.02em;color:#FFFFFF;margin-top:8px;">JALENKU INDONESIA</div>' +
    '<div style="font-size:12px;color:#DBEAFE;margin-top:3px;">Pusat Produk Digital Terpercaya</div></div>' +
    '<div style="padding:28px;">' +
    '<h2 style="margin:0 0 12px;font-size:20px;color:#0F172A;">' + escapeHtmlGas(params.title) + '</h2>' +
    '<p style="margin:0 0 16px;font-size:14px;color:#334155;">Halo ' + escapeHtmlGas(params.recipientName) + ',</p>' +
    bodyParagraphs +
    (detailsRows ? '<table style="width:100%;border-collapse:collapse;margin:18px 0;">' + detailsRows + '</table>' : '') +
    cta +
    '</div>' +
    '<div style="background:#F8FAFC;padding:18px 28px;border-top:1px solid #E2E8F0;font-size:12px;color:#64748B;">' +
    escapeHtmlGas(footer) + '</div></div></body></html>';
}
