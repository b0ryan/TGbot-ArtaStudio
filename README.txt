Polina Arta — бот для Telegram

Node.js 24+. Прод-архив: node scripts/pack-prod.mjs → dist/polina-bot-prod-*.tar.gz
Полная инструкция Linux (systemd, остановка старого бота): DEPLOY.md

ПРОД: /etc/polina-bot.env (BOT_TOKEN, ADMIN_ID), без POLINA_LOCAL и proxy.
ЛОКАЛЬНО: scripts/run-local.ps1 — перед этим на сервере: sudo systemctl stop polina-bot
