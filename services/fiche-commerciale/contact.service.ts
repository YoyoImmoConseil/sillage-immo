import "server-only";
import type { SheetContact } from "@/lib/fiche-commerciale/content";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { formatPhoneDisplay, normalizeCardSlug, normalizePhoneE164, slugifyFirstName } from "@/lib/team/card";
import { parseAdminProfileMetadata } from "@/services/admin/admin-profile-metadata";
import type { AdminProfileSnapshot } from "@/types/domain/admin";

/**
 * Contact imprimé sur la fiche : le collaborateur connecté. Son identifiant est
 * celui de sa carte de visite (choisi, sinon dérivé du prénom), sans qu'une
 * carte désactivée empêche de reconnaître ses fiches.
 */
export const resolveSheetContact = async (profile: AdminProfileSnapshot | null): Promise<SheetContact> => {
  if (!profile) return { name: "Sillage Immo", mobile: null, email: null, slug: null };
  const { data, error } = await supabaseAdmin
    .from("admin_profiles")
    .select("metadata")
    .eq("id", profile.id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  const metadata = parseAdminProfileMetadata(data?.metadata);
  const e164 = normalizePhoneE164(profile.phone);
  const name = [profile.firstName, profile.lastName].filter(Boolean).join(" ").trim() || profile.fullName?.trim();
  return {
    name: name || "Sillage Immo",
    mobile: e164 ? formatPhoneDisplay(e164) : null,
    email: profile.email,
    slug: normalizeCardSlug(metadata.cardSlug) ?? slugifyFirstName(profile.firstName),
  };
};
