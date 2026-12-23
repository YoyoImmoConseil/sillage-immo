import "server-only";
import { serverEnv } from "@/lib/env/server";
import { isPublicAvailabilityStatus } from "@/lib/properties/canonical-types";
import { BIENICI_AGENCY_TECH_ID, adaptForBienici, buildBieniciAgencesCsv } from "@/lib/portals/bienici/feed";
import { serializePolirisFile } from "@/lib/portals/poliris/format";
import { buildPolirisListing, type PolirisListingResult } from "@/lib/portals/poliris/mapper";
import { buildZip } from "@/lib/portals/zip";
import { loadPropertiesAndMedia, loadPublishedListings } from "@/services/portals/poliris-feed.service";

export type BieniciFeed = {
  generatedAt: string;
  included: PolirisListingResult[];
  excluded: PolirisListingResult[];
  zip: Buffer;
};

const siteUrl = () => (serverEnv.PUBLIC_SITE_URL || "https://www.sillage-immo.com").replace(/\/+$/, "");

/**
 * Zip complet pour Bien'ici : toutes les annonces publiées sur le site qui
 * passent les contrôles (« annule et remplace » : une annonce absente du zip
 * est retirée chez Bien'ici).
 */
export const buildBieniciFeed = async (): Promise<BieniciFeed> => {
  const listings = await loadPublishedListings([]);
  const { properties, media } = await loadPropertiesAndMedia(
    Array.from(new Set(listings.map((listing) => listing.property_id)))
  );
  const included: PolirisListingResult[] = [];
  const excluded: PolirisListingResult[] = [];
  for (const listing of listings) {
    const property = properties.get(listing.property_id);
    if (!property || !isPublicAvailabilityStatus(property.availability_status)) continue;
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
  const generatedAt = new Date();
  const zip = buildZip([
    { name: "agences.csv", content: buildBieniciAgencesCsv({ siteUrl: siteUrl() }), modifiedAt: generatedAt },
    {
      name: "annonces.csv",
      content: serializePolirisFile(
        included.map((item) => item.fields),
        { trailingSeparator: false }
      ),
      modifiedAt: generatedAt,
    },
  ]);
  return { generatedAt: generatedAt.toISOString(), included, excluded, zip };
};
