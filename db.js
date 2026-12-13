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
    if (!sb) return;
    sb.from('sm_bot_kv')
        .upsert({ key: file, data: data, updated_at: new Date().toISOString() }, { onConflict: 'key' })
        .then(({ error }) => { if (error) console.log('Supabase save error:', error.message); })
        .catch((e) => console.log('Supabase save error:', e.message));
}

module.exports = { init, loadJson, saveJson };
