import "server-only";

import type { ReviewParty } from "@/lib/reviews/model";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { captureReviewRequestsFromMyNotaryDocument } from "./review-request-capture.service";

/**
 * Rattrapage (décision de Yoann, 15/12/2026) : tous les baux et promesses
 * signés dans MyNotary sur les 12 derniers mois laissent une ligne par
 * personne dans review_requests, à l'état « à valider ». Rien ne part sans
 * validation humaine, ligne par ligne ou en lot, depuis l'admin.
 *
 * Idempotent : la capture ignore ce qui est déjà enregistré, donc relancer le
 * rattrapage n'ajoute que les contrats arrivés entre-temps.
 */

export const REVIEW_BACKFILL_MONTHS = 12;

export type ReviewBackfillSummary = {
  contracts: number;
  contractsWithoutContacts: number;
  inserted: number;
  excluded: number;
  alreadyKnown: number;
  failed: number;
};

const asParties = (value: unknown): ReviewParty[] => (Array.isArray(value) ? (value as ReviewParty[]) : []);

export const backfillReviewRequestsFromMyNotary = async (input: { now?: Date; months?: number } = {}): Promise<ReviewBackfillSummary> => {
  const now = input.now ?? new Date();
  const since = new Date(now);
  since.setUTCMonth(since.getUTCMonth() - (input.months ?? REVIEW_BACKFILL_MONTHS));

  const { data, error } = await supabaseAdmin
    .from("mynotary_signed_documents")
    .select("id, contract_kind, signed_at, seller_contacts, buyer_contacts, matched_property_id, mynotary_operation_id, raw_payload")
    .in("contract_kind", ["lease", "preliminary_sale"])
    .is("deleted_at", null)
    .gte("signed_at", since.toISOString())
    .order("signed_at", { ascending: true });
  if (error) throw new Error(`mynotary_signed_documents: ${error.message}`);

  const summary: ReviewBackfillSummary = { contracts: 0, contractsWithoutContacts: 0, inserted: 0, excluded: 0, alreadyKnown: 0, failed: 0 };
  for (const document of data ?? []) {
    summary.contracts += 1;
    const sellerContacts = asParties(document.seller_contacts);
    const buyerContacts = asParties(document.buyer_contacts);
    if (sellerContacts.length === 0 && buyerContacts.length === 0) {
      summary.contractsWithoutContacts += 1;
      continue;
    }
    const enrichment = (document.raw_payload as { enrichment?: { propertyAddress?: unknown } } | null)?.enrichment;
    const propertyAddress = typeof enrichment?.propertyAddress === "string" ? enrichment.propertyAddress : null;
    try {
      const result = await captureReviewRequestsFromMyNotaryDocument({
        documentId: document.id,
        contractKind: document.contract_kind,
        signedAt: document.signed_at,
        sellerContacts,
        buyerContacts,
        propertyId: document.matched_property_id,
        propertyAddress,
        mynotaryOperationId: document.mynotary_operation_id,
        requireValidation: true,
        now,
      });
      summary.inserted += result.inserted;
      summary.excluded += result.excluded;
      summary.alreadyKnown += result.alreadyKnown;
    } catch (captureError) {
      summary.failed += 1;
      console.warn("[reviews] backfill capture failed", document.id, captureError instanceof Error ? captureError.message : captureError);
    }
  }
  return summary;
};

/**
 * Décision humaine sur des lignes « à valider » : `validate` les ouvre à
 * l'envoi (état pending), `exclude` les écarte. Ne touche que les lignes
 * encore à valider, pour ne jamais rouvrir une séquence déjà partie.
 */
export const decideReviewRequests = async (input: {
  ids: readonly string[];
  decision: "validate" | "exclude";
  adminProfileId: string | null;
  now?: Date;
}): Promise<number> => {
  if (input.ids.length === 0) return 0;
  const now = (input.now ?? new Date()).toISOString();
  const patch =
    input.decision === "validate"
      ? { status: "pending" as const, validated_at: now, validated_by: input.adminProfileId, next_send_at: null }
      : { status: "excluded" as const, exclude_reason: "ecarte_a_la_validation", validated_at: now, validated_by: input.adminProfileId, next_send_at: null };
  const { data, error } = await supabaseAdmin
    .from("review_requests")
    .update(patch)
    .in("id", [...input.ids])
    .eq("status", "to_validate")
    .select("id");
  if (error) throw new Error(`review_requests: ${error.message}`);
  return data?.length ?? 0;
};
