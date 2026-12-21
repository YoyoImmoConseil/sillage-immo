import "server-only";
import { serverEnv } from "@/lib/env/server";
import { isPublicAvailabilityStatus } from "@/lib/properties/canonical-types";
import { buildSelogerClassified, type SelogerClassifiedResult } from "@/lib/portals/seloger/classified";
import { loadPropertiesAndMedia, loadPublishedListings } from "@/services/portals/poliris-feed.service";
import { selogerSandbox, type SelogerResponse } from "./sandbox-client";

/** Plafond d'un envoi de test vers la Sandbox. */
export const SELOGER_SANDBOX_MAX_LISTINGS = 5;

const context = () => ({
  siteUrl: (serverEnv.PUBLIC_SITE_URL || "https://www.sillage-immo.com").replace(/\/+$/, ""),
  feeScaleUrl: serverEnv.AGENCY_FEE_SCALE_URL.trim() || null,
});

/** Annonces publiées sur le site, converties au format SeLoger (sans rien envoyer). */
export const buildSelogerClassifieds = async (listingIds: string[] = []) => {
  const listings = await loadPublishedListings(listingIds);
  const { properties, media } = await loadPropertiesAndMedia(
    Array.from(new Set(listings.map((listing) => listing.property_id)))
  );
  const results: SelogerClassifiedResult[] = [];
  for (const listing of listings) {
    const property = properties.get(listing.property_id);
    if (!property || !isPublicAvailabilityStatus(property.availability_status)) continue;
    results.push(
      buildSelogerClassified({ listing, property, media: media.get(property.id) ?? [], context: context() })
    );
  }
  return results;
};

/** Échantillon de test : la vente et la location complètes les plus récentes. */
export const pickSelogerSample = (results: SelogerClassifiedResult[]) => {
  const valid = results.filter((item) => item.errors.length === 0);
  return [valid.find((item) => item.businessType === "sale"), valid.find((item) => item.businessType === "rental")].filter(
    (item): item is SelogerClassifiedResult => Boolean(item)
  );
};

const classifiedIdOf = (response: SelogerResponse) => {
  const body = response.body as { classifiedId?: unknown; items?: Array<{ metaData?: { classifiedId?: unknown } }> } | null;
  if (typeof body?.classifiedId === "string") return body.classifiedId;
  const fromList = body?.items?.[0]?.metaData?.classifiedId;
  return typeof fromList === "string" ? fromList : null;
};

/**
 * Envoie (création, ou mise à jour si SeLoger connaît déjà l'annonce) vers la
 * Sandbox. Seules les annonces sans erreur partent.
 */
export const sendToSelogerSandbox = async (listingIds: string[]) => {
  const results = await buildSelogerClassifieds(listingIds);
  const outcomes = [];
  for (const result of results.slice(0, SELOGER_SANDBOX_MAX_LISTINGS)) {
    if (result.errors.length > 0) {
      outcomes.push({ listingId: result.listingId, reference: result.reference, sent: false, errors: result.errors });
      continue;
    }
    const existing = await selogerSandbox.findByEstateId(result.offererEstateId);
    const existingId = existing.ok ? classifiedIdOf(existing) : null;
    const response = existingId
      ? await selogerSandbox.update(existingId, result.payload)
      : await selogerSandbox.create(result.payload);
    outcomes.push({
      listingId: result.listingId,
      reference: result.reference,
      title: result.title,
      businessType: result.businessType,
      sent: response.ok,
      operation: existingId ? "update" : "create",
      classifiedId: classifiedIdOf(response) ?? existingId,
      response,
      warnings: result.warnings,
    });
  }
  return outcomes;
};
