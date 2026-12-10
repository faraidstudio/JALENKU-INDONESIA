import { formatDateId, formatRupiah } from '../services/api.js';
import { resolveDisplayImageUrl } from './imageUrl.js';
import {
  extractPaymentInstructionRows,
  formatPaymentMethodLabel,
  getUnifiedOrderStatusMeta,
  parseOrderNotes,
} from './orderStatus.js';
import type { OrderItemRecord, OrderRecord } from '../types/index.js';

const DEFAULT_STORE_LOGO_PATH = '/assets/aistudio/Jalenku_Chat_Bubble_Logo_fa183cd9.png';

export interface ReceiptOrder extends OrderRecord {
  items: OrderItemRecord[];
  digitalCodes: string[];
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const paragraphs = String(text || '').split(/\r?\n/);
  const lines: string[] = [];
  for (const para of paragraphs) {
    const words = para.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) continue;
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        if (ctx.measureText(word).width <= maxWidth) {
          current = word;
        } else {
          // Break ultra-long codes/tokens gracefully
          let slice = '';
          for (const ch of word) {
            if (ctx.measureText(slice + ch).width > maxWidth && slice) {
              lines.push(slice);
              slice = ch;
            } else {
              slice += ch;
            }
          }
          current = slice;
        }
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function loadImageSafe(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timeout = setTimeout(() => resolve(null), 2500);
    img.onload = () => {
      clearTimeout(timeout);
      resolve(img);
    };
    img.onerror = () => {
      clearTimeout(timeout);
      resolve(null);
    };
    img.src = src;
  });
}

function drawFallbackChatBubbleLogo(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
  ctx.save();
  drawRoundedRect(ctx, x, y, size, size, size * 0.18);
  ctx.fillStyle = '#033EDD';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.25)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#FF8A00';
  ctx.strokeStyle = '#FF8A00';
  ctx.lineWidth = Math.max(2, size * 0.045);
  drawRoundedRect(ctx, x + size * 0.18, y + size * 0.2, size * 0.34, size * 0.22, 4);
  ctx.stroke();
  drawRoundedRect(ctx, x + size * 0.1, y + size * 0.44, size * 0.28, size * 0.22, 4);
  ctx.stroke();
  drawRoundedRect(ctx, x + size * 0.26, y + size * 0.56, size * 0.3, size * 0.22, 4);
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = `900 ${Math.round(size * 0.18)}px "Plus Jakarta Sans", Arial, sans-serif`;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText('JA', x + size * 0.64, y + size * 0.32);
  ctx.fillStyle = '#FF8A00';
  ctx.fillText('LEN', x + size * 0.62, y + size * 0.52);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText('KU', x + size * 0.64, y + size * 0.72);
  ctx.restore();
}

