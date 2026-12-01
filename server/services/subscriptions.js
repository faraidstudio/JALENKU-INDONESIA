import { readSheet, upsertSheetRow, withLock } from './googleSheets.js';
import { addDaysWib, formatWibDateOnly, generateId, nowWibIso } from '../utils/crypto.js';
export async function activateOrRenewSubscriptionForOrder(order, items, products) {
    return withLock(`sub:order:${order.order_id}`, async () => {
        const existingSubs = await readSheet('Subscriptions');
        const createdOrUpdated = [];
        const todayWib = formatWibDateOnly();
        for (const item of items) {
            const product = products.find((p) => p.product_id === item.product_id);
            if (!product)
                continue;
            const variationMatch = product.variasi?.find((v) => v.nama === item.variasi);
            const periodDays = Number(variationMatch?.masa_aktif || product.masa_aktif || 0);
            if (product.tipe_produk !== 'LANGGANAN' && periodDays <= 0)
                continue;
            const effectiveDays = periodDays > 0 ? periodDays : 30;
            const renewalPrice = Number(variationMatch?.harga_perpanjangan || product.harga_perpanjangan || item.harga);
            // Check if order catatan specifies renewal of an existing subscription_id
            const renewPrefix = 'RENEW_SUB:';
            const renewId = order.catatan.startsWith(renewPrefix)
                ? order.catatan.slice(renewPrefix.length).split('|')[0].trim()
                : '';
            if (renewId) {
                const target = existingSubs.find((s) => s.subscription_id === renewId && s.user_id === order.user_id);
                if (target && target.tanggal_perpanjangan !== order.order_id) {
                    const isStillActive = target.tanggal_berakhir >= todayWib && target.status_langganan !== 'KEDALUWARSA';
                    const baseDate = isStillActive ? target.tanggal_berakhir : todayWib;
                    const newEndDate = addDaysWib(baseDate, effectiveDays * Math.max(1, item.jumlah));
                    const updated = {
                        ...target,
                        tanggal_berakhir: newEndDate,
                        status_langganan: 'AKTIF',
                        tanggal_perpanjangan: order.order_id,
                    };
                    await upsertSheetRow('Subscriptions', 'subscription_id', updated);
                    createdOrUpdated.push(updated);
                    continue;
                }
            }
            // Idempotency: avoid creating duplicate subscription for same order + product
            const alreadyCreated = existingSubs.find((s) => s.order_id === order.order_id && s.product_id === item.product_id);
            if (alreadyCreated) {
                createdOrUpdated.push(alreadyCreated);
                continue;
            }
            const endDate = addDaysWib(todayWib, effectiveDays * Math.max(1, item.jumlah));
            const newSub = {
                subscription_id: generateId('SUB'),
                user_id: order.user_id,
                product_id: item.product_id,
                order_id: order.order_id,
                nama_produk: item.variasi ? `${item.nama_produk} (${item.variasi})` : item.nama_produk,
                tanggal_mulai: todayWib,
                tanggal_berakhir: endDate,
                periode: effectiveDays,
                harga_perpanjangan: renewalPrice,
                status_langganan: 'AKTIF',
                pengingat_terakhir: '',
                tanggal_perpanjangan: nowWibIso(),
            };
            await upsertSheetRow('Subscriptions', 'subscription_id', newSub);
            createdOrUpdated.push(newSub);
        }
        return createdOrUpdated;
    });
}
export async function refreshSubscriptionStatuses() {
    const subs = await readSheet('Subscriptions');
    const today = formatWibDateOnly();
    const soon = addDaysWib(today, 3);
    for (const s of subs) {
        if (s.status_langganan === 'DIBATALKAN')
            continue;
        let nextStatus = s.status_langganan;
        if (s.tanggal_berakhir < today) {
            nextStatus = 'KEDALUWARSA';
        }
        else if (s.tanggal_berakhir <= soon) {
            nextStatus = 'AKAN_BERAKHIR';
        }
        else {
            nextStatus = 'AKTIF';
        }
        if (nextStatus !== s.status_langganan) {
            await upsertSheetRow('Subscriptions', 'subscription_id', {
                ...s,
                status_langganan: nextStatus,
            });
        }
    }
}
