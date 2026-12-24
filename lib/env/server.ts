import "server-only";
import { publicEnv } from "./public";

const requireServerEnv = (key: string): string => {
  const value = process.env[key];
  if (!value) {
    throw new Error(`Missing server env var: ${key}`);
  }
  return value;
};

export const serverEnv = {
  ...publicEnv,
  SUPABASE_SERVICE_ROLE_KEY: requireServerEnv("SUPABASE_SERVICE_ROLE_KEY"),
  ADMIN_API_KEY: requireServerEnv("ADMIN_API_KEY"),
  DOMAIN_EVENTS_CRON_SECRET: process.env.DOMAIN_EVENTS_CRON_SECRET ?? "",
  /** Secret lu par Vercel pour signer les appels de cron (Bearer). */
  CRON_SECRET: process.env.CRON_SECRET ?? "",
  SWEEPBRIGHT_API_BASE_URL:
    process.env.SWEEPBRIGHT_API_BASE_URL ?? "https://website.sweepbright.com/api",
  SWEEPBRIGHT_API_VERSION: process.env.SWEEPBRIGHT_API_VERSION ?? "20241030",
  SWEEPBRIGHT_CLIENT_ID: process.env.SWEEPBRIGHT_CLIENT_ID ?? "",
  SWEEPBRIGHT_CLIENT_SECRET: process.env.SWEEPBRIGHT_CLIENT_SECRET ?? "",
  SWEEPBRIGHT_MEDIA_BUCKET: process.env.SWEEPBRIGHT_MEDIA_BUCKET ?? "property-media-cache",
  SWEEPBRIGHT_ZAPIER_WEBHOOK_SECRET: process.env.SWEEPBRIGHT_ZAPIER_WEBHOOK_SECRET ?? "",
  PUBLIC_SITE_URL: process.env.PUBLIC_SITE_URL ?? "",
  // Flux Poliris lu par Figaro Immobilier (mode Pull, ticket #RFI-5236).
  // MODE : "off" (défaut, la route répond 404) ou "test" (5 annonces au plus).
  // Tant que SweepBright diffuse sur Figaro, aucun mode complet n'existe :
  // deux sources sur le même identifiant agence feraient des doublons, et le
  // mode « annule et remplace » du portail supprimerait les annonces de l'autre.
  FIGARO_FEED_MODE: process.env.FIGARO_FEED_MODE ?? "off",
  FIGARO_FEED_TOKEN: process.env.FIGARO_FEED_TOKEN ?? "",
  FIGARO_AGENCY_ID: process.env.FIGARO_AGENCY_ID ?? "",
  /** Identifiants d'annonces (property_listings.id) du fichier de test, séparés par des virgules. */
  FIGARO_FEED_TEST_LISTING_IDS: process.env.FIGARO_FEED_TEST_LISTING_IDS ?? "",
  // API SeLoger Classifieds V4, Sandbox seulement (voir
  // services/portals/seloger/sandbox-client.ts). Identifiants reçus de
  // SeLoger le 21/12/2026, saisis par Yoann dans Vercel (type Secret).
  SELOGER_CLIENT_ID: process.env.SELOGER_CLIENT_ID ?? "",
  SELOGER_CLIENT_SECRET: process.env.SELOGER_CLIENT_SECRET ?? "",
  /** Identifiant agence SeLoger (intermediary_id). */
  SELOGER_INTERMEDIARY_ID: process.env.SELOGER_INTERMEDIARY_ID ?? "RC-1932450",
  // Flux Bien'ici (zip Poliris déposé sur leur FTP simple, ticket ## 566164 ##).
  // MODE : "off" (défaut, aucun dépôt) ou "recette" (pré-production privée de
  // Bien'ici). Le passage en production se fait chez Bien'ici sur notre GO,
  // sur le même FTP : aucun mode « production » n'existe ici tant que
  // SweepBright diffuse sur Bien'ici.
  BIENICI_FEED_MODE: process.env.BIENICI_FEED_MODE ?? "off",
  BIENICI_FTP_HOST: process.env.BIENICI_FTP_HOST ?? "ftp.bienici.com",
  BIENICI_FTP_USER: process.env.BIENICI_FTP_USER ?? "",
  BIENICI_FTP_PASSWORD: process.env.BIENICI_FTP_PASSWORD ?? "",
  /** Annonces de recette (identifiants property_listings, 5 au plus, séparés par des virgules). */
  BIENICI_RECETTE_LISTING_IDS: process.env.BIENICI_RECETTE_LISTING_IDS ?? "",
  /** "true" seulement après confirmation écrite de Bien'ici que le compte est isolé de la production. */
  BIENICI_ACCOUNT_CONFIRMED: process.env.BIENICI_ACCOUNT_CONFIRMED ?? "",
  /** URL du barème d'honoraires de l'agence (champ Poliris 307). */
  AGENCY_FEE_SCALE_URL: process.env.AGENCY_FEE_SCALE_URL ?? "",
  // 32+ random chars used by lib/ai/anonymous-session to sign the
  // sillage_ai_session cookie. Optional in dev (a fallback is used);
  // REQUIRED in production — anonymous-session.ts throws when missing.
  SILLAGE_AI_SESSION_SECRET: process.env.SILLAGE_AI_SESSION_SECRET ?? "",
  // MyNotary public-API integration (phase 1: inbound only).
  // API_KEY: application token (x-api-key header on every call).
  // ORGANIZATION_ID: returned by POST /clients via
  //   `npm run mynotary:link-organization` — stored once and reused.
  // WEBHOOK_AUTH_HEADER / WEBHOOK_AUTH_VALUE: secret pair used by
  //   /api/webhooks/mynotary to authenticate inbound webhook calls.
  MYNOTARY_API_KEY: process.env.MYNOTARY_API_KEY ?? "",
  // Defaults to production. Set this to the preprod URL
  // (`https://api-preprod.mynotary.fr/api/v1`) on Vercel preview to
  // hit the MyNotary staging environment with the preprod x-api-key.
  MYNOTARY_API_BASE_URL:
    process.env.MYNOTARY_API_BASE_URL ?? "https://api.mynotary.fr/api/v1",
  MYNOTARY_ORGANIZATION_ID: process.env.MYNOTARY_ORGANIZATION_ID ?? "",
  MYNOTARY_WEBHOOK_AUTH_HEADER:
    process.env.MYNOTARY_WEBHOOK_AUTH_HEADER ?? "x-mynotary-secret",
  MYNOTARY_WEBHOOK_AUTH_VALUE: process.env.MYNOTARY_WEBHOOK_AUTH_VALUE ?? "",
  // Supabase Storage bucket used to archive the signed PDFs that
  // MyNotary delivers via the `signature_completed` webhook
  // (`files[].url`). Lazily created by migration 038.
  MYNOTARY_ARCHIVE_BUCKET:
    process.env.MYNOTARY_ARCHIVE_BUCKET ?? "mynotary-archives",
} as const;
