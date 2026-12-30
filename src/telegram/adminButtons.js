import { urlButton } from '../content/links.js';

function profileUsername(repos, uid) {
  return (repos.one('SELECT username FROM profiles WHERE uid=?', uid)?.username || '').replace(/^@/, '');
}

/** Кнопка «скопировать» — вставка /reply в поле ввода вручную после копирования */
export function copyTextButton(label, text) {
  return { text: label, copy_text: { text } };
}

/** Подтверждение оплаты + прямой чат + заготовка /reply */
export function adminPaymentActions(repos, uid, bid) {
  const row = [{ text: `✅ Оплату #${bid}`, callback_data: `ok:${bid}` }];
  const un = profileUsername(repos, uid);
  const tg = un ? urlButton('💬 В Telegram', `https://t.me/${un}`) : null;
  if (tg) row.push(tg);
  row.push(copyTextButton('✉️ /reply', `/reply ${uid} `));
  return row;
}

/** Связь с ученицей + закрыть заявку */
export function adminContactActions(repos, uid, inquiryId) {
  const row = [];
  const un = profileUsername(repos, uid);
  const tg = un ? urlButton('💬 В Telegram', `https://t.me/${un}`) : null;
  if (tg) row.push(tg);
  row.push(copyTextButton('✉️ /reply', `/reply ${uid} `));
  row.push({ text: '✅ Закрыть', callback_data: `dn:${inquiryId}` });
  return row;
}