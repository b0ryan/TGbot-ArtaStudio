import { adminCabinetRows } from '../../content/keyboards.js';
import {
  adminSettingsMenu, settingsNav, addressSettingsMenu, pricesSettingsMenu, paymentSettingsMenu, scheduleSettingsMenu,
} from '../../content/adminSettingsKeyboards.js';
import { escapeHtml } from '../../content/html.js';
import { inlineInPairs, withMenuRow } from '../../telegram/markup.js';
import { mapLinkHtml } from '../../content/links.js';

const CFG = {
  menu: 'cfg:menu',
  addrMenu: 'cfg:addr',
  addrText: 'cfg:addr:text',
  addrGeo: 'cfg:addr:geo',
  payMenu: 'cfg:pay',
  payText: 'cfg:pay:text',
  payLink: 'cfg:pay:link',
  prMenu: 'cfg:pr',
  prAddName: 'cfg:pr:add:name',
  prAddVisits: 'cfg:pr:add:visits',
  prAddKind: 'cfg:pr:add:kind',
  prAddSeats: 'cfg:pr:add:seats',
  prAddPrice: 'cfg:pr:add:price',
  schMenu: 'cfg:sch',
  schAddTitle: 'cfg:sch:add:title',
  schAddDate: 'cfg:sch:add:date',
  schAddTime: 'cfg:sch:add:time',
  schAddCap: 'cfg:sch:add:cap',
  schMvDate: 'cfg:sch:mv:date',
  schMvTime: 'cfg:sch:mv:time',
};

function parseDotDate(s) {
  const m = String(s).trim().match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
  if (!m) return null;
  return `${m[3]}-${m[2]}-${m[1]}`;
}

function parseDotTime(s) {
  const t = String(s).trim().replace('.', ':');
  if (!/^\d{2}:\d{2}$/.test(t)) return null;
  const [h, mi] = t.split(':').map(Number);
  if (h > 23 || mi > 59) return null;
  return t;
}

export function openSettingsMenu(ctx, id) {
  const { repos, pricing, say } = ctx;
  repos.setStep(id, CFG.menu);
  pricing.invalidate();
  const p = pricing.load();
  return say(
    id,
    `⚙️ <b>Настройки</b>\n\n📍 ${escapeHtml(p.location || '—')}\n`
    + (p.payment?.trim() ? '💳 Текст оплаты задан\n' : '💳 Текст оплаты не задан\n')
    + (p.payment_link ? '🔗 Ссылка реквизитов задана\n' : '🔗 Ссылка реквизитов не задана\n')
    + `\nТарифов: ${p.plans.length}`,
    adminSettingsMenu,
    true,
  );
}

function settingsBack(ctx, id, u) {
  return openSettingsMenu(ctx, id);
}

function resolveNormalKind(repos, visits, editPlanId = 0) {
  if (visits > 1) return 'pack';
  const cur = editPlanId ? repos.getPricePlan(editPlanId) : null;
  if (cur?.kind === 'single') return 'single';
  return repos.singlePlan() ? 'once' : 'single';
}

function savePlanFromDraft(repos, pricing, d) {
  const a = d.add;
  const payload = { name: a.name, visits: a.visits, price: a.price, kind: a.kind, seats: a.seats || 1 };
  if (d.editPlan) repos.updatePricePlan(d.editPlan, payload);
  else repos.addPricePlan(a.name, a.visits, a.price, a.kind, a.seats || 1);
  pricing.invalidate();
}

async function promptPlanKind(ctx, id) {
  await ctx.sayOpts(id, '🎀 <b>Тип тарифа</b>', {
    inline: [[
      { text: 'Обычный', callback_data: 'pk:n' },
      { text: 'Промо', callback_data: 'pk:p' },
    ]],
    html: true,
  });
  return ctx.say(id, '👇 Обычный — со скидкой от разового (для абонементов). Промо — фиксированная цена и места на занятии.', settingsNav);
}

function priceStepHint(visits, kind) {
  if (kind === 'pack' || visits > 1) return '💰 <b>Цена</b> в ₽ (итоговая со скидкой).';
  return '💰 <b>Цена</b> в ₽.';
}