export async function generateReceiptJpgBlob(
  order: ReceiptOrder,
  options?: { logoUrl?: string; storeName?: string; tagline?: string }
): Promise<Blob> {
  const width = 1080;
  const padX = 64;
  const cardX = 36;
  const cardW = width - cardX * 2;
  const innerW = cardW - padX * 2;

  const statusMeta = getUnifiedOrderStatusMeta(order);
  const methodLabel = formatPaymentMethodLabel(order.payment_method, order.payment_details);
  const paymentInstructions =
    statusMeta.status === 'MENUNGGU' ? extractPaymentInstructionRows(order) : [];
  const { adminNotes, customerNotes, deliveredNotes, cancellationNotes } = parseOrderNotes(order.catatan);

  // Measure height dynamically using an offscreen context
  const measureCanvas = document.createElement('canvas');
  measureCanvas.width = width;
  measureCanvas.height = 100;
  const mctx = measureCanvas.getContext('2d');
  if (!mctx) throw new Error('Canvas tidak tersedia di browser.');

  const headerH = 210;
  let contentH = 44; // top spacing inside body
  contentH += 92; // status banner + title
  contentH += 180; // transaction meta rows (order id, tanggal, pelanggan, metode bayar)

  if (paymentInstructions.length > 1) {
    contentH += 56 + paymentInstructions.length * 42 + 24;
  }

  // Items section
  contentH += 52;
  mctx.font = '600 24px "DM Sans", Arial, sans-serif';
  for (const item of order.items) {
    const label = `${item.nama_produk}${item.variasi ? ` (${item.variasi})` : ''}`;
    const wrapped = wrapCanvasText(mctx, label, innerW - 220);
    contentH += Math.max(1, wrapped.length) * 32 + 28;
  }
  if (order.items.length === 0) contentH += 56;
  contentH += 24;

  // Customer notes
  if (customerNotes.length > 0) {
    mctx.font = '500 22px "DM Sans", Arial, sans-serif';
    const noteLines = wrapCanvasText(mctx, customerNotes.join(' · '), innerW - 40);
    contentH += 66 + noteLines.length * 30 + 28;
  }

  // Financial breakdown
  const totalFee = Number(order.biaya_admin || 0);
  const gwFee = Number(order.payment_details?.gateway_fee || 0);
  const storeFee = Number(order.payment_details?.store_fee || 0);
  let feeRows = 2; // subtotal + total
  if (gwFee > 0 && storeFee > 0) feeRows += 2;
  else if (totalFee > 0) feeRows++;
  if (Number(order.diskon || 0) > 0) feeRows++;
  contentH += 44 + feeRows * 40 + 36;

  // Digital codes
  if (order.digitalCodes.length > 0) {
    mctx.font = '600 22px "JetBrains Mono", monospace';
    let codeBlockH = 54;
    for (const code of order.digitalCodes) {
      const wrapped = wrapCanvasText(mctx, code, innerW - 48);
      codeBlockH += wrapped.length * 30 + 18;
    }
    contentH += codeBlockH + 28;
  }

  // Admin / Delivery / Cancellation notes
  const highlightNotes = [
    ...adminNotes,
    ...(deliveredNotes.length && order.digitalCodes.length === 0 ? deliveredNotes : []),
    ...cancellationNotes,
  ];
  if (highlightNotes.length > 0) {
    mctx.font = '500 23px "DM Sans", Arial, sans-serif';
    const wrapped = wrapCanvasText(mctx, highlightNotes.join('\n'), innerW - 48);
    contentH += 72 + wrapped.length * 32 + 28;
  }

  const footerH = 110;
  const totalHeight = 36 + headerH + contentH + footerH + 36;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = totalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Gagal membuat canvas struk.');

  // Outer canvas background
  ctx.fillStyle = '#F1F5F9';
  ctx.fillRect(0, 0, width, totalHeight);

  // Main white receipt card
  drawRoundedRect(ctx, cardX, 36, cardW, totalHeight - 72, 24);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Blue Brand Header (clipped top)
  ctx.save();
  drawRoundedRect(ctx, cardX, 36, cardW, headerH + 24, 24);
  ctx.clip();
  const grad = ctx.createLinearGradient(cardX, 36, cardX + cardW, 36 + headerH);
  grad.addColorStop(0, '#033EDD');
  grad.addColorStop(1, '#041954');
  ctx.fillStyle = grad;
  ctx.fillRect(cardX, 36, cardW, headerH);
  ctx.restore();

  // Logo + Brand Text in Header
  const logoSrc =
    resolveDisplayImageUrl(options?.logoUrl || DEFAULT_STORE_LOGO_PATH, 's256') ||
    DEFAULT_STORE_LOGO_PATH;
  const logoImg =
    (await loadImageSafe(logoSrc)) ||
    (logoSrc !== DEFAULT_STORE_LOGO_PATH ? await loadImageSafe(DEFAULT_STORE_LOGO_PATH) : null);

  const logoBoxX = cardX + padX;
  const logoBoxY = 36 + 52;
  const logoBoxSize = 96;
  if (logoImg) {
    ctx.save();
    drawRoundedRect(ctx, logoBoxX, logoBoxY, logoBoxSize, logoBoxSize, 18);
    ctx.fillStyle = '#033EDD';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.clip();
    ctx.drawImage(logoImg, logoBoxX + 6, logoBoxY + 6, logoBoxSize - 12, logoBoxSize - 12);
    ctx.restore();
  } else {
    drawFallbackChatBubbleLogo(ctx, logoBoxX, logoBoxY, logoBoxSize);
  }

  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 32px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText(options?.storeName || 'JALENKU INDONESIA', logoBoxX + logoBoxSize + 24, logoBoxY + 12);
  ctx.fillStyle = '#DBEAFE';
  ctx.font = '500 20px "DM Sans", Arial, sans-serif';
  ctx.fillText(options?.tagline || 'Pusat Produk Digital Terpercaya', logoBoxX + logoBoxSize + 24, logoBoxY + 56);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#FF8A00';
  ctx.font = '800 19px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText('STRUK PEMBELIAN', cardX + cardW - padX, logoBoxY + 20);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 21px "JetBrains Mono", monospace';
  ctx.fillText(order.order_id, cardX + cardW - padX, logoBoxY + 50);

  let y = 36 + headerH + 36;
  const leftX = cardX + padX;
  const rightX = cardX + cardW - padX;

  // Status Box
  drawRoundedRect(ctx, leftX, y, innerW, 74, 14);
  ctx.fillStyle = '#F8FAFC';
  ctx.fill();
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.fillStyle = '#64748B';
  ctx.font = '600 18px "DM Sans", Arial, sans-serif';
  ctx.fillText('STATUS PESANAN', leftX + 22, y + 14);
  ctx.fillStyle = statusMeta.printTextColor;
  ctx.font = '800 24px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText(statusMeta.label.toUpperCase(), leftX + 22, y + 38);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#475569';
  ctx.font = '600 19px "DM Sans", Arial, sans-serif';
  ctx.fillText(statusMeta.sublabel, rightX - 22, y + 28);
  y += 96;

  // Transaction Info Rows
  const infoRows: Array<[string, string]> = [
    ['Tanggal Order', formatDateId(order.tanggal_order)],
    ['Pelanggan', `${order.nama_pelanggan} (${order.email})`],
    ['Metode Pembayaran', methodLabel],
    ...(order.tanggal_pembayaran ? [['Tanggal Bayar', formatDateId(order.tanggal_pembayaran)] as [string, string]] : []),
    ...(order.tanggal_selesai ? [['Tanggal Selesai', formatDateId(order.tanggal_selesai)] as [string, string]] : []),
  ];

  for (const [label, val] of infoRows) {
    ctx.textAlign = 'left';
    ctx.fillStyle = '#64748B';
    ctx.font = '500 21px "DM Sans", Arial, sans-serif';
    ctx.fillText(label, leftX, y);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#0F172A';
    ctx.font = '700 21px "DM Sans", Arial, sans-serif';
    ctx.fillText(val, rightX, y);
    y += 38;
  }

  y += 12;

  // Payment Account / VA Box if pending
  if (paymentInstructions.length > 1) {
    const boxH = 44 + paymentInstructions.length * 40;
    drawRoundedRect(ctx, leftX, y, innerW, boxH, 14);
    ctx.fillStyle = '#FFFBEB';
    ctx.fill();
    ctx.strokeStyle = '#FDE68A';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#B45309';
    ctx.font = '800 19px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.fillText('INSTRUKSI PEMBAYARAN / REKENING TUJUAN', leftX + 20, y + 14);

    let py = y + 48;
    for (const row of paymentInstructions) {
      ctx.textAlign = 'left';
      ctx.fillStyle = '#78350F';
      ctx.font = '500 20px "DM Sans", Arial, sans-serif';
      ctx.fillText(row.label, leftX + 20, py);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#0F172A';
      ctx.font = '700 21px "JetBrains Mono", monospace';
      ctx.fillText(row.value, rightX - 20, py);
      py += 38;
    }
    y += boxH + 24;
  }

  // Dashed divider
  ctx.save();
  ctx.setLineDash([8, 8]);
  ctx.strokeStyle = '#CBD5E1';
  ctx.beginPath();
  ctx.moveTo(leftX, y);
  ctx.lineTo(rightX, y);
  ctx.stroke();
  ctx.restore();
  y += 26;

  // Items
  ctx.textAlign = 'left';
  ctx.fillStyle = '#041954';
  ctx.font = '800 22px "Plus Jakarta Sans", Arial, sans-serif';
  ctx.fillText('RINCIAN PESANAN', leftX, y);
  y += 38;

  if (order.items.length === 0) {
    ctx.fillStyle = '#64748B';
    ctx.font = '500 22px "DM Sans", Arial, sans-serif';
    ctx.fillText('Pesanan Layanan Digital', leftX, y);
    y += 42;
  } else {
    for (const item of order.items) {
      const label = `${item.nama_produk}${item.variasi ? ` (${item.variasi})` : ''}`;
      ctx.font = '700 23px "DM Sans", Arial, sans-serif';
      const wrapped = wrapCanvasText(ctx, label, innerW - 220);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#0F172A';
      wrapped.forEach((line, i) => {
        ctx.fillText(line, leftX, y + i * 30);
      });
      ctx.textAlign = 'right';
      ctx.fillStyle = '#0F172A';
      ctx.font = '700 23px "DM Sans", Arial, sans-serif';
      ctx.fillText(formatRupiah(item.subtotal), rightX, y);

      const qtyY = y + wrapped.length * 30;
      ctx.textAlign = 'left';
      ctx.fillStyle = '#64748B';
      ctx.font = '500 19px "DM Sans", Arial, sans-serif';
      ctx.fillText(`${item.jumlah}x @ ${formatRupiah(item.harga)}`, leftX, qtyY);
      y = qtyY + 34;
    }
  }

  if (customerNotes.length > 0) {
    ctx.font = '500 21px "DM Sans", Arial, sans-serif';
    const noteLines = wrapCanvasText(ctx, customerNotes.join(' · '), innerW - 40);
    const boxH = 54 + noteLines.length * 28;
    drawRoundedRect(ctx, leftX, y, innerW, boxH, 12);
    ctx.fillStyle = '#F8FAFC';
    ctx.fill();
    ctx.strokeStyle = '#E2E8F0';
    ctx.stroke();
    ctx.textAlign = 'left';
    ctx.fillStyle = '#475569';
    ctx.font = '700 18px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.fillText('DATA PESANAN PEMBELI', leftX + 20, y + 14);
    ctx.fillStyle = '#0F172A';
    ctx.font = '500 21px "DM Sans", Arial, sans-serif';
    noteLines.forEach((ln, i) => ctx.fillText(ln, leftX + 20, y + 42 + i * 28));
    y += boxH + 22;
  }

  // Pricing Summary
  y += 8;
  drawRoundedRect(ctx, leftX, y, innerW, 44 + feeRows * 40, 14);
  ctx.fillStyle = '#F8FAFC';
  ctx.fill();
  ctx.strokeStyle = '#E2E8F0';
  ctx.stroke();

  let fy = y + 20;
  const drawPriceRow = (lbl: string, val: string, bold = false, valColor = '#0F172A') => {
    ctx.textAlign = 'left';
    ctx.fillStyle = bold ? '#041954' : '#64748B';
    ctx.font = `${bold ? '800 24px' : '500 21px'} "DM Sans", Arial, sans-serif`;
    ctx.fillText(lbl, leftX + 20, fy);
    ctx.textAlign = 'right';
    ctx.fillStyle = valColor;
    ctx.font = `${bold ? '800 26px' : '700 21px'} "DM Sans", Arial, sans-serif`;
    ctx.fillText(val, rightX - 20, fy);
    fy += 40;
  };

  drawPriceRow('Subtotal Produk', formatRupiah(order.subtotal));
  const formulaLabel = order.payment_details?.fee_formula;
  if (gwFee > 0 && storeFee > 0) {
    drawPriceRow('Biaya Layanan Toko', `+${formatRupiah(storeFee)}`);
    drawPriceRow(
      `Biaya Admin Midtrans${formulaLabel ? ` (${formulaLabel})` : ''}`,
      `+${formatRupiah(gwFee)}`
    );
  } else if (totalFee > 0) {
    const feeTitle =
      gwFee > 0 || formulaLabel
        ? `Biaya Admin Midtrans${formulaLabel ? ` (${formulaLabel})` : ''}`
        : `Biaya Layanan${Number(order.persen_biaya_admin || 0) > 0 ? ` (${order.persen_biaya_admin}%)` : ''}`;
    drawPriceRow(feeTitle, `+${formatRupiah(totalFee)}`);
  }
  if (Number(order.diskon || 0) > 0) {
    drawPriceRow('Diskon Voucher & Poin', `-${formatRupiah(Number(order.diskon || 0))}`, false, '#047857');
  }
  drawPriceRow('TOTAL PEMBAYARAN', formatRupiah(order.total_bayar), true, '#033EDD');
  y += 44 + feeRows * 40 + 24;

  // Digital Codes
  if (order.digitalCodes.length > 0) {
    ctx.font = '600 22px "JetBrains Mono", monospace';
    const allCodeLines: string[] = [];
    for (const c of order.digitalCodes) {
      allCodeLines.push(...wrapCanvasText(ctx, c, innerW - 48));
    }
    const codeBoxH = 56 + allCodeLines.length * 30;
    drawRoundedRect(ctx, leftX, y, innerW, codeBoxH, 14);
    ctx.fillStyle = '#ECFDF5';
    ctx.fill();
    ctx.strokeStyle = '#A7F3D0';
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = '#047857';
    ctx.font = '800 19px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.fillText('KODE PRODUK DIGITAL', leftX + 20, y + 14);

    ctx.fillStyle = '#064E3B';
    ctx.font = '600 22px "JetBrains Mono", monospace';
    allCodeLines.forEach((ln, i) => ctx.fillText(ln, leftX + 20, y + 44 + i * 30));
    y += codeBoxH + 24;
  }

  // Admin Confirmation Notes
  if (highlightNotes.length > 0) {
    ctx.font = '600 22px "DM Sans", Arial, sans-serif';
    const noteLines = wrapCanvasText(ctx, highlightNotes.join('\n'), innerW - 48);
    const noteBoxH = 62 + noteLines.length * 30;
    drawRoundedRect(ctx, leftX, y, innerW, noteBoxH, 14);
    ctx.fillStyle = statusMeta.status === 'GAGAL' ? '#FFF1F2' : '#EFF6FF';
    ctx.fill();
    ctx.strokeStyle = statusMeta.status === 'GAGAL' ? '#FECDD3' : '#BFDBFE';
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.fillStyle = statusMeta.status === 'GAGAL' ? '#BE123C' : '#033EDD';
    ctx.font = '800 19px "Plus Jakarta Sans", Arial, sans-serif';
    ctx.fillText(
      statusMeta.status === 'GAGAL' ? 'KETERANGAN PEMBATALAN' : 'CATATAN KONFIRMASI ADMIN',
      leftX + 20,
      y + 14
    );

    ctx.fillStyle = '#041954';
    ctx.font = '600 22px "DM Sans", Arial, sans-serif';
    noteLines.forEach((ln, i) => ctx.fillText(ln, leftX + 20, y + 46 + i * 30));
  }

  // Receipt Footer
  const footerY = totalHeight - 36 - footerH;
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(cardX + 2, footerY, cardW - 4, footerH - 18);
  ctx.strokeStyle = '#E2E8F0';
  ctx.beginPath();
  ctx.moveTo(cardX, footerY);
  ctx.lineTo(cardX + cardW, footerY);
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#475569';
  ctx.font = '600 20px "DM Sans", Arial, sans-serif';
  ctx.fillText('Struk ini merupakan bukti transaksi resmi dari JALENKU INDONESIA.', width / 2, footerY + 26);
  ctx.fillStyle = '#94A3B8';
  ctx.font = '500 17px "DM Sans", Arial, sans-serif';
  ctx.fillText('Simpan struk ini sebagai bukti pembayaran dan garansi layanan.', width / 2, footerY + 58);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) reject(new Error('Gagal mengekspor struk menjadi gambar JPG.'));
        else resolve(blob);
      },
      'image/jpeg',
      0.95
    );
  });
}

