/**
 * Demandes d'avis Google : règles pures (testables sans base ni envoi).
 *
 * Décisions de Yoann du 15/12/2026 :
 * - huit contextes : bail (locataire et propriétaire), avis de valeur,
 *   visite avec compte rendu, promesse et acte (vendeur et acquéreur) ;
 * - trois mails : J0, J+3, J+7, arrêt dès le premier clic vers Google ;
 * - une seule séquence par adresse sur 12 mois glissants ;
 * - personne n'est écarté parce qu'il serait mécontent : les seules
 *   exclusions sont les confrères, les adresses de l'agence et la liste
 *   nominative tenue par Yoann (table review_exclusions) ;
 * - le rattrapage et les dossiers signés chez le notaire attendent une
 *   validation humaine avant tout envoi (statut `to_validate`).
 */

import { DEFAULT_EXCLUDED_EMAIL_FRAGMENTS, normalizeEmailForReactivation } from "@/lib/reactivation/model";

export const REVIEW_CONTEXTS = [
  "bail",
  "bail-proprietaire",
  "estimation",
  "visite",
  "promesse-vendeur",
  "promesse-acquereur",
  "acte-vendeur",
  "acte-acquereur",
] as const;
export type ReviewContext = (typeof REVIEW_CONTEXTS)[number];

export const isReviewContext = (value: unknown): value is ReviewContext =>
  typeof value === "string" && (REVIEW_CONTEXTS as readonly string[]).includes(value);

/** Libellés lisibles des contextes (admin, récapitulatif quotidien). */
export const REVIEW_CONTEXT_LABELS: Record<ReviewContext, string> = {
  bail: "Bail signé · locataire",
  "bail-proprietaire": "Bail signé · propriétaire",
  estimation: "Avis de valeur",
  visite: "Visite avec compte rendu",
  "promesse-vendeur": "Promesse · vendeur",
  "promesse-acquereur": "Promesse · acquéreur",
  "acte-vendeur": "Acte · vendeur",
  "acte-acquereur": "Acte · acquéreur",
};

export type ReviewSourceKind = "mynotary_document" | "property_visit" | "property_status" | "valuation" | "transaction" | "manual";

export type ReviewRole = "tenant" | "landlord" | "seller" | "buyer" | "visitor" | "owner";

export type ReviewStatus =
  | "to_validate"
  | "pending"
  | "sent"
  | "clicked"
  | "completed"
  | "excluded"
  | "unsubscribed"
  | "bounced";

/** Préfixe des jetons /suivi des demandes d'avis (le jeton porte l'identifiant de la demande). */
export const REVIEW_CAMPAIGN_PREFIX = "avis-";
export const isReviewCampaign = (campaign: string) => campaign.startsWith(REVIEW_CAMPAIGN_PREFIX);

// ---------------------------------------------------------------------------
// Cadence : J0, J+3, J+7.
// ---------------------------------------------------------------------------

const DAY_MS = 24 * 60 * 60 * 1000;

/** Jours entre deux mails : J0 → J+3 (3 jours), J+3 → J+7 (4 jours). */
export const REVIEW_SEQUENCE_DELAYS_DAYS = { second: 3, third: 4 } as const;

/** Échéance du mail suivant ; null après le troisième (la séquence est finie). */
export const nextReviewSendAtAfter = (stepJustSent: 1 | 2 | 3, sentAt: Date): Date | null => {
  if (stepJustSent === 1) return new Date(sentAt.getTime() + REVIEW_SEQUENCE_DELAYS_DAYS.second * DAY_MS);
  if (stepJustSent === 2) return new Date(sentAt.getTime() + REVIEW_SEQUENCE_DELAYS_DAYS.third * DAY_MS);
  return null;
};

export type ReviewSendDecision = { kind: "send"; step: 1 | 2 | 3 } | { kind: "skip" };

/**
 * Que faire d'une demande dans la file ? `pending` reçoit le J0 ; `sent`
 * reçoit le mail suivant une fois l'échéance passée. Un clic, une
 * désinscription, une exclusion ou une validation en attente arrêtent tout.
 */
