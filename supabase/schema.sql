-- RISA Sponsorship Growth Center: one table holds every record (source rows + app rows).
-- Run this once in Supabase: Dashboard → SQL Editor → New query → paste → Run.
create table if not exists public.records (
  pk          text primary key,          -- e.g. "interactions:12", "tasks:TK001"
  tbl         text not null,             -- logical table name
  origin      text not null default 'seed' check (origin in ('seed','user','ai')),
  data        jsonb not null,
  updated_at  timestamptz not null default now()
);
create index if not exists records_tbl_idx on public.records (tbl);

create or replace function public.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;
drop trigger if exists records_touch on public.records;
create trigger records_touch before update on public.records for each row execute function public.touch_updated_at();

-- Demo access: the app uses the public "anon" key, so allow read/write for anon.
-- This is fine for a demo with synthetic data. For real data, add Supabase Auth and tighten these policies.
alter table public.records enable row level security;
drop policy if exists "demo read"   on public.records;
drop policy if exists "demo insert" on public.records;
drop policy if exists "demo update" on public.records;
drop policy if exists "demo delete" on public.records;
create policy "demo read"   on public.records for select using (true);
create policy "demo insert" on public.records for insert with check (true);
create policy "demo update" on public.records for update using (true) with check (true);
create policy "demo delete" on public.records for delete using (true);
