import { Router } from 'express';
import { requireAuth, type AuthedRequest } from '../middleware/auth.js';
import {
  appendSheetRow,
  enrichProductsWithMetadata,
  getEmailConfig,
  getSettingsMap,
  readSheet,
  saveOrderFeeMetadata,
  upsertSheetRow,
  withLock,
} from '../services/googleSheets.js';
import {
  createSnapTransaction,
  getMidtransTransactionStatus,
  isMidtransProduction,
  processMidtransNotification,
} from '../services/midtrans.js';
import { dispatchEmail } from '../services/gasEmail.js';
import { sendAdminPushNotification, sendUserPushNotification } from '../services/webPush.js';
import { getAppBaseUrl } from '../services/workspaceContext.js';
import type {
  CategoryRecord,
  OrderItemRecord,
  OrderRecord,
  PointRecord,
  ProductRecord,
  UserRecord,
  VoucherRecord,
  VoucherUsageRecord,
} from '../../src/types/index.js';
import { formatWibDateOnly, generateId, nowWibIso, sanitizeText } from '../utils/crypto.js';
import { resolveCheckoutFormType } from '../../src/utils/checkoutForm.js';
import {
  calculateAdminFee,
  calculateMidtransGatewayFee,
  formatAdminFeePercentLabel,
  getMidtransFeeConfigFromSettings,
  normalizeAdminFeePercent,
  parseMidtransChannelId,
} from '../../src/utils/pricing.js';

export const orderRouter = Router();

interface CheckoutLineInput {
  productId: string;
  variationId?: string;
  quantity: number;
}

