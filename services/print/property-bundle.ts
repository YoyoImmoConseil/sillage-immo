import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import type { Database } from "@/types/db/supabase";

type PropertyRow = Database["public"]["Tables"]["properties"]["Row"];
type ListingRow = Database["public"]["Tables"]["property_listings"]["Row"];
export type PrintMediaRow = Pick<
  Database["public"]["Tables"]["property_media"]["Row"],
  "remote_media_id" | "kind" | "ordinal" | "cached_url" | "remote_url"
>;

/** Bien, annonce et photos (ordre SweepBright) nécessaires à un support imprimé. */
export const loadPrintProperty = async (propertyId: string) => {
  const [{ data: property, error: propertyError }, { data: listing, error: listingError }, { data: media, error: mediaError }] =
    await Promise.all([
      supabaseAdmin.from("properties").select("*").eq("id", propertyId).maybeSingle(),
      supabaseAdmin.from("property_listings").select("*").eq("property_id", propertyId).maybeSingle(),
      supabaseAdmin
        .from("property_media")
        .select("remote_media_id, kind, ordinal, cached_url, remote_url")
        .eq("property_id", propertyId)
        .eq("kind", "image")
        .order("ordinal", { ascending: true }),
    ]);
  if (propertyError) throw new Error(propertyError.message);
  if (listingError) throw new Error(listingError.message);
  if (mediaError) throw new Error(mediaError.message);
  return {
    property: (property as PropertyRow | null) ?? null,
    listing: (listing as ListingRow | null) ?? null,
    media: ((media ?? []) as PrintMediaRow[]).filter((row) => row.cached_url || row.remote_url),
  };
};

export const printMediaUrl = (row: PrintMediaRow | null | undefined) => row?.cached_url ?? row?.remote_url ?? null;