export async function handleAdminSettings(ctx, id, u, t) {
  const { repos, sched, say, sayOpts, pricing } = ctx;
  const { setStep, setSetting, draft, readDraft, run, one, listPricePlans, addPricePlan, updatePricePlan, deletePricePlan } = repos;
  const step = String(u.step || '').trim();

  if (t === 'Настройки' && actsAsAdmin(ctx, id, u)) return openSettingsMenu(ctx, id);

  if (step === CFG.menu) {
    if (t === 'Адрес') { setStep(id, CFG.addrMenu); return say(id, '📍 Адрес занятий', addressSettingsMenu); }
    if (t === 'Цены') { setStep(id, CFG.prMenu); return say(id, '💳 Тарифы и абонементы', pricesSettingsMenu); }
    if (t === 'Способы оплаты') { setStep(id, CFG.payMenu); return say(id, '💳 Способы оплаты', paymentSettingsMenu); }
    if (t === 'Расписание') { setStep(id, CFG.schMenu); return say(id, '🗓 Расписание групповых занятий', scheduleSettingsMenu); }
    if (t === 'Назад') return ctx.openAdminCabinet(id);
    if (t === 'В меню') return ctx.goMainMenu(id, u);
    return say(id, 'Выбери раздел настроек кнопками ниже или Назад / В меню.', adminSettingsMenu);
  }

  if (step === CFG.addrMenu) {
    if (t === 'Текст адреса') {
      setStep(id, CFG.addrText);
      return say(id, '✏️ Напиши адрес одним сообщением (как видят ученицы).', settingsNav);
    }
    if (t === 'Геопозиция') {
      setStep(id, CFG.addrGeo);
      return say(id, '📍 Пришли <b>геопозицию</b> одним сообщением (скрепка → Геопозиция).', settingsNav, true);
    }
    if (t === 'Назад') return settingsBack(ctx, id, u);
    if (t === 'В меню') return ctx.goMainMenu(id, u);
    return;
  }
  if (step === CFG.addrText && !['Назад', 'В меню'].includes(t)) {
    setSetting('location', t);
    run('UPDATE classes SET location=? WHERE starts>?', t, sched.now());
    pricing.invalidate();
    setStep(id, CFG.addrMenu);
    return say(id, '✅ Адрес сохранён.', addressSettingsMenu);
  }

  if (step === CFG.payMenu) {
    if (t === 'Текст оплаты') {
      setStep(id, CFG.payText);
      return say(id, '✏️ Пришли <b>цельный текст</b> для оплаты (СБП, банки, телефон, карта — как удобно). HTML не нужен.', settingsNav, true);
    }
    if (t === 'Ссылка реквизитов') {
      setStep(id, CFG.payLink);
      return say(id, '🔗 Пришли ссылку https://… для кнопки «Реквизиты».', settingsNav);
    }
    if (t === 'Назад') return settingsBack(ctx, id, u);
    if (t === 'В меню') return ctx.goMainMenu(id, u);
    return;
  }
  if (step === CFG.payText && !['Назад', 'В меню'].includes(t)) {
    setSetting('payment', t);
    pricing.invalidate();
    setStep(id, CFG.payMenu);
    return say(id, '✅ Текст оплаты сохранён.', paymentSettingsMenu);
  }
  if (step === CFG.payLink && !['Назад', 'В меню'].includes(t)) {
    if (!/^https?:\/\//i.test(t.trim())) return say(id, 'Нужна ссылка https://…', settingsNav);
    setSetting('payment_link', t.trim());
    pricing.invalidate();
    setStep(id, CFG.payMenu);
    return say(id, '✅ Ссылка сохранена.', paymentSettingsMenu);
  }

  if (step === CFG.prMenu) {
    if (t === 'Добавить тариф') {
      draft(id, { add: {} });
      setStep(id, CFG.prAddKind);
      return promptPlanKind(ctx, id);
    }
    if (t === 'Список тарифов') return showPricePlanList(ctx, id);
    if (t === 'Назад') return settingsBack(ctx, id, u);
    if (t === 'В меню') return ctx.goMainMenu(id, u);
    return;
  }
  if (step === CFG.prAddName && !['Назад', 'В меню'].includes(t)) {
    const d = readDraft(id);
    if (!d.add) d.add = {};
    d.add.name = t.slice(0, 80);
    draft(id, d);
    if (d.add.kind === 'promo') {
      d.add.visits = 1;
      draft(id, d);
      setStep(id, CFG.prAddPrice);
      return say(id, priceStepHint(1, 'promo'), settingsNav, true);
    }
    setStep(id, CFG.prAddVisits);
    return say(id, '🔢 <b>Количество посещений</b> (число). Для разового — 1.', settingsNav, true);
  }
  if (step === CFG.prAddVisits && !['Назад', 'В меню'].includes(t)) {
    const v = Number(t.replace(/\s/g, ''));
    if (!Number.isInteger(v) || v < 1 || v > 99) return say(id, 'Введи целое число от 1 до 99.', settingsNav);
    const d = readDraft(id);
    if (!d.add) d.add = {};
    d.add.visits = v;
    draft(id, d);
    if (d.add.kind === 'promo') {
      d.add.visits = 1;
      draft(id, d);
      setStep(id, CFG.prAddPrice);
      return say(id, priceStepHint(1, 'promo'), settingsNav, true);
    }
    if (v > 1) {
      d.add.kind = 'pack';
      d.add.seats = 1;
      draft(id, d);
      setStep(id, CFG.prAddPrice);
      return say(id, priceStepHint(v, 'pack'), settingsNav, true);
    }
    d.add.kind = resolveNormalKind(repos, 1, d.editPlan);
    d.add.seats = 1;
    draft(id, d);
    setStep(id, CFG.prAddPrice);
    return say(id, priceStepHint(1, d.add.kind), settingsNav, true);
  }
  if (step === CFG.prAddSeats && !['Назад', 'В меню'].includes(t)) {
    const seats = Number(t.replace(/\s/g, ''));
    if (!Number.isInteger(seats) || seats < 1 || seats > 10) return say(id, 'Число мест от 1 до 10.', settingsNav);
    const d = readDraft(id);
    d.add.seats = seats;
    draft(id, d);
    setStep(id, CFG.prAddName);
    return say(id, '🎀 <b>Название</b> тарифа (например: С подругой)', settingsNav, true);
  }
  if (step === CFG.prAddPrice && !['Назад', 'В меню'].includes(t)) {
    const price = Number(t.replace(/\s/g, ''));
    if (!Number.isInteger(price) || price < 1) return say(id, 'Введи сумму в ₽.', settingsNav);
    const d = readDraft(id);
    d.add.price = price;
    if (!d.add.kind) d.add.kind = resolveNormalKind(repos, d.add.visits, d.editPlan);
    if (!d.add.seats) d.add.seats = d.add.kind === 'promo' ? 2 : 1;
    savePlanFromDraft(repos, pricing, d);
    const title = d.editPlan ? 'обновлён' : 'сохранён';
    draft(id, {});
    setStep(id, CFG.prMenu);
    return say(id, `✅ Тариф «${d.add.name}» ${title}.\n\n${pricing.formatPriceListHtmlAdmin()}`, pricesSettingsMenu, true);
  }

  if (step === CFG.schMenu) {
    if (t === 'Назад') return settingsBack(ctx, id, u);
    if (t === 'В меню') return ctx.goMainMenu(id, u);
    if (t === 'Добавить занятие') {
      draft(id, { sch: { location: repos.setting('location') } });
      setStep(id, CFG.schAddTitle);
      return say(id, '👠 <b>Название</b> (например High Heels)', settingsNav, true);
    }
    if (t === 'Редактировать') return showScheduleEditPick(ctx, id);
    if (!['Назад', 'В меню'].includes(t)) {
      return say(id, '👇 Добавить занятие, Редактировать — или Назад / В меню.', scheduleSettingsMenu);
    }
    return;
  }
  if (step === CFG.schAddTitle && !['Назад', 'В меню'].includes(t)) {
    const d = readDraft(id); d.sch.title = t.slice(0, 80); draft(id, d);
    setStep(id, CFG.schAddDate);
    return say(id, '📅 Дата <b>дд.мм.гггг</b> (например 02.01.2026)', settingsNav, true);
  }
  if (step === CFG.schAddDate && !['Назад', 'В меню'].includes(t)) {
    const iso = parseDotDate(t);
    if (!iso) return say(id, 'Формат даты: 02.01.2026', settingsNav);
    const d = readDraft(id); d.sch.date = iso; draft(id, d);
    setStep(id, CFG.schAddTime);
    return say(id, '🕐 Время <b>чч.мм</b> (например 19.00, Москва)', settingsNav, true);
  }
  if (step === CFG.schAddTime && !['Назад', 'В меню'].includes(t)) {
    const time = parseDotTime(t);
    if (!time) return say(id, 'Формат времени: 19.00 или 19:00', settingsNav);
    const d = readDraft(id);
    d.sch.time = time;
    const ms = Date.parse(`${d.sch.date}T${time}:00+03:00`);
    if (!Number.isFinite(ms) || ms <= sched.now() * 1000) return say(id, 'Дата и время должны быть в будущем.', settingsNav);
    const starts = Math.floor(ms / 1000);
    if (one('SELECT id FROM classes WHERE starts=?', starts)) return say(id, 'На это время слот уже есть.', settingsNav);
    d.sch.starts = starts;
    draft(id, d);
    setStep(id, CFG.schAddCap);
    return say(id, '👥 <b>Сколько мест</b> на занятии? Напиши числом.', settingsNav, true);
  }
  if (step === CFG.schAddCap && !['Назад', 'В меню'].includes(t)) {
    const cap = Number(t.replace(/\s/g, ''));
    if (!Number.isInteger(cap) || cap < 1) return say(id, 'Введи целое число больше нуля.', settingsNav);
    const d = readDraft(id);
    if (!d.sch?.starts) return say(id, 'Сначала заново: Добавить занятие.', scheduleSettingsMenu);
    const starts = d.sch.starts;
    const cid = Number(run(
      'INSERT INTO classes(starts,location,capacity,title) VALUES (?,?,?,?)',
      starts, d.sch.location || repos.setting('location'), cap, d.sch.title || 'High Heels',
    ).lastInsertRowid);
    draft(id, {});
    setStep(id, CFG.schMenu);
    return say(id, `✅ Занятие №${sched.slotNo(cid)} · ${sched.label({ starts, title: d.sch.title })} · мест: ${cap}`, scheduleSettingsMenu);
  }
  if (step === CFG.schMvDate && !['Назад', 'В меню'].includes(t)) {
    const iso = parseDotDate(t);
    if (!iso) return say(id, 'Формат даты: 02.01.2026', settingsNav);
    const d = readDraft(id);
    d.mv = d.mv || {};
    d.mv.date = iso;
    draft(id, d);
    setStep(id, CFG.schMvTime);
    return say(id, '🕐 Новое время <b>чч.мм</b> (19.00)', settingsNav, true);
  }
  if (step === CFG.prAddKind && !['Назад', 'В меню'].includes(t)) {
    return say(id, '👇 Выбери тип тарифа кнопками в сообщении выше.', settingsNav);
  }

  if (step === CFG.schMvTime && !['Назад', 'В меню'].includes(t)) {
    const time = parseDotTime(t);
    if (!time) return say(id, 'Формат: 19.00', settingsNav);
    const d = readDraft(id);
    const cid = d.moveCid;
    const ms = Date.parse(`${d.mv.date}T${time}:00+03:00`);
    if (!Number.isFinite(ms) || ms <= sched.now() * 1000) return say(id, 'Дата и время должны быть в будущем.', settingsNav);
    const starts = Math.floor(ms / 1000);
    const c = one('SELECT * FROM classes WHERE id=?', cid);
    if (!c) return say(id, 'Занятие не найдено.', scheduleSettingsMenu);
    if (one('SELECT id FROM classes WHERE starts=? AND id!=?', starts, cid)) {
      return say(id, 'На это время уже есть слот.', settingsNav);
    }
    run('UPDATE classes SET starts=? WHERE id=?', starts, cid);
    run('UPDATE bookings SET reminded=0 WHERE cid=?', cid);
    draft(id, {});
    setStep(id, CFG.schMenu);
    return say(id, `✅ Занятие №${sched.slotNo(cid)} перенесено на ${sched.label({ ...c, starts })}`, scheduleSettingsMenu);
  }

  if (['Назад', 'В меню'].includes(t) && step.startsWith('cfg:')) {
    if (t === 'В меню') return ctx.goMainMenu(id, u);
    if (step.startsWith('cfg:addr')) { setStep(id, CFG.addrMenu); return say(id, '📍 Адрес', addressSettingsMenu); }
    if (step.startsWith('cfg:pay')) { setStep(id, CFG.payMenu); return say(id, '💳 Оплата', paymentSettingsMenu); }
    if (step.startsWith('cfg:pr')) { setStep(id, CFG.prMenu); return say(id, '💳 Цены', pricesSettingsMenu); }
    if (step.startsWith('cfg:sch')) {
      if (step === CFG.schAddCap) {
        setStep(id, CFG.schAddTime);
        return say(id, '🕐 Время <b>чч.мм</b> (например 19.00, Москва)', settingsNav, true);
      }
      if (step === CFG.schAddTime) {
        setStep(id, CFG.schAddDate);
        return say(id, '📅 Дата <b>дд.мм.гггг</b>', settingsNav, true);
      }
      if (step === CFG.schMvDate || step === CFG.schMvTime) {
        setStep(id, CFG.schMenu);
        return say(id, '🗓 Расписание', scheduleSettingsMenu);
      }
      setStep(id, CFG.schMenu);
      return say(id, '🗓 Расписание', scheduleSettingsMenu);
    }
    return settingsBack(ctx, id, u);
  }
}

function actsAsAdmin(ctx, id, u) {
  return ctx.roles.actsAsAdmin(id, u);
}

async function showPricePlanList(ctx, id) {
  const { say, pricing } = ctx;
  const text = pricing.formatPriceListHtmlAdmin();
  const plans = ctx.repos.listPricePlans();
  const rows = plans.map((p) => {
    const row = [{ text: `✏️ ${p.name}`, callback_data: `pe:${p.id}` }];
    if (p.kind !== 'single') row.push({ text: '🗑', callback_data: `px:${p.id}` });
    return row;
  });
  await ctx.sayOpts(id, text + '\n\n<i>Редактирование — как при добавлении, по шагам.</i>', {
    inline: withMenuRow(rows),
    html: true,
  });
  return say(id, '👇 Выбери тариф выше', pricesSettingsMenu);
}

async function showScheduleEditPick(ctx, id) {
  const { sched, sayOpts, say, repos } = ctx;
  repos.setStep(id, CFG.schMenu);
  const cs = sched.classes();
  if (!cs.length) return ctx.say(id, 'Нет будущих занятий.', scheduleSettingsMenu);
  const buttons = cs.map((c) => ({
    text: `${sched.fmt(c.starts)} · ${c.title || 'High Heels'}`,
    callback_data: `se:${c.id}`,
  }));
  await sayOpts(id, '🗓 Выбери занятие', { inline: withMenuRow(inlineInPairs(buttons)) });
  return say(id, '👇 Или нажми выше', scheduleSettingsMenu);
}

export async function handleSettingsCallback(ctx, id, u, kind, parts) {
  const { repos, sched, say, sayOpts, pricing } = ctx;
  const { run, one, deletePricePlan, setStep, draft } = repos;
  if (kind === 'pk') {
    const d = repos.readDraft(id);
    if (!d.add) d.add = {};
    if (parts[1] === 'p') {
      d.add.kind = 'promo';
      delete d.add.normal;
      draft(id, d);
      setStep(id, CFG.prAddSeats);
      return say(id, '👯 <b>Сколько мест</b> на занятии? (например 2)', settingsNav, true);
    }
    delete d.add.kind;
    d.add.normal = true;
    draft(id, d);
    setStep(id, CFG.prAddName);
    return say(id, '🎀 <b>Название</b> тарифа', settingsNav, true);
  }
  if (kind === 'pe') {
    const pid = Number(parts[1]);
    const row = repos.getPricePlan(pid);
    if (!row) return say(id, 'Тариф не найден.', pricesSettingsMenu);
    draft(id, {
      editPlan: pid,
      add: { name: row.name, visits: row.visits, price: row.price, kind: row.kind, seats: row.seats || 1 },
    });
    setStep(id, CFG.prAddKind);
    const kindLabel = row.kind === 'promo' ? 'Промо' : 'Обычный';
    await sayOpts(id, `✏️ Редактирование «${escapeHtml(row.name)}»\nСейчас: <b>${kindLabel}</b>. Выбери тип:`, {
      inline: [[
        { text: 'Обычный', callback_data: 'pk:n' },
        { text: 'Промо', callback_data: 'pk:p' },
      ]],
      html: true,
    });
    return say(id, '👇 Тип тарифа — кнопками выше', settingsNav);
  }
  if (kind === 'px') {
    const pid = Number(parts[1]);
    if (!deletePricePlan(pid)) return say(id, 'Нельзя удалить разовый тариф.', pricesSettingsMenu);
    pricing.invalidate();
    return say(id, 'Тариф удалён.', pricesSettingsMenu);
  }
  if (kind === 'se') {
    const cid = Number(parts[1]);
    const c = one('SELECT * FROM classes WHERE id=?', cid);
    if (!c) return say(id, 'Не найдено.', scheduleSettingsMenu);
    repos.setStep(id, CFG.schMenu);
    const row = [
      { text: '❌ Удалить', callback_data: `sx:${cid}` },
      { text: '📝 Время', callback_data: `st:${cid}` },
    ];
    await sayOpts(id, `№${sched.slotNo(cid)} ${sched.label(c)}\n📍 ${escapeHtml(c.location)}\nМест: ${c.capacity}`, {
      inline: withMenuRow([row]),
      html: true,
    });
    return say(id, '👇 Удалить или изменить время — кнопками выше', scheduleSettingsMenu);
  }
  if (kind === 'st') {
    const cid = Number(parts[1]);
    if (!one('SELECT id FROM classes WHERE id=?', cid)) return say(id, 'Занятие не найдено.', scheduleSettingsMenu);
    draft(id, { moveCid: cid });
    setStep(id, CFG.schMvDate);
    return say(id, `📝 Перенос занятия №${sched.slotNo(cid)}\n📅 Новая дата <b>дд.мм.гггг</b>`, settingsNav, true);
  }
  if (kind === 'sx') {
    const cid = Number(parts[1]);
    const occ = sched.occupied(cid);
    if (occ > 0) return say(id, 'Есть записи — сначала /free по броням.', scheduleSettingsMenu);
    run('UPDATE classes SET cancelled=1 WHERE id=?', cid);
    return say(id, `Занятие №${sched.slotNo(cid)} снято с расписания.`, scheduleSettingsMenu);
  }
}

export async function saveAdminGeo(ctx, id, location) {
  const { repos, say, pricing } = ctx;
  repos.setSetting('geo_lat', String(location.latitude));
  repos.setSetting('geo_lon', String(location.longitude));
  const label = [location.title, location.address].filter(Boolean).join(' · ') || 'Точка на карте';
  repos.setSetting('geo_label', label);
  pricing.invalidate();
  repos.setStep(id, CFG.addrMenu);
  return say(id, `✅ Геопозиция сохранена.\n${escapeHtml(label)}`, addressSettingsMenu, true);
}

export function geoMapHtml(pricing) {
  const p = pricing.load();
  if (p.geo_lat && p.geo_lon) {
    const lat = p.geo_lat;
    const lon = p.geo_lon;
    const y = `https://yandex.ru/maps/?pt=${lon},${lat}&z=17&l=map`;
    return mapLinkHtml(y, '📍 Открыть на карте');
  }
  return mapLinkHtml(p.link);
}