import { Router } from 'express';
import { requireAuth, type AuthedRequest } from '../middleware/auth.js';
import {
  appendSheetRow,
  enrichOrdersWithMetadata,
  getSettingsMap,
  prefetchSheets,
  readSheet,
  saveOrderFeeMetadata,
  upsertSheetRow,
  withLock,
} from '../services/googleSheets.js';
import {
  createSnapTransaction,
  recordSelectedPaymentChannel,
  syncPendingOrderFromMidtrans,
} from '../services/midtrans.js';
import { dispatchEmail } from '../services/gasEmail.js';
import { sendUserPushNotification } from '../services/webPush.js';
import { markNotificationRead } from '../services/notifications.js';
import { refreshSubscriptionStatuses } from '../services/subscriptions.js';
import type {
  BillingRecord,
  DigitalStockRecord,
  NotificationRecord,
  OrderItemRecord,
  OrderRecord,
  PointRecord,
  ProductRecord,
  SubscriptionRecord,
  UserRecord,
  VoucherRecord,
} from '../../src/types/index.js';
import { formatWibDateOnly, generateId, nowWibIso, sanitizeText } from '../utils/crypto.js';
import {
  calculateAdminFee,
  formatAdminFeePercentLabel,
  normalizeAdminFeePercent,
} from '../../src/utils/pricing.js';

export const customerRouter = Router();
customerRouter.use(requireAuth);

