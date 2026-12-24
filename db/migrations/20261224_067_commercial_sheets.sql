-- Fiche commerciale — lot 4 : archivage des fiches générées.
--
-- Chaque clic sur « Générer la fiche commerciale » produit un PDF A4 déposé
-- dans le bucket privé `commercial-sheets` et une ligne `commercial_sheets`
-- qui garde la trace : qui l'a émise, quand, pour quel bien, avec quel contenu
-- (instantané JSON : prix, mentions légales, DPE, contact, URL du QR).
--
-- RLS activée sans policy : accès `service_role` uniquement. Les liens de
-- téléchargement sont des URL signées (7 jours dans le mail, 1 heure dans
-- l'admin) générées côté serveur. Même modèle que la fiche vitrine (058).

begin;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'commercial-sheets',
  'commercial-sheets',
  false,
  20 * 1024 * 1024,
  array['application/pdf']::text[]
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

do $$
begin
  if not exists (
    select 1
    from pg_policies
    where schemaname = 'storage'
      and tablename = 'objects'
      and policyname = 'commercial_sheets_service_role_rw'
  ) then
    execute $POLICY$
      create policy commercial_sheets_service_role_rw
        on storage.objects
        for all
        to service_role
        using (bucket_id = 'commercial-sheets')
        with check (bucket_id = 'commercial-sheets');
    $POLICY$;
  end if;
end$$;

create table if not exists public.commercial_sheets (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  property_id uuid not null references public.properties(id) on delete cascade,
  storage_bucket text not null default 'commercial-sheets',
  storage_path text not null,
  file_name text not null,
  file_size integer not null,
  -- Instantané du contenu imprimé (CommercialSheetContent), contact compris.
  content jsonb not null default '{}'::jsonb,
  warnings text[] not null default '{}'::text[],
  -- Statut SweepBright du bien au moment du rendu.
  availability_status text,
  -- E-mail du collaborateur connecté qui a émis la fiche.
  generated_by text,
  email_sent_to text,
  email_error text
);

create index if not exists idx_commercial_sheets_property_created
  on public.commercial_sheets (property_id, created_at desc);

alter table public.commercial_sheets enable row level security;
revoke all on public.commercial_sheets from anon, authenticated;

comment on table public.commercial_sheets is
  'Fiches commerciales A4 générées par le site : fichier dans le bucket commercial-sheets + instantané du contenu.';

commit;
