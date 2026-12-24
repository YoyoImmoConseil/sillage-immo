import "server-only";
import { readAdvisorSlug } from "@/lib/fiche-commerciale/advisor";
import type { AppLocale } from "@/lib/i18n/config";
import { normalizeCardSlug } from "@/lib/team/card";
import { listPublicTeamMembers, type PublicTeamMember } from "@/services/home/team.service";

/**
 * Collaborateur désigné par le QR d'une fiche commerciale. Compte actif et
 * visible sur le site exigé ; une carte de visite désactivée ne retire pas
 * l'attribution. Sans correspondance, ou en cas d'erreur, `null` : la page
 * garde le négociateur de l'annonce et la demande n'est attribuée à personne.
 */
export const findSheetAdvisor = async (
  slug: string | string[] | null | undefined,
  locale: AppLocale = "fr"
): Promise<PublicTeamMember | null> => {
  const normalized = readAdvisorSlug(slug);
  if (!normalized) return null;
  try {
    const members = await listPublicTeamMembers(locale);
    return members.find((member) => normalizeCardSlug(member.cardSlug) === normalized) ?? null;
  } catch (error) {
    console.error("[fiche-commerciale] advisor lookup failed", error);
    return null;
  }
};
