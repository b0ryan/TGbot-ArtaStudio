import { adminCabinetRows, home } from '../../content/keyboards.js';
import { inlineInPairs, withMenuRow } from '../../telegram/markup.js';

export async function runAdminCommand(ctx, p) {
  const { repos, sched, say, sayOpts, forwardToAdmin, notifyClass, pricing, texts } = ctx;
  const id = ctx.id;
  if (id == null) throw Error('missing chat id');
  const { run, one, all, setting, setSetting, setStep } = repos;
  const { label, classes, slotNo, classBySlotNo, occupied, schedule, seedSchedule, now } = sched;
  const resolveClass = (n) => classBySlotNo(n) || one('SELECT * FROM classes WHERE id=? AND cancelled=0', Number(n) || 0);
  const cmd = p[0];

  if (cmd === '/requests') {
    const { showRequestsMenu } = await import('./requests.js');
    return showRequestsMenu(ctx, id);
  }
  if (cmd === '/done') {
    const rid = Number(p[1]);
    if (!one('SELECT id FROM inquiries WHERE id=?', rid || 0)) throw Error();
    run("UPDATE inquiries SET status='done' WHERE id=?", rid);
    return say(id, 'Заявка закрыта.');
  }
  if (cmd === '/seed') return say(id, 'Добавлено занятий на ближайшие 4 недели: ' + seedSchedule() + '.');
  if (cmd === '/photo') {
    setStep(id, 'await_photo');
    return say(id, 'Пришли новое фото одним сообщением как фотографию.');
  }
  if (cmd === '/manage') {
    const list = classes();
    const text = '🎀 Управление занятиями\n' + (list.map((c) => `№${slotNo(c.id)} · ${label(c)} · ${occupied(c.id)}/${c.capacity}`).join('\n') || 'Занятий нет.') +
      '\n\nНомер — по порядку дат (№1 — ближайшее).\nДобавить — /add ГГГГ-ММ-ДД ЧЧ:ММ мест адрес\nПеренести — /classmove НОМЕР ГГГГ-ММ-ДД ЧЧ:ММ\nФото — /photo';
    const flat = list.flatMap((c) => [
      { text: `❌ №${slotNo(c.id)}`, callback_data: `ac:x:${c.id}` },
      { text: `📝 №${slotNo(c.id)}`, callback_data: `ac:h:${c.id}` },
    ]);
    await sayOpts(id, text, { inline: withMenuRow(inlineInPairs(flat)) });
    return say(id, 'Слоты — кнопками выше. /add и /classmove — текстом.', adminCabinetRows);
  }
  if (cmd === '/classcancel') {
    const c = resolveClass(p[1]);
    const cid = c?.id;
    if (!c || c.starts <= now()) throw Error();
    if (occupied(cid) > 0) return say(id, 'На занятие есть записи. Для каждой брони — /free НОМЕР.');
    run('UPDATE classes SET cancelled=1 WHERE id=?', cid);
    return say(id, 'Занятие убрано из расписания.');
  }
  if (cmd === '/classmove') {
    const c = resolveClass(p[1]);
    const cid = c?.id;
    if (!c || c.starts <= now()) throw Error();
    if (!c || !/^\d{4}-\d{2}-\d{2}$/.test(p[2] || '') || !/^\d{2}:\d{2}$/.test(p[3] || '')) throw Error();
    const ms = Date.parse(p[2] + 'T' + p[3] + ':00+03:00');
    const starts = Math.floor(ms / 1000);
    if (!Number.isFinite(ms) || ms <= now() || one('SELECT id FROM classes WHERE starts=? AND id!=?', starts, cid)) throw Error();
    run('UPDATE classes SET starts=? WHERE id=?', starts, cid);
    run('UPDATE bookings SET reminded=0 WHERE cid=?', cid);
    await notifyClass(cid, '🗓 Время занятия изменилось · ' + label({ starts }) + '. Если не получается прийти, напиши Полине.');
    return say(id, 'Занятие перенесено. Уведомления отправлены.');
  }
  if (cmd === '/location') {
    const loc = p.slice(1).join(' ');
    if (!loc) throw Error();
    const old = setting('location');
    run('UPDATE classes SET location=? WHERE location=?', loc, old);
    run('UPDATE settings SET value=? WHERE key=?', loc, 'location');
    pricing.invalidate();
    return say(id, '📍 Локация обновлена.');
  }
  if (cmd === '/link') {
    const link = p[1] || '';
    if (link && !/^https?:\/\/\S+$/i.test(link)) throw Error();
    setSetting('link', link);
    pricing.invalidate();
    return say(id, 'Ссылка сохранена.');
  }
  if (cmd === '/admin') {
    return say(id, `🎀 <b>Кабинет Полины</b>

<b>Кнопки:</b> Заявки (оплата / связь) · Сводка по слотам · Записи по дням · Расписание и цены · Настройки

<b>Команды:</b>
/requests — новые заявки
/stats — записи по занятиям
/manage — слоты (+ кнопки)
/seed — дополнить расписание (ср/сб)
/add ГГГГ-ММ-ДД ЧЧ:ММ места адрес
/classmove № дата время
/paid № — подтвердить оплату · /free № — отмена брони · /done №
/location адрес · /link URL
/set single|three|six|promo|payment|sbp_phone|sbp_banks|payment_link значение
/reply ID текст · /announce
/photo — фото приветствия`, adminCabinetRows, true);
  }
  if (cmd === '/reply') {
    const to = Number(p[1]);
    const msg = p.slice(2).join(' ');
    if (!to || !msg || !one('SELECT id FROM users WHERE id=?', to)) throw Error();
    await say(to, '💌 Полина: ' + msg, home);
    return say(id, 'Ответ отправлен.');
  }
  if (cmd === '/add') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(p[1] || '') || !/^\d{2}:\d{2}$/.test(p[2] || '')) throw Error();
    const ms = Date.parse(p[1] + 'T' + p[2] + ':00+03:00');
    const cap = Number(p[3]);
    const loc = p.slice(4).join(' ');
    if (!Number.isFinite(ms) || ms <= now() || !Number.isInteger(cap) || cap < 1 || cap > 10 || !loc) throw Error();
    if (one('SELECT id FROM classes WHERE starts=?', Math.floor(ms / 1000))) throw Error();
    const cid = Number(run('INSERT INTO classes(starts,location,capacity) VALUES (?,?,?)', Math.floor(ms / 1000), loc, cap).lastInsertRowid);
    return say(id, `Занятие №${slotNo(cid)} добавлено (в списке по датам).`);
  }
  if (cmd === '/classes') return say(id, schedule());
  if (cmd === '/stats') {
    const { showGroupSlotsSummary } = await import('./requests.js');
    return showGroupSlotsSummary(ctx, id);
  }
  if (cmd === '/free') {
    const bid = Number(p[1]);
    const b = one("SELECT * FROM bookings WHERE id=? AND status!='cancelled'", bid || 0);
    if (!b) throw Error();
    await ctx.cancelBooking(b, 'преподавателем');
    return say(id, 'Бронь отменена.');
  }
  if (cmd === '/paid') {
    const bid = Number(p[1]);
    const info = await ctx.confirmPayment(bid);
    return say(id, `✅ Оплата (${info.name}) подтверждена · бронь #${info.bid}`, adminCabinetRows, true);
  }
  if (cmd === '/set') {
    const k = p[1];
    const v = p.slice(2).join(' ');
    const textKeys = ['payment', 'sbp_phone', 'sbp_banks', 'payment_link'];
    const numKeys = ['single', 'three', 'six', 'promo', 'personal', 'personalHall', 'personalFive', 'personalFiveHall'];
    if (![...textKeys, ...numKeys].includes(k) || !v) throw Error();
    if (numKeys.includes(k) && (!Number.isInteger(Number(v)) || Number(v) < 1)) throw Error();
    if (k === 'payment_link' && !/^https?:\/\//i.test(v)) throw Error();
    setSetting(k, v);
    pricing.invalidate();
    return say(id, 'Настройка сохранена.');
  }
  if (cmd === '/announce') {
    let count = 0;
    for (const r of all('SELECT id FROM users WHERE weekly=1')) {
      await say(r.id, 'Афиша недели\n' + schedule(true), home);
      count++;
    }
    return say(id, `Отправлено: ${count}.`);
  }
  throw Error();
}