export const decideNextReviewSend = (
  request: { status: string; sequence_step: number; next_send_at: string | null },
  now: Date
): ReviewSendDecision => {
  // Une demande prête peut porter une date « pas avant » (avis de valeur :
  // on laisse au client le temps de le lire).
  if (request.status === "pending") {
    const notBefore = request.next_send_at ? new Date(request.next_send_at).getTime() : 0;
    return notBefore > now.getTime() ? { kind: "skip" } : { kind: "send", step: 1 };
  }
  if (request.status !== "sent") return { kind: "skip" };
  if (!request.next_send_at || new Date(request.next_send_at).getTime() > now.getTime()) return { kind: "skip" };
  if (request.sequence_step === 1) return { kind: "send", step: 2 };
  if (request.sequence_step === 2) return { kind: "send", step: 3 };
  return { kind: "skip" };
};

/** Statut après l'envoi d'une étape : le troisième mail clôt la séquence. */
export const statusAfterReviewSend = (stepJustSent: 1 | 2 | 3): ReviewStatus => (stepJustSent === 3 ? "completed" : "sent");

// ---------------------------------------------------------------------------
// Rattrapage ou fil de l'eau.
// ---------------------------------------------------------------------------

/** Au-delà, l'événement est traité comme du rattrapage : validation humaine avant envoi. */
export const REVIEW_LIVE_WINDOW_DAYS = 7;

/** Fenêtre du rattrapage : baux et promesses des 12 derniers mois. */
export const REVIEW_BACKFILL_WINDOW_DAYS = 365;

export const isLiveReviewEvent = (eventAt: Date, now: Date): boolean =>
  now.getTime() - eventAt.getTime() <= REVIEW_LIVE_WINDOW_DAYS * DAY_MS;

export const isWithinReviewBackfillWindow = (eventAt: Date, now: Date): boolean =>
  now.getTime() - eventAt.getTime() <= REVIEW_BACKFILL_WINDOW_DAYS * DAY_MS;

// ---------------------------------------------------------------------------
// Une seule séquence par adresse sur 12 mois.
// ---------------------------------------------------------------------------

export const REVIEW_COOLDOWN_DAYS = 365;

/** Statuts qui comptent comme « cette adresse a déjà une séquence ». */
const SEQUENCE_STATUSES: ReadonlySet<string> = new Set(["to_validate", "pending", "sent", "clicked", "completed"]);

export type ExistingReviewRequest = { status: string; created_at: string };

/** Motif d'exclusion d'après l'historique de l'adresse, ou null si la voie est libre. */
export const cooldownExclusionReason = (existing: readonly ExistingReviewRequest[], now: Date): string | null => {
  if (existing.some((row) => row.status === "unsubscribed")) return "desinscrit";
  if (existing.some((row) => row.status === "bounced")) return "adresse_en_erreur";
  const recent = existing.some(
    (row) => SEQUENCE_STATUSES.has(row.status) && now.getTime() - new Date(row.created_at).getTime() <= REVIEW_COOLDOWN_DAYS * DAY_MS
  );
  return recent ? "sequence_deja_recue_12_mois" : null;
};

// ---------------------------------------------------------------------------
// Exclusions : confrères, agence, liste nominative.
// ---------------------------------------------------------------------------

export const normalizeReviewEmail = (email: string | null | undefined): string | null =>
  email ? normalizeEmailForReactivation(email) : null;

const stripAccents = (value: string) => value.normalize("NFKD").replace(/[̀-ͯ]/g, "");

/** Nom ramené à des mots en minuscules sans accents (« Cécile  DUPONT-Martin » → « cecile dupont martin »). */
export const normalizeReviewName = (value: string | null | undefined): string =>
  stripAccents(value ?? "")
    .toLowerCase()
    .replace(/[^a-z]+/g, " ")
    .trim();

export type ReviewExclusionList = {
  emails: ReadonlySet<string>;
  /** Motifs de nom, déjà normalisés par normalizeReviewName. */
  namePatterns: readonly string[];
};

export const EMPTY_REVIEW_EXCLUSIONS: ReviewExclusionList = { emails: new Set(), namePatterns: [] };

