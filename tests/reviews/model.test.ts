import { describe, expect, it } from "vitest";

import {
  buildReviewExclusionList,
  cooldownExclusionReason,
  decideNextReviewSend,
  EMPTY_REVIEW_EXCLUSIONS,
  hasVisitReport,
  isEstimationStatusTransition,
  isLiveReviewEvent,
  nextReviewSendAtAfter,
  personExclusionReason,
  reviewCandidateFromVisit,
  reviewCandidatesFromMyNotary,
  statusAfterReviewSend,
} from "@/lib/reviews/model";

const now = new Date("2026-12-15T10:00:00Z");

describe("avis Google — cadence", () => {
  it("enchaîne J0, J+3, J+7 puis s'arrête", () => {
    const j0 = new Date("2027-01-04T08:00:00Z");
    const j3 = nextReviewSendAtAfter(1, j0);
    expect(j3?.toISOString()).toBe("2027-01-07T08:00:00.000Z");
    expect(nextReviewSendAtAfter(2, j3 as Date)?.toISOString()).toBe("2027-01-11T08:00:00.000Z");
    expect(nextReviewSendAtAfter(3, j0)).toBeNull();
    expect(statusAfterReviewSend(2)).toBe("sent");
    expect(statusAfterReviewSend(3)).toBe("completed");
  });

  it("n'envoie qu'aux demandes prêtes ou échues", () => {
    expect(decideNextReviewSend({ status: "pending", sequence_step: 0, next_send_at: null }, now)).toEqual({ kind: "send", step: 1 });
    expect(decideNextReviewSend({ status: "sent", sequence_step: 1, next_send_at: "2026-12-14T08:00:00Z" }, now)).toEqual({ kind: "send", step: 2 });
    expect(decideNextReviewSend({ status: "sent", sequence_step: 2, next_send_at: "2026-12-14T08:00:00Z" }, now)).toEqual({ kind: "send", step: 3 });
    expect(decideNextReviewSend({ status: "sent", sequence_step: 1, next_send_at: "2026-12-16T08:00:00Z" }, now)).toEqual({ kind: "skip" });
  });

  it("ne relance jamais après un clic, une désinscription ou sans validation", () => {
    for (const status of ["clicked", "unsubscribed", "excluded", "to_validate", "completed", "bounced"]) {
      expect(decideNextReviewSend({ status, sequence_step: 1, next_send_at: "2026-12-01T08:00:00Z" }, now)).toEqual({ kind: "skip" });
    }
  });
});

describe("avis Google — rattrapage et délai de 12 mois", () => {
  it("distingue le fil de l'eau du rattrapage", () => {
    expect(isLiveReviewEvent(new Date("2026-12-12T10:00:00Z"), now)).toBe(true);
    expect(isLiveReviewEvent(new Date("2026-11-01T10:00:00Z"), now)).toBe(false);
  });

  it("une seule séquence par adresse sur 12 mois", () => {
    expect(cooldownExclusionReason([], now)).toBeNull();
    expect(cooldownExclusionReason([{ status: "completed", created_at: "2026-06-01T00:00:00Z" }], now)).toBe("sequence_deja_recue_12_mois");
    expect(cooldownExclusionReason([{ status: "completed", created_at: "2025-06-01T00:00:00Z" }], now)).toBeNull();
    // Une ligne exclue n'a rien reçu : elle ne bloque pas la suivante.
    expect(cooldownExclusionReason([{ status: "excluded", created_at: "2026-12-01T00:00:00Z" }], now)).toBeNull();
  });

  it("une désinscription vaut pour toujours", () => {
    expect(cooldownExclusionReason([{ status: "unsubscribed", created_at: "2024-01-01T00:00:00Z" }], now)).toBe("desinscrit");
  });
});

describe("avis Google — exclusions", () => {
  const exclusions = buildReviewExclusionList([
    { normalized_email: "Exclu@Example.com ", name_pattern: null },
    { normalized_email: null, name_pattern: "Dupont Cécile" },
  ]);

  it("exclut par adresse ou par nom, quel que soit l'ordre et les accents", () => {
    expect(personExclusionReason({ normalizedEmail: "exclu@example.com", fullName: "Jean Martin" }, exclusions)).toBe("liste_exclusions");
    expect(personExclusionReason({ normalizedEmail: "c.d@example.com", fullName: "Cecile DUPONT" }, exclusions)).toBe("liste_exclusions");
    expect(personExclusionReason({ normalizedEmail: "p.d@example.com", fullName: "Pierre Dupont" }, exclusions)).toBeNull();
  });

  it("n'écrit jamais aux confrères ni à l'agence", () => {
    expect(personExclusionReason({ normalizedEmail: "agent@orpi.com", fullName: "A B" }, EMPTY_REVIEW_EXCLUSIONS)).toBe("confrere_ou_agence");
    expect(personExclusionReason({ normalizedEmail: "laura@sillage-immo.com", fullName: null }, EMPTY_REVIEW_EXCLUSIONS)).toBe("confrere_ou_agence");
    expect(personExclusionReason({ normalizedEmail: "client@gmail.com", fullName: "Un Client" }, EMPTY_REVIEW_EXCLUSIONS)).toBeNull();
  });
});

