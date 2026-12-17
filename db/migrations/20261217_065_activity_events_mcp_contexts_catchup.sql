-- 20261217_065_activity_events_mcp_contexts_catchup.sql
--
-- Rattrapage : ces objets existent en production (immoconseilnice) mais
-- n'avaient aucun fichier de migration dans le dépôt. Leur définition a été
-- relevée en lecture seule sur la production le 17/12/2026, pour que la
-- structure soit reproductible (préproduction, base locale).
--
--   - public.activity_events (+ index, clé étrangère, RLS, règle de lecture)
--   - public.mcp_contexts    (+ index, déclencheur updated_at, RLS, règle de lecture)
--   - public.set_updated_at()
--   - contrainte d'unicité admin_profiles.auth_user_id
--   - dossier de stockage property-media-cache public, comme en production
--
-- Les deux règles de lecture « tout utilisateur connecté » sont reprises telles
-- qu'en production pour rester fidèle ; elles sont trop larges (un client
-- connecté à son espace est aussi « authenticated ») et seront resserrées au
-- chantier C du lot 0B.
--
-- Rejouable sans dégât. Sans effet sur la production, où tout existe déjà.

begin;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $function$
begin
  new.updated_at = now();
  return new;
end;
$function$;

create table if not exists public.activity_events (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  actor_user_id uuid references auth.users(id) on delete set null,
  event_type text not null,
  source text not null default 'site',
  entity_type text,
  entity_id uuid,
  external_id text,
  payload jsonb not null default '{}'::jsonb
);

create index if not exists idx_activity_events_created_at on public.activity_events (created_at desc);
create index if not exists idx_activity_events_type on public.activity_events (event_type);
create index if not exists idx_activity_events_entity on public.activity_events (entity_type, entity_id);

alter table public.activity_events enable row level security;

drop policy if exists activity_events_select_authenticated on public.activity_events;
create policy activity_events_select_authenticated
  on public.activity_events
  for select
  to authenticated
  using (true);

create table if not exists public.mcp_contexts (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  entity_type text not null,
  entity_id uuid,
  external_id text,
  tags text[] not null default '{}'::text[],
  summary text,
  context jsonb not null default '{}'::jsonb
);

create index if not exists idx_mcp_contexts_entity on public.mcp_contexts (entity_type, entity_id);
create index if not exists idx_mcp_contexts_external on public.mcp_contexts (entity_type, external_id);

alter table public.mcp_contexts enable row level security;

drop policy if exists mcp_contexts_select_authenticated on public.mcp_contexts;
create policy mcp_contexts_select_authenticated
  on public.mcp_contexts
  for select
  to authenticated
  using (true);

drop trigger if exists trg_mcp_contexts_updated_at on public.mcp_contexts;
create trigger trg_mcp_contexts_updated_at
  before update on public.mcp_contexts
  for each row execute function public.set_updated_at();

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'admin_profiles_auth_user_id_key'
  ) then
    alter table public.admin_profiles
      add constraint admin_profiles_auth_user_id_key unique (auth_user_id);
  end if;
end;
$$;

update storage.buckets set public = true where id = 'property-media-cache' and public is distinct from true;

commit;