export const buildReviewExclusionList = (
  rows: ReadonlyArray<{ normalized_email: string | null; name_pattern: string | null }>
): ReviewExclusionList => ({
  emails: new Set(rows.map((row) => row.normalized_email?.trim().toLowerCase()).filter((v): v is string => Boolean(v))),
  namePatterns: rows.map((row) => normalizeReviewName(row.name_pattern)).filter((v) => v.length >= 3),
});

/**
 * Un motif de nom exclut quand tous ses mots figurent dans le nom de la
 * personne, quel que soit l'ordre (« Dupont Jean » exclut « Jean DUPONT »).
 */
const nameMatchesPattern = (normalizedName: string, pattern: string): boolean => {
  if (!normalizedName) return false;
  const words = new Set(normalizedName.split(" "));
  return pattern.split(" ").every((word) => words.has(word));
};

/** Motif d'exclusion d'une personne, ou null si elle peut être sollicitée. */
export const personExclusionReason = (
  person: { normalizedEmail: string; fullName: string | null },
  exclusions: ReviewExclusionList
): string | null => {
  if (exclusions.emails.has(person.normalizedEmail)) return "liste_exclusions";
  const name = normalizeReviewName(person.fullName);
  if (exclusions.namePatterns.some((pattern) => nameMatchesPattern(name, pattern))) return "liste_exclusions";
  if (DEFAULT_EXCLUDED_EMAIL_FRAGMENTS.some((fragment) => person.normalizedEmail.includes(fragment))) return "confrere_ou_agence";
  return null;
};

// ---------------------------------------------------------------------------
// Qui solliciter, pour quel événement.
// ---------------------------------------------------------------------------

export type ReviewParty = {
  role?: string | null;
  fullName?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  email?: string | null;
  phone?: string | null;
  isCompany?: boolean | null;
};

export type ReviewCandidate = {
  context: ReviewContext;
  role: ReviewRole;
  email: string;
  normalizedEmail: string;
  firstName: string | null;
  lastName: string | null;
  fullName: string | null;
  phone: string | null;
  isCompany: boolean;
};

const toCandidate = (party: ReviewParty, context: ReviewContext, role: ReviewRole): ReviewCandidate | null => {
  const normalizedEmail = normalizeReviewEmail(party.email);
  if (!normalizedEmail) return null;
  const fullName =
    party.fullName?.trim() || [party.firstName, party.lastName].map((v) => v?.trim()).filter(Boolean).join(" ") || null;
  return {
    context,
    role,
    email: (party.email ?? "").trim(),
    normalizedEmail,
    firstName: party.firstName?.trim() || null,
    lastName: party.lastName?.trim() || null,
    fullName,
    phone: party.phone?.trim() || null,
    isCompany: Boolean(party.isCompany),
  };
};

