-- =============================================================================
-- AERO-X1 Showcase — Supabase schema
-- Run this whole file once in Supabase Dashboard → SQL Editor → New query.
-- It is idempotent: re-running it updates policies and seed rows in place.
-- =============================================================================

create extension if not exists pgcrypto;

-- -----------------------------------------------------------------------------
-- 1. product_specs — the 3 hotspot annotations shown in the exploded view
-- -----------------------------------------------------------------------------
create table if not exists public.product_specs (
  id            uuid primary key default gen_random_uuid(),
  anchor        text not null unique
                check (anchor in ('lidar', 'battery', 'core')),
  title         text not null check (char_length(title) between 1 and 60),
  description   text not null check (char_length(description) between 1 and 240),
  metric_value  text not null check (char_length(metric_value) between 1 and 24),
  metric_label  text not null check (char_length(metric_label) between 1 and 32),
  sort_order    smallint not null default 0,
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

comment on table public.product_specs is
  'Spec callouts anchored to 3D sub-assemblies. anchor must be lidar, battery or core.';

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists product_specs_touch_updated_at on public.product_specs;
create trigger product_specs_touch_updated_at
  before update on public.product_specs
  for each row execute function public.touch_updated_at();

-- -----------------------------------------------------------------------------
-- 2. demo_requests — lead capture from the "Request Technical Demo" modal
-- -----------------------------------------------------------------------------
create table if not exists public.demo_requests (
  id            uuid primary key default gen_random_uuid(),
  name          text not null check (char_length(name) between 2 and 120),
  email         text not null check (
                  char_length(email) <= 254
                  and email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'
                ),
  company       text check (company is null or char_length(company) <= 160),
  project_type  text not null check (project_type in (
                  'Infrastructure Inspection',
                  'Industrial Facility Monitoring',
                  'Energy & Utilities',
                  'Research & Academia',
                  'Public Safety',
                  'Other'
                )),
  finish        text not null check (finish in (
                  'Stealth Matte Black',
                  'Raw Titanium',
                  'Solar Amber'
                )),
  message       text check (message is null or char_length(message) <= 1000),
  source        text not null default 'web-showcase' check (char_length(source) <= 40),
  created_at    timestamptz not null default now()
);

comment on table public.demo_requests is
  'Public write-only inbox for demo / consultation requests. Read it from the dashboard or with the service role key.';

create index if not exists demo_requests_created_at_idx
  on public.demo_requests (created_at desc);

-- -----------------------------------------------------------------------------
-- 3. Row Level Security
-- -----------------------------------------------------------------------------
alter table public.product_specs enable row level security;
alter table public.demo_requests enable row level security;

-- Public (anon + signed-in) may read active specs only.
drop policy if exists "Public can read active specs" on public.product_specs;
create policy "Public can read active specs"
  on public.product_specs
  for select
  to anon, authenticated
  using (is_active = true);

-- Public may submit demo requests, but never read, update or delete them.
drop policy if exists "Public can submit demo requests" on public.demo_requests;
create policy "Public can submit demo requests"
  on public.demo_requests
  for insert
  to anon, authenticated
  with check (source = 'web-showcase');

-- Table privileges: least privilege for the browser roles.
revoke all on public.product_specs from anon, authenticated;
revoke all on public.demo_requests from anon, authenticated;
grant select on public.product_specs to anon, authenticated;
grant insert (name, email, company, project_type, finish, message, source)
  on public.demo_requests to anon, authenticated;

-- -----------------------------------------------------------------------------
-- 4. Seed data
-- -----------------------------------------------------------------------------
insert into public.product_specs
  (anchor, title, description, metric_value, metric_label, sort_order)
values
  ('lidar',
   'Solid-State LiDAR Dome',
   '360° flash LiDAR fused with dual global-shutter cameras for centimetre-accurate mapping in GPS-denied spaces.',
   '±2 cm', 'Point accuracy', 1),
  ('core',
   'AI Compute Core',
   'Edge inference module running defect detection, SLAM and obstacle avoidance on-board with no cloud round-trip.',
   '275 TOPS', 'Edge inference', 2),
  ('battery',
   'Solid-State Power Cell',
   'Hot-swappable semi-solid-state pack with thermal isolation and a 1,500-cycle rated lifetime.',
   '52 min', 'Flight endurance', 3)
on conflict (anchor) do update set
  title        = excluded.title,
  description  = excluded.description,
  metric_value = excluded.metric_value,
  metric_label = excluded.metric_label,
  sort_order   = excluded.sort_order,
  is_active    = true;
