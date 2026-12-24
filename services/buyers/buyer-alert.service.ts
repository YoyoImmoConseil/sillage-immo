import "server-only";

import crypto from "crypto";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { sendBuyerAlertEmail, sendBuyerPriceDropEmail } from "@/lib/email/buyer-alert";
import type { AppLocale } from "@/lib/i18n/config";
import { localizePath } from "@/lib/i18n/routing";
import { loadAlertableListings } from "./alertable-listings.service";
import type { RecomputeNewMatch } from "./buyer-matching.service";
import { ALERT_SCORE_THRESHOLD, isLeadEligibleForAlerts } from "@/lib/buyers/match-scoring";
import type { Database } from "@/types/db/supabase";

type BuyerLeadRow = Database["public"]["Tables"]["buyer_leads"]["Row"];
type BuyerSearchProfileRow = Database["public"]["Tables"]["buyer_search_profiles"]["Row"];
type PropertyListingRow = Database["public"]["Tables"]["property_listings"]["Row"];
type ClientProjectRow = Database["public"]["Tables"]["client_projects"]["Row"];


const getAlertSecret = () => {
  const secret = process.env.BUYER_ALERT_HMAC_SECRET?.trim();
  if (secret) return secret;
  if (process.env.NODE_ENV === "production") {
    throw new Error("Missing server env var: BUYER_ALERT_HMAC_SECRET");
  }
  return "dev-only-buyer-alert-secret";
};

const getPublicBaseUrl = () => (process.env.PUBLIC_SITE_URL ?? "").replace(/\/$/, "");

export const signUnsubscribeToken = (clientProjectId: string) => {
  const secret = getAlertSecret();
  return crypto.createHmac("sha256", secret).update(clientProjectId).digest("hex");
};

export const verifyUnsubscribeToken = (clientProjectId: string, token: string) => {
  try {
    const expected = signUnsubscribeToken(clientProjectId);
    const expectedBuf = Buffer.from(expected, "hex");
    const providedBuf = Buffer.from(token, "hex");
    if (expectedBuf.length !== providedBuf.length) return false;
    return crypto.timingSafeEqual(expectedBuf, providedBuf);
  } catch {
    return false;
  }
};

const buildUnsubscribeUrl = (clientProjectId: string, locale: AppLocale) => {
  const base = getPublicBaseUrl();
  const token = signUnsubscribeToken(clientProjectId);
  const params = new URLSearchParams({ projectId: clientProjectId, token });
  if (locale) params.set("locale", locale);
  return `${base}/api/buyer-searches/unsubscribe?${params.toString()}`;
};

const buildSearchUrl = (clientProjectId: string, locale: AppLocale) => {
  const base = getPublicBaseUrl();
  const path = localizePath(`/espace-client/recherches/${clientProjectId}`, locale);
  return `${base}${path}`;
};

const resolveLocale = (value: string | null | undefined): AppLocale => {
  const allowed: AppLocale[] = ["fr", "en", "es", "ru"];
  if (value && (allowed as string[]).includes(value)) return value as AppLocale;
  return "fr";
};

const buildSearchLabel = (
  profile: BuyerSearchProfileRow,
  project: ClientProjectRow | null
) => {
  if (project?.title) return project.title;
  const parts: string[] = [];
  if (profile.business_type === "rental") parts.push("Location");
  else parts.push("Achat");
  if ((profile.cities ?? []).length > 0) parts.push((profile.cities ?? []).join(", "));
  else if (profile.location_text) parts.push(profile.location_text);
  return parts.join(" · ");
};

const splitFirstName = (fullName: string | null) => {
  if (!fullName) return null;
  const trimmed = fullName.trim();
  if (!trimmed) return null;
  return trimmed.split(/\s+/)[0] ?? null;
};

/**
 * Réserve la correspondance avant l'envoi : la mise à jour ne touche la ligne
 * que si personne ne l'a déjà notifiée, donc deux traitements simultanés
 * n'envoient qu'un mail. Le prix mémorisé sert de référence à « Nouveau prix ».
 */
const claimFirstAlert = async (matchId: string, priceAmount: number | null, nowIso: string) => {
  const { data, error } = await supabaseAdmin
    .from("buyer_property_matches")
    .update({ notified_at: nowIso, notified_price_amount: priceAmount, updated_at: nowIso })
    .eq("id", matchId)
    .is("notified_at", null)
    .select("id");
  if (error) throw new Error(error.message);
  return (data ?? []).length > 0;
};