orderRouter.post('/orders/checkout', requireAuth, async (req: AuthedRequest, res) => {
  const user = req.userRecord!;
  const itemsInput = Array.isArray(req.body.items) ? (req.body.items as CheckoutLineInput[]) : [];
  const namaPelanggan = sanitizeText(req.body.namaPelanggan, 100) || user.nama;
  const emailInput = sanitizeText(req.body.email, 120);
  const isValidEmailInput = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailInput);
  const email = isValidEmailInput ? emailInput : user.email;
  const phoneNumber = sanitizeText(req.body.phoneNumber, 30);
  const whatsappInput = sanitizeText(req.body.whatsapp, 30);
  const whatsapp = phoneNumber || whatsappInput || user.whatsapp || '';
  const gameUserId = sanitizeText(req.body.gameUserId, 80);
  const gameServer = sanitizeText(req.body.gameServer, 80);
  const emailChoiceMode = req.body.emailChoiceMode === 'NOTES_ONLY' ? 'NOTES_ONLY' : 'EMAIL_AND_NOTES';
  const voucherCode = sanitizeText(req.body.voucherCode, 40).toUpperCase();
  const pointsToUse = Math.max(0, Math.floor(Number(req.body.pointsToUse || 0)));
  const rawCatatan = sanitizeText(req.body.catatan, 400);
  const paymentChannel = parseMidtransChannelId(req.body.paymentChannel);
  const isTest = Boolean(req.body.isTest);

  if (itemsInput.length === 0) {
    res.status(400).json({ error: 'Keranjang belanja kosong.' });
    return;
  }

  try {
    const result = await withLock(`checkout:${user.user_id}`, async () => {
      const [rawProducts, categories, settings] = await Promise.all([
        readSheet<ProductRecord>('Products'),
        readSheet<CategoryRecord>('Categories'),
        getSettingsMap(),
      ]);
      const products = await enrichProductsWithMetadata(rawProducts);
      const categoryMap = new Map(categories.map((c) => [c.kategori_id, c]));
      const pointValueRupiah = Number(settings.point_value_rupiah || 100);
      const adminFeePercent = normalizeAdminFeePercent(settings.admin_fee_percent);
      const midtransFeeConfig = getMidtransFeeConfigFromSettings(settings);

      let subtotal = 0;
      let needsGameId = false;
      let needsPhone = false;
      let needsEmail = false;

      const orderItems: Array<{
        product: ProductRecord;
        variationName: string;
        unitPrice: number;
        quantity: number;
        lineSubtotal: number;
      }> = [];

      for (const line of itemsInput) {
        const qty = Math.floor(Number(line.quantity || 0));
        if (qty <= 0 || qty > 100) {
          throw new Error('Jumlah pembelian tidak valid.');
        }
        const product = products.find((p) => p.product_id === line.productId && p.status === 'AKTIF');
        if (!product) {
          throw new Error(`Produk ${line.productId} tidak ditemukan atau tidak aktif.`);
        }

        const catFormType = resolveCheckoutFormType(
          categoryMap.get(product.kategori_id) || { kategori_id: product.kategori_id }
        );
        if (catFormType === 'GAME_USER_SERVER') needsGameId = true;
        if (catFormType === 'PHONE_NUMBER') needsPhone = true;
        if (catFormType === 'EMAIL_AND_NOTES') needsEmail = true;
        if (catFormType === 'CHOICE_EMAIL_OR_NOTES' && emailChoiceMode === 'EMAIL_AND_NOTES') {
          needsEmail = true;
        }

        let unitPrice =
          product.harga_promo > 0 && product.harga_promo < product.harga_jual
            ? product.harga_promo
            : product.harga_jual;
        let variationName = '';
        let availableStock = product.stok;

        if (line.variationId && product.variasi?.length) {
          const v = product.variasi.find((vr) => vr.id === line.variationId || vr.nama === line.variationId);
          if (!v) throw new Error(`Variasi produk tidak valid untuk ${product.nama_produk}`);
          unitPrice = v.harga_promo > 0 && v.harga_promo < v.harga_jual ? v.harga_promo : v.harga_jual;
          variationName = v.nama;
          if (product.sistem_pengiriman === 'MANUAL') {
            availableStock = v.stok;
          }
        }

        if (availableStock < qty) {
          throw new Error(`Stok tidak mencukupi untuk ${product.nama_produk} (tersedia ${availableStock}).`);
        }

        const lineSubtotal = unitPrice * qty;
        subtotal += lineSubtotal;
        orderItems.push({ product, variationName, unitPrice, quantity: qty, lineSubtotal });
      }

      if (needsGameId && (!gameUserId || !gameServer)) {
        throw new Error('Nomor User ID dan Region/Server wajib diisi.');
      }
      if (needsPhone && !phoneNumber) {
        throw new Error('Nomor HP wajib diisi untuk kategori Pulsa dan Paket Data.');
      }
      if (needsEmail && !emailInput) {
        throw new Error('Email wajib diisi.');
      }

      const noteParts: string[] = [];
      if (needsGameId) {
        noteParts.push(`User ID: ${gameUserId}`, `Server/Region: ${gameServer}`);
      }
      if (needsPhone) {
        noteParts.push(`Nomor HP: ${phoneNumber}`);
      }
      if (needsEmail && emailInput) {
        noteParts.push(`Email Aktivasi: ${emailInput}`);
      }
      if (rawCatatan) {
        noteParts.push(`Catatan: ${rawCatatan}`);
      }
      const catatan = sanitizeText(noteParts.join(' | '), 500);

      // Server-side Voucher validation & discount calculation
      let voucherDiscount = 0;
      let appliedVoucher: VoucherRecord | null = null;
      if (voucherCode) {
        const vouchers = await readSheet<VoucherRecord>('Vouchers');
        const v = vouchers.find((x) => x.kode_voucher.toUpperCase() === voucherCode && x.status === 'AKTIF');
        if (!v) throw new Error('Kode voucher tidak valid atau tidak aktif.');
        const today = formatWibDateOnly();
        if (v.masa_berlaku && v.masa_berlaku < today) throw new Error('Voucher sudah kedaluwarsa.');
        if (v.kuota > 0 && v.kuota_terpakai >= v.kuota) throw new Error('Kuota voucher habis.');
        if (subtotal < v.minimal_pembelian) {
          throw new Error(`Minimal belanja voucher Rp ${v.minimal_pembelian.toLocaleString('id-ID')}.`);
        }
        const usages = await readSheet<VoucherUsageRecord>('Voucher_Usage');
        if (usages.some((u) => u.voucher_id === v.voucher_id && u.user_id === user.user_id)) {
          throw new Error('Voucher sudah pernah digunakan pada akun Anda.');
        }
        voucherDiscount =
          v.jenis_diskon === 'PERSENTASE'
            ? Math.floor((subtotal * v.nilai_diskon) / 100)
            : v.nilai_diskon;
        if (v.maksimal_diskon > 0) voucherDiscount = Math.min(voucherDiscount, v.maksimal_diskon);
        voucherDiscount = Math.min(voucherDiscount, subtotal);
        appliedVoucher = v;
      }

      const storeAdminFee = calculateAdminFee(subtotal, adminFeePercent);

      // Server-side Loyalty Points validation
      let actualPointsUsed = 0;
      let pointsDiscount = 0;
      if (pointsToUse > 0) {
        if (pointsToUse > user.total_poin) {
          throw new Error('Saldo poin tidak mencukupi.');
        }
        const remainingAfterVoucher = Math.max(0, subtotal + storeAdminFee - voucherDiscount);
        const maxRedeemablePoints = Math.floor(remainingAfterVoucher / pointValueRupiah);
        actualPointsUsed = Math.min(pointsToUse, maxRedeemablePoints);
        pointsDiscount = actualPointsUsed * pointValueRupiah;
      }

      const totalDiscount = voucherDiscount + pointsDiscount;
      const netBeforeGateway = Math.max(1000, subtotal + storeAdminFee - totalDiscount);
      const gatewayCalc = calculateMidtransGatewayFee(
        netBeforeGateway,
        paymentChannel,
        midtransFeeConfig
      );
      const gatewayFee = gatewayCalc.gatewayFee;
      const totalAdminFee = storeAdminFee + gatewayFee;
      const totalBayar = gatewayCalc.grossAmount;
      const effectivePercent =
        storeAdminFee === 0 && gatewayFee > 0 && gatewayCalc.percentValue > 0
          ? Math.round(gatewayCalc.percentValue * 1000) / 1000
          : adminFeePercent;
      const orderId = generateId(isTest ? 'TEST-ORD' : 'ORD');
      const now = nowWibIso();

      const snapItems: Array<{ id: string; price: number; quantity: number; name: string }> = orderItems.map((it) => ({
        id: it.product.product_id,
        price: Math.round(it.unitPrice),
        quantity: it.quantity,
        name: it.variationName ? `${it.product.nama_produk} (${it.variationName})` : it.product.nama_produk,
      }));
      if (storeAdminFee > 0) {
        snapItems.push({
          id: 'STORE-FEE',
          price: storeAdminFee,
          quantity: 1,
          name: `Biaya Layanan (${formatAdminFeePercentLabel(adminFeePercent)})`,
        });
      }
      if (gatewayFee > 0) {
        snapItems.push({
          id: 'MIDTRANS-FEE',
          price: gatewayFee,
          quantity: 1,
          name: `Biaya Admin Midtrans (${gatewayCalc.channel.shortLabel})`.slice(0, 50),
        });
      }
      const grossBeforeAdj = snapItems.reduce((sum, item) => sum + item.price * item.quantity, 0);
      const adjDiff = Math.round(totalBayar) - grossBeforeAdj;
      if (adjDiff < 0) {
        snapItems.push({
          id: 'DISCOUNT',
          price: adjDiff,
          quantity: 1,
          name: 'Diskon Voucher & Poin',
        });
      } else if (adjDiff > 0) {
        snapItems.push({
          id: 'MIN-PAYMENT-ADJ',
          price: adjDiff,
          quantity: 1,
          name: 'Penyesuaian Minimal Pembayaran',
        });
      }

      const snap = await createSnapTransaction({
        orderId,
        grossAmount: totalBayar,
        customerName: namaPelanggan,
        customerEmail: email,
        customerPhone: whatsapp || '0800000000',
        items: snapItems,
        enabledPayments: gatewayCalc.enabledPayments,
      });

      const initialPaymentDetails = {
        label: gatewayCalc.channel.label,
        channel_id: paymentChannel,
        gateway_fee: gatewayFee,
        store_fee: storeAdminFee,
        fee_formula: gatewayCalc.feeSummary,
        enabled_payments: gatewayCalc.enabledPayments,
        updated_at: now,
      };

      const orderRecord: OrderRecord = {
        order_id: orderId,
        user_id: user.user_id,
        nama_pelanggan: namaPelanggan,
        email,
        whatsapp,
        tanggal_order: now,
        subtotal,
        diskon: totalDiscount,
        poin_digunakan: actualPointsUsed,
        total_bayar: totalBayar,
        payment_method: gatewayCalc.channel.label,
        payment_status: 'PENDING',
        fulfillment_status: 'MENUNGGU_PEMBAYARAN',
        midtrans_transaction_id: '',
        snap_token: snap.snapToken,
        tanggal_pembayaran: '',
        tanggal_selesai: '',
        catatan,
        biaya_admin: totalAdminFee,
        persen_biaya_admin: effectivePercent,
        payment_details: initialPaymentDetails,
      };
      await appendSheetRow<OrderRecord>('Orders', orderRecord);
      await saveOrderFeeMetadata(orderId, {
        biaya_admin: totalAdminFee,
        persen_biaya_admin: effectivePercent,
        payment_details: initialPaymentDetails,
      });

      for (const it of orderItems) {
        await appendSheetRow<OrderItemRecord>('Order_Items', {
          item_id: generateId('ITM'),
          order_id: orderId,
          product_id: it.product.product_id,
          nama_produk: it.product.nama_produk,
          variasi: it.variationName,
          harga: it.unitPrice,
          jumlah: it.quantity,
          subtotal: it.lineSubtotal,
        });
      }

      // Record voucher usage & increment quota
      if (appliedVoucher && voucherDiscount > 0) {
        await appendSheetRow<VoucherUsageRecord>('Voucher_Usage', {
          usage_id: generateId('VUS'),
          voucher_id: appliedVoucher.voucher_id,
          user_id: user.user_id,
          order_id: orderId,
          jumlah_diskon: voucherDiscount,
          tanggal: now,
        });
        await upsertSheetRow<VoucherRecord>('Vouchers', 'voucher_id', {
          ...appliedVoucher,
          kuota_terpakai: Number(appliedVoucher.kuota_terpakai || 0) + 1,
        });
      }

      // Deduct used points
      if (actualPointsUsed > 0) {
        await appendSheetRow<PointRecord>('Points', {
          point_id: generateId('PNT'),
          user_id: user.user_id,
          order_id: orderId,
          tipe: 'KELUAR',
          jumlah_poin: -actualPointsUsed,
          keterangan: `Potongan poin untuk order ${orderId}`,
          tanggal: now,
        });
        await upsertSheetRow<UserRecord>('Users', 'user_id', {
          ...user,
          whatsapp: whatsapp || user.whatsapp,
          total_poin: Math.max(0, Number(user.total_poin) - actualPointsUsed),
        });
      } else if (whatsapp && whatsapp !== user.whatsapp) {
        await upsertSheetRow<UserRecord>('Users', 'user_id', { ...user, whatsapp });
      }

      // Send Order Confirmation email via GAS
      const appUrl = getAppBaseUrl();
      const emailConfig = await getEmailConfig();
      await dispatchEmail({
        recipient: email,
        recipientType: 'CUSTOMER',
        emailType: 'ORDER_CREATED',
        relatedId: orderId,
        subject: `Jalenku Indonesia — Konfirmasi Pesanan ${orderId}`,
        title: 'Pesanan Anda Telah Dibuat',
        recipientName: namaPelanggan,
        bodyLines: [
          'Pesanan Anda berhasil dibuat dan sedang menunggu pembayaran.',
        ],
        details: [
          { label: 'Nomor Order', value: orderId },
          { label: 'Metode Pembayaran', value: gatewayCalc.channel.label },
          { label: 'Subtotal Produk', value: `Rp ${subtotal.toLocaleString('id-ID')}` },
          ...(storeAdminFee > 0
            ? [{ label: `Biaya Layanan (${formatAdminFeePercentLabel(adminFeePercent)})`, value: `Rp ${storeAdminFee.toLocaleString('id-ID')}` }]
            : []),
          ...(gatewayFee > 0
            ? [{ label: `Biaya Admin Midtrans (${gatewayCalc.feeSummary})`, value: `Rp ${gatewayFee.toLocaleString('id-ID')}` }]
            : []),
          { label: 'Diskon', value: `Rp ${totalDiscount.toLocaleString('id-ID')}` },
          { label: 'Total Pembayaran', value: `Rp ${totalBayar.toLocaleString('id-ID')}` },
        ],
        ctaLabel: 'Selesaikan Pembayaran',
        ctaUrl: `${appUrl}/dashboard?tab=orders&order=${orderId}`,
        uniqueKey: `ORDER_CREATED:${orderId}`,
      });

      await dispatchEmail({
        recipient: emailConfig.adminEmail || '',
        recipientType: 'ADMIN',
        emailType: 'NEW_ORDER',
        relatedId: orderId,
        subject: `Admin Jalenku Indonesia — Pesanan Baru ${orderId}`,
        title: 'Pesanan Baru Masuk',
        recipientName: 'Admin JALENKU',
        bodyLines: [`Pelanggan ${namaPelanggan} (${email}) membuat pesanan ${orderId} senilai Rp ${totalBayar.toLocaleString('id-ID')}.`],
        details: [
          { label: 'Nomor Order', value: orderId },
          { label: 'Metode Pembayaran', value: gatewayCalc.channel.label },
          { label: 'Pelanggan', value: `${namaPelanggan} (${email})` },
          { label: 'Total Pembayaran', value: `Rp ${totalBayar.toLocaleString('id-ID')}` },
        ],
        ctaLabel: 'Lihat Pesanan di Admin',
        ctaUrl: `${appUrl}/admin?tab=orders-all`,
        uniqueKey: `ADMIN_NEW_ORDER:${orderId}`,
      });

      // Web Push status-bar notifications (best-effort non-blocking)
      void Promise.all([
        sendUserPushNotification({
          userId: user.user_id,
          title: `Pesanan ${orderId} Dibuat`,
          body: `Total Rp ${totalBayar.toLocaleString('id-ID')}. Selesaikan pembayaran untuk memproses pesanan.`,
          url: `/dashboard?tab=orders&order=${orderId}`,
          tag: `order-${orderId}`,
          statusType: 'ORDER_CREATED',
        }),
        sendAdminPushNotification({
          title: `Pesanan Baru Masuk (${orderId})`,
          body: `${namaPelanggan} membuat pesanan senilai Rp ${totalBayar.toLocaleString('id-ID')}.`,
          url: '/admin?tab=orders-all',
          tag: `admin-order-${orderId}`,
          statusType: 'NEW_ORDER',
        }),
      ]);

      return {
        order: orderRecord,
        paymentChannel,
        enabledPayments: gatewayCalc.enabledPayments,
        snapToken: snap.snapToken,
        redirectUrl: snap.redirectUrl,
        midtransMode: snap.mode,
      };
    });

    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Checkout gagal' });
  }
});

