# Solo_Men Studios Bot

Telegram-бот студии на `node-telegram-bot-api`.

## Что исправлено в этой версии (Фаза 1)

- `addLog()`: `const logs` → `let logs` (устранён `TypeError` при 200+ записях)
- Экранирование пользовательского текста (`esc`) перед вставкой в HTML
- `safeSend()` — единая обёртка над `bot.sendMessage` с перехватом ошибок
- `SUPER_ADMIN_ID` вынесен в `.env`
- Проверка `isAdmin` добавлена в `admin_close` / `admin_back`
- Health-сервер отвечает только на `/` и `/health`
- Добавлен `dotenv`, `ecosystem.config.js` для pm2

## Локальный запуск

```powershell
npm install
cp .env.example .env
nano .env          # заполни значения сам, не отправляй в чат
npm start
```

Проверка синтаксиса:

```powershell
npm run check
```

## Деплой на Oracle Always Free ARM (Ubuntu)

```bash
# 1. Node.js (через nvm)
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.39.7/install.sh | bash
source ~/.bashrc
nvm install --lts

# 2. Проект
sudo apt update && sudo apt install -y git
git clone <YOUR_REPO_URL> ~/solo-men-bot
cd ~/solo-men-bot
npm ci

# 3. Секреты — вводишь сам, в терминале (в чат не отправляй)
bash setup-env.sh
# или: nano .env

# 4. pm2
sudo npm install -g pm2
pm2 start ecosystem.config.js
pm2 save
pm2 startup

# 5. Проверка
curl http://localhost:3000/health
pm2 logs solo-men-bot
```

## Поток заявки (кнопки)

`📋 Оставить заявку` → бот понимает обычный текст. Можно написать одной фразой: «нужен лендинг для барбершопа, бюджет 15к, телефон +79990000000» — бот сам вытащит услугу, описание, бюджет и контакт. Если чего-то не хватает — спросит. Слова «отмена / стоп / /cancel» прерывают сценарий. Главное меню и «❌ Отмена» остаются. Калькулятор тоже работает текстом.

Защита: не более одной заявки в минуту от пользователя. Промокоды поддерживают `max_uses` и `expires_at`.

## Важно

- Не запускай двух ботов с одним `BOT_TOKEN` одновременно — будет конфликт апдейтов.
- Перед остановкой Render убедись, что новый бот отвечает в Telegram.
- Файлы данных (`*.json`) живут на диске VM. Следующий шаг — переезд в Supabase.
