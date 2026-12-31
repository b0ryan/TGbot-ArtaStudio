# Polina Arta / Arta Studio — карта меню бота

Актуально для кодовой базы `bot.mjs` + `src/` (long polling, SQLite).  
Детальный roadmap: [ROADMAP.md](ROADMAP.md). Инструкция Полине: `ADMIN_GUIDE.txt` (не в git).

---

## 1. Архитектура

| Компонент | Файл | Роль |
|-----------|------|------|
| Точка входа | `bot.mjs` | `getUpdates`, `send` + `buildReplyMarkup`, `tick` ~60 с, `user_shared`, фото/гео |
| Сборка | `src/bot.js` | `createBot`, контекст, `adminReply` (ответ на пересланное) |
| Роутинг | `src/dispatch.js` | Текст, callback, шаги записи и админки |
| Шаги | `src/step.js` | `Step.*`, `parseStep()` |
| Тексты | `src/content/ru.json`, `texts.js` | FAQ, приветствие, шаблоны |
| Клавиатуры | `keyboards.js`, `icons.js` | `home`, `decorated()` / `plain()` |
| Админ | `src/flows/admin/*` | Кабинет, заявки, настройки `cfg:*`, CLI |
| Расписание | `src/schedule/labels.js` | `classes()`, `slotNo`, `seedSchedule` |

**Окружение (прод):** `BOT_TOKEN`, `ADMIN_ID`, `BOT_DB`; без `POLINA_LOCAL`.  
**Без `ADMIN_ID`:** всем кроме `/id` — «бот настраивается».

**Роли** (`src/roles.js`):

- `owner(uid)` — Telegram ID = `ADMIN_ID`.
- `actsAsAdmin` — owner и `view_as_user = 0`.
- Кнопки кабинета при `view_as_user = 1` сбрасывают режим ученицы (`dispatch.js`).

---

## 2. Правила UI (Telegram)

1. В **одном** сообщении — **либо** `inline_keyboard`, **либо** reply `keyboard` (`markup.js`).
2. «В меню» в inline-сценариях: кнопка `menu:0` (`withMenuRow`) **или** отдельное сообщение с `home`.
3. Запись: на шагах выбора — reply только **`flowNav`** = `Назад` · `В меню`.
4. Даты / тарифы / действия по броням — **inline**, по 2 в ряд (`inlineInPairs`).
5. «С подругой»: reply с **`replyRows`** — кнопка `request_user` (`friendPick.js`), отдельное сообщение от inline.
6. Текст кнопки на клиенте может отличаться по emoji → сопоставление через **`plain()`** (`endsWith` по метке).

---

## 3. Главное меню ученицы (`home`)

После `/start`, `/menu`, «В меню» (если не админ-режим).

| Ряд | Кнопки |
|-----|--------|
| 1 | Записаться · Расписание |
| 2 | Вопросы · Мои записи |
| 3 | Афиша и напоминания · Написать Полине |

**Владелец бота** (`owner`, не `actsAsAdmin`): те же ряды + **Кабинет Полины** (отдельный ряд).

**Админ** (`actsAsAdmin`): `/start` → сразу **кабинет** (`openAdminCabinet`), не клиентское меню.

Приветствие: `texts.welcome()`; фото — опционально `/photo` → `await_photo` (по умолчанию выключено в dispatch).

---

## 4. Дерево сценариев (ученица)

