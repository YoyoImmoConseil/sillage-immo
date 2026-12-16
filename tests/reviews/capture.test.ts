import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

type Row = Record<string, unknown>;
const db: { exclusions: Row[]; requests: Row[]; upserts: Row[][] } = { exclusions: [], requests: [], upserts: [] };

vi.mock("@/lib/supabase/admin", () => ({
  supabaseAdmin: {
    from: (table: string) => {
      if (table === "review_exclusions") {
        return { select: async () => ({ data: db.exclusions, error: null }) };
      }
      if (table === "review_requests") {
        return {
          select: () => ({
            in: async (_column: string, emails: string[]) => ({
              data: db.requests.filter((row) => emails.includes(row.normalized_email as string)),
              error: null,
            }),
          }),
          upsert: async (rows: Row[]) => {
            db.upserts.push(rows);
            return { error: null };
          },
        };
      }
      throw new Error(`table inattendue : ${table}`);
    },
  },
}));

import { reviewCandidatesFromMyNotary } from "@/lib/reviews/model";
import { captureReviewRequests } from "@/services/reviews/review-request-capture.service";

const now = new Date("2026-12-15T10:00:00Z");
const candidates = reviewCandidatesFromMyNotary({
  contractKind: "lease",
  sellerContacts: [{ role: "BAILLEUR", fullName: "Anne Bailleur", email: "anne@example.com" }],
  buyerContacts: [{ role: "LOCATAIRE", fullName: "Luc Locataire", email: "luc@example.com" }],
});
const base = { sourceKind: "mynotary_document" as const, sourceId: "doc-1", candidates, propertyId: null, now };

beforeEach(() => {
  db.exclusions = [];
  db.requests = [];
  db.upserts = [];
});

describe("capture des demandes d'avis", () => {
  it("un bail récent : deux demandes prêtes pour le J0", async () => {
    const result = await captureReviewRequests({ ...base, eventAt: "2026-12-14T09:00:00Z" });
    expect(result).toEqual({ inserted: 2, excluded: 0, alreadyKnown: 0 });
    expect(db.upserts[0].map((row) => [row.context, row.status, row.is_backfill])).toEqual([
      ["bail-proprietaire", "pending", false],
      ["bail", "pending", false],
    ]);
  });

  it("un bail ancien : rattrapage, en attente de validation", async () => {
    await captureReviewRequests({ ...base, eventAt: "2026-05-02T09:00:00Z" });
    expect(db.upserts[0].every((row) => row.status === "to_validate" && row.is_backfill === true)).toBe(true);
  });

  it("une personne de la liste d'exclusions est tracée mais ne recevra rien", async () => {
    db.exclusions = [{ normalized_email: null, name_pattern: "Locataire Luc" }];
    const result = await captureReviewRequests({ ...base, eventAt: "2026-12-14T09:00:00Z" });
    expect(result).toEqual({ inserted: 1, excluded: 1, alreadyKnown: 0 });
    const tenant = db.upserts[0].find((row) => row.context === "bail");
    expect(tenant).toMatchObject({ status: "excluded", exclude_reason: "liste_exclusions" });
    expect(db.upserts[0].find((row) => row.context === "bail-proprietaire")).toMatchObject({ status: "pending" });
  });

  it("une adresse déjà sollicitée dans l'année est exclue, et un rejeu ne crée rien", async () => {
    db.requests = [
      { normalized_email: "anne@example.com", status: "completed", created_at: "2026-09-01T00:00:00Z", context: "visite", source_kind: "property_visit", source_id: "v-1" },
      { normalized_email: "luc@example.com", status: "pending", created_at: "2026-12-14T00:00:00Z", context: "bail", source_kind: "mynotary_document", source_id: "doc-1" },
    ];
    const result = await captureReviewRequests({ ...base, eventAt: "2026-12-14T09:00:00Z" });
    expect(result).toEqual({ inserted: 0, excluded: 1, alreadyKnown: 1 });
    expect(db.upserts[0]).toHaveLength(1);
    expect(db.upserts[0][0]).toMatchObject({ normalized_email: "anne@example.com", exclude_reason: "sequence_deja_recue_12_mois" });
  });
});
