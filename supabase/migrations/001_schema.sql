-- Run once in the Supabase SQL editor. Table names start with wb_ so this app can share
-- a Supabase project with other apps without clashing.

-- One row per landing page. The agents keep the plan, assets, design and files here.
create table if not exists public.wb_sites (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  name text not null,
  slug text not null,
  status text not null default 'building',
  step text not null default 'plan',
  visitor text,
  intake jsonb not null default '{}'::jsonb,
  plan jsonb,
  assets jsonb,
  design jsonb,
  form jsonb,
  files jsonb not null default '{}'::jsonb,
  review jsonb,
  pending_fixes jsonb,
  review_rounds int not null default 0,
  model_reviewed boolean not null default false,
  change_request jsonb,
  events jsonb not null default '[]'::jsonb,
  models jsonb not null default '{}'::jsonb,
  stages jsonb not null default '{}'::jsonb,
  seed int not null default 0,
  preview_rev int not null default 0,
  inbox_key text not null,
  git_epoch text,
  runner_state jsonb not null default '{}'::jsonb,
  built_hash text,
  built_at timestamptz,
  live_url text,
  deployments jsonb not null default '[]'::jsonb,
  dist jsonb,
  featured boolean not null default false,
  error text,
  lease_until timestamptz
);
create index if not exists wb_sites_visitor_idx on public.wb_sites (visitor, created_at desc);
create index if not exists wb_sites_created_idx on public.wb_sites (created_at desc);
create index if not exists wb_sites_featured_idx on public.wb_sites (featured) where featured;

-- A copy of the files at each approved stage, with the git commit that saved it.
create table if not exists public.wb_versions (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  site_id uuid not null references public.wb_sites (id) on delete cascade,
  label text not null,
  stage text,
  files jsonb not null,
  files_hash text,
  commit_hash text,
  git_epoch text
);
create index if not exists wb_versions_site_idx on public.wb_versions (site_id, created_at desc);

-- Every command the execution agent asked to run, with the user's answer and the output.
create table if not exists public.wb_commands (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  site_id uuid not null references public.wb_sites (id) on delete cascade,
  kind text not null,
  requested_by text not null,
  title text not null,
  reason text,
  explanation text not null,
  risk text not null,
  display text not null,
  steps jsonb not null,
  args jsonb not null default '{}'::jsonb,
  follow_up jsonb,
  folder text,
  status text not null default 'pending',
  decided_at timestamptz,
  started_at timestamptz,
  finished_at timestamptz,
  exit_code int,
  output text
);
create index if not exists wb_commands_site_idx on public.wb_commands (site_id, created_at);

-- Contact form messages, from the preview and from published sites.
create table if not exists public.wb_messages (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  site_id uuid not null references public.wb_sites (id) on delete cascade,
  source text not null default 'live',
  fields jsonb not null
);
create index if not exists wb_messages_site_idx on public.wb_messages (site_id, created_at desc);

-- Only the server talks to the database, with the secret key. The browser never does.
alter table public.wb_sites enable row level security;
alter table public.wb_versions enable row level security;
alter table public.wb_commands enable row level security;
alter table public.wb_messages enable row level security;

-- Supabase no longer gives the API access to new tables by default.
grant usage on schema public to service_role;
grant select, insert, update, delete on table public.wb_sites, public.wb_versions, public.wb_commands, public.wb_messages to service_role;