```mermaid
flowchart TD
  HOME[Главное меню]

  HOME --> BOOK[Записаться]
  BOOK --> FMT{Индивидуально / Группа}

  FMT --> GRP[Группа]
  GRP --> HAS_CR{credits > 0?}
  HAS_CR -->|да| DATES1[inline даты + groupInfoIntro]
  HAS_CR -->|нет| GINFO[Описание + цены + Выбрать дату]
  GINFO --> DATES2[inline даты]
  DATES1 --> C[c:classId]
  DATES2 --> C
  C --> HAS_CR2{credits / тариф}
  HAS_CR2 -->|абонемент| NAME[Имя → бронь]
  HAS_CR2 -->|нет credits| PLAN[inline тарифы p:class:planId]
  PLAN --> PROMO{promo 2 места?}
  PROMO -->|да| FRIEND[Выбрать пользователя / @ / id]
  PROMO -->|нет| NAME
  FRIEND --> NAME
  NAME --> DONE[pending + оплата ИЛИ confirmed]

  FMT --> IND[Индивидуально]
  IND --> PAN[Разовая / Пакет 5]
  PAN --> PNAME --> PGOAL --> PTIME --> PVENUE
  PVENUE --> OUR[Наш зал] --> PREVIEW
  PVENUE --> OTHER[Другой зал] --> PAREA --> PREVIEW
  PREVIEW --> SEND[Отправить заявку] --> HOME

  HOME --> SCHED[Расписание текст]
  HOME --> FAQ[Вопросы]
  HOME --> MY[Мои записи + inline #брони]
  HOME --> WEEKLY[Афиша + wk:1/0]
  HOME --> WRITE[Написать Полине → sp:0 или url]
```

---

## 5. Запись — группа (детали)

| Шаг | `users.step` | UI |
|-----|----------------|-----|
| Формат | `booking` | reply: Индивидуально · Группа · В меню |
| Карточка группы | `group` | Текст + «Выбрать дату» (reply `groupBookingRows`) |
| Список дат | `class` (+ при credits сразу из `group`) | **inline** `c:{classId}` |
| Тариф | `plan:{cid}` | **inline** `p:{cid}:{planId}` или `p:{cid}:credit` |
| Подруга | `friend:{cid}` | **replyRows** + текст @/id |
| Имя | `name:{cid}:{plan}[:friendId]` | reply `flowNav` |
| После брони | `''` | pending: inline «Я оплатила» `py:` · «Реквизиты» `pd:` |

**С абонементом (`credits > 0`):** после «Группа» / «Выбрать дату» — сразу выбор даты **без** полного прайса в шапке; выбор даты → списание credit, `confirmed`.

**Дубликат** на то же занятие → `sayAlreadyBooked`.

**Подруга:** `handleUserShared` / `tryAssignFriend` → `finishBooking`; на `/start` у подруги — `deliverFriendWelcome`; в «Мои записи» у гостя строка без кнопок оплаты (`asFriend`).

---

## 6. Запись — индивидуально

| step | Ввод |
|------|------|
| `personal` | Разовая / Пакет 5 |
| `pname` | Имя (2–80) |
| `pgoal` | Цель и опыт (≤500) |
| `ptime` | Удобное время (≤200) |
| `pvenue` | Наш зал / Другой зал |
| `parea` | Район (если другой зал) |
| `preview` | Отправить заявку → `inquiries` kind `personal`, админу forward + `/done` |

---

## 7. FAQ («Вопросы»)

Кнопки из `faqMenuKeys` (`texts.js`), по 2 в ряд + «В меню»:

| Пункт | Поведение |
|-------|-----------|
| Дресс-код и об уроках | HTML, объединённый FAQ из `ru.json` |
| Гайд по нарядам | PDF `assets/guide.pdf` |
| Перенос и возврат | HTML |
| Помощь | Текст + отсылка к «Написать Полине» |

**Убрано из меню** (но ключи в `icons` остались): «Цены и абонемент», «С подругой» — цены в записи; промо через тариф при брони.

**Шаг** `faq` — не блокирует нажатия пунктов.

---

## 8. Мои записи

Текст списка + при активных бронях **inline** (на каждую свою бронь, не гостевую):

| Кнопка | callback | Условие |
|--------|----------|---------|
| 💳 #N | `pd:N` | `pending` |
| ✅ #N | `py:N` | `pending` («Я оплатила») |
| 🗓 #N | `mv:N:0` | `confirmed` → выбор новой даты |
| ❌ #N | `cn:N` | отмена |

Перенос: `mv:bid:0` → inline даты → `mv:bid:classId`; правило **24 ч** до занятия.

Alias: «Сообщить об оплате» → **Реквизиты** (`icons.aliases`).