const releaseFirstAlerts = async (matchIds: string[]) => {
  const { error } = await supabaseAdmin
    .from("buyer_property_matches")
    .update({ notified_at: null, notified_price_amount: null, updated_at: new Date().toISOString() })
    .in("id", matchIds);
  if (error) console.error("[buyer-alert] release failed", error.message);
};

/** Même réservation pour « Nouveau prix », sur le dernier prix notifié. */
const movePriceNotified = async (
  matchId: string,
  from: number | null,
  to: { notified_price_amount: number | null; price_notified_at: string | null }
) => {
  const update = supabaseAdmin
    .from("buyer_property_matches")
    .update({ ...to, updated_at: new Date().toISOString() })
    .eq("id", matchId);
  const { data, error } = await (
    from === null ? update.is("notified_price_amount", null) : update.eq("notified_price_amount", from)
  ).select("id");
  if (error) throw new Error(error.message);
  return (data ?? []).length > 0;
};

/**
 * Envoie l'alerte « nouveaux biens pour votre recherche » pour des
 * correspondances jamais notifiées dont le score atteint le seuil (les
 * `alertCandidates` d'un recalcul). Garde-fous : recherche active, adresse
 * présente, et consentement (adresse vérifiée, ou contact venu des formulaires
 * du site / saisi par l'équipe — voir `isLeadEligibleForAlerts`).
 * `notified_at` est posé après envoi : une correspondance n'est alertée qu'une fois.
 */
export const processBuyerAlerts = async (
  candidates: RecomputeNewMatch[]
): Promise<{ notifiedCount: number; skippedCount: number }> => {
  const eligible = candidates.filter((match) => match.score >= ALERT_SCORE_THRESHOLD);
  if (eligible.length === 0) {
    return { notifiedCount: 0, skippedCount: 0 };
  }

  const profileIds = Array.from(new Set(eligible.map((match) => match.buyerSearchProfileId)));
  const { data: profilesData, error: profilesError } = await supabaseAdmin
    .from("buyer_search_profiles")
    .select("*")
    .in("id", profileIds);
  if (profilesError) throw new Error(profilesError.message);
  const profilesById = new Map<string, BuyerSearchProfileRow>(
    ((profilesData ?? []) as BuyerSearchProfileRow[]).map((row) => [row.id, row])
  );

  const clientProjectIds = Array.from(
    new Set(
      ((profilesData ?? []) as BuyerSearchProfileRow[])
        .map((row) => row.client_project_id)
        .filter((value): value is string => Boolean(value))
    )
  );
  let projectsById = new Map<string, ClientProjectRow>();
  if (clientProjectIds.length > 0) {
    const { data: projectsData, error: projectsError } = await supabaseAdmin
      .from("client_projects")
      .select("*")
      .in("id", clientProjectIds);
    if (projectsError) throw new Error(projectsError.message);
    projectsById = new Map(
      ((projectsData ?? []) as ClientProjectRow[]).map((row) => [row.id, row])
    );
  }

  const buyerLeadIds = Array.from(new Set(eligible.map((match) => match.buyerLeadId)));
  const { data: leadsData, error: leadsError } = await supabaseAdmin
    .from("buyer_leads")
    .select("*")
    .in("id", buyerLeadIds);
  if (leadsError) throw new Error(leadsError.message);
  const leadsById = new Map<string, BuyerLeadRow>(
    ((leadsData ?? []) as BuyerLeadRow[]).map((row) => [row.id, row])
  );

  const listingIds = Array.from(new Set(eligible.map((match) => match.propertyListingId)));
  const listingsById = await loadAlertableListings(listingIds);

  // Photo principale : la copie Supabase de la première image du carrousel
  // (URL stable, un mail s'ouvre des jours plus tard) ; à défaut la couverture
  // de l'annonce.
  const propertyIds = Array.from(new Set(Array.from(listingsById.values(), (row) => row.property_id)));
  const coverByPropertyId = new Map<string, string>();
  if (propertyIds.length > 0) {
    const { data: mediaData, error: mediaError } = await supabaseAdmin
      .from("property_media")
      .select("property_id, kind, ordinal, cached_url, remote_url")
      .in("property_id", propertyIds)
      .eq("kind", "image")
      .order("ordinal", { ascending: true });
    if (mediaError) throw new Error(mediaError.message);
    for (const row of mediaData ?? []) {
      if (coverByPropertyId.has(row.property_id)) continue;
      const url = row.cached_url ?? row.remote_url;
      if (url) coverByPropertyId.set(row.property_id, url);
    }
  }

  const byProfile = new Map<string, RecomputeNewMatch[]>();
  for (const match of eligible) {
    const bucket = byProfile.get(match.buyerSearchProfileId);
    if (bucket) bucket.push(match);
    else byProfile.set(match.buyerSearchProfileId, [match]);
  }

  let notifiedCount = 0;
  let skippedCount = 0;
  const nowIso = new Date().toISOString();

  for (const [profileId, matches] of byProfile.entries()) {
    const profile = profilesById.get(profileId);
    if (!profile || profile.status !== "active") {
      skippedCount += matches.length;
      continue;
    }

    const lead = leadsById.get(profile.buyer_lead_id);
    if (!lead || !isLeadEligibleForAlerts(lead)) {
      skippedCount += matches.length;
      continue;
    }

    const project = profile.client_project_id
      ? (projectsById.get(profile.client_project_id) ?? null)
      : null;
    const clientProjectId = profile.client_project_id ?? project?.id;
    if (!clientProjectId) {
      skippedCount += matches.length;
      continue;
    }

    const locale = resolveLocale(null);

    try {
      // Dernier contrôle avant envoi : un bien dépublié depuis la sélection sort du mail.
      const currentListings = await loadAlertableListings(matches.map((match) => match.propertyListingId));
      const claimed: Array<{ match: RecomputeNewMatch; listing: PropertyListingRow }> = [];
      for (const match of matches) {
        const listing = currentListings.get(match.propertyListingId);
        if (listing && (await claimFirstAlert(match.matchId, listing.price_amount, nowIso))) {
          claimed.push({ match, listing });
        }
      }
      skippedCount += matches.length - claimed.length;
      if (claimed.length === 0) continue;

      let sent = false;
      try {
        const result = await sendBuyerAlertEmail({
          to: lead.email,
          locale,
          firstName: splitFirstName(lead.full_name),
          matches: claimed.map(({ listing }) => ({
            title: listing.title,
            city: listing.city,
            propertyType: listing.property_type,
            priceAmount: listing.price_amount,
            canonicalPath: listing.canonical_path,
            coverImageUrl: coverByPropertyId.get(listing.property_id) ?? listing.cover_image_url ?? null,
          })),
          searchLabel: buildSearchLabel(profile, project),
          searchUrl: buildSearchUrl(clientProjectId, locale),
          unsubscribeUrl: buildUnsubscribeUrl(clientProjectId, locale),
        });
        sent = "sent" in result && result.sent;
      } finally {
        if (!sent) await releaseFirstAlerts(claimed.map(({ match }) => match.matchId));
      }
      if (sent) notifiedCount += claimed.length;
      else skippedCount += claimed.length;
    } catch (error) {
      console.error("[buyer-alert] send failed", error);
      skippedCount += matches.length;
    }
  }

  return { notifiedCount, skippedCount };
};