describe("avis Google — qui solliciter", () => {
  const bailleur = { role: "BAILLEUR", firstName: "Anne", lastName: "Bailleur", email: "anne@example.com" };
  const locataire = { role: "LOCATAIRE", firstName: "Luc", lastName: "Locataire", email: "Luc@Example.com" };

  it("bail : le locataire et le propriétaire, chacun dans son contexte", () => {
    const candidates = reviewCandidatesFromMyNotary({ contractKind: "lease", sellerContacts: [bailleur], buyerContacts: [locataire] });
    expect(candidates.map((c) => [c.context, c.role, c.normalizedEmail])).toEqual([
      ["bail-proprietaire", "landlord", "anne@example.com"],
      ["bail", "tenant", "luc@example.com"],
    ]);
    expect(candidates[1].fullName).toBe("Luc Locataire");
  });

  it("promesse : vendeur et acquéreur, sans les simples offrants ni les personnes sans adresse", () => {
    const candidates = reviewCandidatesFromMyNotary({
      contractKind: "preliminary_sale",
      sellerContacts: [{ role: "VENDEUR", fullName: "V One", email: "v@example.com" }, { role: "VENDEUR", fullName: "V Two", email: null }],
      buyerContacts: [{ role: "ACQUEREUR", fullName: "A One", email: "a@example.com" }, { role: "OFFRANT", fullName: "O", email: "o@example.com" }],
    });
    expect(candidates.map((c) => c.context)).toEqual(["promesse-vendeur", "promesse-acquereur"]);
  });

  it("un couple qui partage une adresse ne reçoit qu'un mail", () => {
    const candidates = reviewCandidatesFromMyNotary({
      contractKind: "lease",
      sellerContacts: [],
      buyerContacts: [locataire, { ...locataire, firstName: "Léa" }],
    });
    expect(candidates).toHaveLength(1);
  });

  it("un mandat ou une offre ne déclenchent rien", () => {
    for (const contractKind of ["mandate", "purchase_offer", "other"]) {
      expect(reviewCandidatesFromMyNotary({ contractKind, sellerContacts: [bailleur], buyerContacts: [locataire] })).toEqual([]);
    }
  });
});

describe("avis Google — visites", () => {
  it("reconnaît un compte rendu rempli", () => {
    expect(hasVisitReport(null)).toBe(false);
    expect(hasVisitReport({ rating: null, outcome: null, comment_public: "  ", comment_internal: null, offer_amount: null })).toBe(false);
    expect(hasVisitReport({ outcome: "wants_info" })).toBe(true);
    expect(hasVisitReport({ comment_internal: "A aimé la terrasse" })).toBe(true);
  });

  it("sollicite le visiteur, jamais pour une visite annulée ni sans adresse", () => {
    const visit = { status: "completed", contactEmail: "v@example.com", contactName: "Vera Visiteuse", contactPhone: null };
    expect(reviewCandidateFromVisit(visit)).toMatchObject({ context: "visite", role: "visitor", firstName: "Vera", lastName: "Visiteuse" });
    expect(reviewCandidateFromVisit({ ...visit, status: "cancelled" })).toBeNull();
    expect(reviewCandidateFromVisit({ ...visit, contactEmail: null })).toBeNull();
  });
});

describe("avis Google — avis de valeur", () => {
  it("se déclenche à l'entrée dans le statut estimation de SweepBright, une seule fois", () => {
    expect(isEstimationStatusTransition({ status: "prospect", previousStatus: null })).toBe(true);
    expect(isEstimationStatusTransition({ status: "prospect", previousStatus: "prospect" })).toBe(false);
    expect(isEstimationStatusTransition({ status: "available", previousStatus: "prospect" })).toBe(false);
  });

  it("une demande prête avec une date « pas avant » attend cette date", () => {
    expect(decideNextReviewSend({ status: "pending", sequence_step: 0, next_send_at: "2026-12-18T08:00:00Z" }, now)).toEqual({ kind: "skip" });
    expect(decideNextReviewSend({ status: "pending", sequence_step: 0, next_send_at: "2026-12-14T08:00:00Z" }, now)).toEqual({ kind: "send", step: 1 });
  });
});
