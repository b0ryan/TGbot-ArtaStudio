# Развёртывание Polina Arta bot (Linux, prod)

Прод: **без** `POLINA_LOCAL`, **без** прокси, **без** `local-dev.mjs`. Токен и `ADMIN_ID` только в `/etc/polina-bot.env` (systemd).

База SQLite: `/var/lib/polina-bot/polina.sqlite3` (путь в `polina-bot.service`).

Требуется **Node.js 24+** (`node -v`).

---

## 1. Архив с ПК

На Windows в корне репозитория:

```powershell
node scripts/pack-prod.mjs
```

Появится `dist/polina-bot-prod-ГГГГ-ММ-ДД.tar.gz` — залейте на сервер (`scp`, WinSCP, и т.п.).

В архиве **нет** токенов, `.env`, локальных скриптов и `polina.local.sqlite3`.

---

## 2. Остановить старого бота (важно до распаковки)

Один токен Telegram = **один** процесс long polling. Иначе 409 и бот «молчит».

### Если уже был systemd `polina-bot`

```bash
sudo systemctl stop polina-bot
sudo systemctl disable polina-bot   # опционально, перед чистой переустановкой
sudo systemctl status polina-bot    # должен быть inactive (dead)
```

### Если бот крутился вручную (screen/tmux/nohup)

```bash
pgrep -af 'node.*bot\.mjs'
# при необходимости:
pkill -f 'node.*bot.mjs'
pgrep -af 'node.*bot\.mjs'   # пусто
```

### Другой юнит или путь

```bash
sudo systemctl list-units --type=service | grep -i polina
sudo systemctl stop ИМЯ-СЕРВИСА
```

### Локальный тест с ПК

Пока на сервере **или** на ПК крутится бот с **тем же** `BOT_TOKEN`, второй экземпляр не будет отвечать. Перед локальным `run-local.ps1`:

```bash
# на сервере
sudo systemctl stop polina-bot
```

---

## 3. Пользователь и каталоги (один раз)

```bash
sudo useradd --system --home-dir /var/lib/polina-bot --shell /usr/sbin/nologin polina 2>/dev/null || true
sudo mkdir -p /opt/polina-bot /var/lib/polina-bot
sudo chown polina:polina /var/lib/polina-bot
```

---

## 4. Распаковать новую версию

```bash
cd /tmp
tar -xzf polina-bot-prod-*.tar.gz
sudo rsync -a --delete /tmp/polina-bot-deploy/ /opt/polina-bot/
# или если в архиве корень без вложенной папки — смотрите содержимое: tar -tzf ...
sudo chown -R polina:polina /opt/polina-bot
```

Проверка:

```bash
sudo -u polina /usr/bin/node /opt/polina-bot/bot.mjs &
sleep 3
sudo kill %1
```

Должна быть строка `Polina bot: @...` **без** `[LOCAL DEV]`. Ctrl+C / kill, если запускали вручную для проверки.

---

## 5. Секреты `/etc/polina-bot.env`

```bash
sudo cp /opt/polina-bot/deploy/polina-bot.env.example /etc/polina-bot.env
sudo nano /etc/polina-bot.env
sudo chmod 600 /etc/polina-bot.env
sudo chown root:root /etc/polina-bot.env
```

Заполните `BOT_TOKEN` и `ADMIN_ID`.

---

## 6. База данных

**Новый сервер** — каталог пустой; при первом старте бот создаст БД и засеет расписание, если таблицы пустые.

**Перенос со старого сервера** (до `systemctl start`):

```bash
sudo systemctl stop polina-bot
sudo cp /путь/к/старому/polina.sqlite3 /var/lib/polina-bot/polina.sqlite3
sudo chown polina:polina /var/lib/polina-bot/polina.sqlite3
sudo chmod 640 /var/lib/polina-bot/polina.sqlite3
```

**Из архива** — если вы кладёте prod-дамп в архив отдельно, скопируйте его в `/var/lib/polina-bot/polina.sqlite3` с теми же правами.

---

## 7. systemd (автозапуск)

```bash
sudo cp /opt/polina-bot/polina-bot.service /etc/systemd/system/polina-bot.service
sudo systemctl daemon-reload
sudo systemctl enable polina-bot
sudo systemctl start polina-bot
sudo systemctl status polina-bot
```

Логи:

```bash
journalctl -u polina-bot -f
journalctl -u polina-bot -n 100 --no-pager
```

---

## 8. Ежедневные команды

| Действие | Команда |
|----------|---------|
| Статус | `sudo systemctl status polina-bot` |
| Запуск | `sudo systemctl start polina-bot` |
| Остановка | `sudo systemctl stop polina-bot` |
| Перезапуск | `sudo systemctl restart polina-bot` |
| Автозапуск вкл | `sudo systemctl enable polina-bot` |
| Автозапуск выкл | `sudo systemctl disable polina-bot` |
| Логи в реальном времени | `journalctl -u polina-bot -f` |

После обновления файлов в `/opt/polina-bot`:

```bash
sudo systemctl restart polina-bot
```

---

## 9. Обновление версии (кратко)

```bash
sudo systemctl stop polina-bot
cd /tmp && tar -xzf polina-bot-prod-*.tar.gz
sudo rsync -a --delete /tmp/polina-bot-deploy/ /opt/polina-bot/
sudo chown -R polina:polina /opt/polina-bot
sudo systemctl start polina-bot
journalctl -u polina-bot -n 30 --no-pager
```

Бэкап БД перед обновлением:

```bash
sudo cp /var/lib/polina-bot/polina.sqlite3 /var/lib/polina-bot/polina.sqlite3.bak-$(date +%F)
```

---

## 10. Установка Node 24 (если нет)

```bash
# пример для Debian/Ubuntu через NodeSource — уточните под ваш дистрибутив
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt-get install -y nodejs
node -v
```

Путь к `node` в `polina-bot.service` должен совпадать с `which node` (часто `/usr/bin/node`).

---

## Чеклист

- [ ] Старый `bot.mjs` / systemd остановлен, `pgrep -af bot.mjs` пусто  
- [ ] `/etc/polina-bot.env` заполнен, права 600  
- [ ] Нет `POLINA_LOCAL` и proxy в env сервиса  
- [ ] `BOT_DB` указывает на `/var/lib/polina-bot/polina.sqlite3`  
- [ ] `systemctl enable polina-bot` и `status` — **active (running)**  
- [ ] В Telegram бот отвечает на `/start`  
- [ ] Админу: `ADMIN_GUIDE.txt` из prod-архива (не в git) — положить рядом с ботом при необходимости  