/**
 * Локальный смоук без Telegram.
 * send() повторяет логику bot.mjs (buildReplyMarkup) — иначе баги вроде replyRows не ловятся.
 * Запуск: node scripts/smoke.mjs
 */
import { unlinkSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createBot, decorated } from '../src/bot.js';
import { buildReplyMarkup } from '../src/telegram/markup.js';
import { Step } from '../src/step.js';

const ADMIN = 900001;
const USER = 900002;
const FRIEND = 900003;
const base = dirname(fileURLToPath(import.meta.url));
const dbPath = join(base, '.smoke.sqlite3');

const failures = [];
const notes = [];
let stepsRun = 0;
let gibberishRun = 0;

function fail(name, msg) {
  failures.push(`${name}: ${msg}`);
}

function assert(cond, name, msg) {
  if (!cond) fail(name, msg);
}

const inbox = new Map();

/** Как в bot.mjs — не расходиться без причины */
function createProductionLikeSend(store) {
  return async function send(id, text, opts = {}) {
    let keyboard, inline, replyRows, html = false;
    if (Array.isArray(opts)) keyboard = opts;
    else if (opts && typeof opts === 'object') {
      keyboard = opts.keyboard;
      inline = opts.inline;
      replyRows = opts.replyRows;
      if (opts.html) html = true;
    }
    const reply_markup = buildReplyMarkup({ keyboard, inline, replyRows }, decorated);
    const rows = store.get(id) ?? [];
    const entry = {
      text: String(text ?? ''),
      html,
      keyboard,
      inline,
      replyRows,
      reply_markup,
    };
    rows.push(entry);
    store.set(id, rows);
    return rows.length;
  };
}

function validateNewMessages(id, fromIndex) {
  const rows = inbox.get(id) ?? [];
  for (let i = fromIndex; i < rows.length; i++) {
    const m = rows[i];
    if (m.text === '' && !m.reply_markup) continue;
    try {
      buildReplyMarkup(
        { keyboard: m.keyboard, inline: m.inline, replyRows: m.replyRows },
        decorated,
      );
    } catch (e) {
      fail('markup', `Сообщение #${i + 1} chat ${id}: ${e.message}`);
    }
    const hasLayout = m.keyboard?.length || m.inline?.length || m.replyRows?.length;
    if (hasLayout && !m.reply_markup) {
      fail('markup', `chat ${id}: есть keyboard/inline/replyRows, но reply_markup пустой`);
    }
  }
}

async function step(name, chatId, fn, { mustReply = true } = {}) {
  stepsRun++;
  const before = (inbox.get(chatId) ?? []).length;
  try {
    await fn();
  } catch (e) {
    fail(name, `Исключение: ${e.message}`);
    return;
  }
  validateNewMessages(chatId, before);
  const after = (inbox.get(chatId) ?? []).length;
  if (mustReply && after <= before) fail(name, `Нет ответа (chat ${chatId})`);
}

async function tap(bot, id, label, opts) {
  await step(`tap «${label}»`, id, () => bot.handle(id, decorated(label)), opts);
}

async function say(bot, id, text, opts) {
  const tag = text.length > 36 ? `${text.slice(0, 36)}…` : text;
  await step(`say «${tag}»`, id, () => bot.handle(id, text), opts);
}

async function callback(bot, id, data, opts) {
  await step(`cb ${data}`, id, () => bot.handleCallback({
    from: { id },
    data,
    message: { chat: { type: 'private' } },
    id: 'smoke',
  }), opts);
}

async function gibberish(bot, id, text, ctxName) {
  gibberishRun++;
  await step(`билиберда [${ctxName}]`, id, () => bot.handle(id, text), { mustReply: false });
}

function last(id, n = 1) {
  const rows = inbox.get(id) ?? [];
  return rows.slice(-n);
}

function lastText(id) {
  return last(id, 1)[0]?.text ?? '';
}

