-- Fiche commerciale — lot 2 : « L'avis de votre conseiller Sillage ».
--
-- Texte court rédigé dans l'admin, imprimé sur la fiche A4. Comme les champs
-- `vitrine_*` (migration 056), il vit dans des colonnes que la synchronisation
-- SweepBright n'écrit pas : une resynchronisation ne peut pas l'effacer. Un
-- test verrouille ce contrat côté code. La longueur maximale (350 caractères)
-- est contrôlée côté service, pour pouvoir évoluer sans migration.

begin;

alter table public.properties
  add column if not exists commercial_advice text,
  add column if not exists commercial_advice_updated_at timestamptz,
  add column if not exists commercial_advice_updated_by text;

comment on column public.properties.commercial_advice is
  'Fiche commerciale : avis du conseiller rédigé à la main (350 caractères max). Jamais alimenté par SweepBright.';
comment on column public.properties.commercial_advice_updated_at is
  'Fiche commerciale : dernière modification de l''avis du conseiller.';
comment on column public.properties.commercial_advice_updated_by is
  'Fiche commerciale : e-mail du collaborateur ayant modifié l''avis en dernier.';

commit;
