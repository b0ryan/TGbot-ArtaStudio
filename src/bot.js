import { openDatabase } from './db/schema.js';
import { createRepos } from './db/repos.js';
import { createScheduleService } from './schedule/labels.js';
import { createPricing } from './pricing.js';
import { createTexts } from './content/texts.js';
import { home } from './content/keyboards.js';
import { createTick } from './jobs/tick.js';
import { createDispatch } from './dispatch.js';
import { closePaymentInquiries } from './flows/admin/requests.js';
import { saveAdminGeo } from './flows/admin/settings.js';
import { createRoles } from './roles.js';

export { decorated, plain } from './content/icons.js';

export function createBot({
  dbPath = 'polina.sqlite3',
  admin = 0,
  adminContact = '',
  send = async () => {},
  media = async () => false,
  clock = () => new Date(),
} = {}) {
  const db = openDatabase(dbPath);
  const repos = createRepos(db);
  const sched = createScheduleService({ repos, clock });
  const pricing = createPricing({
    setting: (k) => repos.setting(k),
    listPricePlans: () => repos.listPricePlans(),
    singlePlan: () => repos.singlePlan(),
  });
  const texts = createTexts(pricing);
  const roles = createRoles(admin);

  const say = (id, text, rows, html = false) => send(id, text, { keyboard: rows, html });
  const sayOpts = (id, text, opts = {}) => send(id, text, opts);

  const adminId = admin;

  async function forwardToAdmin(uid, text) {
    if (!adminId) return;
    const mid = await say(adminId, text + '\nОтветь на это сообщение через «Ответить» в Telegram.');
    if (Number.isInteger(mid)) repos.run('INSERT OR REPLACE INTO inbox VALUES (?,?)', mid, uid);
  }

  async function notifyClass(cid, text) {
    const rows = repos.all("SELECT uid,friend_uid FROM bookings WHERE cid=? AND status IN ('pending','confirmed')", cid);
    for (const uid of new Set(rows.flatMap((r) => [r.uid, r.friend_uid]).filter(Boolean))) await say(uid, text, home);
  }

  async function cancelBooking(b, who) {
    if (b.credit) repos.run('UPDATE users SET credits=credits+1 WHERE id=?', b.uid);
    if (b.status === 'pending') repos.run('DELETE FROM promo_uses WHERE bid=?', b.id);
    repos.run("UPDATE bookings SET status='cancelled',credit=0 WHERE id=?", b.id);
    repos.run("UPDATE payments SET status='cancelled' WHERE bid=? AND status='pending'", b.id);
    if (admin) await say(admin, `Отмена брони #${b.id} (${who}).`);
    if (b.friend_uid) await say(b.friend_uid, `Бронь #${b.id} отменена.`, home);
    await say(b.uid, `Бронь #${b.id} отменена. Возврат — через «Написать Полине».`, home);
  }

  async function confirmPayment(bid) {
    const pay = repos.one("SELECT * FROM payments WHERE bid=? AND status='pending'", bid || 0);
    const b = repos.one("SELECT * FROM bookings WHERE id=? AND status='pending'", bid || 0);
    if (!pay || !b || (b.friend_uid && !b.friend_ok)) throw Error('paid');
    const urow = repos.one('SELECT name FROM users WHERE id=?', b.uid);
    const displayName = (urow?.name || '').trim() || `id ${b.uid}`;
    db.exec('BEGIN');
    try {
      repos.run("UPDATE payments SET status='paid' WHERE id=?", pay.id);
      repos.run("UPDATE bookings SET status='confirmed',credit=? WHERE id=?", Number(pay.credits > 0), bid);
      if (pay.credits) repos.run('UPDATE users SET credits=credits+? WHERE id=?', pay.credits - 1, b.uid);
      closePaymentInquiries(repos, bid);
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
    await say(b.uid, `✅ Оплата подтверждена. Бронь #${bid} — ждём на занятии!`, home);
    if (b.friend_uid) await say(b.friend_uid, `💗 Оплата подтверждена! Бронь #${bid} готова.`, home);
    return { bid, uid: b.uid, name: displayName };
  }

  const ctx = {
    admin: adminId,
    adminContact: adminContact || (adminId ? `tg://user?id=${adminId}` : ''),
    roles, repos, sched, texts, pricing, say, sayOpts, media, forwardToAdmin, notifyClass, cancelBooking, confirmPayment,
  };
  const { handle, handleCallback, handleUserShared } = createDispatch(ctx);

  async function adminReply(id, messageId, text) {
    if (id !== admin) return false;
    const target = repos.one('SELECT uid FROM inbox WHERE message_id=?', messageId);
    if (!target) return false;
    await say(target.uid, '💌 Полина: ' + text, home);
    await say(admin, 'Ответ передан.');
    return true;
  }

  async function handlePhoto(id, fileId) {
    if (id !== admin || !fileId) return false;
    const u = repos.one('SELECT step FROM users WHERE id=?', id);
    if (u?.step !== 'await_photo') return false;
    repos.run("INSERT OR REPLACE INTO settings VALUES ('welcome_photo',?)", fileId);
    repos.setStep(id, '');
    await say(id, '🎀 Фото приветствия обновлено.', home);
    return true;
  }

  async function handleLocation(chatId, location) {
    if (chatId !== admin) return false;
    const u = repos.one('SELECT step FROM users WHERE id=?', chatId);
    if (u?.step !== 'cfg:addr:geo') return false;
    const settingsCtx = {
      admin: adminId, roles, repos, sched, texts, pricing, say, sayOpts,
      openAdminCabinet: async () => {}, goMainMenu: async () => {},
    };
    await saveAdminGeo(settingsCtx, chatId, location);
    return true;
  }

  const tick = createTick({ repos, sched, say, home, admin, clock });

  return {
    handle,
    handleCallback,
    tick,
    db,
    seedSchedule: sched.seedSchedule,
    adminReply,
    handlePhoto,
    handleLocation,
    handleUserShared,
  };
}