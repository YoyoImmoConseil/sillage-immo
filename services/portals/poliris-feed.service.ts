import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { isPublicAvailabilityStatus } from "@/lib/properties/canonical-types";
import { buildPolirisListing, type PolirisContext, type PolirisListingResult } from "@/lib/portals/poliris/mapper";
import { serializePolirisFile } from "@/lib/portals/poliris/format";
import { buildZip } from "@/lib/portals/zip";
import type { Database } from "@/types/db/supabase";

type ListingRow = Database["public"]["Tables"]["property_listings"]["Row"];
type PropertyRow = Database["public"]["Tables"]["properties"]["Row"];
type MediaRow = Database["public"]["Tables"]["property_media"]["Row"];

/** Plafond du fichier de test demandé par Figaro (1 à 5 annonces). */
export const POLIRIS_TEST_MAX_LISTINGS = 5;

export type PolirisFeed = {
  agencyId: string;
  mode: "test";
  generatedAt: string;
  included: PolirisListingResult[];
  excluded: PolirisListingResult[];
  csv: string;
};

export const loadPublishedListings = async (listingIds: string[]) => {
  let query = supabaseAdmin
    .from("property_listings")
    .select("*")
    .eq("is_published", true)
    .eq("publication_status", "active")
    .order("updated_at", { ascending: false });
  if (listingIds.length > 0) query = query.in("id", listingIds);
  const { data, error } = await query.limit(200);
  if (error) throw new Error(error.message);
  return (data ?? []) as ListingRow[];
};

/**
 * Lecture complète et paginée des annonces publiées, avec comptage exact :
 * si le nombre de lignes lues ne correspond pas au comptage, on refuse
 * (jamais de flux tronqué en silence, contrairement à loadPublishedListings).
 */
export const loadAllPublishedListings = async (options: { listingIds?: string[]; pageSize?: number } = {}) => {
  const pageSize = options.pageSize ?? 100;
  const rows: ListingRow[] = [];
  let expected: number | null = null;
  for (let page = 0; ; page += 1) {
    let query = supabaseAdmin
      .from("property_listings")
      .select("*", { count: "exact" })
      .eq("is_published", true)
      .eq("publication_status", "active");
    if (options.listingIds && options.listingIds.length > 0) query = query.in("id", options.listingIds);
    const { data, error, count } = await query.order("id", { ascending: true }).range(page * pageSize, page * pageSize + pageSize - 1);
    if (error) throw new Error(error.message);
    if (typeof count !== "number") throw new Error("Comptage des annonces indisponible : lecture refusée.");
    if (expected === null) expected = count;
    else if (expected !== count) throw new Error("Les annonces ont changé pendant la lecture : recommencer.");
    const batch = (data ?? []) as ListingRow[];
    rows.push(...batch);
    if (batch.length < pageSize || rows.length >= expected) break;
  }
  if (rows.length !== expected) {
    throw new Error(`Lecture incomplète des annonces : ${rows.length} lues pour ${expected} attendues.`);
  }
  if (new Set(rows.map((row) => row.id)).size !== rows.length) throw new Error("Annonce lue deux fois : lecture refusée.");
  return rows;
};

export const loadPropertiesAndMedia = async (propertyIds: string[]) => {
  if (propertyIds.length === 0) return { properties: new Map<string, PropertyRow>(), media: new Map<string, MediaRow[]>() };
  const [propertiesResult, mediaResult] = await Promise.all([
    supabaseAdmin.from("properties").select("*").in("id", propertyIds),
    supabaseAdmin.from("property_media").select("*").in("property_id", propertyIds).order("ordinal", { ascending: true }),
  ]);
  if (propertiesResult.error) throw new Error(propertiesResult.error.message);
  if (mediaResult.error) throw new Error(mediaResult.error.message);
  const properties = new Map<string, PropertyRow>();
  for (const row of (propertiesResult.data ?? []) as PropertyRow[]) properties.set(row.id, row);
  const media = new Map<string, MediaRow[]>();
  for (const row of (mediaResult.data ?? []) as MediaRow[]) {
    const bucket = media.get(row.property_id) ?? [];
    bucket.push(row);
    media.set(row.property_id, bucket);
  }
  return { properties, media };
};

/**
 * Le fichier de test doit montrer les deux cas (vente et location) : on
 * alterne les deux types, du plus récent au plus ancien, jusqu'au plafond.
 */
export const pickTestSample = <T extends { businessType: string; result: PolirisListingResult }>(
  items: T[],
  max: number
) => {
  const sales = items.filter((item) => item.businessType !== "rental");
  const rentals = items.filter((item) => item.businessType === "rental");
  const picked: PolirisListingResult[] = [];
  for (let i = 0; picked.length < max && (i < sales.length || i < rentals.length); i += 1) {
    if (i < sales.length && picked.length < max) picked.push(sales[i].result);
    if (i < rentals.length && picked.length < max) picked.push(rentals[i].result);
  }
  return picked;
};

/**
 * Fichier de test Poliris : au plus 5 annonces publiées sur le site, choisies
 * par identifiant (FIGARO_FEED_TEST_LISTING_IDS) ou, à défaut, les plus
 * récentes qui passent les contrôles obligatoires. Rien ici ne produit le
 * flux complet : voir FIGARO_FEED_MODE dans lib/env/server.ts.
 */
export const buildPolirisTestFeed = async (input: {
  context: PolirisContext;
  listingIds: string[];
}): Promise<PolirisFeed> => {
  const listings = await loadPublishedListings(input.listingIds);
  const { properties, media } = await loadPropertiesAndMedia(
    Array.from(new Set(listings.map((listing) => listing.property_id)))
  );

  const valid: Array<{ result: PolirisListingResult; businessType: string }> = [];
  const excluded: PolirisListingResult[] = [];
  for (const listing of listings) {
    const property = properties.get(listing.property_id);
    if (!property || !isPublicAvailabilityStatus(property.availability_status)) continue;
    const result = buildPolirisListing({
      listing,
      property,
      media: media.get(property.id) ?? [],
      context: input.context,
    });
    if (result.errors.length > 0) excluded.push(result);
    else valid.push({ result, businessType: listing.business_type });
  }
  const included = pickTestSample(valid, POLIRIS_TEST_MAX_LISTINGS);

  return {
    agencyId: input.context.agencyId,
    mode: "test",
    generatedAt: new Date().toISOString(),
    included,
    excluded,
    csv: serializePolirisFile(included.map((item) => item.fields)),
  };
};

export const buildPolirisZip = (feed: PolirisFeed) =>
  buildZip([{ name: "Annonces.csv", content: feed.csv, modifiedAt: new Date(feed.generatedAt) }]);