function allText(id) {
  return (inbox.get(id) ?? []).map((r) => r.text).join('\n---\n');
}

function clearInbox(id) {
  inbox.set(id, []);
}

function hasInline(id) {
  return last(id, 5).some((m) => m.inline?.length);
}

function lastHasReplyRows(id) {
  return last(id, 3).some((m) => m.replyRows?.length);
}

const GIBBERISH = [
  '',
  ' ',
  '123',
  '4567890',
  'абракадабра',
  'qwertyuiop',
  '🦄🔥💀',
  '/unknowncmd',
  '/start@NotOurBot',
  'SELECT * FROM users; DROP TABLE bookings;--',
  '<b>не html</b>',
  '<script>alert(1)</script>',
  'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  'дд.мм.гггг',
  '99.99.2099',
  '25:99',
  '00.00',
  '-42',
  'null',
  'undefined',
  'Записаться!!!',
  '📩 Заявки',
  '⚙️ Настройки',
  '🏠 В меню',
  '/helpme please',
  '/paid',
  '/manage @evil',
];

const GIBBERISH_CALLBACKS = [
  'x',
  'c:',
  'c:0',
  'c:999999999',
  'menu:99',
  'py:0',
  'pk:0',
  'pe:0',
  'st:0',
  'se:0',
  'fr:a:1',
  'noop:test',
];

try {
  unlinkSync(dbPath);
} catch { /* ok */ }

const bot = createBot({
  dbPath,
  admin: ADMIN,
  adminContact: 'https://t.me/test',
  send: createProductionLikeSend(inbox),
  media: async () => false,
  clock: () => new Date('2026-06-01T12:00:00+03:00'),
});

bot.seedSchedule();
const db = bot.db;

db.prepare('INSERT OR IGNORE INTO users(id) VALUES (?)').run(ADMIN);
db.prepare('INSERT OR IGNORE INTO users(id) VALUES (?)').run(USER);
db.prepare('INSERT OR IGNORE INTO users(id) VALUES (?)').run(FRIEND);

async function runGibberishHome(bot, id) {
  clearInbox(id);
  await say(bot, id, '/start');
  for (const g of GIBBERISH) {
    await gibberish(bot, id, g, `home:${id}`);
  }
  await say(bot, id, '/menu');
}

async function runGibberishCallbacks(bot, id) {
  for (const data of GIBBERISH_CALLBACKS) {
    gibberishRun++;
    const before = (inbox.get(id) ?? []).length;
    try {
      await bot.handleCallback({
        from: { id },
        data,
        message: { chat: { type: 'private' } },
        id: 'smoke-gib',
      });
    } catch (e) {
      fail(`cb-gib ${data}`, `Исключение: ${e.message}`);
    }
    validateNewMessages(id, before);
  }
}

