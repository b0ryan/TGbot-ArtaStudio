import { plain } from './content/icons.js';
import { home, flowNav, personalMenu, faqRows, adminCabinetRows } from './content/keyboards.js';
import { myBookingsList, bookingCreatedMessage } from './content/messages.js';
import { Step, parseStep } from './step.js';
import { runAdminCommand } from './flows/admin/commands.js';
import {
  showAdminDayPick, showAdminClassBookings, showScheduleAndPrices,
} from './flows/admin/cabinet.js';
import { openSettingsMenu, handleAdminSettings, handleSettingsCallback } from './flows/admin/settings.js';
import {
  addInquiry, showRequestsMenu, showPaymentRequests, showContactRequests, showPersonalRequests, showGroupSlotsSummary,
} from './flows/admin/requests.js';
import { inlineInPairs, withMenuRow } from './telegram/markup.js';
import { friendPickReplyRows, FRIEND_PICK_REQUEST_ID } from './telegram/friendPick.js';
import { escapeHtml } from './content/html.js';
import { adminPaymentActions } from './telegram/adminButtons.js';
import { urlButton } from './content/links.js';
import { planSeatsForRow } from './db/pricePlans.js';

/** Временно выключено — включить true, когда нужно фото на /start */
const SEND_WELCOME_PHOTO = false;

const CABINET_LABELS = [
  'Заявки', 'Сводка по слотам', 'Записи по дням', 'Расписание и цены', 'Настройки',
  'Кабинет Полины', 'Записи группы', 'Сводка расписания',
];

function isCabinetAction(raw, t) {
  const hit = (label) => t === label || raw.trim().includes(label);
  return CABINET_LABELS.some(hit) || t === '/admin' || t === '/adminmod';
}