/** Une adresse n'est retenue qu'une fois par contexte (couples qui partagent une adresse). */
const dedupeCandidates = (candidates: ReviewCandidate[]): ReviewCandidate[] => {
  const seen = new Set<string>();
  return candidates.filter((candidate) => {
    const key = `${candidate.context}|${candidate.normalizedEmail}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

/** Rôles MyNotary du côté de celui qui cède ou loue son bien. */
const OWNER_SIDE_ROLES: ReadonlySet<string> = new Set(["VENDEUR", "BAILLEUR", "PROPRIETAIRE", "CEDANT", "MANDANT"]);
/** Rôles MyNotary du côté de celui qui achète ou prend à bail (un simple offrant n'en fait pas partie). */
const TAKER_SIDE_ROLES: ReadonlySet<string> = new Set(["ACQUEREUR", "LOCATAIRE", "PRENEUR", "CESSIONNAIRE"]);

/**
 * Personnes à solliciter après un contrat MyNotary signé. Seuls le bail et
 * la promesse (ou le compromis) déclenchent : un mandat ou une offre ne
 * déclenchent rien.
 */
export const reviewCandidatesFromMyNotary = (input: {
  contractKind: string;
  sellerContacts: readonly ReviewParty[];
  buyerContacts: readonly ReviewParty[];
}): ReviewCandidate[] => {
  const contexts: { owner: ReviewContext; taker: ReviewContext; ownerRole: ReviewRole; takerRole: ReviewRole } | null =
    input.contractKind === "lease"
      ? { owner: "bail-proprietaire", taker: "bail", ownerRole: "landlord", takerRole: "tenant" }
      : input.contractKind === "preliminary_sale"
        ? { owner: "promesse-vendeur", taker: "promesse-acquereur", ownerRole: "seller", takerRole: "buyer" }
        : null;
  if (!contexts) return [];
  const roleOf = (party: ReviewParty) => (party.role ?? "").toUpperCase();
  const owners = input.sellerContacts
    .filter((party) => OWNER_SIDE_ROLES.has(roleOf(party)))
    .map((party) => toCandidate(party, contexts.owner, contexts.ownerRole));
  const takers = input.buyerContacts
    .filter((party) => TAKER_SIDE_ROLES.has(roleOf(party)))
    .map((party) => toCandidate(party, contexts.taker, contexts.takerRole));
  return dedupeCandidates([...owners, ...takers].filter((c): c is ReviewCandidate => c !== null));
};

// ---------------------------------------------------------------------------
// Visites : le compte rendu.
// ---------------------------------------------------------------------------

export type VisitFeedbackLike = {
  rating?: number | null;
  outcome?: string | null;
  comment_public?: string | null;
  comment_internal?: string | null;
  offer_amount?: number | null;
} | null | undefined;

/** Un compte rendu existe dès qu'un des champs du feedback SweepBright est rempli. */
export const hasVisitReport = (feedback: VisitFeedbackLike): boolean => {
  if (!feedback) return false;
  return Boolean(
    (typeof feedback.outcome === "string" && feedback.outcome.trim()) ||
      (typeof feedback.comment_public === "string" && feedback.comment_public.trim()) ||
      (typeof feedback.comment_internal === "string" && feedback.comment_internal.trim()) ||
      typeof feedback.rating === "number" ||
      typeof feedback.offer_amount === "number"
  );
};

/** Le visiteur d'une visite dont le compte rendu vient d'être rempli (jamais une visite annulée). */
export const reviewCandidateFromVisit = (visit: {
  status: string;
  contactEmail: string | null;
  contactName: string | null;
  contactPhone: string | null;
}): ReviewCandidate | null => {
  if (visit.status === "cancelled") return null;
  const name = visit.contactName?.trim() || null;
  const [first, ...rest] = (name ?? "").split(/\s+/).filter(Boolean);
  return toCandidate(
    { email: visit.contactEmail, fullName: name, firstName: first ?? null, lastName: rest.join(" ") || null, phone: visit.contactPhone },
    "visite",
    "visitor"
  );
};

/** Le propriétaire qui a reçu un avis de valeur fait par un conseiller. */
export const reviewCandidateFromValuation = (lead: {
  email: string | null;
  fullName: string | null;
  firstName?: string | null;
  lastName?: string | null;
  phone?: string | null;
}): ReviewCandidate | null => toCandidate(lead, "estimation", "owner");

// ---------------------------------------------------------------------------
// Avis de valeur : le statut « estimation » de SweepBright.
// ---------------------------------------------------------------------------

/**
 * Statut SweepBright d'un bien pour lequel une estimation a été remise
 * (« Prospect / Estimation en cours » dans l'interface). Indication de Yoann
 * du 15/12/2026 : c'est le signal fiable, plus que la synchro La Loupe.
 */
export const SWEEPBRIGHT_ESTIMATION_STATUS = "prospect";

/** Jours laissés au propriétaire entre le passage au statut estimation et le premier mail. */
export const REVIEW_ESTIMATION_DELAY_DAYS = 0;

export const isEstimationStatusTransition = (input: { status: string | null | undefined; previousStatus: string | null | undefined }): boolean =>
  (input.status ?? "").trim() === SWEEPBRIGHT_ESTIMATION_STATUS && (input.previousStatus ?? "").trim() !== SWEEPBRIGHT_ESTIMATION_STATUS;

export const reviewNotBeforeForEstimation = (eventAt: Date, delayDays = REVIEW_ESTIMATION_DELAY_DAYS): Date | null =>
  delayDays > 0 ? new Date(eventAt.getTime() + delayDays * DAY_MS) : null;
