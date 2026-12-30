import { adminCabinetRows } from '../../content/keyboards.js';
import { escapeHtml } from '../../content/html.js';
import { inlineInPairs, withMenuRow } from '../../telegram/markup.js';

export function formatBookingPlan(repos, b) {
  const u = repos.one('SELECT credits FROM users WHERE id=?', b.uid);
  const credits = Number(u?.credits ?? 0);
  const plan = b.plan || '';
  const pack = (plan.includes('занят') && plan !== 'Разовое') || plan === 'Абонемент 3' || plan === 'Абонемент 6';
  if (Number(b.credit) || plan === 'Использовать абонемент') {
    return `Абонемент (осталось ${credits} занятий)`;
  }
  if (pack && b.status === 'confirmed') {
    return `${plan} (осталось ${credits} занятий)`;
  }
  if (pack) return plan;
  return plan;
}

export function userTelegramLine(repos, uid, name) {
  const profile = repos.one('SELECT username FROM profiles WHERE uid=?', uid);
  const un = (profile?.username || '').replace(/^@/, '');
  const label = escapeHtml((name || '').trim() || 'Без имени');
  if (un) return `<a href="https://t.me/${escapeHtml(un)}">${label}</a> @${escapeHtml(un)}`;
  return `${label} · id <code>${uid}</code> · /reply ${uid}`;
}

export async function showAdminDayPick(ctx, id) {
  const { sched, sayOpts } = ctx;
  const { classes, label, occupied, fmt } = sched;
  const cs = classes();
  if (!cs.length) {
    return ctx.say(id, '🗓 Ближайших занятий нет. Добавь слоты: /seed или /add …', adminCabinetRows);
  }
  const buttons = cs.map((c) => ({
    text: `${fmt(c.starts)} · ${occupied(c.id)}/${c.capacity}`,
    callback_data: `as:${c.id}`,
  }));
  await sayOpts(id, '🗓 <b>Записи по дням</b>\nВыбери занятие — покажу, кто записан.', {
    inline: withMenuRow(inlineInPairs(buttons)),
    html: true,
  });
  return ctx.say(id, '👇 Или нажми дату выше', adminCabinetRows);
}

export async function showAdminClassBookings(ctx, id, cid) {
  const { repos, sched, say } = ctx;
  const { one, all } = repos;
  const { label, occupied } = sched;
  const c = one('SELECT * FROM classes WHERE id=? AND cancelled=0', cid);
  if (!c) return say(id, 'Занятие не найдено.', adminCabinetRows);
  const rows = all(
    `SELECT b.id,b.status,b.plan,b.credit,b.friend_uid,u.id uid,u.name,u.credits FROM bookings b
     JOIN users u ON u.id=b.uid WHERE b.cid=? AND b.status!='cancelled' ORDER BY b.id`,
    cid,
  );
  const lines = [`👠 <b>${escapeHtml(label(c))}</b>`, `📍 ${escapeHtml(c.location)}`, `Мест: ${occupied(cid)}/${c.capacity}`, ''];
  if (!rows.length) lines.push('Пока никто не записан.');
  for (const b of rows) {
    const st = b.status === 'confirmed' ? '✅' : '⏳';
    lines.push(`${st} #${b.id} · ${userTelegramLine(repos, b.uid, b.name)} · ${escapeHtml(formatBookingPlan(repos, b))}`);
    if (b.friend_uid) {
      const fn = one('SELECT name FROM users WHERE id=?', b.friend_uid);
      lines.push(`   👯 подруга: ${userTelegramLine(repos, b.friend_uid, fn?.name)}`);
    }
  }
  lines.push('', 'Отмена брони здесь: <code>/free №</code> · оплаты — в «Заявки» → «Заявка на оплату»');
  return say(id, lines.join('\n'), adminCabinetRows, true);
}


export async function showScheduleAndPrices(ctx, id) {
  const { texts, say } = ctx;
  const { runAdminCommand } = await import('./commands.js');
  await say(id, texts.priceText(), adminCabinetRows, true);
  try {
    return await runAdminCommand({ ...ctx, id }, ['/manage']);
  } catch {
    return ctx.say(id, 'Не вышло открыть управление слотами. Попробуй /manage', adminCabinetRows);
  }
}