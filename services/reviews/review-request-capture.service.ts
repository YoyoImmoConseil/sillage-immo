import "server-only";

import {
  buildReviewExclusionList,
  cooldownExclusionReason,
  isLiveReviewEvent,
  personExclusionReason,
  reviewCandidateFromValuation,
  reviewNotBeforeForEstimation,
  SWEEPBRIGHT_ESTIMATION_STATUS,
  reviewCandidateFromVisit,
  reviewCandidatesFromMyNotary,
  type ReviewCandidate,
  type ReviewExclusionList,
  type ReviewParty,
  type ReviewSourceKind,
  type ReviewStatus,
} from "@/lib/reviews/model";
import { supabaseAdmin } from "@/lib/supabase/admin";

/**
 * Capture des demandes d'avis Google au fil de l'eau.
 *
 * Chaque événement déclencheur (bail ou promesse signés dans MyNotary,
 * compte rendu de visite, avis de valeur) laisse une ligne par personne dans
 * `review_requests`. Cette capture n'envoie rien : la file d'envoi lit la
 * table, et seulement pour les gabarits validés.
 *
 * - Événement récent : statut `pending` (prêt pour le J0).
 * - Événement ancien (rattrapage) : statut `to_validate`, une personne valide.
 * - Personne exclue (confrère, liste nominative, séquence déjà reçue dans
 *   l'année) : la ligne est quand même écrite, en `excluded` avec son motif,
 *   pour que l'historique reste complet.
 *
 * Idempotent : rejouer le même événement ne crée pas de doublon et ne touche
 * pas aux lignes existantes.
 */

export type CaptureReviewRequestsInput = {
  sourceKind: ReviewSourceKind;
  sourceId: string;
  eventAt: string;
  candidates: ReviewCandidate[];
  propertyId: string | null;
  propertyLabel?: string | null;
  advisor?: { email: string | null; name: string | null } | null;
  /** Forcer la validation humaine même pour un événement récent (dossiers notaire). */
  requireValidation?: boolean;
  metadata?: Record<string, unknown>;
  /** Pas de premier mail avant cette date. */
  notBefore?: Date | null;
  now?: Date;
};

export type CaptureReviewRequestsResult = {
  inserted: number;
  excluded: number;
  alreadyKnown: number;
};

const EMPTY_RESULT: CaptureReviewRequestsResult = { inserted: 0, excluded: 0, alreadyKnown: 0 };

export const loadReviewExclusions = async (): Promise<ReviewExclusionList> => {
  const { data, error } = await supabaseAdmin.from("review_exclusions").select("normalized_email, name_pattern");
  if (error) throw new Error(`review_exclusions: ${error.message}`);
  return buildReviewExclusionList(data ?? []);
};

const asString = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value.trim() : null);

/** Adresse lisible et conseiller du bien, d'après la fiche SweepBright synchronisée. */
const loadPropertyContext = async (
  propertyId: string
): Promise<{ label: string | null; advisor: { email: string | null; name: string | null } | null }> => {
  const { data } = await supabaseAdmin
    .from("properties")
    .select("formatted_address, street_number, street, postal_code, city, negotiator")
    .eq("id", propertyId)
    .maybeSingle();
  if (!data) return { label: null, advisor: null };
  const street = [data.street_number, data.street].filter(Boolean).join(" ");
  const label = data.formatted_address ?? ([street, [data.postal_code, data.city].filter(Boolean).join(" ")].filter(Boolean).join(", ") || null);
  const negotiator = (data.negotiator ?? {}) as Record<string, unknown>;
  const name =
    asString(negotiator.name) ??
    ([asString(negotiator.first_name) ?? asString(negotiator.firstName), asString(negotiator.last_name) ?? asString(negotiator.lastName)]
      .filter(Boolean)
      .join(" ") || null);
  const email = asString(negotiator.email);
  return { label, advisor: email || name ? { email, name } : null };
};

