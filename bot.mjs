import { pathToFileURL } from 'node:url';
import { closeSync, existsSync, openSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createBot, decorated } from './src/bot.js';
import { buildReplyMarkup } from './src/telegram/markup.js';

export { decorated, createBot };

function ensureSingleLocalInstance(base) {
  if (process.env.POLINA_LOCAL !== '1') return;
  const lockPath = join(base, '.polina-bot.lock');
  try {
    const fd = openSync(lockPath, 'wx');
    writeFileSync(fd, String(process.pid));
    const release = () => {
      try {
        closeSync(fd);
        unlinkSync(lockPath);
      } catch { /* ok */ }
    };
    process.on('exit', release);
    process.on('SIGINT', () => {
      release();
      process.exit(0);
    });
  } catch (e) {
    if (e?.code === 'EEXIST') {
      let other = '';
      try {
        other = readFileSync(lockPath, 'utf8').trim();
      } catch { /* ok */ }
      throw Error(
        `Уже запущен другой локальный бот${other ? ` (pid ${other})` : ''}. Закрой лишний node bot.mjs или scripts/run-local.ps1.`,
      );
    }
    throw e;
  }
}

async function main() {
  const base = dirname(fileURLToPath(import.meta.url));
  if (process.env.POLINA_LOCAL === '1') {
    const { applyLocalDev } = await import('./local-dev.mjs');
    applyLocalDev(base);
    ensureSingleLocalInstance(base);
  }
  const token = process.env.BOT_TOKEN;
  const admin = Number(process.env.ADMIN_ID);
  if (!token) throw Error('Укажи BOT_TOKEN.');
  if (!admin) console.error('ADMIN_ID не задан: пользователям будет «бот настраивается».');

  async function api(method, params) {
    const r = await fetch('https://api.telegram.org/bot' + token + '/' + method, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(params),
    });
    const data = await r.json();
    if (!data.ok) {
      const error = Error(data.description || 'Telegram request failed');
      error.telegramCode = data.error_code || r.status;
      console.error(`Telegram ${method}:`, error.telegramCode, data.description || '');
      throw error;
    }
    return data.result;
  }

  async function media(id, kind) {
    if (kind === 'photo') {
      const saved = bot.db.prepare("SELECT value FROM settings WHERE key='welcome_photo'").get()?.value;
      if (saved) {
        await api('sendPhoto', { chat_id: id, photo: saved });
        return true;
      }
    }
    const names = kind === 'photo' ? ['photo.jpg', 'photo.png'] : ['guide.pdf'];
    const name = names.find((n) => existsSync(join(base, 'assets', n)));
    if (!name) return false;
    const photo = kind === 'photo';
    const form = new FormData();
    form.append('chat_id', String(id));
    form.append(photo ? 'photo' : 'document', new Blob([readFileSync(join(base, 'assets', name))]), name);
    const res = await fetch('https://api.telegram.org/bot' + token + '/' + (photo ? 'sendPhoto' : 'sendDocument'), { method: 'POST', body: form });
    const data = await res.json();
    if (!data.ok) throw Error('Media request failed');
    return true;
  }

  const adminUser = (process.env.ADMIN_USERNAME || '').replace(/^@/, '');
  const adminContact = adminUser ? `https://t.me/${adminUser}` : admin ? `tg://user?id=${admin}` : '';

  const bot = createBot({
    dbPath: process.env.BOT_DB || join(base, 'polina.sqlite3'),
    admin,
    adminContact,
    media,
    // Разбор opts — держать в синхроне с scripts/smoke.mjs → createProductionLikeSend
    send: async (id, text, opts = {}) => {
      let keyboard, inline, replyRows, html = false;
      if (Array.isArray(opts)) keyboard = opts;
      else if (opts && typeof opts === 'object') {
        keyboard = opts.keyboard;
        inline = opts.inline;
        replyRows = opts.replyRows;
        if (opts.html) html = true;
      }
      const p = { chat_id: id, text };
      if (html) p.parse_mode = 'HTML';
      const reply_markup = buildReplyMarkup({ keyboard, inline, replyRows }, decorated);
      if (reply_markup) p.reply_markup = reply_markup;
      try {
        return (await api('sendMessage', p)).message_id;
      } catch (e) {
        console.error('Сообщение не доставлено.', e.telegramCode || e.message);
        return false;
      }
    },
  });

  if (admin && !bot.db.prepare("SELECT value FROM settings WHERE key='schedule_initialized'").get()) {
    if (!bot.db.prepare('SELECT id FROM classes LIMIT 1').get()) bot.seedSchedule();
    bot.db.prepare("INSERT INTO settings VALUES ('schedule_initialized','1')").run();
  }

  const me = await api('getMe');
  console.error(`Polina bot: @${me.username} (id ${me.id})${process.env.POLINA_LOCAL === '1' ? ' [LOCAL DEV]' : ''}`);

  let offset = 0;
  let last = Date.now();
  for (;;) {
    try {
      if (Date.now() - last > 60000) {
        try {
          await bot.tick();
        } catch (err) {
          console.error('tick:', err?.message || err);
        }
        last = Date.now();
      }
      const updates = await api('getUpdates', {
        offset,
        timeout: 20,
        allowed_updates: ['message', 'callback_query'],
      });
      for (const u of updates) {
        try {
          if (u.callback_query) {
            const q = u.callback_query;
            if (q.message?.chat?.type === 'private') {
              try {
                await bot.handleCallback(q);
                await api('answerCallbackQuery', { callback_query_id: q.id, text: 'Готово 💗' });
              } catch (err) {
                console.error('callback:', err?.message || err);
                await api('answerCallbackQuery', { callback_query_id: q.id, text: 'Не вышло, попробуй ещё раз', show_alert: true });
              }
            }
            offset = u.update_id + 1;
            continue;
          }
          const m = u.message;
          if (m?.chat?.type === 'private' && Array.isArray(m.photo) && m.photo.length) {
            await bot.handlePhoto(m.chat.id, m.photo.at(-1).file_id);
          }
          if (m?.chat?.type === 'private' && m.location) {
            await bot.handleLocation(m.chat.id, m.location);
          }
          if (m?.chat?.type === 'private' && m.user_shared?.user_id) {
            await bot.handleUserShared(m.chat.id, m.user_shared, m.from?.id);
          }
          if (m?.chat?.type === 'private' && typeof m.text === 'string') {
            if (process.env.POLINA_LOCAL === '1') {
              console.error(`[poll] ${m.chat.id}: ${m.text.slice(0, 80)}`);
            }
            const replied = m.reply_to_message && await bot.adminReply(m.chat.id, m.reply_to_message.message_id, m.text);
            if (!replied) await bot.handle(m.chat.id, m.text, m.from?.username || '');
          }
        } catch (err) {
          console.error('update', u.update_id, err?.message || err);
        }
        offset = u.update_id + 1;
      }
    } catch (e) {
      if (e.telegramCode === 409) {
        console.error('409: другой опрос getUpdates — жду 5 с (закрой лишние копии бота).');
        await new Promise((r) => setTimeout(r, 5000));
        continue;
      }
      if (e.telegramCode === 401) {
        console.error('Telegram не принял токен.');
        break;
      }
      if (e instanceof TypeError) {
        console.error('Нет связи с Telegram (прокси/VPN?). Повтор через 5 с:', e.message);
      } else {
        console.error('Ошибка опроса getUpdates. Повтор через 5 с:', e.telegramCode || '', e.message);
      }
      await new Promise((r) => setTimeout(r, 5000));
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
}