// Midtrans Webhook (No user login required; verified via SHA512 signature)
orderRouter.post('/payments/midtrans-notification', async (req, res) => {
  try {
    const result = await processMidtransNotification({
      order_id: req.body.order_id,
      transaction_id: req.body.transaction_id,
      payment_type: req.body.payment_type,
      gross_amount: req.body.gross_amount,
      transaction_status: req.body.transaction_status,
      fraud_status: req.body.fraud_status,
      status_code: req.body.status_code,
      signature_key: req.body.signature_key,
      va_numbers: req.body.va_numbers,
      permata_va_number: req.body.permata_va_number,
      biller_code: req.body.biller_code,
      bill_key: req.body.bill_key,
      payment_code: req.body.payment_code,
      store: req.body.store,
      bank: req.body.bank,
      acquirer: req.body.acquirer,
      masked_card: req.body.masked_card,
      expiry_time: req.body.expiry_time,
      pdf_url: req.body.pdf_url,
    });
    if (!result.ok && result.message.includes('Signature')) {
      res.status(403).json(result);
      return;
    }
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Webhook error' });
  }
});

// Explicit Sandbox Simulation endpoint (ONLY when Midtrans is in sandbox/unconfigured preview mode)
orderRouter.post('/payments/simulate-sandbox', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const orderId = sanitizeText(req.body.orderId, 80);
    const status = sanitizeText(req.body.status, 30) || 'settlement';
    const paymentType = sanitizeText(req.body.paymentType, 40) || 'qris_sandbox';

    const orders = await readSheet<OrderRecord>('Orders');
    const order = orders.find((o) => o.order_id === orderId);
    if (!order) {
      res.status(404).json({ error: 'Order tidak ditemukan.' });
      return;
    }
    if (order.user_id !== req.userRecord!.user_id && req.userRecord!.role !== 'admin') {
      res.status(403).json({ error: 'Anda tidak memiliki akses ke pesanan ini.' });
      return;
    }
    if (await isMidtransProduction()) {
      res.status(403).json({ error: 'Simulasi Sandbox tidak tersedia pada mode Production.' });
      return;
    }

    const result = await processMidtransNotification({
      order_id: orderId,
      transaction_id: `SBX-${Date.now().toString(36).toUpperCase()}`,
      payment_type: paymentType,
      gross_amount: order.total_bayar,
      transaction_status: status,
      fraud_status: 'accept',
      status_code: '200',
      isSandboxSimulation: true,
    });

    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Simulasi gagal' });
  }
});

orderRouter.get('/payments/status/:orderId', requireAuth, async (req: AuthedRequest, res) => {
  try {
    const orders = await readSheet<OrderRecord>('Orders');
    const order = orders.find((o) => o.order_id === String(req.params.orderId));
    if (!order) {
      res.status(404).json({ error: 'Order tidak ditemukan' });
      return;
    }
    if (order.user_id !== req.userRecord!.user_id && req.userRecord!.role !== 'admin') {
      res.status(403).json({ error: 'Akses ditolak' });
      return;
    }
    const status = await getMidtransTransactionStatus(order.order_id);
    res.json({ order, midtransStatus: status });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal mengecek status pembayaran' });
  }
});