/**
 * Baisse de prix : mail « Nouveau prix » aux acquéreurs qui avaient déjà reçu
 * ce bien (notified_at posé) à un prix supérieur au prix actif, une seule fois
 * par baisse (notified_price_amount mis à jour après envoi). Les
 * correspondances encore en base sont celles que le recalcul vient de retenir
 * (score ≥ seuil) : un acquéreur sorti de la cible n'est pas prévenu.
 */
export const processPriceDropAlerts = async (input: {
  propertyListingId: string;
  previousPrice: number;
  currentPrice: number;
}): Promise<{ notifiedCount: number; skippedCount: number }> => {
  if (!(input.currentPrice < input.previousPrice)) return { notifiedCount: 0, skippedCount: 0 };

  const listing = (await loadAlertableListings([input.propertyListingId])).get(input.propertyListingId) ?? null;
  if (!listing || typeof listing.price_amount !== "number") return { notifiedCount: 0, skippedCount: 0 };

  const { data: matchesData, error: matchesError } = await supabaseAdmin
    .from("buyer_property_matches")
    .select("id, buyer_lead_id, buyer_search_profile_id, notified_at, notified_price_amount, price_notified_at")
    .eq("property_listing_id", listing.id)
    .not("notified_at", "is", null);
  if (matchesError) throw new Error(matchesError.message);
  const due = (matchesData ?? []).filter((row) => {
    // Avant la migration 060 le prix mémorisé peut manquer : on prend alors
    // l'ancien prix transmis par la synchro comme référence.
    const reference = typeof row.notified_price_amount === "number" ? row.notified_price_amount : input.previousPrice;
    return listing.price_amount !== null && listing.price_amount < reference;
  });
  if (due.length === 0) return { notifiedCount: 0, skippedCount: 0 };

  const profileIds = Array.from(new Set(due.map((row) => row.buyer_search_profile_id)));
  const { data: profilesData, error: profilesError } = await supabaseAdmin
    .from("buyer_search_profiles")
    .select("*")
    .in("id", profileIds);
  if (profilesError) throw new Error(profilesError.message);
  const profilesById = new Map(((profilesData ?? []) as BuyerSearchProfileRow[]).map((row) => [row.id, row]));

  const projectIds = Array.from(
    new Set(
      ((profilesData ?? []) as BuyerSearchProfileRow[])
        .map((row) => row.client_project_id)
        .filter((value): value is string => Boolean(value))
    )
  );
  let projectsById = new Map<string, ClientProjectRow>();
  if (projectIds.length > 0) {
    const { data: projectsData, error: projectsError } = await supabaseAdmin
      .from("client_projects")
      .select("*")
      .in("id", projectIds);
    if (projectsError) throw new Error(projectsError.message);
    projectsById = new Map(((projectsData ?? []) as ClientProjectRow[]).map((row) => [row.id, row]));
  }

  const leadIds = Array.from(new Set(due.map((row) => row.buyer_lead_id)));
  const { data: leadsData, error: leadsError } = await supabaseAdmin
    .from("buyer_leads")
    .select("*")
    .in("id", leadIds);
  if (leadsError) throw new Error(leadsError.message);
  const leadsById = new Map(((leadsData ?? []) as BuyerLeadRow[]).map((row) => [row.id, row]));

  const { data: mediaData } = await supabaseAdmin
    .from("property_media")
    .select("cached_url, remote_url")
    .eq("property_id", listing.property_id)
    .eq("kind", "image")
    .order("ordinal", { ascending: true })
    .limit(1);
  const coverImageUrl = mediaData?.[0]?.cached_url ?? mediaData?.[0]?.remote_url ?? listing.cover_image_url ?? null;

  let notifiedCount = 0;
  let skippedCount = 0;
  const nowIso = new Date().toISOString();
  for (const row of due) {
    const profile = profilesById.get(row.buyer_search_profile_id);
    const lead = leadsById.get(row.buyer_lead_id);
    if (!profile || profile.status !== "active" || !lead || !isLeadEligibleForAlerts(lead)) {
      skippedCount += 1;
      continue;
    }
    const project = profile.client_project_id ? (projectsById.get(profile.client_project_id) ?? null) : null;
    const clientProjectId = profile.client_project_id ?? project?.id;
    if (!clientProjectId) {
      skippedCount += 1;
      continue;
    }
    const locale = resolveLocale(null);
    const previousPriceAmount =
      typeof row.notified_price_amount === "number" ? row.notified_price_amount : input.previousPrice;
    try {
      // Dernier contrôle avant envoi : annonce toujours éligible et prix toujours en baisse.
      const current = (await loadAlertableListings([listing.id])).get(listing.id);
      const currentPrice = current?.price_amount;
      if (!current || typeof currentPrice !== "number" || currentPrice >= previousPriceAmount) {
        skippedCount += 1;
        continue;
      }
      const claimed = await movePriceNotified(row.id, row.notified_price_amount, {
        notified_price_amount: currentPrice,
        price_notified_at: nowIso,
      });
      if (!claimed) {
        skippedCount += 1;
        continue;
      }

      let sent = false;
      try {
        const result = await sendBuyerPriceDropEmail({
          to: lead.email,
          locale,
          firstName: splitFirstName(lead.full_name),
          match: {
            title: current.title,
            city: current.city,
            propertyType: current.property_type,
            priceAmount: currentPrice,
            canonicalPath: current.canonical_path,
            coverImageUrl,
            previousPriceAmount,
          },
          searchLabel: buildSearchLabel(profile, project),
          searchUrl: buildSearchUrl(clientProjectId, locale),
          unsubscribeUrl: buildUnsubscribeUrl(clientProjectId, locale),
        });
        sent = "sent" in result && result.sent;
      } finally {
        if (!sent) {
          await movePriceNotified(row.id, currentPrice, {
            notified_price_amount: row.notified_price_amount,
            price_notified_at: row.price_notified_at,
          });
        }
      }
      if (sent) notifiedCount += 1;
      else skippedCount += 1;
    } catch (error) {
      console.error("[buyer-alert] price drop send failed", error);
      skippedCount += 1;
    }
  }

  return { notifiedCount, skippedCount };
};

export const pauseBuyerSearchByUnsubscribe = async (clientProjectId: string) => {
  const nowIso = new Date().toISOString();
  const { error: profileError } = await supabaseAdmin
    .from("buyer_search_profiles")
    .update({ status: "paused", updated_at: nowIso })
    .eq("client_project_id", clientProjectId);
  if (profileError) throw new Error(profileError.message);
  return true;
};
