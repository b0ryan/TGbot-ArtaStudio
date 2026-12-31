# TGbot-ArtaStudio — Telegram-бот для студии High Heels

Заказная разработка: **бот записи и админ-кабинет** для преподавателя **Полины Арта** (групповые и индивидуальные занятия, оплаты, абонементы, акция «С подругой»).

| | |
|---|---|
| **Заказчик** | Полина Арта / студия танцев High Heels |
| **Исполнение** | [b0ryan](https://github.com/b0ryan) |
| **Стек** | Node.js 24+, ESM, SQLite, long polling |
| **Язык интерфейса** | Русский |

## Возможности

**Для учениц:** запись (группа / индивидуально), расписание, FAQ, «Мои записи» (оплата, перенос, отмена), связь с преподавателем, афиша.

**Для администратора:** кабинет в Telegram (заявки на оплату, записи по дням, сводка слотов), настройки адреса, тарифов, реквизитов и расписания, команды `/manage`, `/paid`, `/free` и др.

## Документация в репозитории

| Файл | Назначение |
|------|------------|
| [ROADMAP.md](ROADMAP.md) | Что сделано и идеи на будущее |
| [DEPLOY.md](DEPLOY.md) | Развёртывание на Linux, systemd, автозапуск |
| `ADMIN_GUIDE.txt` | Инструкция администратору (в prod-архиве `pack-prod.mjs`, в git нет) |
| [deploy/polina-bot.env.example](deploy/polina-bot.env.example) | Пример переменных окружения на сервере |
| [scripts/pack-prod.mjs](scripts/pack-prod.mjs) | Сборка prod-архива без секретов |

## Быстрый старт (продакшен)

1. Node.js **24+**, пользователь `polina`, каталоги `/opt/polina-bot`, `/var/lib/polina-bot`.
2. Секреты в `/etc/polina-bot.env`: `BOT_TOKEN`, `ADMIN_ID`.
3. `polina-bot.service` → `systemctl enable --now polina-bot`.

Подробно — в [DEPLOY.md](DEPLOY.md).

## Локальная разработка (Windows)

Только для разработчика: `POLINA_LOCAL=1`, прокси в `.env.local`, `scripts/run-local.ps1`.  
**Не деплоить** `local-dev.mjs` и локальные env на сервер. На время локальных тестов с тем же токеном останавливайте прод: `systemctl stop polina-bot`.

## Структура

```
bot.mjs              # Telegram API, long polling
src/dispatch.js      # Маршрутизация сообщений и callback
src/flows/           # Сценарии (admin, бронирование, FAQ)
src/content/         # Тексты (ru.json), клавиатуры
src/db/              # SQLite-схема
assets/              # Фото приветствия, PDF-гайд
```

## Тесты

```bash
node scripts/smoke.mjs
```

In-memory БД, проверка сценариев и разметки ответов (без Telegram).

## Лицензия и права

Исходный код подготовлен в рамках договённости с заказчиком. Публичный репозиторий — для хранения и развёртывания проекта; коммерческое использование и бренд **Polina Arta** — по согласованию с заказчиком.

---

*Репозиторий: [github.com/b0ryan/TGbot-ArtaStudio](https://github.com/b0ryan/TGbot-ArtaStudio)*