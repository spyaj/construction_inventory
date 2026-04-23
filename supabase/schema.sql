-- Run this in Supabase SQL editor
-- 1) Enable extension for UUID generation
create extension if not exists pgcrypto;

-- 2) Materials master table
create table if not exists public.materials (
  id text primary key,
  name text not null,
  category text not null,
  minimum_stock numeric not null default 0,
  preferred_supplier text not null default '',
  created_at timestamptz not null default now()
);

-- 3) Ledger entries (incoming/outgoing)
create table if not exists public.ledger_entries (
  id uuid primary key default gen_random_uuid(),
  material_id text not null references public.materials(id) on delete restrict,
  movement_type text not null,
  quantity numeric not null check (quantity > 0),
  unit text not null,
  item_spec text,
  zone text not null,
  note text,
  bill_image_url text,
  created_by text not null,
  idempotency_key text not null unique,
  created_at timestamptz not null default now()
);

create index if not exists idx_ledger_material_id on public.ledger_entries(material_id);
create index if not exists idx_ledger_created_at on public.ledger_entries(created_at desc);
create index if not exists idx_ledger_movement_type on public.ledger_entries(movement_type);

-- 4) Optional RLS (server role key bypasses RLS anyway)
alter table public.materials enable row level security;
alter table public.ledger_entries enable row level security;

-- Keep read policies open for quick MVP testing
create policy if not exists "allow read materials" on public.materials for select using (true);
create policy if not exists "allow read ledger" on public.ledger_entries for select using (true);
