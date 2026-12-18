require('dotenv').config();

const { createClient } = require('@supabase/supabase-js');

const URL = process.env.SUPABASE_URL;
const KEY = process.env.SUPABASE_KEY;

let sb = null;
if (URL && KEY) {
    sb = createClient(URL, KEY, { auth: { persistSession: false, autoRefreshToken: false } });
}

// Локальный кэш: бот работает синхронно, запись в Supabase идёт в фоне.
const cache = {};

// Очередь записи по каждому ключу, чтобы upsert'ы не обгоняли друг друга.
const queues = {};

function delay(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

async function upsertWithRetry(key, data, attempts = 3) {
    for (let attempt = 1; attempt <= attempts; attempt++) {
        try {
            const { error } = await sb.from('sm_bot_kv').upsert(
                { key, data, updated_at: new Date().toISOString() },
                { onConflict: 'key' }
            );
            if (!error) return true;
            console.log('Supabase save error (' + attempt + '/' + attempts + '):', error.message);
        } catch (e) {
            console.log('Supabase save exception (' + attempt + '/' + attempts + '):', e.message);
        }
        if (attempt < attempts) await delay(500 * attempt);
    }
    return false;
}

async function init() {
    if (!sb) {
        console.log('SUPABASE_URL/KEY не заданы — данные только в памяти');
        return;
    }
    const { data, error } = await sb.from('sm_bot_kv').select('key,data');
    if (error) throw new Error(error.message);
    for (const row of data || []) cache[row.key] = row.data;
    console.log('Загружено ключей из Supabase:', Object.keys(cache).length);
}

function loadJson(file) {
    return Object.prototype.hasOwnProperty.call(cache, file) ? cache[file] : null;
}

function saveJson(file, data) {
    cache[file] = data;
    if (!sb) return Promise.resolve();

    const previous = queues[file] || Promise.resolve();
    const next = previous
        .catch(() => {})
        .then(() => upsertWithRetry(file, data))
        .catch((e) => console.log('Supabase save error:', e.message));

    queues[file] = next;
    return next;
}

// Дождаться завершения всех отложенных записей (нужно при остановке процесса).
async function flush() {
    await Promise.allSettled(Object.values(queues));
}

module.exports = { init, loadJson, saveJson, flush };