---

## 9. Афиша и напоминания

Текст `schedule(true)` + inline:

- `wk:1` — включить `users.weekly`
- `wk:0` — выключить

Фоновая рассылка афиши: понедельник **10:00 Europe/Moscow** (`jobs/tick.js`).

---

## 10. Поддержка

**«Написать Полине»:** при `ADMIN_USERNAME` — сообщение с **url** на чат + inline «Вопрос в бот» `sp:0` → step `support` (любой текст → `forwardToAdmin`, `inquiries` contact).

Иначе сразу `support` + reply «В меню».

**Админ:** ответ **Reply** на сообщение из `inbox` или `/reply UID текст`.

---

## 11. Кабинет администратора

Reply-клавиатура `adminCabinetRows`:

| Кнопка | Действие |
|--------|----------|
| Заявки | `showRequestsMenu` + inline `rq:pay` · `rq:contact` · `rq:personal` |
| Сводка по слотам | `showGroupSlotsSummary` (= `/stats`) |
| Записи по дням | inline занятия `as:{classId}` → список записанных |
| Расписание и цены | прайс + `/manage` (слоты №1…) |
| Настройки | `openSettingsMenu` → `cfg:menu` |
| В меню | `goMainMenu` (у админа снова откроет кабинет) |

**Режим ученицы:** `/usermod` / `/adminmod`. `/help` в админке — кратко; полный список — `/admin`.

---

## 12. Заявки (inline)

| callback | Экран |
|----------|--------|
| `rq:pay` | Ожидающие оплаты; кнопки `ok:{bid}`, Telegram, copy `/reply` |
| `rq:contact` | Обращения в бот; `dn:{inquiryId}` |
| `rq:personal` | Пересылка индивидуальных заявок в чат |

`py:` у ученицы → уведомление админу + запись в `inquiries` (payment).

---

## 13. Настройки (`cfg:*`)

Корень `cfg:menu` — reply `adminSettingsMenu`:

### Адрес (`cfg:addr*`)

- Текст адреса → `cfg:addr:text`
- Геопозиция → `cfg:addr:geo` (сообщение `location` от админа)

### Цены (`cfg:pr*`)

- Добавить тариф: имя → визиты → inline `pk:n` / `pk:p` → (промо) места → цена
- Список тарифов → inline `pe:{id}` редактировать, `px:{id}` удалить

### Оплата (`cfg:pay*`)

- Текст оплаты · ссылка реквизитов (`payment_link`)

### Расписание (`cfg:sch*`)

- Добавить: название → `дд.мм.гггг` → `чч.мм` → места (1–10)
- Редактировать: inline `se:{id}` · `st:{id}` (перенос) · снятие с расписания

Навигация: **Назад** / **В меню** (`settingsNav` / подменю). Мусорный текст в `cfg:menu` — подсказка выбрать кнопку.

---

## 14. `/manage` и слоты

- Список: **`№1`, №2…** по дате (`slotNo`).
- Inline: `ac:x:{id}` отмена пустого слота · `ac:h:{id}` подсказка `/classmove`.
- Текстом: `/add`, `/classmove № …`, `/classcancel №`, `/seed`.

---

## 15. Справочник callback (ученица + общие)

| Префикс | Значение |
|---------|----------|
| `menu:0` | Главное меню |
| `c:{classId}` | Выбор занятия |
| `p:{classId}:{planId\|credit}` | Тариф или абонемент |
| `py:{bid}` | Я оплатила |
| `pd:{bid}` | Реквизиты / ссылка оплаты |
| `mv:{bid}:{classId\|0}` | Перенос |
| `cn:{bid}` | Отмена брони |
| `wk:0\|1` | Афиша вкл/выкл |
| `sp:0` | Вопрос в бот (support) |
| `fr:a\|d:{bid}` | Принять / отклонить приглашение (legacy, если есть в истории) |

**Админ:** `ok:`, `dn:`, `as:`, `rq:`, `pe:`, `px:`, `se:`, `sx:`, `st:`, `pk:`, `ac:` — в `settings.js` / `dispatch.js`.

