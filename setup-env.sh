#!/usr/bin/env bash
# Заполнение .env прямо на сервере. Значения вводятся в терминал,
# не попадают в чат и не сохраняются в истории команд.
set -euo pipefail

echo "=== Solo_Men Bot: настройка .env ==="
echo "Значения вводятся напрямую в терминал. Ничего не отправляй в чат."
echo

read -rsp "BOT_TOKEN (от @BotFather): " BOT_TOKEN
echo
read -rsp "CRYPTOBOT_TOKEN (можно оставить пустым): " CRYPTOBOT_TOKEN
echo
read -rp "SUPER_ADMIN_ID [8447147405]: " SUPER_ADMIN_ID
SUPER_ADMIN_ID="${SUPER_ADMIN_ID:-8447147405}"
read -rp "PORT [3000]: " PORT
PORT="${PORT:-3000}"
read -rsp "SUPABASE_URL: " SUPABASE_URL
echo
read -rsp "SUPABASE_KEY (service_role): " SUPABASE_KEY
echo

if [ -z "$BOT_TOKEN" ]; then
  echo "❌ BOT_TOKEN пустой — выход."
  exit 1
fi

cat > .env <<EOF
BOT_TOKEN=${BOT_TOKEN}
CRYPTOBOT_TOKEN=${CRYPTOBOT_TOKEN}
SUPER_ADMIN_ID=${SUPER_ADMIN_ID}
PORT=${PORT}
SUPABASE_URL=${SUPABASE_URL}
SUPABASE_KEY=${SUPABASE_KEY}
EOF

chmod 600 .env
echo
echo "✅ .env создан, права 600"
echo "Проверить можно так: grep -c '=' .env  (должно быть 6)"