customerRouter.get('/customer/dashboard', async (req: AuthedRequest, res) => {
  try {
    const user = req.userRecord!;
    await prefetchSheets(['Subscriptions', 'Orders', 'Billing', 'Points', 'Notifications']);
    await refreshSubscriptionStatuses();

    const [orders, subs, bills, points, notifications] = await Promise.all([
      readSheet<OrderRecord>('Orders'),
      readSheet<SubscriptionRecord>('Subscriptions'),
      readSheet<BillingRecord>('Billing'),
      readSheet<PointRecord>('Points'),
      readSheet<NotificationRecord>('Notifications'),
    ]);

    const enrichedOrders = await enrichOrdersWithMetadata(orders.filter((o) => o.user_id === user.user_id));
    const myOrders = enrichedOrders;
    const mySubs = subs.filter((s) => s.user_id === user.user_id);
    const myBills = bills.filter((b) => b.user_id === user.user_id);
    const myPoints = points.filter((p) => p.user_id === user.user_id);
    const myNotifs = notifications.filter((n) => n.user_id === user.user_id || n.user_id === 'ALL');

    res.json({
      user,
      summary: {
        saldoPoin: user.total_poin,
        totalTransaksi: myOrders.length,
        transaksiBerhasil: myOrders.filter((o) => o.payment_status === 'BERHASIL').length,
        langgananAktif: mySubs.filter((s) => s.status_langganan === 'AKTIF' || s.status_langganan === 'AKAN_BERAKHIR').length,
        tagihanBelumDibayar: myBills.filter(
          (b) => b.status_tagihan === 'BELUM DIBAYAR' || b.status_tagihan === 'TERLAMBAT' || b.status_tagihan === 'MENUNGGU PEMBAYARAN'
        ).length,
        unreadNotifCount: myNotifs.filter((n) => n.user_id !== 'ALL' && n.status_baca === 'BELUM').length,
      },
      recentOrders: myOrders.sort((a, b) => b.tanggal_order.localeCompare(a.tanggal_order)).slice(0, 5),
      upcomingBills: myBills.filter((b) => b.status_tagihan !== 'LUNAS' && b.status_tagihan !== 'DIBATALKAN'),
      pointHistoryCount: myPoints.length,
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memuat dashboard' });
  }
});

customerRouter.get('/customer/orders', async (req: AuthedRequest, res) => {
  try {
    const user = req.userRecord!;
    await prefetchSheets(['Orders', 'Order_Items', 'Digital_Stock']);
    const [rawOrders, items, stocks] = await Promise.all([
      readSheet<OrderRecord>('Orders'),
      readSheet<OrderItemRecord>('Order_Items'),
      readSheet<DigitalStockRecord>('Digital_Stock'),
    ]);

    const userOrders = rawOrders
      .filter((o) => o.user_id === user.user_id)
      .sort((a, b) => b.tanggal_order.localeCompare(a.tanggal_order));

    // Sync recent pending real Midtrans orders so selected payment method/VA is visible even if user closed mid-flow
    const pendingToSync = userOrders
      .filter((o) => o.payment_status === 'PENDING' && !String(o.snap_token || '').startsWith('TEST-SNAP-'))
      .slice(0, 5);
    if (pendingToSync.length > 0) {
      await Promise.all(pendingToSync.map((o) => syncPendingOrderFromMidtrans(o)));
    }

    const latestOrders = pendingToSync.length > 0 ? await readSheet<OrderRecord>('Orders') : rawOrders;
    const myRawOrders = await enrichOrdersWithMetadata(
      latestOrders.filter((o) => o.user_id === user.user_id)
    );
    const myOrders = myRawOrders
      .sort((a, b) => b.tanggal_order.localeCompare(a.tanggal_order))
      .map((o) => ({
        ...o,
        items: items.filter((i) => i.order_id === o.order_id),
        digitalCodes:
          o.payment_status === 'BERHASIL'
            ? stocks.filter((s) => s.order_id === o.order_id).map((s) => s.kode_digital)
            : [],
      }));

    res.json({ orders: myOrders });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memuat riwayat pesanan' });
  }
});

customerRouter.post('/customer/orders/:orderId/payment-selection', async (req: AuthedRequest, res) => {
  try {
    const user = req.userRecord!;
    const updated = await recordSelectedPaymentChannel(String(req.params.orderId), user.user_id, {
      payment_type: typeof req.body.payment_type === 'string' ? req.body.payment_type : undefined,
      va_numbers: Array.isArray(req.body.va_numbers) ? req.body.va_numbers : undefined,
      permata_va_number: typeof req.body.permata_va_number === 'string' ? req.body.permata_va_number : undefined,
      biller_code: typeof req.body.biller_code === 'string' ? req.body.biller_code : undefined,
      bill_key: typeof req.body.bill_key === 'string' ? req.body.bill_key : undefined,
      payment_code: typeof req.body.payment_code === 'string' ? req.body.payment_code : undefined,
      store: typeof req.body.store === 'string' ? req.body.store : undefined,
      bank: typeof req.body.bank === 'string' ? req.body.bank : undefined,
      acquirer: typeof req.body.acquirer === 'string' ? req.body.acquirer : undefined,
      masked_card: typeof req.body.masked_card === 'string' ? req.body.masked_card : undefined,
      expiry_time: typeof req.body.expiry_time === 'string' ? req.body.expiry_time : undefined,
      pdf_url: typeof req.body.pdf_url === 'string' ? req.body.pdf_url : undefined,
      transaction_id: typeof req.body.transaction_id === 'string' ? req.body.transaction_id : undefined,
      isSandboxMode: Boolean(req.body.isSandboxMode),
    });
    if (!updated) {
      res.status(404).json({ error: 'Pesanan tidak ditemukan.' });
      return;
    }
    res.json({ order: updated });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal menyimpan pilihan metode pembayaran' });
  }
});

customerRouter.post('/customer/orders/:orderId/repay', async (req: AuthedRequest, res) => {
  try {
    const user = req.userRecord!;
    const orders = await readSheet<OrderRecord>('Orders');
    const order = orders.find((o) => o.order_id === req.params.orderId && o.user_id === user.user_id);
    if (!order) {
      res.status(404).json({ error: 'Pesanan tidak ditemukan.' });
      return;
    }
    if (order.payment_status !== 'PENDING') {
      res.status(400).json({ error: 'Hanya pesanan Menunggu Pembayaran yang dapat dibayar ulang.' });
      return;
    }
    const [enriched] = await enrichOrdersWithMetadata([order]);
    res.json({
      order: enriched || order,
      snapToken: order.snap_token,
      redirectUrl: `/checkout?order=${encodeURIComponent(order.order_id)}`,
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memproses pembayaran ulang' });
  }
});

customerRouter.get('/customer/subscriptions', async (req: AuthedRequest, res) => {
  try {
    await refreshSubscriptionStatuses();
    const subs = await readSheet<SubscriptionRecord>('Subscriptions');
    const mySubs = subs
      .filter((s) => s.user_id === req.userRecord!.user_id)
      .sort((a, b) => b.tanggal_mulai.localeCompare(a.tanggal_mulai));
    res.json({ subscriptions: mySubs });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memuat langganan' });
  }
});

customerRouter.post('/customer/subscriptions/:id/renew', async (req: AuthedRequest, res) => {
  try {
    const user = req.userRecord!;
    const subs = await readSheet<SubscriptionRecord>('Subscriptions');
    const sub = subs.find((s) => s.subscription_id === req.params.id && s.user_id === user.user_id);
    if (!sub) {
      res.status(404).json({ error: 'Langganan tidak ditemukan.' });
      return;
    }

    const [products, settings] = await Promise.all([
      readSheet<ProductRecord>('Products'),
      getSettingsMap(),
    ]);
    const product = products.find((p) => p.product_id === sub.product_id);
    const baseAmount = Math.max(1000, Number(sub.harga_perpanjangan || product?.harga_jual || 10000));
    const adminFeePercent = normalizeAdminFeePercent(settings.admin_fee_percent);
    const adminFee = calculateAdminFee(baseAmount, adminFeePercent);
    const amount = Math.max(1000, baseAmount + adminFee);
    const orderId = generateId('RNW');
    const now = nowWibIso();

    const snapItems: Array<{ id: string; price: number; quantity: number; name: string }> = [
      {
        id: sub.product_id,
        price: baseAmount,
        quantity: 1,
        name: `Perpanjangan ${sub.nama_produk}`.slice(0, 50),
      },
    ];
    if (adminFee > 0) {
      snapItems.push({
        id: 'ADMIN-FEE',
        price: adminFee,
        quantity: 1,
        name: `Biaya Layanan (${formatAdminFeePercentLabel(adminFeePercent)})`,
      });
    }

    const snap = await createSnapTransaction({
      orderId,
      grossAmount: amount,
      customerName: user.nama,
      customerEmail: user.email,
      customerPhone: user.whatsapp || '081234567890',
      items: snapItems,
    });

    const order: OrderRecord = {
      order_id: orderId,
      user_id: user.user_id,
      nama_pelanggan: user.nama,
      email: user.email,
      whatsapp: user.whatsapp,
      tanggal_order: now,
      subtotal: baseAmount,
      diskon: 0,
      poin_digunakan: 0,
      total_bayar: amount,
      payment_method: 'Midtrans Snap',
      payment_status: 'PENDING',
      fulfillment_status: 'MENUNGGU_PEMBAYARAN',
      midtrans_transaction_id: '',
      snap_token: snap.snapToken,
      tanggal_pembayaran: '',
      tanggal_selesai: '',
      catatan: `RENEW_SUB:${sub.subscription_id}`,
      biaya_admin: adminFee,
      persen_biaya_admin: adminFeePercent,
    };
    await appendSheetRow<OrderRecord>('Orders', order);
    if (adminFee > 0 || adminFeePercent > 0) {
      await saveOrderFeeMetadata(orderId, {
        biaya_admin: adminFee,
        persen_biaya_admin: adminFeePercent,
      });
    }
    await appendSheetRow<OrderItemRecord>('Order_Items', {
      item_id: generateId('ITM'),
      order_id: orderId,
      product_id: sub.product_id,
      nama_produk: `Perpanjangan ${sub.nama_produk}`,
      variasi: `${sub.periode} Hari`,
      harga: baseAmount,
      jumlah: 1,
      subtotal: baseAmount,
    });

    void sendUserPushNotification({
      userId: user.user_id,
      title: `Perpanjangan ${sub.nama_produk}`,
      body: `Order ${orderId} sebesar Rp ${amount.toLocaleString('id-ID')} siap dibayar.`,
      url: `/dashboard?tab=orders&order=${orderId}`,
      tag: `order-${orderId}`,
      statusType: 'ORDER_CREATED',
    });

    res.json({ order, snapToken: snap.snapToken, midtransMode: snap.mode });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal membuat order perpanjangan' });
  }
});

customerRouter.get('/customer/billing', async (req: AuthedRequest, res) => {
  try {
    const bills = await readSheet<BillingRecord>('Billing');
    const myBills = bills
      .filter((b) => b.user_id === req.userRecord!.user_id)
      .sort((a, b) => b.tanggal_dibuat.localeCompare(a.tanggal_dibuat));
    res.json({ billing: myBills });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memuat tagihan' });
  }
});

customerRouter.post('/customer/billing/:id/pay', async (req: AuthedRequest, res) => {
  try {
    const user = req.userRecord!;
    const bills = await readSheet<BillingRecord>('Billing');
    const bill = bills.find((b) => b.billing_id === req.params.id && b.user_id === user.user_id);
    if (!bill) {
      res.status(404).json({ error: 'Tagihan tidak ditemukan.' });
      return;
    }
    if (bill.status_tagihan === 'LUNAS' || bill.status_tagihan === 'DIBATALKAN') {
      res.status(400).json({ error: 'Tagihan sudah lunas atau dibatalkan.' });
      return;
    }

    const orderId = generateId('BIL');
    const now = nowWibIso();
    const amount = Math.max(1000, Number(bill.jumlah_tagihan));

    const snap = await createSnapTransaction({
      orderId,
      grossAmount: amount,
      customerName: bill.nama_pelanggan || user.nama,
      customerEmail: bill.email || user.email,
      customerPhone: user.whatsapp || '081234567890',
      items: [{ id: bill.billing_id, price: amount, quantity: 1, name: bill.nama_tagihan.slice(0, 50) }],
    });

    const order: OrderRecord = {
      order_id: orderId,
      user_id: user.user_id,
      nama_pelanggan: bill.nama_pelanggan || user.nama,
      email: bill.email || user.email,
      whatsapp: user.whatsapp,
      tanggal_order: now,
      subtotal: amount,
      diskon: 0,
      poin_digunakan: 0,
      total_bayar: amount,
      payment_method: 'Midtrans Snap',
      payment_status: 'PENDING',
      fulfillment_status: 'MENUNGGU_PEMBAYARAN',
      midtrans_transaction_id: '',
      snap_token: snap.snapToken,
      tanggal_pembayaran: '',
      tanggal_selesai: '',
      catatan: `PAY_BILL:${bill.billing_id}`,
    };
    await appendSheetRow<OrderRecord>('Orders', order);
    await upsertSheetRow<BillingRecord>('Billing', 'billing_id', {
      ...bill,
      order_id: orderId,
      status_tagihan: 'MENUNGGU PEMBAYARAN',
    });

    void sendUserPushNotification({
      userId: user.user_id,
      title: `Pembayaran Tagihan ${bill.billing_id}`,
      body: `Order ${orderId} sebesar Rp ${amount.toLocaleString('id-ID')} siap dibayar.`,
      url: `/dashboard?tab=orders&order=${orderId}`,
      tag: `bill-${bill.billing_id}`,
      statusType: 'ORDER_CREATED',
    });

    res.json({ order, snapToken: snap.snapToken, midtransMode: snap.mode });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal membuat pembayaran tagihan' });
  }
});

customerRouter.get('/customer/points', async (req: AuthedRequest, res) => {
  try {
    const points = await readSheet<PointRecord>('Points');
    const myPoints = points
      .filter((p) => p.user_id === req.userRecord!.user_id)
      .sort((a, b) => b.tanggal.localeCompare(a.tanggal));
    res.json({ saldoPoin: req.userRecord!.total_poin, history: myPoints });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memuat poin' });
  }
});

customerRouter.get('/customer/vouchers', async (req: AuthedRequest, res) => {
  try {
    await prefetchSheets(['Vouchers', 'Points']);
    const vouchers = await readSheet<VoucherRecord>('Vouchers');
    const today = formatWibDateOnly();
    const active = vouchers.filter((v) => v.status === 'AKTIF' && (!v.masa_berlaku || v.masa_berlaku >= today));
    const redeemable = active.filter((v) => v.biaya_poin > 0);
    // Personal redeemed vouchers stored in Points keterangan or dedicated prefix
    const points = await readSheet<PointRecord>('Points');
    const myRedeemed = points
      .filter((p) => p.user_id === req.userRecord!.user_id && p.order_id.startsWith('REDEEM:'))
      .map((p) => {
        const code = p.order_id.replace('REDEEM:', '');
        return active.find((v) => v.kode_voucher === code) || {
          voucher_id: p.point_id,
          kode_voucher: code,
          nama_voucher: p.keterangan,
          jenis_diskon: 'NOMINAL' as const,
          nilai_diskon: 0,
          minimal_pembelian: 0,
          maksimal_diskon: 0,
          biaya_poin: Math.abs(p.jumlah_poin),
          masa_berlaku: '',
          kuota: 1,
          kuota_terpakai: 0,
          status: 'AKTIF' as const,
        };
      });

    res.json({ redeemableVouchers: redeemable, publicVouchers: active, myVouchers: myRedeemed });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memuat voucher' });
  }
});

customerRouter.post('/customer/vouchers/redeem', async (req: AuthedRequest, res) => {
  const voucherId = sanitizeText(req.body.voucherId, 60);
  try {
    const result = await withLock(`redeem:${req.userRecord!.user_id}`, async () => {
      const users = await readSheet<UserRecord>('Users');
      const user = users.find((u) => u.user_id === req.userRecord!.user_id);
      if (!user) throw new Error('Pengguna tidak ditemukan.');

      const vouchers = await readSheet<VoucherRecord>('Vouchers');
      const voucher = vouchers.find((v) => v.voucher_id === voucherId && v.status === 'AKTIF');
      if (!voucher) throw new Error('Voucher tidak ditemukan atau tidak aktif.');
      if (voucher.biaya_poin <= 0) throw new Error('Voucher ini gratis dan tidak perlu ditukar poin.');
      if (user.total_poin < voucher.biaya_poin) {
        throw new Error(`Poin tidak mencukupi. Dibutuhkan ${voucher.biaya_poin} poin.`);
      }
      if (voucher.kuota > 0 && voucher.kuota_terpakai >= voucher.kuota) {
        throw new Error('Kuota penukaran voucher habis.');
      }

      const personalCode = `${voucher.kode_voucher}-${generateId('ME').slice(-4)}`;
      const personalVoucher: VoucherRecord = {
        ...voucher,
        voucher_id: generateId('VCRP'),
        kode_voucher: personalCode,
        biaya_poin: 0,
        kuota: 1,
        kuota_terpakai: 0,
      };
      await appendSheetRow<VoucherRecord>('Vouchers', personalVoucher);

      const now = nowWibIso();
      await appendSheetRow<PointRecord>('Points', {
        point_id: generateId('PNT'),
        user_id: user.user_id,
        order_id: `REDEEM:${personalCode}`,
        tipe: 'KELUAR',
        jumlah_poin: -voucher.biaya_poin,
        keterangan: `Tukar poin voucher ${voucher.nama_voucher}`,
        tanggal: now,
      });

      await upsertSheetRow<UserRecord>('Users', 'user_id', {
        ...user,
        total_poin: user.total_poin - voucher.biaya_poin,
      });

      await dispatchEmail({
        recipient: user.email,
        recipientType: 'CUSTOMER',
        emailType: 'VOUCHER_REDEEMED',
        relatedId: personalCode,
        subject: `Jalenku Indonesia - Penukaran Poin Berhasil - Kode ${personalCode}`,
        title: 'Voucher Anda Siap Digunakan',
        recipientName: user.nama,
        bodyLines: [
          `Penukaran ${voucher.biaya_poin} poin untuk voucher ${voucher.nama_voucher} berhasil.`,
          `Gunakan kode voucher berikut saat checkout: ${personalCode}`,
        ],
        uniqueKey: `VOUCHER_REDEEM:${personalCode}`,
      });

      void sendUserPushNotification({
        userId: user.user_id,
        title: `Penukaran Poin Berhasil!`,
        body: `Voucher ${voucher.nama_voucher} (${personalCode}) siap digunakan saat checkout.`,
        url: '/dashboard?tab=vouchers',
        tag: `voucher-${personalCode}`,
        statusType: 'VOUCHER_REDEEMED',
      });

      return { personalVoucher, remainingPoints: user.total_poin - voucher.biaya_poin };
    });

    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menukar voucher' });
  }
});

customerRouter.get('/customer/notifications', async (req: AuthedRequest, res) => {
  try {
    const all = await readSheet<NotificationRecord>('Notifications');
    const mine = all
      .filter((n) => n.user_id === req.userRecord!.user_id || n.user_id === 'ALL')
      .sort((a, b) => b.tanggal.localeCompare(a.tanggal));
    res.json({ notifications: mine });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memuat notifikasi' });
  }
});

customerRouter.post('/customer/notifications/:id/read', async (req: AuthedRequest, res) => {
  try {
    const ok = await markNotificationRead(String(req.params.id), req.userRecord!.user_id);
    res.json({ ok });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memperbarui notifikasi' });
  }
});

customerRouter.put('/customer/profile', async (req: AuthedRequest, res) => {
  try {
    const nama = sanitizeText(req.body.nama, 80);
    const whatsapp = sanitizeText(req.body.whatsapp, 30);
    const updated: UserRecord = {
      ...req.userRecord!,
      nama: nama || req.userRecord!.nama,
      whatsapp: whatsapp || req.userRecord!.whatsapp,
    };
    await upsertSheetRow<UserRecord>('Users', 'user_id', updated);
    res.json({ user: updated });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memperbarui profil' });
  }
});
