import "server-only";
import { serverEnv } from "@/lib/env/server";
import { isPublicAvailabilityStatus } from "@/lib/properties/canonical-types";
import { BIENICI_AGENCY_TECH_ID, adaptForBienici, buildBieniciAgencesCsv } from "@/lib/portals/bienici/feed";
import {
  BIENICI_ZIP_FIXED_DATE,
  findBlockingReasons,
  parseRecetteListingIds,
  sha256,
  type BieniciManifest,
  type BieniciSkipped,
} from "@/lib/portals/bienici/manifest";
import { serializePolirisFile } from "@/lib/portals/poliris/format";
import { buildPolirisListing, type PolirisListingResult } from "@/lib/portals/poliris/mapper";
import { buildZip } from "@/lib/portals/zip";
import { loadAllPublishedListings, loadPropertiesAndMedia } from "@/services/portals/poliris-feed.service";

export type BieniciFeed = {
  generatedAt: string;
  included: PolirisListingResult[];
  excluded: PolirisListingResult[];
  skipped: BieniciSkipped[];
  manifest: BieniciManifest;
  /** Vide = dépôt possible. */
  blockingReasons: string[];
  zip: Buffer;
};

const siteUrl = () => (serverEnv.PUBLIC_SITE_URL || "https://www.sillage-immo.com").replace(/\/+$/, "");

/**
 * Zip de RECETTE pour Bien'ici : uniquement les annonces listées dans
 * BIENICI_RECETTE_LISTING_IDS (5 au plus). Aucun repli sur l'ensemble des
 * annonces publiées : le flux complet n'existe pas encore (voir le rapport
 * d'audit, stratégie de bascule).
 */
export const buildBieniciFeed = async (): Promise<BieniciFeed> => {
  const expectedListingIds = parseRecetteListingIds(serverEnv.BIENICI_RECETTE_LISTING_IDS);
  const listings = await loadAllPublishedListings({ listingIds: expectedListingIds });
  const { properties, media } = await loadPropertiesAndMedia(
    Array.from(new Set(listings.map((listing) => listing.property_id)))
  );
  const included: PolirisListingResult[] = [];
  const excluded: PolirisListingResult[] = [];
  const skipped: BieniciSkipped[] = [];
  for (const listing of listings) {
    const property = properties.get(listing.property_id);
    if (!property) {
      skipped.push({ listingId: listing.id, propertyId: listing.property_id, reason: "bien introuvable" });
      continue;
    }
    if (!isPublicAvailabilityStatus(property.availability_status)) {
      skipped.push({
        listingId: listing.id,
        propertyId: property.id,
        reason: `disponibilité « ${property.availability_status ?? "vide"} » non publique`,
      });
      continue;
    }
    const result = adaptForBienici(
      buildPolirisListing({
        listing,
        property,
        media: media.get(property.id) ?? [],
        context: {
          agencyId: BIENICI_AGENCY_TECH_ID,
          siteUrl: siteUrl(),
          feeScaleUrl: serverEnv.AGENCY_FEE_SCALE_URL.trim() || null,
        },
      })
    );
    (result.errors.length > 0 ? excluded : included).push(result);
  }
  included.sort((a, b) => a.listingId.localeCompare(b.listingId));

  const agences = buildBieniciAgencesCsv({ siteUrl: siteUrl() });
  const annonces = serializePolirisFile(
    included.map((item) => item.fields),
    { trailingSeparator: false }
  );
  const zip = buildZip([
    { name: "agences.csv", content: agences, modifiedAt: BIENICI_ZIP_FIXED_DATE },
    { name: "annonces.csv", content: annonces, modifiedAt: BIENICI_ZIP_FIXED_DATE },
  ]);
  const manifest: BieniciManifest = {
    expectedListingIds,
    includedListingIds: included.map((item) => item.listingId.toLowerCase()),
    includedReferences: included.map((item) => item.reference),
    agencesSha256: sha256(agences),
    annoncesSha256: sha256(annonces),
    zipSha256: sha256(zip),
    zipBytes: zip.length,
  };
  const blockingReasons = findBlockingReasons({
    expectedListingIds,
    loadedListingIds: listings.map((listing) => listing.id.toLowerCase()),
    includedListingIds: manifest.includedListingIds,
    excluded: excluded.map((item) => ({ listingId: item.listingId.toLowerCase(), errors: item.errors })),
    skipped: skipped.map((item) => ({ ...item, listingId: item.listingId.toLowerCase() })),
  });
  return { generatedAt: new Date().toISOString(), included, excluded, skipped, manifest, blockingReasons, zip };
};
