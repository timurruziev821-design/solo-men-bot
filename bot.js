require('dotenv').config();

const TelegramBot = require('node-telegram-bot-api');
const fs = require('fs');
const http = require('http');
const https = require('https');
const db = require('./db');

// =========================
// МИНИ ВЕБ-СЕРВЕР (health)
// =========================

const PORT = process.env.PORT || 3000;

const server = http.createServer((req, res) => {
    const url = (req.url || '/').split('?')[0];
    if (url !== '/' && url !== '/health') {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not found');
        return;
    }
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Solo_Men Studios Bot is running!');
});

server.on('error', (e) => {
    console.error('Health-сервер:', e.message);
});

server.listen(PORT, '0.0.0.0', () => {
    console.log('Health-сервер на порту ' + PORT);
});

// =========================
// КОНФИГ
// =========================

const TOKEN = process.env.BOT_TOKEN;
const CRYPTOBOT_TOKEN = process.env.CRYPTOBOT_TOKEN;
const SUPER_ADMIN_ID = parseInt(process.env.SUPER_ADMIN_ID || '8447147405', 10) || 8447147405;
let BOT_USERNAME = (process.env.BOT_USERNAME || 'SoloMenStudiosBot').replace(/^@/, '');
// Отдельный бот для админки (необязательно). Если задан — админка и уведомления работают через него.
const ADMIN_BOT_TOKEN = (process.env.ADMIN_BOT_TOKEN || '').trim();
// Канал/чат для уведомлений админки: @username или числовой ID (-100...).
// Если пусто — заявки и обращения идут в ЛС SUPER_ADMIN_ID.
const ADMIN_CHANNEL_ID = (process.env.ADMIN_CHANNEL_ID || '').trim();

if (!TOKEN) {
    console.error('BOT_TOKEN не задан!');
    process.exit(1);
}
if (ADMIN_CHANNEL_ID && /^\d+:[A-Za-z0-9_-]+$/.test(ADMIN_CHANNEL_ID)) {
    console.error('ADMIN_CHANNEL_ID похож на токен бота. Убери токен из ADMIN_CHANNEL_ID (для второго бота есть ADMIN_BOT_TOKEN).');
    process.exit(1);
}
if (ADMIN_BOT_TOKEN && ADMIN_BOT_TOKEN === TOKEN) {
    console.error('ADMIN_BOT_TOKEN совпадает с BOT_TOKEN — нужен токен отдельного бота.');
    process.exit(1);
}

// Polling запускается в конце файла, только после загрузки данных из Supabase.
const bot = new TelegramBot(TOKEN, { polling: false });
const adminBot = ADMIN_BOT_TOKEN ? new TelegramBot(ADMIN_BOT_TOKEN, { polling: false }) : null;

// Отправка через конкретный инстанс бота с перехватом ошибок.
async function safeSendVia(instance, chatId, text, options) {
    try {
        return await instance.sendMessage(chatId, text, options);
    } catch (e) {
        console.log('sendMessage error:', e.message);
        return null;
    }
}

// Клиентский бот.
async function safeSend(chatId, text, options) {
    return safeSendVia(bot, chatId, text, options);
}

// Отправка клиентам из любого места (даже если локально переменная bot перекрыта).
async function clientSend(chatId, text, options) {
    return safeSendVia(bot, chatId, text, options);
}

// Админ-бот (или клиентский, если отдельный не настроен).
async function adminSend(chatId, text, options) {
    return safeSendVia(adminBot || bot, chatId, text, options);
}

// Уведомления для админов: канал (если задан) -> ЛС супер-админа через админ-бота -> запасной вариант через клиентского бота.
async function notifyAdmin(text, options) {
    if (ADMIN_CHANNEL_ID) {
        const sent = await adminSend(ADMIN_CHANNEL_ID, text, options);
        if (sent) return sent;
        console.log('Не удалось отправить в ADMIN_CHANNEL_ID');
    }
    const sentAdmin = await adminSend(SUPER_ADMIN_ID, text, options);
    if (sentAdmin || !adminBot) return sentAdmin;
    console.log('Админ-бот не смог написать супер-админу — отправляю через клиентского бота');
    return safeSend(SUPER_ADMIN_ID, text, options);
}