export async function downloadReceiptJpg(
  order: ReceiptOrder,
  options?: { logoUrl?: string; storeName?: string; tagline?: string }
): Promise<void> {
  const blob = await generateReceiptJpgBlob(order, options);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Struk-${order.order_id}.jpg`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function buildReceiptShareText(order: ReceiptOrder): string {
  const statusMeta = getUnifiedOrderStatusMeta(order);
  const methodLabel = formatPaymentMethodLabel(order.payment_method, order.payment_details);
  const { adminNotes } = parseOrderNotes(order.catatan);
  const itemsText =
    order.items.map((i) => `- ${i.nama_produk}${i.variasi ? ` (${i.variasi})` : ''} x${i.jumlah}`).join('\n') ||
    '- Layanan Digital Jalenku Indonesia';

  const lines = [
    `*STRUK PEMBELIAN JALENKU INDONESIA*`,
    `Order ID: ${order.order_id}`,
    `Status: ${statusMeta.label} (${statusMeta.sublabel})`,
    `Tanggal: ${formatDateId(order.tanggal_order)}`,
    `Metode Pembayaran: ${methodLabel}`,
    `Total Bayar: ${formatRupiah(order.total_bayar)}`,
    ``,
    `Rincian Produk:`,
    itemsText,
  ];

  if (statusMeta.status === 'MENUNGGU') {
    const instr = extractPaymentInstructionRows(order).slice(1);
    if (instr.length > 0) {
      lines.push('', 'Detail Pembayaran:');
      instr.forEach((r) => lines.push(`${r.label}: ${r.value}`));
    }
  }

  if (adminNotes.length > 0) {
    lines.push('', `Catatan Admin: ${adminNotes.join(' | ')}`);
  }

  return lines.join('\n');
}

export async function shareReceipt(
  order: ReceiptOrder,
  options?: { logoUrl?: string; storeName?: string; tagline?: string }
): Promise<'shared_file' | 'shared_text' | 'copied'> {
  const shareText = buildReceiptShareText(order);
  const title = `Struk Pembelian ${order.order_id} — JALENKU INDONESIA`;

  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      const blob = await generateReceiptJpgBlob(order, options);
      const file = new File([blob], `Struk-${order.order_id}.jpg`, { type: 'image/jpeg' });
      if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
        await navigator.share({ title, text: shareText, files: [file] });
        return 'shared_file';
      }
      await navigator.share({ title, text: shareText });
      return 'shared_text';
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw err;
      }
      // Fall through to clipboard copy if navigator.share blocked inside iframe
    }
  }

  await navigator.clipboard.writeText(shareText);
  return 'copied';
}