export const captureReviewRequests = async (input: CaptureReviewRequestsInput): Promise<CaptureReviewRequestsResult> => {
  if (input.candidates.length === 0) return EMPTY_RESULT;
  const now = input.now ?? new Date();
  const eventAt = new Date(input.eventAt);
  if (Number.isNaN(eventAt.getTime())) throw new Error("review_requests: date d'événement invalide.");

  const emails = Array.from(new Set(input.candidates.map((candidate) => candidate.normalizedEmail)));
  const [exclusions, existingResult, propertyContext] = await Promise.all([
    loadReviewExclusions(),
    supabaseAdmin
      .from("review_requests")
      .select("normalized_email, status, created_at, context, source_kind, source_id")
      .in("normalized_email", emails),
    input.propertyId ? loadPropertyContext(input.propertyId) : Promise.resolve({ label: null, advisor: null }),
  ]);
  if (existingResult.error) throw new Error(`review_requests: ${existingResult.error.message}`);
  const existing = existingResult.data ?? [];

  const live = isLiveReviewEvent(eventAt, now);
  const advisor = input.advisor ?? propertyContext.advisor;
  const result = { ...EMPTY_RESULT };
  // Une même adresse peut figurer dans deux contextes du même événement
  // (rare) : la première ligne ouvre la séquence, la suivante est exclue.
  const openedInThisBatch = new Set<string>();
  const rows = [];

  for (const candidate of input.candidates) {
    const history = existing.filter((row) => row.normalized_email === candidate.normalizedEmail);
    const alreadyKnown = history.some(
      (row) => row.context === candidate.context && row.source_kind === input.sourceKind && row.source_id === input.sourceId
    );
    if (alreadyKnown) {
      result.alreadyKnown += 1;
      continue;
    }

    const excludeReason =
      personExclusionReason(candidate, exclusions) ??
      cooldownExclusionReason(history, now) ??
      (openedInThisBatch.has(candidate.normalizedEmail) ? "sequence_deja_recue_12_mois" : null);
    const status: ReviewStatus = excludeReason ? "excluded" : live && !input.requireValidation ? "pending" : "to_validate";
    if (excludeReason) result.excluded += 1;
    else {
      result.inserted += 1;
      openedInThisBatch.add(candidate.normalizedEmail);
    }

    rows.push({
      context: candidate.context,
      source_kind: input.sourceKind,
      source_id: input.sourceId,
      event_at: eventAt.toISOString(),
      is_backfill: !live,
      role: candidate.role,
      first_name: candidate.firstName,
      last_name: candidate.lastName,
      full_name: candidate.fullName,
      email: candidate.email,
      normalized_email: candidate.normalizedEmail,
      phone: candidate.phone,
      is_company: candidate.isCompany,
      property_id: input.propertyId,
      property_label: input.propertyLabel ?? propertyContext.label,
      advisor_email: advisor?.email ?? null,
      advisor_name: advisor?.name ?? null,
      status,
      exclude_reason: excludeReason,
      next_send_at: status === "pending" && input.notBefore ? input.notBefore.toISOString() : null,
      metadata: input.metadata ?? {},
    });
  }

  if (rows.length === 0) return result;
  const { error } = await supabaseAdmin
    .from("review_requests")
    .upsert(rows, { onConflict: "context,source_kind,source_id,normalized_email", ignoreDuplicates: true });
  if (error) throw new Error(`review_requests: ${error.message}`);
  return result;
};

/** Bail ou promesse signés dans MyNotary : locataire et bailleur, ou vendeur et acquéreur. */
export const captureReviewRequestsFromMyNotaryDocument = async (input: {
  documentId: string;
  contractKind: string;
  signedAt: string;
  sellerContacts: readonly ReviewParty[];
  buyerContacts: readonly ReviewParty[];
  propertyId: string | null;
  propertyAddress: string | null;
  mynotaryOperationId: string;
  /** Rattrapage : même un contrat récent attend une validation humaine. */
  requireValidation?: boolean;
  now?: Date;
}): Promise<CaptureReviewRequestsResult> => {
  const candidates = reviewCandidatesFromMyNotary({
    contractKind: input.contractKind,
    sellerContacts: input.sellerContacts,
    buyerContacts: input.buyerContacts,
  });
  return captureReviewRequests({
    sourceKind: "mynotary_document",
    sourceId: input.documentId,
    eventAt: input.signedAt,
    candidates,
    propertyId: input.propertyId,
    propertyLabel: input.propertyAddress,
    metadata: { mynotary_operation_id: input.mynotaryOperationId, contract_kind: input.contractKind },
    requireValidation: input.requireValidation,
    now: input.now,
  });
};

