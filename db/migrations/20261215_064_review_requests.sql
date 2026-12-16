-- Demandes d'avis Google (15/12/2026).
--
-- Principe posé par Yoann : toutes nos données doivent être pensées pour
-- être exploitées. Chaque événement qui justifie une demande d'avis (bail
-- signé, promesse, acte, visite avec compte rendu, avis de valeur) laisse
-- une ligne datée : qui, dans quel rôle, pour quel bien, avec quel
-- conseiller, à partir de quelle source.
--
-- 1. review_requests : une ligne par personne et par événement. La file
--    d'envoi (J0, J+3, J+7) lit cette table ; rien ne part tant que le
--    gabarit du contexte n'a pas été validé.
--    status : to_validate (rattrapage ou dossier notaire, attend une
--             validation humaine) · pending (prêt pour le J0) · sent
--             (séquence en cours) · clicked (a cliqué vers Google) ·
--             completed (3 mails sans clic) · excluded · unsubscribed ·
--             bounced
-- 2. review_exclusions : personnes à ne jamais solliciter, par adresse ou
--    par nom. Remplie depuis l'admin, jamais depuis le code (dépôt public).
-- 3. mynotary_signed_documents.buyer_contacts : acquéreurs et locataires,
--    jusqu'ici enfouis dans raw_payload.enrichment.buyerContacts.
-- 4. property_visits.report_first_recorded_at : date du premier compte
--    rendu de visite, posée une fois et jamais écrasée.

begin;

-- =====================================================================
-- 1. review_requests
-- =====================================================================
create table if not exists public.review_requests (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),

  context text not null,
  source_kind text not null,
  source_id text not null,
  event_at timestamptz not null,
  is_backfill boolean not null default false,

  role text not null,
  first_name text,
  last_name text,
  full_name text,
  email text not null,
  normalized_email text not null,
  phone text,
  is_company boolean not null default false,

  property_id uuid references public.properties (id) on delete set null,
  property_label text,

  advisor_email text,
  advisor_name text,
  sender_key text,

  status text not null default 'pending',
  exclude_reason text,
  sequence_step smallint not null default 0,
  sent_count integer not null default 0,
  first_sent_at timestamptz,
  last_sent_at timestamptz,
  next_send_at timestamptz,
  click_count integer not null default 0,
  first_clicked_at timestamptz,
  last_clicked_at timestamptz,
  unsubscribed_at timestamptz,
  validated_at timestamptz,
  validated_by uuid references public.admin_profiles (id) on delete set null,
  metadata jsonb not null default '{}'::jsonb,

  constraint review_requests_context_check check (
    context in (
      'bail', 'bail-proprietaire', 'estimation', 'visite',
      'promesse-vendeur', 'promesse-acquereur', 'acte-vendeur', 'acte-acquereur'
    )
  ),
  constraint review_requests_source_kind_check check (
    source_kind in ('mynotary_document', 'property_visit', 'property_status', 'valuation', 'transaction', 'manual')
  ),
  constraint review_requests_status_check check (
    status in ('to_validate', 'pending', 'sent', 'clicked', 'completed', 'excluded', 'unsubscribed', 'bounced')
  ),
  constraint review_requests_step_check check (sequence_step between 0 and 3)
);

-- Une même personne n'est enregistrée qu'une fois par événement et par contexte.
create unique index if not exists review_requests_source_email_idx
  on public.review_requests (context, source_kind, source_id, normalized_email);
create index if not exists review_requests_send_queue_idx
  on public.review_requests (status, next_send_at, event_at desc);
create index if not exists review_requests_email_idx
  on public.review_requests (normalized_email, created_at desc);
create index if not exists review_requests_property_idx
  on public.review_requests (property_id) where property_id is not null;

alter table public.review_requests enable row level security;
-- Accès serveur uniquement (clé service) : aucune politique publique.

create or replace function public.review_requests_touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists review_requests_touch_updated_at on public.review_requests;
create trigger review_requests_touch_updated_at
  before update on public.review_requests
  for each row execute function public.review_requests_touch_updated_at();

-- =====================================================================
-- 2. review_exclusions
-- =====================================================================
create table if not exists public.review_exclusions (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  normalized_email text,
  name_pattern text,
  note text,
  created_by uuid references public.admin_profiles (id) on delete set null,
  constraint review_exclusions_target_check check (
    normalized_email is not null or name_pattern is not null
  )
);

create unique index if not exists review_exclusions_email_idx
  on public.review_exclusions (normalized_email) where normalized_email is not null;
create unique index if not exists review_exclusions_name_idx
  on public.review_exclusions (lower(name_pattern)) where name_pattern is not null;

alter table public.review_exclusions enable row level security;
-- Accès serveur uniquement (clé service) : aucune politique publique.

-- =====================================================================
-- 3. mynotary_signed_documents.buyer_contacts
-- =====================================================================
alter table public.mynotary_signed_documents
  add column if not exists buyer_contacts jsonb not null default '[]'::jsonb;

comment on column public.mynotary_signed_documents.buyer_contacts is
  'Parties côté acquéreur ou locataire (OFFRANT, ACQUEREUR, LOCATAIRE, '
  'PRENEUR…), même forme que seller_contacts. Donnée personnelle : accès '
  'serveur uniquement.';

-- Reprise de ce qui est déjà stocké dans raw_payload (aucun appel MyNotary).
update public.mynotary_signed_documents
set buyer_contacts = raw_payload -> 'enrichment' -> 'buyerContacts'
where buyer_contacts = '[]'::jsonb
  and jsonb_typeof(raw_payload -> 'enrichment' -> 'buyerContacts') = 'array'
  and jsonb_array_length(raw_payload -> 'enrichment' -> 'buyerContacts') > 0;

-- =====================================================================
-- 4. property_visits.report_first_recorded_at
-- =====================================================================
alter table public.property_visits
  add column if not exists report_first_recorded_at timestamptz;

comment on column public.property_visits.report_first_recorded_at is
  'Date à laquelle un compte rendu de visite (feedback SweepBright) a été '
  'reçu pour la première fois. Posée une seule fois, jamais écrasée par '
  'les événements suivants.';

-- Les visites qui portent déjà un compte rendu : on date au dernier
-- événement connu, faute de mieux.
update public.property_visits
set report_first_recorded_at = coalesce(occurred_at, updated_at)
where report_first_recorded_at is null
  and (
    feedback_outcome is not null
    or feedback_rating is not null
    or nullif(btrim(feedback_comment_public), '') is not null
    or nullif(btrim(feedback_comment_internal), '') is not null
  );

commit;
