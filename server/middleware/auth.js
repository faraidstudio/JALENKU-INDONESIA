import { verifyRequestAuth, syncUserRecord } from '../services/firebaseAdmin.js';
export async function requireAuth(req, res, next) {
    const principal = await verifyRequestAuth(req.headers.authorization);
    if (!principal) {
        res.status(401).json({ error: 'Autentikasi diperlukan. Silakan login terlebih dahulu.' });
        return;
    }
    const { user } = await syncUserRecord(principal);
    if (user.status !== 'AKTIF') {
        res.status(403).json({ error: 'Akun Anda sedang dinonaktifkan.' });
        return;
    }
    req.principal = principal;
    req.userRecord = user;
    next();
}
export async function requireAdmin(req, res, next) {
    const principal = await verifyRequestAuth(req.headers.authorization);
    if (!principal) {
        res.status(401).json({ error: 'Autentikasi admin diperlukan.' });
        return;
    }
    const { user } = await syncUserRecord(principal);
    if (principal.role !== 'admin' && user.role !== 'admin') {
        res.status(403).json({ error: 'Akses ditolak. Hanya admin yang diizinkan.' });
        return;
    }
    req.principal = principal;
    req.userRecord = user;
    next();
}
