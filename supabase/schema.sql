-- Solo_Men Studios Bot: минимальная схема для Supabase.
-- Выполни этот SQL в Supabase SQL Editor (проект "Solo Men Studios").

create table if not exists public.sm_bot_kv (
  key text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now()
);

-- RLS можно оставить включённым: service_role key обходит политики.
-- Если используешь anon key, добавь политику ниже (раскомментируй):
-- create policy "allow anon bot kv" on public.sm_bot_kv
--   for all using (true) with check (true);

comment on table public.sm_bot_kv is 'Хранилище состояния бота Solo_Men Studios';