/** Compte rendu de visite rempli pour la première fois : le visiteur. */
export const captureReviewRequestFromVisit = async (input: {
  visit: {
    id: string;
    property_id: string;
    status: string;
    contact_email: string | null;
    contact_name: string | null;
    contact_phone: string | null;
    negotiator_email: string | null;
    negotiator_name: string | null;
    report_first_recorded_at: string | null;
  };
  now?: Date;
}): Promise<CaptureReviewRequestsResult> => {
  const { visit } = input;
  if (!visit.report_first_recorded_at) return EMPTY_RESULT;
  const candidate = reviewCandidateFromVisit({
    status: visit.status,
    contactEmail: visit.contact_email,
    contactName: visit.contact_name,
    contactPhone: visit.contact_phone,
  });
  if (!candidate) return EMPTY_RESULT;
  return captureReviewRequests({
    sourceKind: "property_visit",
    sourceId: visit.id,
    eventAt: visit.report_first_recorded_at,
    candidates: [candidate],
    propertyId: visit.property_id,
    advisor: visit.negotiator_email || visit.negotiator_name ? { email: visit.negotiator_email, name: visit.negotiator_name } : null,
    now: input.now,
  });
};

/**
 * Bien passé au statut « estimation » dans SweepBright : les propriétaires de
 * la fiche (vendors). L'identifiant de source est celui du bien : un même bien
 * ne déclenche qu'une fois, même s'il repasse par ce statut.
 */
export const captureReviewRequestsFromEstimationStatus = async (input: {
  propertyId: string;
  occurredAt: string;
  vendors: ReadonlyArray<{ firstName: string | null; lastName: string | null; fullName: string | null; email: string | null; phone: string | null; isCompany: boolean }>;
  now?: Date;
}): Promise<CaptureReviewRequestsResult> => {
  const seen = new Set<string>();
  const candidates = input.vendors
    .map((vendor) => reviewCandidateFromValuation(vendor))
    .filter((candidate): candidate is ReviewCandidate => {
      if (!candidate || seen.has(candidate.normalizedEmail)) return false;
      seen.add(candidate.normalizedEmail);
      return true;
    });
  const eventAt = new Date(input.occurredAt);
  return captureReviewRequests({
    sourceKind: "property_status",
    sourceId: input.propertyId,
    eventAt: input.occurredAt,
    candidates,
    propertyId: input.propertyId,
    notBefore: Number.isNaN(eventAt.getTime()) ? null : reviewNotBeforeForEstimation(eventAt),
    metadata: { sweepbright_status: SWEEPBRIGHT_ESTIMATION_STATUS },
    now: input.now,
  });
};

/** Avis de valeur fait par un conseiller (La Loupe, source `loupe_sync`) : le propriétaire. */
export const captureReviewRequestFromValuation = async (input: {
  valuationId: string;
  valuatedAt: string;
  propertyId: string | null;
  lead: { email: string | null; fullName: string | null; firstName?: string | null; lastName?: string | null; phone?: string | null };
  propertyLabel?: string | null;
  advisor?: { email: string | null; name: string | null } | null;
  now?: Date;
}): Promise<CaptureReviewRequestsResult> => {
  const candidate = reviewCandidateFromValuation(input.lead);
  if (!candidate) return EMPTY_RESULT;
  return captureReviewRequests({
    sourceKind: "valuation",
    sourceId: input.valuationId,
    eventAt: input.valuatedAt,
    candidates: [candidate],
    propertyId: input.propertyId,
    propertyLabel: input.propertyLabel ?? null,
    advisor: input.advisor ?? null,
    now: input.now,
  });
};