---

## 16. Команды (текст)

### Ученница

| Команда | Назначение |
|---------|------------|
| `/start`, `/menu` | Меню (+ friend welcome) |
| `/id` | Telegram ID |
| `/help` | Справка ученицы |
| `/helpme …` | Вопрос админу (legacy) |
| `/move N`, `/cancel N` | → callbacks `mv` / `cn` |
| `/accept N`, `/decline N` | → `fr:a` / `fr:d` |

### Админ (`actsAsAdmin`)

| Команда | Назначение |
|---------|------------|
| `/admin` | Кабинет + шпаргалка |
| `/usermod`, `/adminmod` | Режим ученицы |
| `/manage`, `/stats`, `/requests`, `/classes` | Слоты и заявки |
| `/paid`, `/free`, `/done` | Оплата, отмена, закрыть заявку |
| `/add`, `/classmove`, `/classcancel`, `/seed` | Расписание |
| `/reply`, `/announce`, `/photo`, `/set …`, `/location`, `/link` | см. `commands.js` |

---

## 17. Машина состояний (`users.step`)

| step | Смысл |
|------|--------|
| *(пусто)* | Глобальные кнопки и команды |
| `booking` | Выбор группа/индив |
| `group` | Карточка группы |
| `style` | Промежуточный перед датами (без credits) |
| `class` | Выбрана ветка дат (inline) |
| `plan:{cid}` | Выбор тарифа (inline) |
| `friend:{cid}` | Выбор подруги |
| `name:…` | Ввод имени перед бронью |
| `faq`, `support` | FAQ / поддержка |
| `personal` … `preview` | Индивидуальная анкета |
| `pay` | Реквизиты (если несколько pending) |
| `move:{bid}` | Выбор даты переноса |
| `await_photo` | Смена welcome (админ) |
| `cfg:…` | Настройки админа |

Константы и парсер: `src/step.js`.

---

## 18. Фон (`tick`)

| Интервал | Действие |
|----------|----------|
| ~60 с в `bot.mjs` | Вызов `tick()` |
| За 24 ч до занятия | Напоминание `confirmed`, `reminded=0` |
| Мало слотов на неделю | Напоминание админу `/seed` или `/add` (раз в день) |
| Пн 10:00 MSK | Афиша подписчикам `weekly=1` |

---

## 19. Данные (SQLite)

| Таблица | Назначение |
|---------|------------|
| `users` | step, name, weekly, credits, view_as_user |
| `classes` | starts, location, capacity, cancelled, title |
| `bookings` | uid, cid, plan, status, credit, seats, friend_uid, friend_ok, reminded |
| `payments` | bid, amount, credits, status |
| `price_plans` | тарифы (kind, visits, seats, price) |
| `inquiries` | payment, contact, personal |
| `drafts` | JSON индивидуальной анкеты |
| `profiles` | username → uid |
| `promo_uses` | friend_id по акции |
| `settings` | legacy цены, payment, geo, week, welcome_photo |
| `inbox` | message_id → uid для reply админа |

---

## 20. Чеклист регрессии

- [ ] `/start`, меню, клавиатуры с emoji (`plain`)
- [ ] Группа: дата → тариф → имя → `py` → `/paid` / `ok:`
- [ ] Абонемент: credits, `c:` без прайса, списание credit
- [ ] Промо: `request_user`, `/start` подруги, «Мои записи» гостя
- [ ] Дубликат `c:` на то же занятие
- [ ] `mv` / `cn`, правило 24 ч
- [ ] Индивидуальная заявка → `/done`
- [ ] Админ: заявки, `cfg:` добавление занятия и тарифа
- [ ] `/manage` № слотов, `ac:x`
- [ ] `view_as_user` + кнопка «Настройки»
- [ ] Один процесс long polling (нет 409)
- [ ] `node scripts/smoke.mjs`

---

*При изменении меню или callback обновляй этот файл и при необходимости [ROADMAP.md](ROADMAP.md).*