export function createDispatch(ctx) {
  const {
    admin, adminContact, roles, repos, sched, texts, pricing, say, sayOpts, media, forwardToAdmin, notifyClass, cancelBooking, confirmPayment,
  } = ctx;
  const { owner, actsAsAdmin } = roles;
  const { run, one, all, setStep, draft, readDraft, listPricePlans, getPricePlan, getPricePlanByName } = repos;
  const adminCtx = (id) => ({ ...ctx, id, roles, openAdminCabinet, goMainMenu });
  const settingsCtx = (id) => ({ ...adminCtx(id), roles, openAdminCabinet, goMainMenu });
  const promoPlanName = () => listPricePlans().find((p) => p.kind === 'promo')?.name || 'С подругой';
  const { fmt, label, classes, occupied, schedule, selectedClass, selectedClassById, isClassChoice, now, slotNo } = sched;
  const faqKeys = texts.faqMenuKeys;

  function savedName(u) {
    const n = (u?.name || '').trim();
    return n.length >= 2 && n.length <= 80 ? n : '';
  }

  /** При остатке на абонементе разовая запись списывает занятие без оплаты. */
  function resolveGroupPlan(plan, u) {
    const row = getPricePlanByName(plan);
    const isSingle = plan === 'Разовое' || row?.kind === 'single' || row?.kind === 'once';
    if (isSingle && Number(u?.credits) > 0) return 'Использовать абонемент';
    return plan;
  }

  function seatsNeeded(planName, friendId = 0) {
    if (planName === 'Использовать абонемент') return 1;
    const row = getPricePlanByName(planName);
    return planSeatsForRow(row, friendId);
  }

  function activeBookingOnClass(uid, classId) {
    return one("SELECT * FROM bookings WHERE uid=? AND cid=? AND status IN ('pending','confirmed')", uid, classId);
  }

  async function sayAlreadyBooked(id, c) {
    setStep(id, '');
    return say(
      id,
      `💗 Ты уже записана на это занятие — <b>${label(c)}</b> · ${c.location}.\n\nЗагляни в «Мои записи», если нужно перенести или отменить.`,
      home,
      true,
    );
  }

  async function ensureCapacity(id, classId, planName, friendId = 0) {
    const c = one('SELECT * FROM classes WHERE id=? AND cancelled=0', classId);
    if (!c) return false;
    const need = seatsNeeded(planName, friendId);
    const free = c.capacity - occupied(classId);
    if (free >= need) return true;
    setStep(id, '');
    await say(
      id,
      `😔 На это занятие осталось ${free} ${free === 1 ? 'место' : 'мест'}, а для выбранного тарифа нужно ${need}. Выбери другую дату или тариф.`,
      flowNav,
    );
    return false;
  }

  async function proceedToNameOrBook(id, u, classId, plan, friendId = 0) {
    const c0 = one('SELECT * FROM classes WHERE id=? AND cancelled=0', classId);
    if (activeBookingOnClass(id, classId) && c0) return sayAlreadyBooked(id, c0);
    if (!(await ensureCapacity(id, classId, plan, friendId))) return;
    const name = savedName(u);
    if (name) {
      setStep(id, '');
      return finishBooking(id, u, name, classId, plan, friendId);
    }
    setStep(id, Step.name(classId, plan, friendId));
    return say(id, '💗 Как к тебе обращаться?', flowNav);
  }

  async function pickAvailableClasses() {
    let cs = classes().filter((c) => occupied(c.id) < c.capacity);
    if (!cs.length) {
      sched.seedSchedule();
      cs = classes().filter((c) => occupied(c.id) < c.capacity);
    }
    return cs;
  }

  async function showClassPick(id, { headerHtml = null, credits = 0 } = {}) {
    const cs = await pickAvailableClasses();
    if (!cs.length) {
      setStep(id, '');
      return say(id, 'Свободных занятий пока нет. Попробуй «Расписание» позже или напиши Полине.', home);
    }
    setStep(id, Step.class);
    const buttons = cs.map((c) => ({
      text: `${fmt(c.starts)} · ${c.capacity - occupied(c.id)} м.`,
      callback_data: `c:${c.id}`,
    }));
    const creditLine = credits > 0
      ? `\n\n💗 На абонементе осталось <b>${credits}</b> занятий — выбери дату, спишется одно без оплаты.`
      : '';
    const head = headerHtml ?? 'Выбери дату и время 🎀';
    const body = headerHtml ? head + creditLine : head;
    await sayOpts(id, body, {
      inline: withMenuRow(inlineInPairs(buttons)),
      html: Boolean(headerHtml),
    });
    return say(id, '👇 Или нажми дату выше', flowNav);
  }

  async function showGroupClassPick(id, u) {
    return showClassPick(id, { headerHtml: texts.groupInfoIntro(), credits: Number(u.credits) || 0 });
  }

  async function showPlanPick(id, classId, u) {
    setStep(id, Step.plan(classId));
    const c = selectedClassById(classId);
    if (!c) return showClassPick(id);
    const buttons = listPricePlans().map((pl) => {
      const icon = pl.kind === 'single' ? '🎟' : pl.kind === 'promo' ? '👯' : pl.visits >= 6 ? '💎' : '🎀';
      return { text: `${icon} ${pl.name}`, callback_data: `p:${classId}:${pl.id}` };
    });
    if (u.credits > 0) buttons.push({ text: '💗 Абонемент', callback_data: `p:${classId}:credit` });
    const creditHint = u.credits > 0
      ? `\n\n💗 На абонементе осталось <b>${u.credits}</b> занятий — «Разовое» спишет одно без новой оплаты.`
      : '';
    await sayOpts(id, `🎀 ${label(c)}\n\n` + texts.priceText() + creditHint, {
      inline: withMenuRow(inlineInPairs(buttons)),
      html: true,
    });
    return say(id, '👇 Выбери тариф выше', flowNav);
  }

  async function notifyAdminPayment(uid, bid) {
    if (!admin) return;
    const urow = one('SELECT name FROM users WHERE id=?', uid);
    const row = one(`SELECT b.plan,p.amount,c.starts,c.location FROM bookings b
      JOIN payments p ON p.bid=b.id AND p.status='pending'
      JOIN classes c ON c.id=b.cid WHERE b.id=? AND b.uid=?`, bid, uid);
    if (!row) return;
    const who = urow?.name ? `${urow.name} (id ${uid})` : `id ${uid}`;
    await sayOpts(
      admin,
      `💳 <b>Оплата на проверку</b>\n${who} нажала «Я оплатила».\nБронь #${bid} · ${fmt(row.starts)} · ${row.location}\nСумма: ${row.amount} ₽ · ${row.plan}`,
      { inline: [adminPaymentActions(repos, uid, bid)], html: true },
    );
    const dup = one("SELECT id FROM inquiries WHERE kind='payment' AND status='new' AND details LIKE ?", `%#${bid}%`);
    if (!dup) {
      addInquiry(repos, uid, 'payment', `Бронь #${bid} · ${row.amount} ₽ · ${row.plan}\nНажала «Я оплатила».`, now());
    }
  }

  function adminHomeRows(uid, userRow) {
    if (actsAsAdmin(uid, userRow)) return adminCabinetRows;
    if (owner(uid)) return home.concat([['Кабинет Полины']]);
    return home;
  }

  async function enterAdminMode(id) {
    if (!owner(id)) return false;
    run('UPDATE users SET view_as_user=0, step=\'\' WHERE id=?', id);
    return true;
  }

  async function openAdminCabinet(id) {
    if (!(await enterAdminMode(id))) return say(id, 'Кабинет только для Полины.', home);
    try {
      return await runAdminCommand(adminCtx(id), ['/admin']);
    } catch {
      return say(id, 'Не вышло. Попробуй ещё раз или /manage', adminCabinetRows);
    }
  }

  async function deliverFriendWelcome(id) {
    const invites = all(`SELECT b.id, b.uid, c.starts, c.location, c.title, u.name booker FROM bookings b
      JOIN classes c ON c.id=b.cid JOIN users u ON u.id=b.uid
      WHERE b.friend_uid=? AND b.friend_ok=0 AND b.status IN ('pending','confirmed') AND c.starts>?`, id, now());
    for (const r of invites) {
      run('UPDATE bookings SET friend_ok=1 WHERE id=?', r.id);
      const booker = (r.booker || '').trim() || 'подруга';
      const classLabel = label({ starts: r.starts, title: r.title });
      await say(
        id,
        `👯 Тебя записали на занятие вместе с <b>${escapeHtml(booker)}</b>.\n\n`
        + `👠 ${escapeHtml(classLabel)}\n📍 ${escapeHtml(r.location)}\n\nЗагляни в «Мои записи» 💗`,
        home,
        true,
      );
    }
  }

  async function goMainMenu(id, u) {
    setStep(id, '');
    if (actsAsAdmin(id, u)) return openAdminCabinet(id);
    return say(id, texts.welcome(), adminHomeRows(id, u));
  }

  async function showFriendPickPrompt(id, classId) {
    setStep(id, Step.friend(classId));
    return sayOpts(
      id,
      '👯 <b>С подругой</b>\n\n'
      + 'Нажми <b>Выбрать пользователя</b> или напиши @username / числовой Telegram ID.\n'
      + 'Подруга увидит запись, когда откроет бота 💗',
      { replyRows: friendPickReplyRows(), html: true },
    );
  }

  async function tryAssignFriend(id, u, classId, friendUserId) {
    const fid = Number(friendUserId);
    if (!fid) return showFriendPickPrompt(id, classId);
    run('INSERT OR IGNORE INTO users(id) VALUES (?)', fid);
    if (fid === Number(id)) {
      await say(id, '🎀 Нельзя выбрать себя. Выбери другую подругу.', flowNav);
      return showFriendPickPrompt(id, classId);
    }
    if (one('SELECT friend_id FROM promo_uses WHERE friend_id=?', fid)
      || one("SELECT id FROM bookings WHERE (uid=? OR friend_uid=?) AND status IN ('pending','confirmed')", fid, fid)) {
      await say(id, '🎀 Эта подруга уже участвовала в акции или уже есть активная запись.', flowNav);
      return showFriendPickPrompt(id, classId);
    }
    return proceedToNameOrBook(id, u, classId, promoPlanName(), fid);
  }

  function groupBookingRows() {
    return [['Выбрать дату', 'Расписание'], ['Вопросы', 'Написать Полине'], ['Назад', 'В меню']];
  }

  async function sayGroupInfo(id) {
    const link = pricing.load().link;
    const mapBtn = urlButton('📍 Карта', link);
    if (mapBtn) {
      await sayOpts(id, texts.groupInfo(), { inline: withMenuRow([[mapBtn]]), html: true });
      return say(id, '👇 Запись на группу:', groupBookingRows());
    }
    return say(id, texts.groupInfo(), groupBookingRows(), true);
  }

  async function finishBooking(id, u, name, classId, plan, friendId = 0) {
    const c = one('SELECT * FROM classes WHERE id=? AND starts>? AND cancelled=0', classId, now());
    const credit = Number(plan === 'Использовать абонемент');
    const planRow = getPricePlanByName(plan);
    const seats = seatsNeeded(plan, friendId);
    const b = one('SELECT * FROM bookings WHERE uid=? AND cid=?', id, classId);
    const friendBusy = friendId && (one('SELECT friend_id FROM promo_uses WHERE friend_id=?', friendId) ||
      one("SELECT id FROM bookings WHERE (uid=? OR friend_uid=?) AND status IN ('pending','confirmed')", friendId, friendId));
    const free = c ? c.capacity - occupied(classId) : 0;
    if (b && b.status !== 'cancelled') {
      setStep(id, '');
      return sayAlreadyBooked(id, c);
    }
    if (!c || free < seats || (credit && u.credits < 1) || friendBusy ||
      one("SELECT id FROM bookings WHERE cid=? AND friend_uid=? AND status!='cancelled'", classId, id)) {
      setStep(id, '');
      if (c && free < seats) {
        return say(id, `На занятие осталось ${free} ${free === 1 ? 'место' : 'мест'}, для тарифа нужно ${seats}.`, flowNav);
      }
      return say(id, 'Запись недоступна. Начни заново.', home);
    }
    const status = credit ? 'confirmed' : 'pending';
    let bid;
    repos.db.exec('BEGIN');
    try {
      run('UPDATE users SET name=?,step=\'\',credits=credits-? WHERE id=?', name, credit, id);
      if (b) {
        bid = b.id;
        run('UPDATE bookings SET plan=?,status=?,credit=?,seats=?,friend_uid=?,friend_ok=0,reminded=0 WHERE id=?', plan, status, credit, seats, friendId || null, bid);
      } else {
        bid = Number(run('INSERT INTO bookings(uid,cid,plan,status,credit,seats,friend_uid) VALUES (?,?,?,?,?,?,?)',
          id, classId, plan, status, credit, seats, friendId || null).lastInsertRowid);
      }
      if (friendId) run('INSERT INTO promo_uses VALUES (?,?)', friendId, bid);
      if (!credit) {
        const planRow = getPricePlanByName(plan);
        const amount = planRow ? planRow.price : pricing.priceForPlan(plan);
        const visits = planRow
          ? (planRow.kind === 'pack' ? planRow.visits : 0)
          : pricing.visitsForPlan(plan);
        run("INSERT INTO payments(bid,amount,credits,status) VALUES (?,?,?,'pending')", bid, amount, visits);
      }
      repos.db.exec('COMMIT');
    } catch (e) {
      repos.db.exec('ROLLBACK');
      throw e;
    }
    const amount = credit ? 0 : one("SELECT amount FROM payments WHERE bid=? AND status='pending'", bid).amount;
    const msg = bookingCreatedMessage({ bid, classLabel: label(c), location: c.location, credit, amount });
    if (msg.pending) {
      await sayOpts(id, `${msg.text}\n\n${texts.bookingPaymentHtml(amount, bid)}`, {
        inline: withMenuRow([[{ text: '💳 Я оплатила', callback_data: `py:${bid}` }, { text: '💳 Реквизиты', callback_data: `pd:${bid}` }]]),
        html: true,
      });
      await say(id, 'Когда переведёшь — нажми «Я оплатила» в сообщении выше.', flowNav);
    } else {
      await say(id, msg.text, adminHomeRows(id, u));
    }
    if (admin) {
      await say(admin, ['🎀 Новая запись №' + bid, '👤 ' + name, '👠 ' + label(c), '🎟 ' + plan, credit ? '✅ абонемент' : '⏳ оплата — «Заявки»'].join('\n'));
    }
    if (friendId) {
      await say(
        id,
        '👯 Подруга увидит запись и получит сообщение, когда откроет бота (или нажмёт /start).',
        adminHomeRows(id, one('SELECT * FROM users WHERE id=?', id)),
      );
    }
  }

  async function showMyBookings(id, u) {
    const rows = all(`SELECT b.id,b.status,b.uid,b.friend_uid,c.starts,c.location,c.title,ub.name booker_name
      FROM bookings b JOIN classes c ON c.id=b.cid LEFT JOIN users ub ON ub.id=b.uid
      WHERE (b.uid=? OR b.friend_uid=?) AND b.status!='cancelled' AND c.starts>? ORDER BY c.starts`, id, id, now());
    const bs = rows.map((b) => ({
      id: b.id,
      status: b.status,
      starts: b.starts,
      location: b.location,
      asFriend: Number(b.friend_uid) === Number(id) && Number(b.uid) !== Number(id),
      bookerName: (b.booker_name || '').trim() || 'подруга',
    }));
    const text = myBookingsList(bs, u.credits, fmt);
    const flat = [];
    for (const b of rows) {
      const asFriend = Number(b.friend_uid) === Number(id) && Number(b.uid) !== Number(id);
      if (asFriend) continue;
      if (b.status === 'pending') {
        flat.push({ text: `💳 #${b.id}`, callback_data: `pd:${b.id}` }, { text: `✅ #${b.id}`, callback_data: `py:${b.id}` });
      }
      if (b.status === 'confirmed') flat.push({ text: `🗓 #${b.id}`, callback_data: `mv:${b.id}:0` });
      flat.push({ text: `❌ #${b.id}`, callback_data: `cn:${b.id}` });
    }
    if (flat.length) {
      await sayOpts(id, text, { inline: withMenuRow(inlineInPairs(flat)) });
      return say(id, 'Действия — кнопками выше.', flowNav);
    }
    return say(id, text, flowNav);
  }

  async function handle(id, raw, username = '') {
    const t = plain(raw.trim());
    run('INSERT OR IGNORE INTO users(id) VALUES (?)', id);
    if (username) {
      run('DELETE FROM profiles WHERE username=? COLLATE NOCASE AND uid!=?', username, id);
      run('INSERT OR REPLACE INTO profiles(uid,username) VALUES (?,?)', id, username);
    } else run('DELETE FROM profiles WHERE uid=?', id);
    let u = one('SELECT * FROM users WHERE id=?', id);
    if (owner(id) && u.view_as_user && isCabinetAction(raw, t)) {
      run('UPDATE users SET view_as_user=0 WHERE id=?', id);
      u = one('SELECT * FROM users WHERE id=?', id);
    }
    if (owner(id) && u.view_as_user && u.step?.startsWith('cfg:')) {
      run('UPDATE users SET view_as_user=0 WHERE id=?', id);
      u = one('SELECT * FROM users WHERE id=?', id);
    }
    const step = parseStep(u.step);

    if (actsAsAdmin(id, u) && (u.step?.startsWith('cfg:') || t === 'Настройки')) {
      return handleAdminSettings(settingsCtx(id), id, u, t);
    }
    if (actsAsAdmin(id, u) && t === 'Назад') {
      if (u.step?.startsWith('cfg:')) return handleAdminSettings(settingsCtx(id), id, u, t);
      setStep(id, '');
      return openAdminCabinet(id);
    }
    if (actsAsAdmin(id, u) && t === 'В меню') {
      if (u.step?.startsWith('cfg:')) return handleAdminSettings(settingsCtx(id), id, u, t);
      setStep(id, '');
      return goMainMenu(id, u);
    }

    if (t === '/id') return say(id, 'Твой Telegram ID: ' + id);
    if (!ctx.admin) return say(id, 'Бот пока настраивается. Чтобы узнать свой ID, отправь /id.');

    if (t === '/usermod') {
      if (!owner(id)) return say(id, 'Команда только для администратора.', home);
      run('UPDATE users SET view_as_user=1 WHERE id=?', id);
      setStep(id, '');
      return say(id, '👀 <b>Режим ученицы</b>. Меню как у клиентки. Обратно — /adminmod', home, true);
    }
    if (t === '/adminmod') {
      if (!owner(id)) return say(id, 'Команда только для администратора.', home);
      run('UPDATE users SET view_as_user=0 WHERE id=?', id);
      setStep(id, '');
      return say(id, '👑 <b>Режим администратора</b>. /admin — команды, /help — краткая админ-справка.', adminHomeRows(id, { view_as_user: 0 }), true);
    }
    if (t === '/help') {
      if (actsAsAdmin(id, u)) return say(id, texts.adminHelp(), adminCabinetRows, true);
      let help = texts.userHelp();
      if (owner(id) && u.view_as_user) help += '\n\n👑 /adminmod — вернуться в режим Полины';
      return say(id, help, adminHomeRows(id, u), true);
    }

    if (['/start', '/menu'].includes(t) || (t === 'В меню' && !actsAsAdmin(id, u))) {
      if (t === '/start' && SEND_WELCOME_PHOTO) { try { await media(id, 'photo'); } catch { /* ok */ } }
      if (t === '/start' && actsAsAdmin(id, u)) return openAdminCabinet(id);
      const menu = await goMainMenu(id, u);
      if (t === '/start' && !actsAsAdmin(id, u)) await deliverFriendWelcome(id);
      return menu;
    }

    if (t === 'Назад') {
      if (u.step.startsWith('p') && u.step !== 'personal') {
        setStep(id, Step.personal);
        return say(id, texts.personalText(), personalMenu, true);
      }
      setStep(id, Step.booking);
      return say(id, '🎀 Какой формат тебе интересен?', [['Индивидуально', 'Группа'], ['В меню']]);
    }

    if (t === 'Написать Полине' || t === 'Связь с Полиной') {
      const contactBtn = urlButton('💬 Написать Полине в Telegram', adminContact);
      if (contactBtn) {
        return sayOpts(id, 'Нажми кнопку — откроется чат с Полиной 💗\n\nМожно также написать вопрос сюда в боте:', {
          inline: withMenuRow([[contactBtn], [{ text: '✉️ Вопрос в бот', callback_data: 'sp:0' }]]),
        });
      }
      setStep(id, Step.support);
      return say(id, texts.ru.supportPrompt, [['В меню']]);
    }

    const adminBtn = (label) => t === label || raw.trim().includes(label);
    if (owner(id) && (adminBtn('Кабинет Полины') || t === '/admin')) return openAdminCabinet(id);
    if (actsAsAdmin(id, u)) {
      if (adminBtn('Заявки')) return showRequestsMenu(ctx, id);
      if (adminBtn('Записи группы') || adminBtn('Сводка по слотам')) return showGroupSlotsSummary(ctx, id);
      if (adminBtn('Сводка расписания')) return say(id, schedule(), adminCabinetRows);
      if (adminBtn('Записи по дням')) return showAdminDayPick(ctx, id);
      if (adminBtn('Расписание и цены')) return showScheduleAndPrices(ctx, id);
      if (adminBtn('Настройки')) return openSettingsMenu(settingsCtx(id), id);
    }

    if (step.kind === 'support' && !t.startsWith('/')) {
      addInquiry(repos, id, 'contact', t, now());
      await forwardToAdmin(id, '💬 Сообщение от ' + id + ':\n' + t + '\n\nЗаявки → «Попытались связаться»');
      return say(id, texts.ru.supportSent, [['В меню']]);
    }

    if (t.startsWith('/helpme')) {
      const question = t.slice(7).trim();
      if (!question) {
        setStep(id, Step.support);
        return say(id, texts.ru.supportPrompt, [['В меню']]);
      }
      addInquiry(repos, id, 'contact', question, now());
      await forwardToAdmin(id, '💬 Вопрос от ' + id + ':\n' + question);
      return say(id, texts.ru.supportSent, home);
    }

    if (t.startsWith('/accept')) return handleCallbackData(id, `fr:a:${Number(t.split(/\s+/)[1]) || 0}`);
    if (t.startsWith('/decline')) return handleCallbackData(id, `fr:d:${Number(t.split(/\s+/)[1]) || 0}`);
    if (t.startsWith('/cancel')) return handleCallbackData(id, `cn:${Number(t.split(/\s+/)[1]) || 0}`);

    if (t.startsWith('/move')) {
      const bid = Number(t.split(/\s+/)[1]);
      return handleCallbackData(id, `mv:${bid}:0`);
    }

    if (t.startsWith('/')) {
      if (t === '/admin' && owner(id)) return openAdminCabinet(id);
      if (!actsAsAdmin(id, u)) {
        if (owner(id) && u.view_as_user) {
          return say(id, '👀 Сейчас режим ученицы. Вернуться к админке: /admin или /adminmod', home, true);
        }
        return say(id, 'Неизвестная команда. Справка — /help', adminHomeRows(id, u));
      }
      try {
        return await runAdminCommand(adminCtx(id), t.split(/\s+/));
      } catch {
        return say(id, 'Не вышло. Полный список — /admin', adminCabinetRows);
      }
    }

    if (t === 'Расписание') return say(id, schedule(), home);
    if (t === 'Записаться') {
      setStep(id, Step.booking);
      return say(id, '🎀 Какой формат тебе интересен?', [['Индивидуально', 'Группа'], ['В меню']]);
    }
    if (t === 'Группа') {
      setStep(id, Step.group);
      if (Number(u.credits) > 0) return showGroupClassPick(id, u);
      return sayGroupInfo(id);
    }
    if (t === 'Выбрать дату' && step.kind === 'group') {
      if (Number(u.credits) > 0) return showGroupClassPick(id, u);
      setStep(id, Step.style);
      return showClassPick(id);
    }
    if (t === 'Индивидуально') {
      setStep(id, Step.personal);
      return say(id, texts.personalText(), personalMenu, true);
    }

    if (step.kind === 'personal' && ['Разовая', 'Пакет 5'].includes(t)) {
      const d = { plan: t };
      const name = savedName(u);
      if (name) d.name = name;
      draft(id, d);
      if (name) {
        setStep(id, Step.pgoal);
        return say(id, '🎀 Расскажи, чего хочется от занятий и какой у тебя опыт в танцах.', flowNav);
      }
      setStep(id, Step.pname);
      return say(id, '💗 Как к тебе обращаться?', flowNav);
    }
    if (step.kind === 'pname') {
      if (t.length < 2 || t.length > 80) return say(id, 'Напиши имя от 2 до 80 символов.');
      const d = readDraft(id); d.name = t; draft(id, d); setStep(id, Step.pgoal);
      return say(id, '🎀 Расскажи, чего хочется от занятий и какой у тебя опыт в танцах.', [['Назад', 'В меню']]);
    }
    if (step.kind === 'pgoal') {
      if (t.length > 500) return say(id, 'До 500 символов.');
      const d = readDraft(id); d.goal = t; draft(id, d); setStep(id, Step.ptime);
      return say(id, '🗓 Когда удобно? Напиши дни и время.', [['Назад', 'В меню']]);
    }
    if (step.kind === 'ptime') {
      if (t.length > 200) return say(id, 'До 200 символов.');
      const d = readDraft(id); d.time = t; draft(id, d); setStep(id, Step.pvenue);
      return say(id, '📍 Где удобнее?', [['Наш зал', 'Другой зал'], ['Назад', 'В меню']]);
    }
    if (step.kind === 'pvenue' && ['Наш зал', 'Другой зал'].includes(t)) {
      const d = readDraft(id); d.venue = t; draft(id, d);
      if (t === 'Другой зал') {
        setStep(id, Step.parea);
        return say(id, '🗺 Метро или район.', [['Назад', 'В меню']]);
      }
      setStep(id, Step.preview);
      return say(id, texts.inquiryPreview(d), [['Отправить заявку'], ['Назад', 'В меню']]);
    }
    if (step.kind === 'parea') {
      if (t.length > 150) return say(id, 'До 150 символов.');
      const d = readDraft(id); d.area = t; draft(id, d); setStep(id, Step.preview);
      return say(id, texts.inquiryPreview(d), [['Отправить заявку'], ['Назад', 'В меню']]);
    }
    if (step.kind === 'preview' && t === 'Отправить заявку') {
      const d = readDraft(id);
      const details = texts.inquiryPreview(d);
      const rid = run("INSERT INTO inquiries(uid,kind,details,created) VALUES (?,'personal',?,?)", id, details, now()).lastInsertRowid;
      run('DELETE FROM drafts WHERE uid=?', id);
      setStep(id, '');
      await forwardToAdmin(id, '📥 Заявка #' + rid + '\n' + details + '\n/done ' + rid);
      return say(id, '💗 Заявка #' + rid + ' отправлена.', home);
    }

    if (t === 'Вопросы') {
      setStep(id, Step.faq);
      return say(id, 'Что хочешь узнать?', faqRows(faqKeys));
    }
    if (faqKeys.includes(t) && !(t === 'С подругой' && step.kind === 'plan')) {
      if (t === 'Цены и абонемент') return say(id, texts.priceText(), faqRows(faqKeys), true);
      if (t === 'Гайд по нарядам') {
        const sent = await media(id, 'guide');
        return say(id, sent ? '🎀 Лови гайд!' : '🎀 Гайд скоро появится.', faqRows(faqKeys));
      }
      const answer = t === 'С подругой' ? texts.promoFriendFaq() : texts.faq[t];
      if (!answer) return say(id, 'Раздел скоро появится.', faqRows(faqKeys));
      return say(id, answer, faqRows(faqKeys), texts.faqHtmlKeys?.has(t) ?? false);
    }

    if (t === 'Мои записи') return showMyBookings(id, u);

    if (t === 'Реквизиты' || t === 'Сообщить об оплате') {
      const pending = all(`SELECT b.id FROM bookings b JOIN payments p ON p.bid=b.id WHERE b.uid=? AND p.status='pending'`, id);
      if (pending.length === 1) return handleCallbackData(id, `pd:${pending[0].id}`);
      setStep(id, Step.pay);
      return say(id, 'Выбери бронь в «Мои записи» или нажми кнопку у номера.', home);
    }

    if (t === 'Афиша и напоминания') {
      return sayOpts(id, schedule(true) + '\n\nПрисылать афишу раз в неделю?', {
        inline: withMenuRow([[{ text: '✅ Включить', callback_data: 'wk:1' }, { text: '❌ Выключить', callback_data: 'wk:0' }]]),
      });
    }

    if (step.kind === 'class' && isClassChoice(t)) {
      const c = selectedClass(t);
      if (!c) return showClassPick(id);
      if (activeBookingOnClass(id, c.id)) return sayAlreadyBooked(id, c);
      if (Number(u.credits) > 0) return proceedToNameOrBook(id, u, c.id, 'Использовать абонемент');
      return showPlanPick(id, c.id, u);
    }
    const bookPlanNames = listPricePlans().map((p) => p.name).concat(['Использовать абонемент']);
    if (step.kind === 'plan' && bookPlanNames.includes(t)) {
      const cid = step.classId;
      const promo = getPricePlanByName(t)?.kind === 'promo';
      if (promo || t === 'С подругой') return showFriendPickPrompt(id, cid);
      return proceedToNameOrBook(id, u, cid, resolveGroupPlan(t, u));
    }
    if (step.kind === 'friend') {
      let fid = 0;
      if (/^\d+$/.test(t)) fid = Number(t);
      else {
        const f = one('SELECT uid FROM profiles WHERE username=? COLLATE NOCASE', t.replace(/^@/, ''));
        fid = f?.uid || 0;
      }
      if (!fid) {
        await say(id, '🎀 Не нашла пользователя. @username или ID, либо кнопка «Выбрать пользователя».', flowNav);
        return showFriendPickPrompt(id, step.classId);
      }
      return tryAssignFriend(id, u, step.classId, fid);
    }
    if (step.kind === 'name') {
      if (t.length < 2 || t.length > 80) return say(id, 'Имя 2–80 символов.');
      return finishBooking(id, u, t, step.classId, step.plan, step.friendId);
    }

    if (step.kind === 'move' && isClassChoice(t)) {
      const bid = step.bookingId;
      const cid = selectedClass(t)?.id;
      return handleCallbackData(id, `mv:${bid}:${cid}`);
    }

    if (step.kind === 'pay') {
      const bid = Number(t.replace(/^#/, ''));
      if (bid) return handleCallbackData(id, `py:${bid}`);
    }

    return say(id, 'Выбери действие в меню.', adminHomeRows(id, u));
  }

  async function handleCallbackData(id, data) {
    const u = one('SELECT * FROM users WHERE id=?', id);
    const parts = data.split(':');
    const kind = parts[0];
    if (kind === 'menu') {
      return goMainMenu(id, u);
    }
    if (kind === 'sp') {
      setStep(id, Step.support);
      return say(id, texts.ru.supportPrompt, [['В меню']]);
    }
    if (kind === 'as' && actsAsAdmin(id, u)) {
      return showAdminClassBookings(ctx, id, Number(parts[1]));
    }
    if (kind === 'rq' && actsAsAdmin(id, u)) {
      if (parts[1] === 'pay') return showPaymentRequests(ctx, id);
      if (parts[1] === 'contact') return showContactRequests(ctx, id);
      if (parts[1] === 'personal') return showPersonalRequests(ctx, id);
    }
    if (kind === 'ok' && actsAsAdmin(id, u)) {
      try {
        const info = await confirmPayment(Number(parts[1]));
        return say(id, `✅ Оплата (${info.name}) подтверждена · бронь #${info.bid}`, adminCabinetRows, true);
      } catch {
        return say(id, 'Не вышло подтвердить оплату. Проверь номер брони и статус.', adminCabinetRows);
      }
    }
    if (kind === 'dn' && actsAsAdmin(id, u)) {
      const rid = Number(parts[1]);
      if (!one('SELECT id FROM inquiries WHERE id=?', rid)) return say(id, 'Заявка не найдена.', adminCabinetRows);
      run("UPDATE inquiries SET status='done' WHERE id=?", rid);
      return say(id, `✅ Заявка #${rid} закрыта.`, adminCabinetRows);
    }
    if (kind === 'wk') {
      run('UPDATE users SET weekly=? WHERE id=?', Number(parts[1]), id);
      return say(id, 'Настройка сохранена.', adminHomeRows(id, u));
    }
    if (kind === 'c') {
      const cid = Number(parts[1]);
      const c = selectedClassById(cid);
      if (c && activeBookingOnClass(id, cid)) return sayAlreadyBooked(id, c);
      if (Number(u.credits) > 0) return proceedToNameOrBook(id, u, cid, 'Использовать абонемент');
      return showPlanPick(id, cid, u);
    }
    if (kind === 'p') {
      const cid = Number(parts[1]);
      if (parts[2] === 'credit') return proceedToNameOrBook(id, u, cid, 'Использовать абонемент');
      const planRow = getPricePlan(Number(parts[2]));
      if (!planRow) return say(id, 'Тариф не найден.', flowNav);
      if (planRow.kind === 'promo' && (planRow.seats || 1) > 1) return showFriendPickPrompt(id, cid);
      if (!(await ensureCapacity(id, cid, planRow.name))) return;
      return proceedToNameOrBook(id, u, cid, resolveGroupPlan(planRow.name, u));
    }
    if (['pe', 'px', 'se', 'sx', 'st', 'pk'].includes(kind) && actsAsAdmin(id, u)) {
      return handleSettingsCallback(settingsCtx(id), id, u, kind, parts);
    }
    if (kind === 'pd') {
      const bid = Number(parts[1]);
      const p = one(`SELECT p.amount FROM payments p JOIN bookings b ON b.id=p.bid WHERE b.uid=? AND b.id=? AND p.status='pending'`, id, bid);
      if (!p) return say(id, 'Нет ожидающей оплаты по этой брони.', home);
      const cfg = pricing.load();
      const linkBtn = urlButton('💳 Оплатить по ссылке', cfg.payment_link);
      const row = linkBtn
        ? [linkBtn, { text: '✅ Я оплатила', callback_data: `py:${bid}` }]
        : [{ text: '✅ Я оплатила', callback_data: `py:${bid}` }];
      return sayOpts(id, texts.requisitesStubHtml(bid, p.amount), {
        inline: withMenuRow([row]),
        html: true,
      });
    }
    if (kind === 'py') {
      const bid = Number(parts[1]);
      const p = one(`SELECT p.id FROM payments p JOIN bookings b ON b.id=p.bid WHERE b.uid=? AND b.id=? AND p.status='pending'`, id, bid);
      if (!p) return say(id, 'Не нашла ожидающую оплату. Если уже подтверждено — загляни в «Мои записи».', flowNav);
      await notifyAdminPayment(id, bid);
      return say(id, '💗 Спасибо! Полина получила уведомление и проверит оплату. Жди подтверждение здесь.', flowNav);
    }
    if (kind === 'cn') {
      const bid = Number(parts[1]);
      const b = one('SELECT * FROM bookings WHERE id=? AND uid=?', bid, id);
      if (!b || b.status === 'cancelled') return say(id, 'Бронь не найдена.', home);
      await cancelBooking(b, 'тобой');
      return;
    }
    if (kind === 'mv') {
      const bid = Number(parts[1]);
      const cid = Number(parts[2]);
      const b = one('SELECT b.*,c.starts FROM bookings b JOIN classes c ON c.id=b.cid WHERE b.id=? AND b.uid=?', bid, id);
      if (!b || b.status !== 'confirmed') return say(id, 'Перенос только для подтверждённой брони.', home);
      if (b.starts - now() < 86400) return say(id, '🔴 Меньше 24 ч. Напиши Полине.', home);
      if (!cid) {
        const options = classes().filter((c) => c.id !== b.cid && c.capacity - occupied(c.id) >= b.seats);
        if (!options.length) return say(id, 'Нет свободных дат.', home);
        setStep(id, Step.move(bid));
        const buttons = options.map((c) => ({ text: fmt(c.starts), callback_data: `mv:${bid}:${c.id}` }));
        await sayOpts(id, 'Выбери новую дату 🎀', { inline: withMenuRow(inlineInPairs(buttons)) });
        return say(id, '👇 Дата — выше', flowNav);
      }
      const c = one('SELECT * FROM classes WHERE id=? AND starts>? AND cancelled=0', cid, now());
      if (!c || occupied(cid) + b.seats > c.capacity) return say(id, 'Перенос недоступен.', home);
      run('UPDATE bookings SET cid=?,reminded=0 WHERE id=?', cid, bid);
      setStep(id, '');
      if (admin) await say(admin, `Перенос #${bid} → ${label(c)}`);
      return say(id, `💗 Бронь #${bid} перенесена на ${label(c)} · ${c.location}.`, home);
    }
    if (kind === 'fr') {
      const bid = Number(parts[2]);
      const b = one("SELECT * FROM bookings WHERE id=? AND friend_uid=? AND status='pending'", bid, id);
      if (!b) return say(id, 'Приглашение не найдено.', home);
      if (parts[1] === 'a') {
        run('UPDATE bookings SET friend_ok=1 WHERE id=?', bid);
        await say(b.uid, `👯 Подруга приняла бронь #${bid}.`);
        return say(id, '💗 Принято!', home);
      }
      run("UPDATE bookings SET status='cancelled' WHERE id=?", bid);
      run("UPDATE payments SET status='cancelled' WHERE bid=? AND status='pending'", bid);
      run('DELETE FROM promo_uses WHERE bid=?', bid);
      await say(b.uid, `Бронь #${bid} отменена подругой.`, home);
      return say(id, 'Приглашение отклонено.', home);
    }
    if (kind === 'ac' && actsAsAdmin(id, u)) {
      const cid = Number(parts[2]);
      if (parts[1] === 'x') {
        try {
          await runAdminCommand(adminCtx(id), ['/classcancel', String(cid)]);
        } catch {
          await say(id, 'Не удалось отменить слот #' + cid);
        }
        return;
      }
      if (parts[1] === 'h') {
        return say(id, `Перенос слота №${slotNo(cid)}:\n/classmove ${slotNo(cid)} ГГГГ-ММ-ДД ЧЧ:ММ`);
      }
    }
  }

  async function handleUserShared(chatId, userShared, fromId) {
    if (Number(fromId) !== Number(chatId)) return;
    if (userShared.request_id !== FRIEND_PICK_REQUEST_ID) return;
    run('INSERT OR IGNORE INTO users(id) VALUES (?)', chatId);
    const u = one('SELECT * FROM users WHERE id=?', chatId);
    const step = parseStep(u?.step || '');
    if (step.kind !== 'friend') {
      return say(chatId, 'Сейчас выбор подруги не нужен — начни «Записаться» заново.', home);
    }
    return tryAssignFriend(chatId, u, step.classId, userShared.user_id);
  }

  async function handleCallback(query) {
    const id = query.from.id;
    const data = query.data || '';
    await handleCallbackData(id, data);
  }

  return { handle, handleCallback, handleUserShared };
}