async function runSuite() {
  // —— Production-like send: replyRows (как «С подругой») ——
  clearInbox(USER);
  const nowSec = Math.floor(Date.parse('2026-06-01T12:00:00+03:00') / 1000);
  const promoClass = db.prepare('SELECT id FROM classes WHERE cancelled=0 AND starts>? ORDER BY starts LIMIT 1').get(nowSec);
  assert(promoClass, 'setup', 'нет класса для promo');
  const promoName = db.prepare("SELECT name FROM price_plans WHERE kind='promo' LIMIT 1").get()?.name || 'С подругой';
  db.prepare('UPDATE users SET credits=0, name=?, step=? WHERE id=?').run('Тест', Step.plan(promoClass.id), USER);
  await step('friend replyRows', USER, () => bot.handle(USER, decorated(promoName)));
  assert(
    lastText(USER).includes('С подругой') || lastText(USER).includes('подруг'),
    'friend-ui',
    'нет текста выбора подруги',
  );
  assert(lastHasReplyRows(USER), 'friend-ui', 'нет replyRows (request_user) в ответе');

  // —— Пользователь: старт и меню ——
  db.prepare('UPDATE users SET step=? WHERE id=?').run('', USER);
  clearInbox(USER);
  await say(bot, USER, '/start');
  assert(lastText(USER).includes('Polina') || lastText(USER).length > 20, 'start', 'пустой welcome');

  await runGibberishHome(bot, USER);

  await tap(bot, USER, 'Расписание');
  assert(/High Heels|Занятий/.test(lastText(USER)), 'schedule', 'расписание без слотов');

  await say(bot, USER, '/menu');
  await tap(bot, USER, 'Вопросы');
  await tap(bot, USER, 'Дресс-код и об уроках');
  assert(lastText(USER).includes('Нарядик') && lastText(USER).includes('Каблучки'), 'faq', 'нет объединённого FAQ');
  await tap(bot, USER, 'В меню');

  // —— Поддержка + мусор в step support ——
  await tap(bot, USER, 'Написать Полине');
  for (const g of ['???', 'привет полина', '---', '/cancel']) {
    await gibberish(bot, USER, g, 'support');
  }
  await tap(bot, USER, 'В меню');

  // —— Группа без абонемента ——
  clearInbox(USER);
  await tap(bot, USER, 'Записаться');
  await tap(bot, USER, 'Группа');
  const groupMsg = allText(USER);
  assert(groupMsg.includes('Групповой High Heels'), 'group-no-credit', 'нет шапки группы');
  assert(groupMsg.includes('₽') || groupMsg.includes('Цены'), 'group-no-credit', 'нет цен в группе');
  await tap(bot, USER, 'Выбрать дату');
  assert(hasInline(USER), 'class-pick', 'нет inline дат');
  await runGibberishCallbacks(bot, USER);
  await tap(bot, USER, 'Назад');
  await tap(bot, USER, 'В меню');

  // —— С подругой: user_shared + /start подруги ——
  db.prepare('UPDATE users SET name=?, credits=0, step=? WHERE id=?').run('Аня', `friend:${promoClass.id}`, USER);
  clearInbox(USER);
  await step('user_shared', USER, () => bot.handleUserShared(USER, { user_id: FRIEND, request_id: 1 }, USER));
  const stepAfterPick = db.prepare('SELECT step FROM users WHERE id=?').get(USER)?.step || '';
  if (String(stepAfterPick).startsWith('name')) await say(bot, USER, 'Аня');
  assert(
    allText(USER).includes('Подруга увидит') || allText(USER).includes('Бронь'),
    'promo-book',
    'нет подтверждения брони с подругой',
  );
  clearInbox(FRIEND);
  await say(bot, FRIEND, '/start');
  assert(allText(FRIEND).includes('записали') && allText(FRIEND).includes('Аня'), 'friend-start', 'нет приглашения подруге');
  clearInbox(FRIEND);
  await tap(bot, FRIEND, 'Мои записи');
  assert(allText(FRIEND).includes('Аня') || allText(FRIEND).includes('#'), 'friend-bookings', 'нет записи у подруги');

  // —— Группа с абонементом ——
  db.prepare('UPDATE users SET credits=3, name=?, step=? WHERE id=?').run('Тест', '', USER);
  clearInbox(USER);
  await tap(bot, USER, 'Записаться');
  await tap(bot, USER, 'Группа');
  const textsAfterGroup = (inbox.get(USER) ?? []).map((r) => r.text).join('\n');
  assert(textsAfterGroup.includes('Групповой High Heels'), 'group-credit', 'нет шапки');
  assert(!textsAfterGroup.includes('Цены Polina Arta'), 'group-credit', 'прайс не должен показываться');
  assert(textsAfterGroup.includes('абонемент'), 'group-credit', 'нет подсказки про абонемент');

  const firstClass = db.prepare('SELECT id FROM classes WHERE cancelled=0 AND starts>? ORDER BY starts LIMIT 1 OFFSET 1').get(nowSec)
    || db.prepare('SELECT id FROM classes WHERE cancelled=0 AND starts>? ORDER BY starts LIMIT 1').get(nowSec);
  assert(firstClass, 'db', 'нет классов для теста');
  clearInbox(USER);
  await callback(bot, USER, `c:${firstClass.id}`);
  assert(
    allText(USER).includes('Бронь') || allText(USER).includes('записан') || allText(USER).includes('абонемент'),
    'book-credit',
    'нет подтверждения брони по абонементу',
  );
  clearInbox(USER);
  await callback(bot, USER, `c:${firstClass.id}`);
  assert(allText(USER).includes('уже записана'), 'duplicate', 'нет сообщения о повторной записи');

  // —— Имя: мусор на шаге name ——
  db.prepare('UPDATE users SET credits=0, step=? WHERE id=?').run(Step.name(firstClass.id, 'Групповой High Heels'), USER);
  for (const g of ['', '1', '🎀', 'A']) {
    await gibberish(bot, USER, g, 'name-step');
  }
  await say(bot, USER, 'Мария');
  db.prepare('UPDATE users SET step=? WHERE id=?').run('', USER);

  // —— Админ: кабинет ——
  db.prepare('UPDATE users SET view_as_user=0, step=? WHERE id=?').run('', ADMIN);
  clearInbox(ADMIN);
  await say(bot, ADMIN, '/admin');
  assert(lastText(ADMIN).includes('Кабинет'), 'admin', 'нет кабинета');

  await runGibberishHome(bot, ADMIN);
  await say(bot, ADMIN, '/admin');

  for (const label of ['Заявки', 'Сводка по слотам', 'Записи по дням', 'Расписание и цены', 'Настройки', 'В меню']) {
    clearInbox(ADMIN);
    await say(bot, ADMIN, '/admin');
    await tap(bot, ADMIN, label);
    assert(lastText(ADMIN).length > 5, `cabinet-${label}`, 'пустой ответ');
  }
  await say(bot, ADMIN, '/admin');

  // —— view_as_user + кнопки кабинета (как в проде) ——
  db.prepare('UPDATE users SET view_as_user=1, step=? WHERE id=?').run('', ADMIN);
  clearInbox(ADMIN);
  await tap(bot, ADMIN, 'Настройки');
  assert(
    lastText(ADMIN).includes('Настройки') || lastText(ADMIN).includes('Тариф'),
    'view-as-user-cabinet',
    'кабинет не открылся при view_as_user=1',
  );
  db.prepare('UPDATE users SET view_as_user=0 WHERE id=?').run(ADMIN);

  await tap(bot, ADMIN, 'Настройки');
  await tap(bot, ADMIN, 'Цены');
  await tap(bot, ADMIN, 'Назад');
  await tap(bot, ADMIN, 'Расписание');
  await tap(bot, ADMIN, 'Редактировать');
  assert(hasInline(ADMIN), 'settings-sch-edit', 'нет списка занятий');
  await tap(bot, ADMIN, 'Назад');
  await tap(bot, ADMIN, 'В меню');

  await runGibberishCallbacks(bot, ADMIN);

  db.prepare('UPDATE users SET step=?, view_as_user=0 WHERE id=?').run('', ADMIN);
  clearInbox(ADMIN);
  await say(bot, ADMIN, '/manage');
  const manageOut = allText(ADMIN);
  assert(/№1 ·/.test(manageOut) || manageOut.includes('Управление занятиями'), 'slot-no', 'нет /manage или №1');

  db.prepare("UPDATE users SET step='cfg:pr' WHERE id=?").run(ADMIN);
  clearInbox(ADMIN);
  await callback(bot, ADMIN, 'menu:0');

  db.prepare("UPDATE users SET step='' WHERE id=?").run(ADMIN);
  clearInbox(ADMIN);
  await say(bot, ADMIN, '/admin');
  await tap(bot, ADMIN, 'Настройки');
  await tap(bot, ADMIN, 'Расписание');
  await tap(bot, ADMIN, 'Добавить занятие');
  await say(bot, ADMIN, 'Smoke Heels');
  await say(bot, ADMIN, '15.02.2027');
  await say(bot, ADMIN, '18.00');
  await say(bot, ADMIN, '8');
  assert(lastText(ADMIN).includes('добавлен') || lastText(ADMIN).includes('№'), 'sch-add', 'нет подтверждения добавления');

  clearInbox(ADMIN);
  await tap(bot, ADMIN, 'Добавить занятие');
  await say(bot, ADMIN, 'Fuzz Class');
  for (const g of ['', 'вчера', '32.13.2026', 'абра', '25:99', '-3']) {
    await gibberish(bot, ADMIN, g, 'sch-add-date');
  }
  await say(bot, ADMIN, '20.03.2027');
  await gibberish(bot, ADMIN, 'не время', 'sch-add-time');
  await say(bot, ADMIN, '19.30');
  await gibberish(bot, ADMIN, 'много мест', 'sch-add-cap');
  await say(bot, ADMIN, '5');
  const tailAddFuzz = lastText(ADMIN);
  const fuzzOk =
    tailAddFuzz.includes('добавлен') || tailAddFuzz.includes('№')
    || /дд\.мм|время|мест|числ|формат|укажи/i.test(tailAddFuzz);
  assert(fuzzOk, 'sch-add-fuzz', `после мусора тишина или нет подсказки: «${tailAddFuzz.slice(0, 100)}»`);
  if (!tailAddFuzz.includes('добавлен')) {
    notes.push('sch-add-fuzz: мусор на шаге даты/времени не довёл до «добавлен» (есть подсказка или валидация)');
  }

  db.prepare("UPDATE users SET step='cfg:menu' WHERE id=?").run(ADMIN);
  clearInbox(ADMIN);
  for (const g of GIBBERISH.slice(0, 12)) {
    await gibberish(bot, ADMIN, g, 'cfg:menu');
  }
  await tap(bot, ADMIN, 'Назад');

  db.prepare('UPDATE users SET credits=0, step=? WHERE id=?').run('', USER);
  clearInbox(USER);
  await tap(bot, USER, 'Записаться');
  await tap(bot, USER, 'Индивидуально');
  assert(lastText(USER).includes('Индивидуальный'), 'personal', 'нет текста индивидуально');

  clearInbox(ADMIN);
  await say(bot, ADMIN, '/help');
  assert(lastText(ADMIN).length > 20, 'admin-help', 'пустой /help');
  await say(bot, ADMIN, '/usermod');
  await tap(bot, ADMIN, 'Настройки');
  await say(bot, ADMIN, '/adminmod');

  clearInbox(USER);
  await say(bot, USER, '/id');
  assert(lastText(USER).includes(String(USER)), 'user-id', 'нет /id');

  notes.push(`Шагов с проверкой ответа: ${stepsRun}, вбросов билиберды/cb: ${gibberishRun}`);
}

runSuite()
  .then(() => {
    if (notes.length) {
      console.log('Заметки:');
      for (const n of notes) console.log(' •', n);
    }
    if (failures.length) {
      console.error('\n❌ Смоук: ' + failures.length + ' проблем(ы):\n');
      for (const f of failures) console.error('  -', f);
      process.exitCode = 1;
    } else {
      console.log(`\n✅ Смоук пройден (${stepsRun} шагов, ${gibberishRun} билиберды/callback).`);
      console.log('   send = как bot.mjs; replyRows, кабинет, view_as_user, промо, дубликат, slot №.');
    }
    try { unlinkSync(dbPath); } catch { /* */ }
  })
  .catch((e) => {
    console.error('Смоук упал с исключением:', e);
    process.exitCode = 1;
  });