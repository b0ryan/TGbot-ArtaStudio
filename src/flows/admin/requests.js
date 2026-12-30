import { adminCabinetRows } from '../../content/keyboards.js';
import { escapeHtml } from '../../content/html.js';
import { withMenuRow } from '../../telegram/markup.js';
import { adminPaymentActions, adminContactActions } from '../../telegram/adminButtons.js';
import { userTelegramLine, formatBookingPlan } from './cabinet.js';

export function addInquiry(repos, uid, kind, details, created) {
  repos.run("INSERT INTO inquiries(uid,kind,details,status,created) VALUES (?,?,?,'new',?)", uid, kind, details, created);
}

export function closePaymentInquiries(repos, bid) {
  repos.run("UPDATE inquiries SET status='done' WHERE kind='payment' AND status='new' AND details LIKE ?", `%#${bid}%`);
}

export async function showRequestsMenu(ctx, id) {
  const pendingPay = ctx.repos.one(
    "SELECT count(*) n FROM payments p JOIN bookings b ON b.id=p.bid WHERE p.status='pending' AND b.status='pending'",
  ).n;
  const contactN = ctx.repos.one("SELECT count(*) n FROM inquiries WHERE kind='contact' AND status='new'").n;
  await ctx.sayOpts(id, `📥 <b>Заявки</b>\n\n💳 Оплата на проверку: <b>${pendingPay}</b>\n💬 Написали в бот: <b>${contactN}</b>`, {
    inline: withMenuRow([
      [{ text: '💳 Заявка на оплату', callback_data: 'rq:pay' }],
      [{ text: '💬 Попытались связаться', callback_data: 'rq:contact' }],
      [{ text: '🎀 Индивидуальные заявки', callback_data: 'rq:personal' }],
    ]),
    html: true,
  });
  return ctx.say(id, '👇 Выбери тип выше', adminCabinetRows);
}

export async function showPaymentRequests(ctx, id) {
  const { repos, sched, say } = ctx;
  const { all, one } = repos;
  const { fmt } = sched;
  const rows = all(`
    SELECT b.id bid, b.plan, b.status, b.credit, b.uid, u.name, u.credits,
      p.amount,
      c.starts,
      (SELECT 1 FROM inquiries i WHERE i.kind='payment' AND i.status='new'
        AND i.details LIKE '%#' || b.id || '%' LIMIT 1) AS claimed
    FROM bookings b
    JOIN payments p ON p.bid=b.id AND p.status='pending'
    JOIN users u ON u.id=b.uid
    JOIN classes c ON c.id=b.cid
    WHERE b.status='pending'
    ORDER BY claimed DESC, b.id`);
  if (!rows.length) return say(id, '💳 Нет ожидающих оплат.', adminCabinetRows);
  const lines = [
    '💳 <b>Заявки на оплату</b>',
    'Кнопки ниже: подтвердить оплату, написать в Telegram (если есть @username) или скопировать <code>/reply ID</code>.',
    'Отмена брони: <code>/free №</code>',
    '',
  ];
  const actionRows = [];
  for (const r of rows) {
    const plan = formatBookingPlan(repos, r);
    const tag = r.claimed ? '✅ нажала «Я оплатила»' : '⏳ ждёт перевод';
    lines.push(
      `${tag}\n#${r.bid} · ${userTelegramLine(repos, r.uid, r.name)}\n`
      + `👠 ${escapeHtml(fmt(r.starts))} · ${plan} · <b>${r.amount} ₽</b>`,
    );
    actionRows.push(adminPaymentActions(repos, r.uid, r.bid));
  }
  await ctx.sayOpts(id, lines.join('\n\n'), {
    inline: withMenuRow(actionRows),
    html: true,
  });
  return say(id, '👇 Действия — кнопками у сообщения выше', adminCabinetRows);
}

export async function showContactRequests(ctx, id) {
  const { repos, say } = ctx;
  const rs = repos.all("SELECT * FROM inquiries WHERE kind='contact' AND status='new' ORDER BY id");
  if (!rs.length) return say(id, '💬 Новых обращений в бот нет.', adminCabinetRows);
  const lines = [
    '💬 <b>Попытались связаться</b>',
    'Кнопка «В Telegram» — прямой чат (если ученица писала боту и есть @username). «/reply» копирует команду для ответа через бота.',
    '',
  ];
  const actionRows = [];
  for (const r of rs) {
    const u = repos.one('SELECT name FROM users WHERE id=?', r.uid);
    lines.push(`#${r.id} · ${userTelegramLine(repos, r.uid, u?.name)}\n${escapeHtml(r.details)}`);
    actionRows.push(adminContactActions(repos, r.uid, r.id));
  }
  await ctx.sayOpts(id, lines.join('\n\n'), {
    inline: withMenuRow(actionRows),
    html: true,
  });
  return say(id, '👇 Кнопки у сообщения выше', adminCabinetRows);
}

export async function showPersonalRequests(ctx, id) {
  const { repos, say, forwardToAdmin } = ctx;
  const rs = repos.all("SELECT * FROM inquiries WHERE kind='personal' AND status='new' ORDER BY id");
  if (!rs.length) return say(id, '🎀 Новых индивидуальных заявок нет.', adminCabinetRows);
  for (const r of rs) {
    await forwardToAdmin(r.uid, '📥 Заявка #' + r.id + ' · ' + r.details + '\nЗакрыть — /done ' + r.id);
  }
  return say(id, `🎀 Отправила ${rs.length} заявок выше в чат. Закрыть — /done номер`, adminCabinetRows);
}

export async function showGroupSlotsSummary(ctx, id) {
  const { repos, sched, say } = ctx;
  const { classes, label, occupied } = sched;
  const cs = classes();
  const header = [
    '📋 <b>Сводка по слотам</b>',
    'Кратко: занятость каждого занятия. Список имён и ссылки — в «Записи по дням».',
    '',
  ];
  if (!cs.length) return say(id, header.join('\n') + 'Занятий пока нет.', adminCabinetRows, true);
  const lines = cs.map((c) => {
    const occ = occupied(c.id);
    const free = c.capacity - occ;
    const st = free <= 0 ? '🔴 мест нет' : `🟢 свободно ${free}`;
    return `${escapeHtml(label(c))} · ${occ}/${c.capacity} · ${st}`;
  });
  return say(id, header.join('\n') + lines.join('\n'), adminCabinetRows, true);
}