// Экранирование пользовательского текста для parse_mode HTML
function esc(value) {
    return String(value === undefined || value === null ? '' : value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

// Короткий уникальный ID для заявок и тикетов (без символа "_", т.к. callback_data делится по нему).
function genId() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
}

function clampText(value, max) {
    const s = String(value === undefined || value === null ? '' : value);
    return s.length > max ? s.slice(0, max - 1) + '…' : s;
}

console.log('Solo_Men Studios Bot запущен!');

// =========================
// ФАЙЛЫ
// =========================

const USERS_FILE = 'users.json';
const PROMOS_FILE = 'promos.json';
const APPS_FILE = 'applications.json';
const REFS_FILE = 'referrals.json';
const TICKETS_FILE = 'tickets.json';
const LANG_FILE = 'langs.json';
const LOG_FILE = 'log.json';
const ADMINS_FILE = 'admins.json';
const DISCOUNTS_FILE = 'discounts.json';

function loadJson(file) {
    return db.loadJson(file);
}

function saveJson(file, data) {
    db.saveJson(file, data);
}

function loadUsers() { return loadJson(USERS_FILE) || []; }
function saveUsers(u) { saveJson(USERS_FILE, u); }
function addUser(chatId) {
    const users = loadUsers();
    if (!users.includes(chatId)) {
        users.push(chatId);
        saveUsers(users);
        console.log('+Юзер ' + chatId + '. Всего: ' + users.length);
    }
}

function loadPromos() { return loadJson(PROMOS_FILE) || {}; }
function savePromos(p) { saveJson(PROMOS_FILE, p); }
function loadApps() { return loadJson(APPS_FILE) || []; }
function saveApps(a) { saveJson(APPS_FILE, a); }
function loadRefs() { return loadJson(REFS_FILE) || {}; }
function saveRefs(r) { saveJson(REFS_FILE, r); }
function loadTickets() { return loadJson(TICKETS_FILE) || []; }
function saveTickets(t) { saveJson(TICKETS_FILE, t); }
function loadLangs() { return loadJson(LANG_FILE) || {}; }
function saveLangs(l) { saveJson(LANG_FILE, l); }

// Ожидающие скидки: { [userId]: { percent, source, code, created } }.
// Начисляются за промокод или реферал, сгорают после следующей заявки.
function loadDiscounts() { return loadJson(DISCOUNTS_FILE) || {}; }
function saveDiscounts(d) { saveJson(DISCOUNTS_FILE, d); }

function setDiscount(userId, percent, source, code) {
    const value = Math.max(0, Math.min(100, Number(percent) || 0));
    if (!value) return;
    const discounts = loadDiscounts();
    const current = discounts[userId];
    if (current && Number(current.percent) >= value) return;
    discounts[userId] = {
        percent: value,
        source: source || 'promo',
        code: code || '',
        created: new Date().toISOString()
    };
    saveDiscounts(discounts);
}

function takeDiscount(userId) {
    const discounts = loadDiscounts();
    const item = discounts[userId] || null;
    if (item) {
        delete discounts[userId];
        saveDiscounts(discounts);
    }
    return item;
}

function addLog(action, admin) {
    let logs = loadJson(LOG_FILE) || [];
    logs.push({ action: action, admin: admin || 'Админ', time: new Date().toISOString() });
    if (logs.length > 200) logs = logs.slice(-200);
    saveJson(LOG_FILE, logs);
}

// =========================
// СИСТЕМА АДМИНОВ
// =========================

function loadAdmins() {
    let admins = loadJson(ADMINS_FILE);
    if (!admins || !Array.isArray(admins)) {
        admins = [SUPER_ADMIN_ID];
        saveJson(ADMINS_FILE, admins);
    }
    if (!admins.includes(SUPER_ADMIN_ID)) {
        admins.push(SUPER_ADMIN_ID);
        saveJson(ADMINS_FILE, admins);
    }
    return admins;
}

function saveAdmins(admins) { saveJson(ADMINS_FILE, admins); }
function isAdmin(userId) { return loadAdmins().includes(userId); }
function isSuperAdmin(userId) { return userId === SUPER_ADMIN_ID; }

// =========================
// ЯЗЫКИ
// =========================

const TEXTS = {
    ru: {
        welcome: '🏛 <b>Solo_Men Studios</b>\n\n👋 Привет, {name}!\n\nМы создаём <b>сайты</b>, <b>Telegram-ботов</b>, <b>приложения</b> и <b>дизайн</b> в премиум-стиле.\n\n⚡ Быстро\n💎 Качественно\n🎨 Красиво\n\n<i>Выбирай, что тебя интересует:</i>',
        sites: '🌐 <b>РАЗРАБОТКА САЙТОВ</b>\n\n┣ Лендинги\n┣ Многостраничные сайты\n┣ Интернет-магазины\n┗ Корпоративные\n\n💰 <b>Цена:</b> от 5 000 ₽\n⏱ <b>Срок:</b> 3–7 дней\n\n📦 <b>Что входит:</b>\n┣ Дизайн\n┣ Вёрстка\n┣ Адаптив под телефон\n┣ Хостинг + домен\n┗ Обучение',
        bots: '🤖 <b>РАЗРАБОТКА БОТОВ</b>\n\n┣ Telegram-боты\n┣ Discord-боты\n┣ Боты для магазинов\n┗ Боты-помощники\n\n💰 <b>Цена:</b> от 7 000 ₽\n⏱ <b>Срок:</b> 5–10 дней',
        apps: '📱 <b>ПРИЛОЖЕНИЯ</b>\n\n┣ Android-приложения\n┣ PWA\n┗ Web-приложения\n\n💰 <b>Цена:</b> от 30 000 ₽\n⏱ <b>Срок:</b> 2–4 недели',
        design: '🎨 <b>ДИЗАЙН</b>\n\n┣ Логотипы\n┣ Баннеры\n┣ Обложки\n┗ Презентации\n\n💰 <b>Цена:</b> от 5 000 ₽\n⏱ <b>Срок:</b> 1–5 дней',
        price: '💰 <b>ПРАЙС-ЛИСТ</b>\n\n━━━━━━━━━━━━━━\n🌐 Сайты — <b>от 5 000 ₽</b>\n🤖 Боты — <b>от 7 000 ₽</b>\n📱 Приложения — <b>от 30 000 ₽</b>\n🎨 Дизайн — <b>от 5 000 ₽</b>\n━━━━━━━━━━━━━━\n\n💳 <b>Оплата:</b> USDT / TON\n📅 <b>Предоплата:</b> 50%',
        portfolio: '💼 <b>НАШИ РАБОТЫ</b>\n\n━━━━━━━━━━━━━━\n📱 <b>Solo_Men Messenger</b>\n<i>solomessenger.netlify.app</i>\n\n🏛 <b>Solo_Men Studios</b>\n<i>sozdaniesaitovbotovbtdsolomen.netlify.app</i>\n\n🪙 <b>BobraCoin</b>\n<i>Мем-коин на Solana</i>\n━━━━━━━━━━━━━━',
        contact: '📞 <b>СВЯЗАТЬСЯ С НАМИ</b>\n\n👤 <b>Основатель:</b> @Elohimon\n👤 <b>Менеджер:</b> @K_S_1430\n\n📧 <b>Email:</b> bobratoken@gmail.com\n📢 <b>Канал:</b> @BobraCoin',
        faq: '❓ <b>ЧАСТЫЕ ВОПРОСЫ</b>\n\n💰 <b>Сколько стоит?</b>\nСайт от 5к, бот от 7к, приложение от 30к.\n\n⏱ <b>Как быстро?</b>\nСайт 3-7 дней, бот 5-10 дней.\n\n💳 <b>Как оплатить?</b>\nUSDT или TON. Предоплата 50%.',
        about: '🏛 <b>SOLO_MEN STUDIOS</b>\n\nМолодая студия разработки из Дагестана.\n\n👤 <b>Основатель:</b> Тимур (Solo_Men)\n\n🎯 <b>Создаём:</b>\n┣ Сайты\n┣ Telegram-ботов\n┣ Приложения\n┗ Дизайн\n\n✨ <i>Делаем технологии красиво.</i>',
        menuBtn: '🏠 <b>Главное меню</b>',
        orderStep1: '📋 <b>ОФОРМЛЕНИЕ ЗАЯВКИ</b>\n\n━━━━━━━━━━━━━━\n<b>Шаг 1 из 4</b>\n━━━━━━━━━━━━━━\n\nЧто нужно сделать?\n\nНапиши:\n• сайт\n• бот\n• приложение\n• дизайн\n\n/cancel — отмена',
        orderStep2: '✅ <b>Отлично!</b>\n\n━━━━━━━━━━━━━━\n<b>Шаг 2 из 4</b>\n━━━━━━━━━━━━━━\n\nОпиши подробнее что нужно:',
        orderStep3: '✅ <b>Записал!</b>\n\n━━━━━━━━━━━━━━\n<b>Шаг 3 из 4</b>\n━━━━━━━━━━━━━━\n\n💰 Какой примерный бюджет?\n\n• до 10 000\n• 10 000–30 000\n• 30 000–50 000\n• более 50 000\n• не знаю',
        orderStep4: '✅ <b>Понял!</b>\n\n━━━━━━━━━━━━━━\n<b>Шаг 4 из 4</b>\n━━━━━━━━━━━━━━\n\n📞 Оставь контакт (Telegram или телефон):',
        orderDone: '🎉 <b>ЗАЯВКА #{id} ОТПРАВЛЕНА!</b>\n\nМы свяжемся с тобой в ближайшее время.\n\n💚 Спасибо что выбрал Solo_Men Studios!',
        cancelled: '❌ <b>Отменено.</b>',
        noActiveOrder: 'Нет активной заявки.',
        promoEnter: '🎁 <b>ВВОД ПРОМОКОДА</b>\n\nНапиши код:\n\n/cancel — отмена',
        promoOk: '🎉 <b>ПРОМОКОД АКТИВИРОВАН!</b>\n\n🎁 Код: <b>{code}</b>\n💰 Скидка: <b>{discount}%</b>\n\nСкидка будет применена к заказу.',
        promoNotFound: '❌ <b>Промокод не найден или неактивен.</b>',
        supportAsk: '💬 <b>НАПИСАТЬ В ПОДДЕРЖКУ</b>\n\nОпиши свой вопрос — мы ответим в ближайшее время.\n\n/cancel — отмена',
        supportSent: '✅ <b>Сообщение отправлено!</b>\n\nМы ответим тебе скоро 💚',
        calcStep1: '🧮 <b>КАЛЬКУЛЯТОР СТОИМОСТИ</b>\n\n━━━━━━━━━━━━━━\n<b>Шаг 1 из 3</b>\n━━━━━━━━━━━━━━\n\nЧто нужно сделать?\n\nНапиши: сайт / бот / приложение / дизайн\n\n/cancel — отмена',
        calcStep2: '✅ <b>Шаг 2 из 3</b>\n\n⚙️ Насколько сложный проект?\n\n• простой (1)\n• средний (2)\n• сложный (3)\n\nНапиши 1, 2 или 3',
        calcStep3: '✅ <b>Шаг 3 из 3</b>\n\n⚡ Насколько срочно?\n\n• нет (1)\n• 3-5 дней (2)\n• 1-2 дня (3)\n\nНапиши 1, 2 или 3',
        langChoose: '🌐 Выбери язык / Choose language:'
    },
    en: {
        welcome: '🏛 <b>Solo_Men Studios</b>\n\n👋 Hi, {name}!\n\nWe create <b>websites</b>, <b>Telegram bots</b>, <b>apps</b> and <b>design</b> in premium style.\n\n⚡ Fast\n💎 Quality\n🎨 Beautiful\n\n<i>Choose what interests you:</i>',
        sites: '🌐 <b>WEBSITE DEVELOPMENT</b>\n\n┣ Landing pages\n┣ Multi-page sites\n┣ Online stores\n┗ Corporate sites\n\n💰 <b>Price:</b> from 5 000 ₽\n⏱ <b>Time:</b> 3-7 days',
        bots: '🤖 <b>BOT DEVELOPMENT</b>\n\n┣ Telegram bots\n┣ Discord bots\n┣ Store bots\n┗ Assistant bots\n\n💰 <b>Price:</b> from 7 000 ₽\n⏱ <b>Time:</b> 5-10 days',
        apps: '📱 <b>APPS</b>\n\n┣ Android apps\n┣ PWA\n┗ Web apps\n\n💰 <b>Price:</b> from 30 000 ₽\n⏱ <b>Time:</b> 2-4 weeks',
        design: '🎨 <b>DESIGN</b>\n\n┣ Logos\n┣ Banners\n┣ Covers\n┗ Presentations\n\n💰 <b>Price:</b> from 5 000 ₽\n⏱ <b>Time:</b> 1-5 days',
        price: '💰 <b>PRICE LIST</b>\n\n━━━━━━━━━━━━━━\n🌐 Websites — <b>from 5k</b>\n🤖 Bots — <b>from 7k</b>\n📱 Apps — <b>from 30k</b>\n🎨 Design — <b>from 5k</b>\n━━━━━━━━━━━━━━\n\n💳 USDT / TON\n📅 Prepayment 50%',
        portfolio: '💼 <b>OUR WORKS</b>\n\n━━━━━━━━━━━━━━\n📱 <b>Solo_Men Messenger</b>\n<i>solomessenger.netlify.app</i>\n\n🏛 <b>Solo_Men Studios</b>\n<i>sozdaniesaitovbotovbtdsolomen.netlify.app</i>\n\n🪙 <b>BobraCoin</b>\n━━━━━━━━━━━━━━',
        contact: '📞 <b>CONTACT US</b>\n\n👤 <b>Founder:</b> @Elohimon\n👤 <b>Manager:</b> @K_S_1430\n\n📧 bobratoken@gmail.com\n📢 @BobraCoin',
        faq: '❓ <b>FAQ</b>\n\n💰 Website from 5k, bot from 7k, app from 30k.\n⏱ Website 3-7 days.\n💳 USDT/TON, 50% prepayment.',
        about: '🏛 <b>SOLO_MEN STUDIOS</b>\n\nDevelopment studio from Dagestan.\n\n👤 <b>Founder:</b> Timur (Solo_Men)\n\n✨ <i>We make technologies beautiful.</i>',
        menuBtn: '🏠 <b>Main menu</b>',
        orderStep1: '📋 <b>REQUEST</b>\n\n━━━━━━━━━━━━━━\n<b>Step 1 of 4</b>\n━━━━━━━━━━━━━━\n\nWhat do you need?\n\n• website\n• bot\n• app\n• design\n\n/cancel — cancel',
        orderStep2: '✅ <b>Step 2 of 4</b>\n\nDescribe:',
        orderStep3: '✅ <b>Step 3 of 4</b>\n\nBudget?\n\n• up to 10k\n• 10k–30k\n• 30k–50k\n• more than 50k\n• not sure',
        orderStep4: '✅ <b>Step 4 of 4</b>\n\nContact (Telegram or phone):',
        orderDone: '🎉 <b>REQUEST #{id} SENT!</b>\n\nWe will contact you soon.',
        cancelled: '❌ <b>Cancelled.</b>',
        noActiveOrder: 'No active request.',
        promoEnter: '🎁 <b>ENTER PROMO CODE</b>\n\nSend code:\n\n/cancel — cancel',
        promoOk: '🎉 <b>PROMO ACTIVATED!</b>\n\n🎁 {code}\n💰 Discount: <b>{discount}%</b>',
        promoNotFound: '❌ <b>Promo not found.</b>',
        supportAsk: '💬 <b>CONTACT SUPPORT</b>\n\nWrite your question:\n\n/cancel — cancel',
        supportSent: '✅ <b>Message sent!</b>',
        calcStep1: '🧮 <b>CALCULATOR</b>\n\n<b>Step 1 of 3</b>\n\nWhat: website / bot / app / design?\n\n/cancel — cancel',
        calcStep2: '✅ <b>Step 2 of 3</b>\n\nComplexity:\n\n• simple (1)\n• medium (2)\n• complex (3)\n\nSend 1, 2 or 3',
        calcStep3: '✅ <b>Step 3 of 3</b>\n\nUrgency:\n\n• no (1)\n• 3-5 days (2)\n• 1-2 days (3)\n\nSend 1, 2 or 3',
        langChoose: '🌐 Choose language / Выбери язык:'
    }
};

function getLang(userId) {
    const langs = loadLangs();
    return langs[userId] || 'ru';
}

function setLang(userId, lang) {
    const langs = loadLangs();
    langs[userId] = lang;
    saveLangs(langs);
}

function t(userId, key, vars) {
    const lang = getLang(userId);
    let text = (TEXTS[lang] || TEXTS.ru)[key] || TEXTS.ru[key] || key;
    if (vars) {
        for (const k in vars) text = text.replace('{' + k + '}', vars[k]);
    }
    return text;
}

// =========================
// МЕНЮ
// =========================

function mainMenu(userId) {
    const rows = [
        [{ text: '🌐 Сайты' }, { text: '🤖 Боты' }],
        [{ text: '📱 Приложения' }, { text: '🎨 Дизайн' }],
        [{ text: '🧮 Калькулятор' }, { text: '💰 Прайс-лист' }],
        [{ text: '💼 Портфолио' }, { text: '📋 Оставить заявку' }],
        [{ text: '📞 Связаться' }, { text: '❓ FAQ' }],
        [{ text: '🏛 О студии' }, { text: '🎁 Ввести промокод' }],
        [{ text: '👤 Профиль' }, { text: '🔗 Моя реф-ссылка' }],
        [{ text: '💬 Написать в поддержку' }, { text: '🌐 Язык / Language' }]
    ];
    if (isAdmin(userId) && !adminBot) {
        rows.push([{ text: '👑 Админка' }]);
    }
    return { reply_markup: { keyboard: rows, resize_keyboard: true } };
}

function backMenu(userId) {
    return { reply_markup: { keyboard: [[{ text: '🏠 Главное меню' }]], resize_keyboard: true } };
}

// Тексты кнопок нижней клавиатуры: их обрабатывают onText-хендлеры,
// а не общий обработчик сообщений.
const MENU_TEXTS = new Set([
    '🌐 Сайты', '🤖 Боты', '📱 Приложения', '🎨 Дизайн',
    '🧮 Калькулятор', '💰 Прайс-лист', '💼 Портфолио', '📋 Оставить заявку',
    '📞 Связаться', '❓ FAQ', '🏛 О студии', '🎁 Ввести промокод',
    '👤 Профиль', '🔗 Моя реф-ссылка', '💬 Написать в поддержку',
    '🌐 Язык / Language', '👑 Админка', '🏠 Главное меню', '🏠 Главное меню.',
    '⬅️ Назад', '📱 Отправить контакт'
]);

// =========================
// КНОПОЧНЫЕ МЕНЮ ДЛЯ ЗАЯВКИ И КАЛЬКУЛЯТОРА
// =========================

function orderServiceKeyboard() {
    return {
        reply_markup: {
            inline_keyboard: [
                [{ text: '🌐 Сайт', callback_data: 'order_service_site' }, { text: '🤖 Бот', callback_data: 'order_service_bot' }],
                [{ text: '📱 Приложение', callback_data: 'order_service_app' }, { text: '🎨 Дизайн', callback_data: 'order_service_design' }],
                [{ text: '❌ Отмена', callback_data: 'order_cancel' }]
            ]
        }
    };
}

function orderDescKeyboard() {
    return {
        reply_markup: {
            inline_keyboard: [
                [{ text: 'Лендинг', callback_data: 'order_desc_Лендинг' }, { text: 'Многостраничный', callback_data: 'order_desc_Многостраничный сайт' }],
                [{ text: 'Интернет-магазин', callback_data: 'order_desc_Интернет-магазин' }, { text: 'Корпоративный', callback_data: 'order_desc_Корпоративный сайт' }],
                [{ text: 'Другое (напишу)', callback_data: 'order_desc_custom' }],
                [{ text: '❌ Отмена', callback_data: 'order_cancel' }]
            ]
        }
    };
}

function orderBudgetKeyboard() {
    return {
        reply_markup: {
            inline_keyboard: [
                [{ text: 'до 10 000 ₽', callback_data: 'order_budget_до 10 000' }, { text: '10 000–30 000 ₽', callback_data: 'order_budget_10 000–30 000' }],
                [{ text: '30 000–50 000 ₽', callback_data: 'order_budget_30 000–50 000' }, { text: 'более 50 000 ₽', callback_data: 'order_budget_более 50 000' }],
                [{ text: 'Не знаю', callback_data: 'order_budget_не знаю' }],
                [{ text: '❌ Отмена', callback_data: 'order_cancel' }]
            ]
        }
    };
}

function contactKeyboard() {
    return {
        reply_markup: {
            keyboard: [[{ text: '📱 Отправить контакт', request_contact: true }]],
            one_time_keyboard: true,
            resize_keyboard: true
        }
    };
}

function calcTypeKeyboard() {
    return {
        reply_markup: {
            inline_keyboard: [
                [{ text: '🌐 Сайт', callback_data: 'calc_type_сайт' }, { text: '🤖 Бот', callback_data: 'calc_type_бот' }],
                [{ text: '📱 Приложение', callback_data: 'calc_type_приложение' }, { text: '🎨 Дизайн', callback_data: 'calc_type_дизайн' }],
                [{ text: '❌ Отмена', callback_data: 'calc_cancel' }]
            ]
        }
    };
}

function calcNumberKeyboard() {
    return {
        reply_markup: {
            inline_keyboard: [
                [{ text: '1', callback_data: 'calc_num_1' }, { text: '2', callback_data: 'calc_num_2' }, { text: '3', callback_data: 'calc_num_3' }],
                [{ text: '❌ Отмена', callback_data: 'calc_cancel' }]
            ]
        }
    };
}

function sendCalcResult(chatId, state, urgent) {
    const BASE = {
        'сайт': 5000, 'site': 5000,
        'бот': 7000, 'bot': 7000,
        'приложение': 30000, 'app': 30000,
        'дизайн': 5000, 'design': 5000
    };

    let price = BASE[state.calcType] || 5000;
    price *= state.calcComplexity;
    if (urgent === 2) price *= 1.3;
    if (urgent === 3) price *= 1.7;
    price = Math.round(price / 500) * 500;

    const urgencyText = urgent === 1 ? 'Обычная' : (urgent === 2 ? '3-5 дней' : '1-2 дня');

    safeSend(chatId,
        '🧮 <b>РАСЧЁТ СТОИМОСТИ</b>\n\n' +
        '━━━━━━━━━━━━━━\n' +
        '📋 Услуга: <b>' + esc(state.calcType) + '</b>\n' +
        '⚙️ Сложность: <b>' + state.calcComplexity + '/3</b>\n' +
        '⚡ Срочность: <b>' + urgencyText + '</b>\n' +
        '━━━━━━━━━━━━━━\n\n' +
        '💰 <b>ПРИМЕРНАЯ СТОИМОСТЬ:</b>\n' +
        '💵 <b>' + price.toLocaleString('ru-RU') + ' ₽</b>\n\n' +
        '📌 Точную цену скажем после обсуждения ТЗ.\n\n' +
        '🎯 Хочешь оставить заявку? Нажми <b>«📋 Оставить заявку»</b>.',
        { parse_mode: 'HTML', ...mainMenu(chatId) }
    );
    delete userStates[chatId];
}

// =========================
// ПОНИМАНИЕ ОБЫЧНОГО ТЕКСТА
// =========================

function isCancelText(text) {
    return /^(отмена|отменить|стоп|cancel|\/cancel)$/i.test(String(text).trim());
}

function detectService(text) {
    const s = String(text).toLowerCase();
    if (/сайт|лендинг|визитк|магазин|интернет-магазин|веб|страничк|site|website|landing/.test(s)) return 'сайт';
    if (/бот|chat.?bot|telegram.?бот|тг.?бот|\bbot\b/.test(s)) return 'бот';
    if (/приложени|android|андроид|pwa|\bapp\b/.test(s)) return 'приложение';
    if (/дизайн|логотип|баннер|обложк|презентаци|design/.test(s)) return 'дизайн';
    return null;
}

function detectBudget(text) {
    const s = String(text).toLowerCase().replace(/[\s ]/g, '');
    let m = s.match(/(\d+(?:\.\d+)?)\s*(?:тыс|тысяч|к)/);
    if (m) return Math.round(parseFloat(m[1]) * 1000).toLocaleString('ru-RU') + ' ₽';
    m = s.match(/(\d{4,})/);
    if (m) return parseInt(m[1], 10).toLocaleString('ru-RU') + ' ₽';
    m = s.match(/(\d+)\s*(?:₽|руб)/);
    if (m) return parseInt(m[1], 10).toLocaleString('ru-RU') + ' ₽';
    return null;
}

function detectContact(text) {
    const s = String(text);
    const tg = s.match(/@[A-Za-z0-9_]{3,32}/);
    if (tg) return tg[0];
    const phone = s.match(/(?:\+7|8)[\d\s\-()]{9,}/);
    if (phone) return phone[0].trim();
    return null;
}

function shortServiceOnly(text) {
    return /^(сайт|бот|приложение|дизайн|site|bot|app|design|лендинг)$/i.test(String(text).trim());
}

function fillOrderFromText(state, text) {
    const clean = String(text).trim();
    const service = detectService(clean);
    const contact = detectContact(clean);
    const withoutContact = contact ? clean.replace(contact, ' ') : clean;
    const budget = detectBudget(withoutContact);

    if (service && !state.service) state.service = service;
    if (budget && !state.budget) state.budget = budget;
    if (contact && !state.contact) state.contact = contact;

    if (!state.desc && clean.length > 4 && !shortServiceOnly(clean)) {
        let desc = clean;
        if (contact) desc = desc.replace(contact, '');
        desc = desc.replace(/\s+/g, ' ').trim();
        if (desc.length > 3) state.desc = clampText(desc, 1000);
    }
    return state;
}

function missingOrderPrompt(state) {
    if (!state.service) return 'Что нужно сделать? Напиши: сайт / бот / приложение / дизайн.';
    if (!state.desc) return 'Опиши задачу своими словами — например: «нужен лендинг для барбершопа с онлайн-записью».';
    if (!state.budget) return 'Какой примерный бюджет? Например: 15 000 ₽ или 15к.';
    if (!state.contact) return 'Оставь контакт: Telegram (@username) или номер телефона.';
    return null;
}

async function finishOrder(chatId, userId, state, contactValue, fromName, fromUsername) {
    const nowMs = Date.now();
    const last = lastOrderAt.get(userId) || 0;
    if (nowMs - last < 60000) {
        safeSend(chatId, '⏳ Не отправляй заявки слишком часто. Подожди минуту, жи есть.');
        return;
    }
    lastOrderAt.set(userId, nowMs);

    const appId = genId();
    const name = fromName || 'Не указано';
    const username = fromUsername ? '@' + fromUsername : 'без username';
    const contact = contactValue || 'не указано';
    const discount = takeDiscount(userId);
    const discountPercent = discount ? Math.max(0, Math.min(100, Number(discount.percent) || 0)) : 0;

    // В хранилище сохраняем сырые значения, экранируем только при выводе.
    const apps = loadApps();
    apps.push({
        id: appId, userId,
        name: name, username: username,
        service: state.service, desc: state.desc, budget: state.budget,
        contact: contact, status: 'new', created: new Date().toISOString(),
        history: []
    });
    saveApps(apps);

    const adminText =
        '🔥 <b>НОВАЯ ЗАЯВКА #' + esc(appId) + '</b>\n\n' +
        '━━━━━━━━━━━━━━\n' +
        '👤 ' + esc(name) + '\n' +
        '📱 ' + esc(username) + '\n' +
        '🆔 <code>' + esc(userId) + '</code>\n' +
        '━━━━━━━━━━━━━━\n' +
        '🛠 <b>' + esc(state.service) + '</b>\n' +
        '📝 ' + esc(state.desc) + '\n' +
        '💰 ' + esc(state.budget) + '\n' +
        '📞 ' + esc(contact) + '\n' +
        (discountPercent > 0
            ? '🎁 Скидка: <b>' + discountPercent + '%</b>' + (discount.code ? ' (' + esc(discount.code) + ')' : '') + '\n'
            : '') +
        '━━━━━━━━━━━━━━\n' +
        '📊 <b>НОВАЯ</b>';

    const keyboard = {
        inline_keyboard: [
            [
                { text: '🔨 В работу', callback_data: 'status_work_' + appId },
                { text: '✅ Выполнено', callback_data: 'status_done_' + appId }
            ],
            [{ text: '💬 Написать клиенту', callback_data: 'reply_' + userId }],
            [{ text: '❌ Отклонить', callback_data: 'status_reject_' + appId }]
        ]
    };

    await notifyAdmin(adminText, { parse_mode: 'HTML', reply_markup: keyboard });

    const baseAmount = getPriceForService(state.service);
    const amount = discountPercent > 0
        ? Math.round(baseAmount * (100 - discountPercent)) / 100
        : baseAmount;
    if (amount > 0 && CRYPTOBOT_TOKEN) {
        const invoice = await createInvoice(amount, 'Заявка #' + appId + ' — ' + state.service, 'order_' + appId);
        if (invoice && invoice.bot_invoice_url) {
            await safeSend(chatId,
                '🎉 <b>ЗАЯВКА #' + esc(appId) + ' ОТПРАВЛЕНА!</b>\n\n' +
                '━━━━━━━━━━━━━━\n' +
                (discountPercent > 0 ? '🎁 <b>Скидка:</b> ' + discountPercent + '%\n' : '') +
                '💳 <b>Оплата:</b> ' + amount + ' USDT\n' +
                '━━━━━━━━━━━━━━\n\n' +
                '👇 Нажми кнопку чтобы оплатить:',
                {
                    parse_mode: 'HTML',
                    reply_markup: { inline_keyboard: [[{ text: '💳 Оплатить ' + amount + ' USDT', url: invoice.bot_invoice_url }]] }
                }
            );
            await safeSend(chatId, t(chatId, 'menuBtn'), { parse_mode: 'HTML', ...mainMenu(chatId) });
        } else {
            await safeSend(chatId, t(chatId, 'orderDone', { id: appId }) +
                (discountPercent > 0 ? '\n\n🎁 Скидка <b>' + discountPercent + '%</b> учтена в заявке.' : ''),
                { parse_mode: 'HTML', ...mainMenu(chatId) });
        }
    } else {
        await safeSend(chatId, t(chatId, 'orderDone', { id: appId }) +
            (discountPercent > 0 ? '\n\n🎁 Скидка <b>' + discountPercent + '%</b> учтена в заявке.' : ''),
            { parse_mode: 'HTML', ...mainMenu(chatId) });
    }
    delete userStates[chatId];
}

const userStates = {};
// Состояния админских шагов (ответ клиенту, рассылка, промокоды, добавление админа).
const adminStates = {};
const lastOrderAt = new Map();

bot.setMyCommands([
    { command: 'start', description: '🏛 Главное меню' },
    { command: 'profile', description: '👤 Мой профиль' },
    { command: 'myref', description: '🔗 Моя реф-ссылка' },
    { command: 'cancel', description: '❌ Отменить' }
]).catch((e) => console.log('setMyCommands:', e.message));

// =========================
// АДМИН-ПАНЕЛЬ
// =========================

function adminMenu() {
    return {
        reply_markup: {
            inline_keyboard: [
                [{ text: '📋 Заявки', callback_data: 'admin_apps' }],
                [{ text: '🎁 Промокоды', callback_data: 'admin_promos' }],
                [{ text: '👥 Админы', callback_data: 'admin_admins' }],
                [{ text: '📢 Рассылка', callback_data: 'admin_broadcast' }],
                [{ text: '📊 Статистика', callback_data: 'admin_stats' }],
                [{ text: '📜 Логи', callback_data: 'admin_logs' }],
                [{ text: '❌ Закрыть', callback_data: 'admin_close' }]
            ]
        }
    };
}

function promosMenu() {
    return {
        reply_markup: {
            inline_keyboard: [
                [{ text: '➕ Создать промокод', callback_data: 'promo_create' }],
                [{ text: '📋 Список промокодов', callback_data: 'promo_list' }],
                [{ text: '✏️ Редактировать', callback_data: 'promo_edit_list' }],
                [{ text: '🗑 Удалить', callback_data: 'promo_del_list' }],
                [{ text: '⬅️ Назад', callback_data: 'admin_back' }]
            ]
        }
    };
}

function adminsMenu() {
    return {
        reply_markup: {
            inline_keyboard: [
                [{ text: '➕ Добавить админа', callback_data: 'admin_add' }],
                [{ text: '📋 Список админов', callback_data: 'admin_list' }],
                [{ text: '🗑 Удалить админа', callback_data: 'admin_del_list' }],
                [{ text: '⬅️ Назад', callback_data: 'admin_back' }]
            ]
        }
    };
}

// =========================
// /admin и кнопка Админка
// =========================

function sendAdminPanel(sourceBot, msg) {
    if (!isAdmin(msg.from.id)) {
        if (adminBot && sourceBot === adminBot) {
            safeSendVia(sourceBot, msg.chat.id, '⛔ Этот бот только для администраторов.', { parse_mode: 'HTML' });
        }
        return;
    }
    delete adminStates[msg.from.id];
    safeSendVia(sourceBot, msg.chat.id, '👑 <b>АДМИН-ПАНЕЛЬ</b>\n\n<i>Выбирай действие:</i>', { parse_mode: 'HTML', ...adminMenu() });
}

if (adminBot) {
    // Второй бот: только админка, клиентский бот остаётся чистым.
    adminBot.onText(/^\/start$/, (msg) => sendAdminPanel(adminBot, msg));
    adminBot.onText(/^\/admin$/, (msg) => sendAdminPanel(adminBot, msg));
    adminBot.onText(/^👑 Админка$/, (msg) => sendAdminPanel(adminBot, msg));
    adminBot.onText(/^\/cancel$/, (msg) => {
        if (!isAdmin(msg.from.id)) return;
        const had = !!adminStates[msg.from.id];
        delete adminStates[msg.from.id];
        safeSendVia(adminBot, msg.chat.id,
            had ? '❌ <b>Отменено.</b>' : 'Нет активного действия.',
            { parse_mode: 'HTML', ...adminMenu() });
    });
    adminBot.setMyCommands([
        { command: 'start', description: '👑 Админ-панель' },
        { command: 'admin', description: '👑 Админ-панель' },
        { command: 'cancel', description: '❌ Отменить' }
    ]).catch((e) => console.log('admin setMyCommands:', e.message));
} else {
    bot.onText(/^\/admin$/, (msg) => sendAdminPanel(bot, msg));
    bot.onText(/^👑 Админка$/, (msg) => sendAdminPanel(bot, msg));
}

function isAdminCallbackData(data) {
    return data.startsWith('admin_') || data.startsWith('status_') ||
        data.startsWith('reply_') || data.startsWith('promo_') ||
        data.startsWith('ticket_close_');
}

// =========================
// ОБРАБОТКА АДМИН-КНОПОК
// =========================

async function handleCallback(sourceBot, query) {
    if (!query.message || !query.from || !query.data) return;
    const chatId = query.message.chat.id;
    const data = query.data;
    const userId = query.from.id;
    const adminName = esc(query.from.first_name || 'Админ');

    // Ответы и правки идут через тот бот, который получил callback
    // (клиентский для клиентских кнопок, админский для админских).
    const tg = sourceBot;
    const safeSend = (to, text, options) => safeSendVia(sourceBot, to, text, options);

    // В режиме двух ботов каждый обрабатывает только свои кнопки.
    if (adminBot) {
        const adminCb = isAdminCallbackData(data);
        if (sourceBot === bot && adminCb) return;
        if (sourceBot === adminBot && !adminCb) return;
    }

    // =========================
    // ОТМЕНА
    // =========================
    if (data === 'order_cancel' || data === 'calc_cancel') {
        delete userStates[chatId];
        tg.answerCallbackQuery(query.id, { text: 'Отменено' }).catch(() => {});
        safeSend(chatId, t(chatId, 'cancelled'), { parse_mode: 'HTML', ...mainMenu(userId) });
        return;
    }

    // =========================
    // КНОПКИ ЗАЯВКИ
    // =========================
    if (data.startsWith('order_service_') && !isAdmin(userId)) {
        if (!userStates[chatId]) return;
        const service = data.replace('order_service_', '');
        const names = { site: 'сайт', bot: 'бот', app: 'приложение', design: 'дизайн' };
        userStates[chatId] = { step: 'desc', service: names[service] || service };
        tg.answerCallbackQuery(query.id, { text: '✅ Выбрано' }).catch(() => {});
        safeSend(chatId, t(chatId, 'orderStep2'), { parse_mode: 'HTML', ...orderDescKeyboard() });
        return;
    }

    if (data === 'order_desc_custom' && !isAdmin(userId)) {
        if (!userStates[chatId]) return;
        userStates[chatId].step = 'desc_custom';
        tg.answerCallbackQuery(query.id, { text: 'Напиши описание' }).catch(() => {});
        safeSend(chatId, '📝 Напиши подробное описание задачи:');
        return;
    }

    if (data.startsWith('order_desc_') && !isAdmin(userId)) {
        if (!userStates[chatId]) return;
        const desc = data.replace('order_desc_', '');
        if (userStates[chatId]) {
            userStates[chatId].desc = desc;
            userStates[chatId].step = 'budget';
        }
        tg.answerCallbackQuery(query.id, { text: '✅ Записал' }).catch(() => {});
        safeSend(chatId, t(chatId, 'orderStep3'), { parse_mode: 'HTML', ...orderBudgetKeyboard() });
        return;
    }

    if (data.startsWith('order_budget_') && !isAdmin(userId)) {
        if (!userStates[chatId]) return;
        const budget = data.replace('order_budget_', '');
        if (userStates[chatId]) {
            userStates[chatId].budget = budget;
            userStates[chatId].step = 'contact';
        }
        tg.answerCallbackQuery(query.id, { text: '✅ Бюджет записан' }).catch(() => {});
        safeSend(chatId, t(chatId, 'orderStep4'), { parse_mode: 'HTML', ...contactKeyboard() });
        return;
    }

    // =========================
    // КНОПКИ КАЛЬКУЛЯТОРА
    // =========================
    if (data.startsWith('calc_type_') && !isAdmin(userId)) {
        const type = data.replace('calc_type_', '');
        userStates[chatId] = { step: 'calc_complexity', calcType: type };
        tg.answerCallbackQuery(query.id, { text: '✅ Выбрано' }).catch(() => {});
        safeSend(chatId, t(chatId, 'calcStep2'), { parse_mode: 'HTML' });
        return;
    }

    if (data.startsWith('calc_num_') && !isAdmin(userId)) {
        const num = parseInt(data.replace('calc_num_', ''));
        const state = userStates[chatId];
        if (!state || ![1, 2, 3].includes(num)) return;
        tg.answerCallbackQuery(query.id, { text: '✅' }).catch(() => {});
        if (state.step === 'calc_complexity') {
            state.calcComplexity = num;
            state.step = 'calc_urgent';
            safeSend(chatId, t(chatId, 'calcStep3'), { parse_mode: 'HTML' });
        } else if (state.step === 'calc_urgent') {
            sendCalcResult(chatId, state, num);
        }
        return;
    }

    // =========================
    // ЗАЯВКИ
    // =========================
    if (data === 'admin_apps' && isAdmin(userId)) {
        const apps = loadApps();
        if (apps.length === 0) {
            tg.answerCallbackQuery(query.id, { text: 'Заявок нет' }).catch(() => {});
            safeSend(chatId, '📭 <b>Пока нет заявок.</b>', { parse_mode: 'HTML', ...adminMenu() });
            return;
        }
        tg.answerCallbackQuery(query.id, { text: 'Заявки' }).catch(() => {});
        safeSend(chatId, '📋 <b>ЗАЯВОК: ' + apps.length + '</b>', { parse_mode: 'HTML' });

        const last = apps.slice(-5).reverse();
        for (const app of last) {
            const statusEmoji = app.status === 'new' ? '🆕' : (app.status === 'work' ? '🔨' : (app.status === 'done' ? '✅' : '❌'));
            const statusText = app.status === 'new' ? 'Новая' : (app.status === 'work' ? 'В работе' : (app.status === 'done' ? 'Выполнено' : 'Отклонено'));

            const text =
                statusEmoji + ' <b>ЗАЯВКА #' + esc(app.id) + '</b>\n\n' +
                '━━━━━━━━━━━━━━\n' +
                '👤 ' + esc(app.name) + '\n' +
                '📱 ' + esc(app.username) + '\n' +
                '🆔 <code>' + esc(app.userId) + '</code>\n' +
                '━━━━━━━━━━━━━━\n' +
                '🛠 <b>' + esc(app.service) + '</b>\n' +
                '📝 ' + esc(app.desc) + '\n' +
                '💰 ' + esc(app.budget) + '\n' +
                '📞 ' + esc(app.contact) + '\n' +
                '━━━━━━━━━━━━━━\n' +
                '📊 <b>' + statusText + '</b>';

            const buttons = [];
            if (app.status === 'new' || app.status === 'work') {
                buttons.push([
                    { text: '🔨 В работу', callback_data: 'status_work_' + app.id },
                    { text: '✅ Выполнено', callback_data: 'status_done_' + app.id }
                ]);
                buttons.push([
                    { text: '💬 Написать клиенту', callback_data: 'reply_' + app.userId }
                ]);
                buttons.push([
                    { text: '❌ Отклонить', callback_data: 'status_reject_' + app.id }
                ]);
            }

            safeSend(chatId, text, { parse_mode: 'HTML', reply_markup: { inline_keyboard: buttons } });
        }
        return;
    }

    // =========================
    // СТАТУСЫ ЗАЯВОК
    // =========================
    if (data.startsWith('status_') && isAdmin(userId)) {
        const parts = data.split('_');
        const action = parts[0] + '_' + parts[1];
        const appId = parts[2];
        const apps = loadApps();
        const app = apps.find(a => a.id === appId);
        if (!app) { tg.answerCallbackQuery(query.id, { text: '❌' }).catch(() => {}); return; }

        if (!app.history) app.history = [];
        const now = new Date().toLocaleString('ru-RU');

        if (action === 'status_work') {
            app.status = 'work';
            app.history.push({ action: 'Взял в работу', admin: adminName, time: new Date().toISOString() });
            saveApps(apps);

            tg.editMessageText(
                '🔨 <b>ЗАЯВКА #' + esc(appId) + '</b>\n\n' +
                '━━━━━━━━━━━━━━\n' +
                '👤 ' + esc(app.name) + '\n' +
                '📱 ' + esc(app.username) + '\n' +
                '🛠 ' + esc(app.service) + '\n' +
                '💰 ' + esc(app.budget) + '\n' +
                '📞 ' + esc(app.contact) + '\n' +
                '━━━━━━━━━━━━━━\n' +
                '📊 <b>В РАБОТЕ</b>\n' +
                '👤 Взял: ' + adminName + '\n' +
                '🕐 ' + now,
                { chat_id: chatId, message_id: query.message.message_id, parse_mode: 'HTML', reply_markup: { inline_keyboard: [] } }
            ).catch(() => {});

            tg.answerCallbackQuery(query.id, { text: '🔨 В работе' }).catch(() => {});
            clientSend(app.userId, '🔨 <b>Твоя заявка #' + esc(appId) + ' принята в работу!</b>', { parse_mode: 'HTML' });
            addLog('Заявка #' + appId + ' → В работу', adminName);

        } else if (action === 'status_done') {
            app.status = 'done';
            app.history.push({ action: 'Выполнил', admin: adminName, time: new Date().toISOString() });
            saveApps(apps);

            tg.editMessageText(
                '✅ <b>ЗАЯВКА #' + esc(appId) + '</b>\n\n' +
                '━━━━━━━━━━━━━━\n' +
                '👤 ' + esc(app.name) + '\n' +
                '📱 ' + esc(app.username) + '\n' +
                '🛠 ' + esc(app.service) + '\n' +
                '💰 ' + esc(app.budget) + '\n' +
                '📞 ' + esc(app.contact) + '\n' +
                '━━━━━━━━━━━━━━\n' +
                '📊 <b>ВЫПОЛНЕНО</b>\n' +
                '👤 Выполнил: ' + adminName + '\n' +
                '🕐 ' + now,
                { chat_id: chatId, message_id: query.message.message_id, parse_mode: 'HTML', reply_markup: { inline_keyboard: [] } }
            ).catch(() => {});

            tg.answerCallbackQuery(query.id, { text: '✅ Выполнено' }).catch(() => {});
            clientSend(app.userId, '✅ <b>Твоя заявка #' + esc(appId) + ' выполнена!</b>\n\n💚 Спасибо за заказ!', { parse_mode: 'HTML' });
            addLog('Заявка #' + appId + ' → Выполнено', adminName);

        } else if (action === 'status_reject') {
            app.status = 'rejected';
            app.history.push({ action: 'Отклонил', admin: adminName, time: new Date().toISOString() });
            saveApps(apps);

            tg.editMessageText(
                '❌ <b>ЗАЯВКА #' + esc(appId) + '</b>\n\n' +
                '👤 ' + esc(app.name) + '\n' +
                '📱 ' + esc(app.username) + '\n' +
                '🛠 ' + esc(app.service) + '\n\n' +
                '📊 <b>ОТКЛОНЕНО</b>\n' +
                '👤 Отклонил: ' + adminName + '\n' +
                '🕐 ' + now,
                { chat_id: chatId, message_id: query.message.message_id, parse_mode: 'HTML', reply_markup: { inline_keyboard: [] } }
            ).catch(() => {});

            tg.answerCallbackQuery(query.id, { text: '❌ Отклонено' }).catch(() => {});
            addLog('Заявка #' + appId + ' → Отклонено', adminName);
        }
        return;
    }

    // =========================
    // ОТВЕТИТЬ КЛИЕНТУ
    // =========================
    if (data.startsWith('reply_') && isAdmin(userId)) {
        const clientId = data.replace('reply_', '');
        // Состояние храним по ID админа: так «Написать клиенту» работает и из канала/группы.
        adminStates[userId] = { step: 'admin_reply', clientId: clientId };
        tg.answerCallbackQuery(query.id, { text: 'Напиши ответ' }).catch(() => {});
        const promptSent = await safeSend(userId,
            '💬 <b>Напиши ответ клиенту</b> (ID: <code>' + esc(clientId) + '</code>):\n\n/cancel — отмена',
            { parse_mode: 'HTML' });
        if (!promptSent && chatId !== userId) {
            safeSend(chatId, '❌ Не смог написать тебе в ЛС — открой бота и нажми кнопку ещё раз.');
        }
        return;
    }

    // =========================
    // ПРОМОКОДЫ
    // =========================
    if (data === 'admin_promos' && isAdmin(userId)) {
        tg.answerCallbackQuery(query.id, { text: 'Промокоды' }).catch(() => {});
        safeSend(chatId, '🎁 <b>УПРАВЛЕНИЕ ПРОМОКОДАМИ</b>', { parse_mode: 'HTML', ...promosMenu() });
        return;
    }

    if (data === 'promo_create' && isAdmin(userId)) {
        adminStates[userId] = { step: 'promo_code' };
        tg.answerCallbackQuery(query.id, { text: 'Создание' }).catch(() => {});
        safeSend(chatId, '➕ <b>СОЗДАНИЕ ПРОМОКОДА</b>\n\n<b>Шаг 1 из 2</b>\n\nНапиши КОД (например: BOBR10)\n\n/cancel — отмена', { parse_mode: 'HTML' });
        return;
    }

    if (data === 'promo_list' && isAdmin(userId)) {
        const promos = loadPromos();
        const keys = Object.keys(promos);
        tg.answerCallbackQuery(query.id, { text: 'Список' }).catch(() => {});
        if (keys.length === 0) {
            safeSend(chatId, '📭 Нет промокодов.', promosMenu());
            return;
        }
        let text = '🎁 <b>ПРОМОКОДЫ</b>\n\n━━━━━━━━━━━━━━\n';
        keys.forEach(c => {
            text += '🔹 <b>' + esc(c) + '</b> — ' + esc(promos[c].discount) + '% (исп: ' + esc(promos[c].uses) + ')\n';
        });
        safeSend(chatId, text, { parse_mode: 'HTML', ...promosMenu() });
        return;
    }

    if (data === 'promo_del_list' && isAdmin(userId)) {
        const promos = loadPromos();
        const keys = Object.keys(promos);
        tg.answerCallbackQuery(query.id, { text: 'Удаление' }).catch(() => {});
        if (keys.length === 0) {
            safeSend(chatId, '📭 Нет промокодов.', promosMenu());
            return;
        }
        const buttons = keys.map(c => [{ text: '🗑 ' + c + ' (' + promos[c].discount + '%)', callback_data: 'promo_del_' + c }]);
        buttons.push([{ text: '⬅️ Назад', callback_data: 'admin_promos' }]);
        safeSend(chatId, '🗑 <b>ВЫБЕРИ ПРОМОКОД ДЛЯ УДАЛЕНИЯ:</b>', { parse_mode: 'HTML', reply_markup: { inline_keyboard: buttons } });
        return;
    }

    if (data.startsWith('promo_del_') && isAdmin(userId)) {
        const code = data.replace('promo_del_', '');
        const promos = loadPromos();
        if (promos[code]) {
            delete promos[code];
            savePromos(promos);
            addLog('Промокод удалён: ' + code, adminName);
            tg.answerCallbackQuery(query.id, { text: 'Удалён' }).catch(() => {});
            safeSend(chatId, '✅ Промокод <b>' + esc(code) + '</b> удалён.\n👤 ' + adminName, { parse_mode: 'HTML', ...promosMenu() });
        }
        return;
    }

    if (data === 'promo_edit_list' && isAdmin(userId)) {
        const promos = loadPromos();
        const keys = Object.keys(promos);
        tg.answerCallbackQuery(query.id, { text: 'Редактирование' }).catch(() => {});
        if (keys.length === 0) {
            safeSend(chatId, '📭 Нет промокодов.', promosMenu());
            return;
        }
        const buttons = keys.map(c => [{ text: '✏️ ' + c + ' (' + promos[c].discount + '%)', callback_data: 'promo_edit_' + c }]);
        buttons.push([{ text: '⬅️ Назад', callback_data: 'admin_promos' }]);
        safeSend(chatId, '✏️ <b>ВЫБЕРИ ПРОМОКОД ДЛЯ РЕДАКТИРОВАНИЯ:</b>', { parse_mode: 'HTML', reply_markup: { inline_keyboard: buttons } });
        return;
    }

    if (data.startsWith('promo_edit_') && isAdmin(userId)) {
        const code = data.replace('promo_edit_', '');
        adminStates[userId] = { step: 'promo_edit_discount', promoCode: code };
        tg.answerCallbackQuery(query.id, { text: 'Редактирование' }).catch(() => {});
        safeSend(chatId, '✏️ <b>РЕДАКТИРОВАНИЕ ' + esc(code) + '</b>\n\nНапиши новую скидку в % (1–100):\n\n/cancel — отмена', { parse_mode: 'HTML' });
        return;
    }

    // =========================
    // АДМИНЫ
    // =========================
    if (data === 'admin_admins' && isAdmin(userId)) {
        tg.answerCallbackQuery(query.id, { text: 'Админы' }).catch(() => {});
        safeSend(chatId, '👥 <b>УПРАВЛЕНИЕ АДМИНАМИ</b>\n\n<i>Только супер-админ может добавлять/удалять:</i>', { parse_mode: 'HTML', ...adminsMenu() });
        return;
    }

    if (data === 'admin_list' && isAdmin(userId)) {
        const admins = loadAdmins();
        tg.answerCallbackQuery(query.id, { text: 'Список' }).catch(() => {});
        let text = '👥 <b>СПИСОК АДМИНОВ</b> (' + admins.length + '):\n\n━━━━━━━━━━━━━━\n';
        admins.forEach((id, i) => {
            const mark = id === SUPER_ADMIN_ID ? ' 👑 (супер)' : '';
            text += (i + 1) + '. 🆔 <code>' + esc(id) + '</code>' + mark + '\n';
        });
        safeSend(chatId, text, { parse_mode: 'HTML', ...adminsMenu() });
        return;
    }

    if (data === 'admin_add' && isAdmin(userId)) {
        if (!isSuperAdmin(userId)) {
            tg.answerCallbackQuery(query.id, { text: '❌ Только супер-админ' }).catch(() => {});
            return;
        }
        adminStates[userId] = { step: 'admin_add_id' };
        tg.answerCallbackQuery(query.id, { text: 'Добавление' }).catch(() => {});
        safeSend(chatId,
            '➕ <b>ДОБАВЛЕНИЕ АДМИНА</b>\n\n' +
            'Отправь ID пользователя (только цифры).\n\n' +
            '⚠️ <i>Username не подойдёт — только цифры!</i>\n' +
            'Как узнать: пусть человек напишет @userinfobot в Telegram.\n\n' +
            '/cancel — отмена',
            { parse_mode: 'HTML' }
        );
        return;
    }

    if (data === 'admin_del_list' && isAdmin(userId)) {
        if (!isSuperAdmin(userId)) {
            tg.answerCallbackQuery(query.id, { text: '❌ Только супер-админ' }).catch(() => {});
            return;
        }
        const admins = loadAdmins().filter(id => id !== SUPER_ADMIN_ID);
        tg.answerCallbackQuery(query.id, { text: 'Удаление' }).catch(() => {});
        if (admins.length === 0) {
            safeSend(chatId, '📭 Нет других админов (кроме тебя).', adminsMenu());
            return;
        }
        const buttons = admins.map(id => [{ text: '🗑 ' + id, callback_data: 'admin_del_' + id }]);
        buttons.push([{ text: '⬅️ Назад', callback_data: 'admin_admins' }]);
        safeSend(chatId, '🗑 <b>ВЫБЕРИ АДМИНА ДЛЯ УДАЛЕНИЯ:</b>', { parse_mode: 'HTML', reply_markup: { inline_keyboard: buttons } });
        return;
    }

    if (data.startsWith('admin_del_') && isAdmin(userId)) {
        if (!isSuperAdmin(userId)) {
            tg.answerCallbackQuery(query.id, { text: '❌ Только супер-админ' }).catch(() => {});
            return;
        }
        const delId = parseInt(data.replace('admin_del_', ''));
        let admins = loadAdmins();
        if (admins.includes(delId) && delId !== SUPER_ADMIN_ID) {
            admins = admins.filter(id => id !== delId);
            saveAdmins(admins);
            addLog('Админ удалён: ' + delId, adminName);
            tg.answerCallbackQuery(query.id, { text: 'Удалён' }).catch(() => {});
            safeSend(chatId, '✅ Админ <code>' + esc(delId) + '</code> удалён.', { parse_mode: 'HTML', ...adminsMenu() });
        } else {
            tg.answerCallbackQuery(query.id, { text: '❌ Нельзя удалить' }).catch(() => {});
        }
        return;
    }

    // =========================
    // РАССЫЛКА
    // =========================
    if (data === 'admin_broadcast' && isAdmin(userId)) {
        adminStates[userId] = { step: 'broadcast_text' };
        tg.answerCallbackQuery(query.id, { text: 'Рассылка' }).catch(() => {});
        safeSend(chatId, '📢 <b>РАССЫЛКА</b>\n\nНапиши текст:\n\n/cancel — отмена', { parse_mode: 'HTML' });
        return;
    }

    // =========================
    // СТАТИСТИКА
    // =========================
    if (data === 'admin_stats' && isAdmin(userId)) {
        const users = loadUsers();
        const apps = loadApps();
        const promos = loadPromos();
        const tickets = loadTickets();
        const n = apps.filter(a => a.status === 'new').length;
        const w = apps.filter(a => a.status === 'work').length;
        const d = apps.filter(a => a.status === 'done').length;
        const r = apps.filter(a => a.status === 'rejected').length;
        const openTickets = tickets.filter(t => t.status === 'open').length;
        const logs = loadJson(LOG_FILE) || [];

        let logText = '';
        if (logs.length > 0) {
            logText = '\n\n📜 <b>Последние действия:</b>\n';
            logs.slice(-5).reverse().forEach(l => {
                logText += '• ' + esc(l.admin) + ' — ' + esc(l.action) + '\n';
            });
        }

        tg.answerCallbackQuery(query.id, { text: 'Статистика' }).catch(() => {});
        safeSend(chatId,
            '📊 <b>СТАТИСТИКА SOLO_MEN</b>\n\n' +
            '━━━━━━━━━━━━━━\n' +
            '👥 Пользователей: <b>' + users.length + '</b>\n' +
            '📋 Заявок: <b>' + apps.length + '</b>\n' +
            '   🆕 ' + n + ' | 🔨 ' + w + ' | ✅ ' + d + ' | ❌ ' + r + '\n' +
            '🎁 Промокодов: <b>' + Object.keys(promos).length + '</b>\n' +
            '💬 Открытых тикетов: <b>' + openTickets + '</b>\n' +
            '👑 Админов: <b>' + loadAdmins().length + '</b>\n' +
            '📅 ' + new Date().toLocaleDateString('ru-RU') +
            logText,
            { parse_mode: 'HTML', ...adminMenu() }
        );
        return;
    }

    // =========================
    // ЛОГИ
    // =========================
    if (data === 'admin_logs' && isAdmin(userId)) {
        const logs = loadJson(LOG_FILE) || [];
        tg.answerCallbackQuery(query.id, { text: 'Логи' }).catch(() => {});
        if (logs.length === 0) {
            safeSend(chatId, '📭 Логов нет.', adminMenu());
            return;
        }
        let text = '📜 <b>ПОСЛЕДНИЕ 20 ДЕЙСТВИЙ:</b>\n\n━━━━━━━━━━━━━━\n';
        logs.slice(-20).reverse().forEach(l => {
            text += '👤 <b>' + esc(l.admin) + '</b>\n' +
                '📌 ' + esc(l.action) + '\n' +
                '🕐 ' + new Date(l.time).toLocaleString('ru-RU') + '\n\n';
        });
        safeSend(chatId, text, { parse_mode: 'HTML', ...adminMenu() });
        return;
    }

    // =========================
    // ЗАКРЫТЬ / НАЗАД
    // =========================
    if (data === 'admin_close' && isAdmin(userId)) {
        tg.answerCallbackQuery(query.id, { text: 'Закрыто' }).catch(() => {});
        tg.deleteMessage(chatId, query.message.message_id).catch(() => {});
        return;
    }

    if (data === 'admin_back' && isAdmin(userId)) {
        tg.answerCallbackQuery(query.id, { text: 'Назад' }).catch(() => {});
        tg.editMessageText('👑 <b>АДМИН-ПАНЕЛЬ</b>\n\n<i>Выбирай действие:</i>', {
            chat_id: chatId,
            message_id: query.message.message_id,
            parse_mode: 'HTML',
            reply_markup: adminMenu().reply_markup
        }).catch(() => {});
        return;
    }

    // =========================
    // ЯЗЫК
    // =========================
    if (data === 'lang_ru') {
        setLang(userId, 'ru');
        tg.answerCallbackQuery(query.id, { text: '🇷🇺 Русский' }).catch(() => {});
        safeSend(chatId, '✅ <b>Язык:</b> Русский', { parse_mode: 'HTML', ...mainMenu(userId) });
        return;
    }
    if (data === 'lang_en') {
        setLang(userId, 'en');
        tg.answerCallbackQuery(query.id, { text: '🇬🇧 English' }).catch(() => {});
        safeSend(chatId, '✅ <b>Language:</b> English', { parse_mode: 'HTML', ...mainMenu(userId) });
        return;
    }

    // =========================
    // ЗАКРЫТИЕ ТИКЕТА
    // =========================
    if (data.startsWith('ticket_close_') && isAdmin(userId)) {
        const ticketId = data.replace('ticket_close_', '');
        const tickets = loadTickets();
        const ticket = tickets.find(t => t.id === ticketId);
        if (ticket) {
            ticket.status = 'closed';
            saveTickets(tickets);
            addLog('Тикет закрыт: #' + ticketId, adminName);
            tg.answerCallbackQuery(query.id, { text: 'Закрыт' }).catch(() => {});
            safeSend(chatId, '✅ Тикет <b>#' + esc(ticketId) + '</b> закрыт.\n👤 ' + adminName, { parse_mode: 'HTML' });
        }
        return;
    }
}

bot.on('callback_query', (query) => handleCallback(bot, query));
if (adminBot) {
    adminBot.on('callback_query', (query) => handleCallback(adminBot, query));
}

// =========================
// /start с реферальной ссылкой
// =========================

bot.onText(/^\/start(.*)$/, (msg, match) => {
    const chatId = msg.chat.id;
    const userId = msg.from.id;
    const name = msg.from.first_name || 'друг';
    const param = (match[1] || '').trim();

    addUser(userId);
    delete userStates[chatId];

    if (param && param.startsWith('ref_')) {
        const referrerId = param.replace('ref_', '');
        if (referrerId !== String(userId)) {
            const refs = loadRefs();
            const ref = refs[referrerId] || { code: param, invited: [] };
            if (!ref.invited.includes(userId)) {
                ref.invited.push(userId);
                refs[referrerId] = ref;
                saveRefs(refs);
                // Реферальная скидка 5% реально применяется к следующей заявке обоих.
                setDiscount(userId, 5, 'ref', 'REF5');
                setDiscount(referrerId, 5, 'ref', 'REF5');
                safeSend(referrerId,
                    '🎉 <b>ПО ТВОЕЙ ССЫЛКЕ ПРИШЁЛ ДРУГ!</b>\n\n' +
                    '👤 ID: <code>' + esc(userId) + '</code>\n' +
                    '💰 Тебе скидка <b>5%</b>!\n' +
                    '👥 Всего: <b>' + ref.invited.length + '</b>',
                    { parse_mode: 'HTML' }
                );
                safeSend(chatId, '🎁 <b>Ты пришёл по реферальной ссылке!</b>\n\nСкидка <b>5%</b> на первый заказ.', { parse_mode: 'HTML' });
            }
        }
    }

    const langs = loadLangs();
    if (!langs[userId]) {
        safeSend(chatId, '🌐 <b>Выбери язык / Choose language:</b>', {
            parse_mode: 'HTML',
            reply_markup: {
                inline_keyboard: [
                    [{ text: '🇷🇺 Русский', callback_data: 'lang_ru' }],
                    [{ text: '🇬🇧 English', callback_data: 'lang_en' }]
                ]
            }
        });
        return;
    }

    safeSend(chatId, t(userId, 'welcome', { name: esc(name) }), { parse_mode: 'HTML', ...mainMenu(userId) });
});

// =========================
// /profile
// =========================

bot.onText(/^\/profile$/, (msg) => {
    showProfile(msg.chat.id, msg.from.id, msg.from.first_name, msg.from.username);
});

bot.onText(/^👤 Профиль$/, (msg) => {
    showProfile(msg.chat.id, msg.from.id, msg.from.first_name, msg.from.username);
});

function showProfile(chatId, userId, firstName, username) {
    const name = esc(firstName || 'Не указано');
    const userTag = username ? '@' + esc(username) : 'без username';

    const apps = loadApps().filter(a => a.userId === userId);
    const refs = loadRefs();
    const myRef = refs[userId] || { code: 'ref_' + userId, invited: [] };
    if (!refs[userId]) { refs[userId] = myRef; saveRefs(refs); }

    const newA = apps.filter(a => a.status === 'new').length;
    const workA = apps.filter(a => a.status === 'work').length;
    const doneA = apps.filter(a => a.status === 'done').length;

    safeSend(chatId,
        '👤 <b>ТВОЙ ПРОФИЛЬ</b>\n\n' +
        '━━━━━━━━━━━━━━\n' +
        '📛 <b>' + name + '</b>\n' +
        '📱 ' + userTag + '\n' +
        '🆔 <code>' + esc(userId) + '</code>\n' +
        '━━━━━━━━━━━━━━\n' +
        '📋 Заявок: <b>' + apps.length + '</b>\n' +
        '   🆕 ' + newA + ' | 🔨 ' + workA + ' | ✅ ' + doneA + '\n\n' +
        '👥 Приглашено: <b>' + myRef.invited.length + '</b>\n\n' +
        '🔗 <b>Реф-ссылка:</b>\n<code>t.me/' + esc(BOT_USERNAME) + '?start=' + esc(myRef.code) + '</code>',
        { parse_mode: 'HTML', ...backMenu(userId) }
    );
}

// =========================
// /myref
// =========================

bot.onText(/^\/myref$/, (msg) => {
    showRef(msg.chat.id, msg.from.id);
});

bot.onText(/^🔗 Моя реф-ссылка$/, (msg) => {
    showRef(msg.chat.id, msg.from.id);
});

function showRef(chatId, userId) {
    const refs = loadRefs();
    const myRef = refs[userId] || { code: 'ref_' + userId, invited: [] };
    if (!refs[userId]) { refs[userId] = myRef; saveRefs(refs); }

    safeSend(chatId,
        '🔗 <b>ТВОЯ РЕФЕРАЛЬНАЯ ССЫЛКА</b>\n\n' +
        '━━━━━━━━━━━━━━\n' +
        '<code>t.me/' + esc(BOT_USERNAME) + '?start=' + esc(myRef.code) + '</code>\n' +
        '━━━━━━━━━━━━━━\n\n' +
        '📌 Отправь другу.\n' +
        '🎁 Когда он зайдёт — <b>ты получишь скидку 5%</b>.\n\n' +
        '👥 Уже приглашено: <b>' + myRef.invited.length + '</b>',
        { parse_mode: 'HTML', ...backMenu(userId) }
    );
}

// =========================
// СМЕНА ЯЗЫКА
// =========================

bot.onText(/^🌐 Язык \/ Language$/, (msg) => {
    safeSend(msg.chat.id, '🌐 <b>Выбери язык / Choose language:</b>', {
        parse_mode: 'HTML',
        reply_markup: {
            inline_keyboard: [
                [{ text: '🇷🇺 Русский', callback_data: 'lang_ru' }],
                [{ text: '🇬🇧 English', callback_data: 'lang_en' }]
            ]
        }
    });
});

// =========================
// ПОДДЕРЖКА
// =========================

bot.onText(/^💬 Написать в поддержку$/, (msg) => {
    const chatId = msg.chat.id;
    userStates[chatId] = { step: 'support_msg' };
    safeSend(chatId, t(chatId, 'supportAsk'), { parse_mode: 'HTML', ...backMenu(chatId) });
});

// =========================
// НАВИГАЦИЯ
// =========================

bot.onText(/^🏠 Главное меню\.?$/, (msg) => {
    delete userStates[msg.chat.id];
    safeSend(msg.chat.id, t(msg.chat.id, 'menuBtn'), { parse_mode: 'HTML', ...mainMenu(msg.chat.id) });
});

bot.onText(/^⬅️ Назад$/, (msg) => {
    delete userStates[msg.chat.id];
    safeSend(msg.chat.id, t(msg.chat.id, 'menuBtn'), { parse_mode: 'HTML', ...mainMenu(msg.chat.id) });
});

// =========================
// ПРОМОКОД
// =========================

bot.onText(/^🎁 Ввести промокод$/, (msg) => {
    const chatId = msg.chat.id;
    userStates[chatId] = { step: 'promo' };
    safeSend(chatId, t(chatId, 'promoEnter'), { parse_mode: 'HTML', ...backMenu(chatId) });
});

// =========================
// РАЗДЕЛЫ
// =========================

bot.onText(/^🌐 Сайты$/, (msg) => {
    safeSend(msg.chat.id, t(msg.chat.id, 'sites'), { parse_mode: 'HTML', ...backMenu(msg.chat.id) });
});

bot.onText(/^🤖 Боты$/, (msg) => {
    safeSend(msg.chat.id, t(msg.chat.id, 'bots'), { parse_mode: 'HTML', ...backMenu(msg.chat.id) });
});

bot.onText(/^📱 Приложения$/, (msg) => {
    safeSend(msg.chat.id, t(msg.chat.id, 'apps'), { parse_mode: 'HTML', ...backMenu(msg.chat.id) });
});

bot.onText(/^🎨 Дизайн$/, (msg) => {
    safeSend(msg.chat.id, t(msg.chat.id, 'design'), { parse_mode: 'HTML', ...backMenu(msg.chat.id) });
});

bot.onText(/^💰 Прайс-лист$/, (msg) => {
    safeSend(msg.chat.id, t(msg.chat.id, 'price'), { parse_mode: 'HTML', ...backMenu(msg.chat.id) });
});

bot.onText(/^💼 Портфолио$/, (msg) => {
    safeSend(msg.chat.id, t(msg.chat.id, 'portfolio'), { parse_mode: 'HTML', ...backMenu(msg.chat.id) });
});

bot.onText(/^📞 Связаться$/, (msg) => {
    safeSend(msg.chat.id, t(msg.chat.id, 'contact'), { parse_mode: 'HTML', ...backMenu(msg.chat.id) });
});

bot.onText(/^❓ FAQ$/, (msg) => {
    safeSend(msg.chat.id, t(msg.chat.id, 'faq'), { parse_mode: 'HTML', ...backMenu(msg.chat.id) });
});

bot.onText(/^🏛 О студии$/, (msg) => {
    safeSend(msg.chat.id, t(msg.chat.id, 'about'), { parse_mode: 'HTML', ...backMenu(msg.chat.id) });
});

// =========================
// КАЛЬКУЛЯТОР
// =========================

bot.onText(/^🧮 Калькулятор$/, (msg) => {
    const chatId = msg.chat.id;
    userStates[chatId] = { step: 'calc_type' };
    safeSend(chatId, t(chatId, 'calcStep1'), { parse_mode: 'HTML' });
});

// =========================
// ЗАЯВКА
// =========================

bot.onText(/^📋 Оставить заявку$/, (msg) => {
    const chatId = msg.chat.id;
    userStates[chatId] = { step: 'service' };
    safeSend(chatId, t(chatId, 'orderStep1'), { parse_mode: 'HTML' });
});

bot.onText(/^\/cancel$/, (msg) => {
    const chatId = msg.chat.id;
    const userId = msg.from.id;
    const hadUser = !!userStates[chatId];
    // В одноботовом режиме здесь же отменяем и админский шаг.
    const hadAdmin = !adminBot && !!adminStates[userId];
    delete userStates[chatId];
    if (!adminBot) delete adminStates[userId];
    if (hadUser || hadAdmin) {
        safeSend(chatId, t(chatId, 'cancelled'), { parse_mode: 'HTML', ...mainMenu(chatId) });
    } else {
        safeSend(chatId, t(chatId, 'noActiveOrder'), { parse_mode: 'HTML', ...mainMenu(chatId) });
    }
});

// =========================
// CRYPTOBOT — ОПЛАТА
// =========================

function cryptoRequest(method, data) {
    return new Promise((resolve, reject) => {
        const body = JSON.stringify(data);
        const req = https.request({
            hostname: 'pay.crypt.bot',
            path: '/api/' + method,
            method: 'POST',
            headers: {
                'Crypto-Pay-API-Token': CRYPTOBOT_TOKEN,
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(body)
            }
        }, (res) => {
            let response = '';
            res.on('data', chunk => response += chunk);
            res.on('end', () => {
                try { resolve(JSON.parse(response)); }
                catch (e) { reject(e); }
            });
        });
        req.setTimeout(15000, () => {
            req.destroy(new Error('CryptoBot timeout'));
        });
        req.on('error', reject);
        req.write(body);
        req.end();
    });
}

async function createInvoice(amount, description, payload) {
    try {
        const result = await cryptoRequest('createInvoice', {
            asset: 'USDT',
            amount: String(amount),
            description: description,
            payload: payload || ('order_' + Date.now()),
            expires_in: 3600
        });
        if (result.ok && result.result) return result.result;
        console.log('Ошибка счёта:', JSON.stringify(result));
        return null;
    } catch (e) {
        console.log('Ошибка CryptoBot:', e.message);
        return null;
    }
}

const SERVICE_PRICES = {
    'сайт': 60, 'website': 60, 'site': 60,
    'бот': 80, 'bot': 80,
    'приложение': 350, 'app': 350,
    'дизайн': 60, 'design': 60
};

function getPriceForService(service) {
    const s = (service || '').toLowerCase().trim();
    for (const key in SERVICE_PRICES) {
        if (s.includes(key)) return SERVICE_PRICES[key];
    }
    return 0;
}

// =========================
// АДМИНСКИЕ ТЕКСТОВЫЕ ШАГИ (ответ, рассылка, промокоды, админы)
// =========================

async function handleAdminState(sourceBot, msg) {
    const chatId = msg.chat.id;
    const userId = msg.from.id;
    const text = msg.text || '';
    const state = adminStates[userId];
    if (!state || !isAdmin(userId)) return false;
    const send = (to, body, options) => safeSendVia(sourceBot, to, body, options);

    // АДМИН — ОТВЕТ КЛИЕНТУ
    if (state.step === 'admin_reply') {
        const clientId = state.clientId;
        const sent = await safeSend(clientId,
            '💬 <b>ОТВЕТ ОТ SOLO_MEN STUDIOS</b>\n\n' +
            '━━━━━━━━━━━━━━\n' +
            esc(clampText(text, 3500)) + '\n' +
            '━━━━━━━━━━━━━━',
            { parse_mode: 'HTML' }
        );
        if (sent) {
            send(chatId, '✅ <b>Отправлено клиенту</b> <code>' + esc(clientId) + '</code>', { parse_mode: 'HTML', ...adminMenu() });
            addLog('Ответ клиенту ' + clientId, msg.from.first_name || 'Админ');
        } else {
            send(chatId, '❌ <b>Не удалось отправить.</b> Возможно, клиент заблокировал бота.', { parse_mode: 'HTML', ...adminMenu() });
        }
        delete adminStates[userId];
        return true;
    }

    // АДМИН — РАССЫЛКА
    if (state.step === 'broadcast_text') {
        const allUsers = loadUsers();
        delete adminStates[userId]; // чтобы следующее сообщение не запустило рассылку повторно
        await send(chatId, '📢 <b>Рассылка на ' + allUsers.length + ' пользователей...</b>', { parse_mode: 'HTML' });
        let sent = 0, failed = 0;
        for (const uId of allUsers) {
            try {
                const ok = await safeSend(uId, esc(clampText(text, 3500)), { parse_mode: 'HTML' });
                if (ok) sent++; else failed++;
                await new Promise(r => setTimeout(r, 1500));
            } catch (e) { failed++; }
        }
        addLog('Рассылка: ' + sent + '/' + allUsers.length, msg.from.first_name || 'Админ');
        send(chatId,
            '✅ <b>РАССЫЛКА ЗАВЕРШЕНА</b>\n\n' +
            '━━━━━━━━━━━━━━\n' +
            '📨 Отправлено: <b>' + sent + '</b>\n' +
            '❌ Ошибок: <b>' + failed + '</b>\n' +
            '👥 Всего: <b>' + allUsers.length + '</b>',
            { parse_mode: 'HTML', ...adminMenu() }
        );
        return true;
    }

    // АДМИН — СОЗДАНИЕ ПРОМОКОДА (шаг 1: код)
    if (state.step === 'promo_code') {
        const code = text.toUpperCase().replace(/\s/g, '');
        if (code.length < 3 || code.length > 20) {
            send(chatId, '❌ Код должен быть 3-20 символов. Попробуй снова:');
            return true;
        }
        state.promoCode = code;
        state.step = 'promo_discount';
        send(chatId, '➕ <b>Шаг 2 из 2</b>\n\nНапиши скидку в % (1–100):', { parse_mode: 'HTML' });
        return true;
    }

    // АДМИН — скидка промокода (шаг 2)
    if (state.step === 'promo_discount') {
        const discount = parseInt(text);
        if (!discount || discount < 1 || discount > 100) {
            send(chatId, '❌ Введи число от 1 до 100.');
            return true;
        }
        const promos = loadPromos();
        if (promos[state.promoCode]) {
            send(chatId, '❌ Промокод с таким кодом уже существует.', promosMenu());
            delete adminStates[userId];
            return true;
        }
        promos[state.promoCode] = {
            discount,
            created: new Date().toISOString(),
            createdBy: msg.from.first_name || 'Админ',
            uses: 0,
            active: true
        };
        savePromos(promos);
        addLog('Промокод создан: ' + state.promoCode + ' (' + discount + '%)', msg.from.first_name || 'Админ');
        send(chatId,
            '✅ <b>ПРОМОКОД СОЗДАН</b>\n\n' +
            '━━━━━━━━━━━━━━\n' +
            '🎁 Код: <b>' + esc(state.promoCode) + '</b>\n' +
            '💰 Скидка: <b>' + discount + '%</b>\n' +
            '👤 Создал: ' + esc(msg.from.first_name || 'Админ') + '\n' +
            '━━━━━━━━━━━━━━',
            { parse_mode: 'HTML', ...promosMenu() }
        );
        delete adminStates[userId];
        return true;
    }

    // АДМИН — РЕДАКТИРОВАНИЕ ПРОМОКОДА
    if (state.step === 'promo_edit_discount') {
        const discount = parseInt(text);
        if (!discount || discount < 1 || discount > 100) {
            send(chatId, '❌ Введи число от 1 до 100.');
            return true;
        }
        const promos = loadPromos();
        if (promos[state.promoCode]) {
            promos[state.promoCode].discount = discount;
            savePromos(promos);
            addLog('Промокод ' + state.promoCode + ' → ' + discount + '%', msg.from.first_name || 'Админ');
            send(chatId,
                '✅ <b>ПРОМОКОД ОБНОВЛЁН</b>\n\n' +
                '🎁 ' + esc(state.promoCode) + ' → <b>' + discount + '%</b>\n' +
                '👤 ' + esc(msg.from.first_name || 'Админ'),
                { parse_mode: 'HTML', ...promosMenu() }
            );
        } else {
            send(chatId, '❌ Промокод не найден.', promosMenu());
        }
        delete adminStates[userId];
        return true;
    }

    // АДМИН — ДОБАВЛЕНИЕ ID АДМИНА
    if (state.step === 'admin_add_id') {
        if (!isSuperAdmin(userId)) {
            send(chatId, '❌ Только супер-админ может добавлять.');
            delete adminStates[userId];
            return true;
        }
        const newId = parseInt(text.trim());
        if (!newId || isNaN(newId) || newId < 100000) {
            send(chatId, '❌ Введи корректный ID (только цифры, от 100000).');
            return true;
        }
        const admins = loadAdmins();
        if (admins.includes(newId)) {
            send(chatId, '❌ Этот ID уже админ.', adminsMenu());
            delete adminStates[userId];
            return true;
        }
        admins.push(newId);
        saveAdmins(admins);
        addLog('Админ добавлен: ' + newId, msg.from.first_name || 'Супер-админ');
        send(chatId,
            '✅ <b>АДМИН ДОБАВЛЕН</b>\n\n' +
            '🆔 <code>' + esc(newId) + '</code>\n\n' +
            '📌 Теперь у него есть доступ к <b>👑 Админке</b>.',
            { parse_mode: 'HTML', ...adminsMenu() }
        );
        delete adminStates[userId];
        return true;
    }

    return false;
}

// =========================
// ОБРАБОТКА СООБЩЕНИЙ
// =========================

bot.on('message', async (msg) => {
    if (!msg.from) return;
    const chatId = msg.chat.id;
    const userId = msg.from.id;
    addUser(userId);

    if (msg.contact && userStates[chatId] && userStates[chatId].step === 'contact') {
        msg.text = msg.contact.phone_number || msg.contact.first_name || 'не указано';
    }

    const text = msg.text;

    if (!text) return;

    // Команды и кнопки меню обрабатываются отдельными onText-хендлерами.
    // Здесь только сбрасываем незавершённый диалог, чтобы текст кнопки не попал в заявку.
    if (text.startsWith('/')) {
        if (text.trim().toLowerCase() !== '/cancel') delete userStates[chatId];
        return;
    }
    if (MENU_TEXTS.has(text.trim())) {
        delete userStates[chatId];
        if (!adminBot) delete adminStates[userId];
        return;
    }

    if (isCancelText(text)) {
        delete userStates[chatId];
        if (!adminBot) delete adminStates[userId];
        safeSend(chatId, t(chatId, 'cancelled'), { parse_mode: 'HTML', ...mainMenu(chatId) });
        return;
    }

    // В одноботовом режиме админские текстовые шаги обрабатываются здесь же.
    if (!adminBot && adminStates[userId] && await handleAdminState(bot, msg)) return;

    if (!userStates[chatId]) {
        const service = detectService(text);
        if (!service) return;
        userStates[chatId] = { step: 'collect', service: service };
    }

    const state = userStates[chatId];

    // =========================
    // ПРОМОКОД
    // =========================
    if (state.step === 'promo') {
        const code = text.toUpperCase().trim();
        const promos = loadPromos();
        const promo = promos[code];
        const expired = promo && promo.expires_at && new Date(promo.expires_at).getTime() < Date.now();
        const exhausted = promo && promo.max_uses && promo.uses >= promo.max_uses;
        if (promo && promo.active && !expired && !exhausted) {
            promos[code].uses++;
            savePromos(promos);
            setDiscount(userId, promo.discount, 'promo', code);
            safeSend(chatId, t(chatId, 'promoOk', { code: esc(code), discount: promos[code].discount }), { parse_mode: 'HTML', ...mainMenu(chatId) });
        } else {
            safeSend(chatId, t(chatId, 'promoNotFound'), { parse_mode: 'HTML', ...mainMenu(chatId) });
        }
        delete userStates[chatId];
        return;
    }

    // =========================
    // ПОДДЕРЖКА
    // =========================
    if (state.step === 'support_msg') {
        const tickets = loadTickets();
        const ticketId = genId();
        tickets.push({
            id: ticketId, userId, name: msg.from.first_name || 'Клиент',
            username: msg.from.username ? '@' + msg.from.username : 'без username',
            message: clampText(text, 2000), status: 'open', created: new Date().toISOString()
        });
        saveTickets(tickets);

        const adminText =
            '💬 <b>НОВОЕ СООБЩЕНИЕ В ПОДДЕРЖКУ #' + esc(ticketId) + '</b>\n\n' +
            '━━━━━━━━━━━━━━\n' +
            '👤 ' + esc(msg.from.first_name || 'Клиент') + '\n' +
            '📱 ' + esc(msg.from.username ? '@' + msg.from.username : 'без username') + '\n' +
            '🆔 <code>' + esc(userId) + '</code>\n' +
            '━━━━━━━━━━━━━━\n' +
            '📝 ' + esc(text);

        const keyboard = {
            inline_keyboard: [
                [{ text: '💬 Ответить', callback_data: 'reply_' + userId }],
                [{ text: '✅ Закрыть тикет', callback_data: 'ticket_close_' + ticketId }]
            ]
        };

        notifyAdmin(adminText, { parse_mode: 'HTML', reply_markup: keyboard });
        safeSend(chatId, t(chatId, 'supportSent'), { parse_mode: 'HTML', ...mainMenu(chatId) });
        delete userStates[chatId];
        return;
    }

    // =========================
    // ЗАЯВКА — СВОЕ ОПИСАНИЕ
    // =========================
    if (state.step === 'desc_custom') {
        state.desc = clampText(text, 1000);
        state.step = 'budget';
        safeSend(chatId, t(chatId, 'orderStep3'), { parse_mode: 'HTML', ...orderBudgetKeyboard() });
        return;
    }

    // =========================
    // КАЛЬКУЛЯТОР — ШАГ 1
    // =========================
    if (state.step === 'calc_type') {
        const type = text.toLowerCase().trim();
        const validTypes = ['сайт', 'бот', 'приложение', 'дизайн', 'site', 'bot', 'app', 'design'];
        if (!validTypes.includes(type)) {
            safeSend(chatId, '❌ Напиши: сайт / бот / приложение / дизайн');
            return;
        }
        state.calcType = type;
        state.step = 'calc_complexity';
        safeSend(chatId, t(chatId, 'calcStep2'), { parse_mode: 'HTML' });
        return;
    }

    // КАЛЬКУЛЯТОР — ШАГ 2
    if (state.step === 'calc_complexity') {
        const complexity = parseInt(text);
        if (![1, 2, 3].includes(complexity)) {
            safeSend(chatId, '❌ Напиши 1, 2 или 3');
            return;
        }
        state.calcComplexity = complexity;
        state.step = 'calc_urgent';
        safeSend(chatId, t(chatId, 'calcStep3'), { parse_mode: 'HTML' });
        return;
    }

    // КАЛЬКУЛЯТОР — ШАГ 3 (расчёт)
    if (state.step === 'calc_urgent') {
        const urgent = parseInt(text);
        if (![1, 2, 3].includes(urgent)) {
            safeSend(chatId, '❌ Напиши 1, 2 или 3');
            return;
        }
        sendCalcResult(chatId, state, urgent);
        return;
    }

    // =========================
    // ЗАЯВКА — УМНЫЙ СБОР ИЗ ТЕКСТА
    // =========================
    if (['service', 'desc', 'desc_custom', 'budget', 'contact', 'collect'].includes(state.step)) {
        fillOrderFromText(state, text);
        state.step = 'collect';
        const missing = missingOrderPrompt(state);
        if (missing) {
            safeSend(chatId, missing);
            return;
        }
        await finishOrder(chatId, userId, state, state.contact, msg.from.first_name, msg.from.username);
        return;
    }

});

// Отдельный админ-бот: текстовые шаги админов (ответ, рассылка, промокоды, админы).
if (adminBot) {
    adminBot.on('message', async (msg) => {
        if (!msg.from || !msg.text) return;
        if (msg.text.startsWith('/')) return; // команды обрабатываются в onText-хендлерах
        if (!isAdmin(msg.from.id)) return;
        if (adminStates[msg.from.id]) {
            await handleAdminState(adminBot, msg);
        }
    });
}

// =========================
// ОШИБКИ
// =========================

function bindErrorLogging(instance, label) {
    instance.on('polling_error', (error) => {
        console.log((label ? label + ' ' : '') + 'Polling error:', error.message);
    });
    instance.on('error', (error) => {
        console.log((label ? label + ' ' : '') + 'Bot error:', error.message);
    });
}

bindErrorLogging(bot, '');
if (adminBot) bindErrorLogging(adminBot, 'Admin bot:');

process.on('uncaughtException', (error) => {
    console.error('Критическая ошибка:', error);
});

process.on('unhandledRejection', (error) => {
    console.error('Unhandled rejection:', error);
});

// =========================
// ЗАПУСК И ОСТАНОВКА
// =========================

db.init()
    .then(() => console.log('Хранилище готово'))
    .catch((e) => console.error('Ошибка загрузки хранилища:', e.message))
    .finally(() => {
        bot.startPolling()
            .then(() => console.log('Polling запущен'))
            .catch((e) => console.error('Не удалось запустить polling:', e.message));

        if (adminBot) {
            adminBot.startPolling()
                .then(() => console.log('Admin polling запущен'))
                .catch((e) => console.error('Не удалось запустить admin polling:', e.message));
        }

        bot.getMe()
            .then((me) => {
                if (me && me.username) BOT_USERNAME = me.username;
            })
            .catch(() => {});

        if (adminBot) {
            adminBot.getMe()
                .then((me) => {
                    if (me && me.username) console.log('Админ-бот: @' + me.username);
                })
                .catch((e) => console.error('Не удалось получить данные админ-бота:', e.message));
        }
    });

let shuttingDown = false;
async function shutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log('Остановка (' + signal + ')...');
    try { await bot.stopPolling({ cancel: true }); } catch (e) { /* ignore */ }
    if (adminBot) {
        try { await adminBot.stopPolling({ cancel: true }); } catch (e) { /* ignore */ }
    }
    try { await db.flush(); } catch (e) { /* ignore */ }
    process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
