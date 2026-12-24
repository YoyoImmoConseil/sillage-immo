import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { isPublicAvailabilityStatus } from "@/lib/properties/canonical-types";
import { isBuyerFeeSale } from "@/lib/properties/sale-fees";
import type { Database } from "@/types/db/supabase";

type PropertyListingRow = Database["public"]["Tables"]["property_listings"]["Row"];

/**
 * Garde commune à toutes les alertes acquéreurs : relit l'état du moment et ne
 * rend que les annonces publiées, actives, au statut public et conformes au
 * barème. À appeler juste avant chaque envoi. Une erreur de lecture remonte :
 * sans certitude, rien ne part.
 */
export const loadAlertableListings = async (listingIds: string[]): Promise<Map<string, PropertyListingRow>> => {
  if (listingIds.length === 0) return new Map();
  const { data: listingsData, error: listingsError } = await supabaseAdmin
    .from("property_listings")
    .select("*")
    .in("id", listingIds)
    .eq("is_published", true)
    .eq("publication_status", "active");
  if (listingsError) throw new Error(listingsError.message);
  const listings = (listingsData ?? []) as PropertyListingRow[];
  if (listings.length === 0) return new Map();

  const { data: properties, error: propertiesError } = await supabaseAdmin
    .from("properties")
    .select("id, availability_status, negotiation, raw_payload")
    .in("id", Array.from(new Set(listings.map((row) => row.property_id))));
  if (propertiesError) throw new Error(propertiesError.message);
  const allowed = new Set(
    (properties ?? [])
      .filter(
        (row) =>
          isPublicAvailabilityStatus(row.availability_status) && !isBuyerFeeSale(row.raw_payload, row.negotiation)
      )
      .map((row) => row.id)
  );
  return new Map(listings.filter((row) => allowed.has(row.property_id)).map((row) => [row.id, row]));
};
