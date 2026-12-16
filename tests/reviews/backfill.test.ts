import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const capture = vi.fn();
vi.mock("@/services/reviews/review-request-capture.service", () => ({
  captureReviewRequestsFromMyNotaryDocument: (...args: unknown[]) => capture(...args),
}));

let documents: Array<Record<string, unknown>> = [];
const filters: Record<string, unknown> = {};
vi.mock("@/lib/supabase/admin", () => ({
  supabaseAdmin: {
    from: () => {
      const builder: Record<string, unknown> = {};
      const chain = (name: string) => (...args: unknown[]) => {
        filters[name] = args;
        return builder;
      };
      Object.assign(builder, {
        select: chain("select"),
        in: chain("in"),
        is: chain("is"),
        gte: chain("gte"),
        order: () => Promise.resolve({ data: documents, error: null }),
      });
      return builder;
    },
  },
}));

import { backfillReviewRequestsFromMyNotary } from "@/services/reviews/review-request-backfill.service";

describe("rattrapage des demandes d'avis depuis MyNotary", () => {
  beforeEach(() => {
    capture.mockReset();
    capture.mockResolvedValue({ inserted: 2, excluded: 1, alreadyKnown: 0 });
  });

  it("lit 12 mois de baux et promesses, et impose la validation humaine", async () => {
    documents = [
      {
        id: "doc-1",
        contract_kind: "lease",
        signed_at: "2026-11-02T10:00:00.000Z",
        seller_contacts: [{ email: "bailleur@example.org" }],
        buyer_contacts: [{ email: "locataire@example.org" }],
        matched_property_id: "prop-1",
        mynotary_operation_id: "op-1",
        raw_payload: { enrichment: { propertyAddress: "1 rue de France, Nice" } },
      },
      { id: "doc-2", contract_kind: "preliminary_sale", signed_at: "2026-10-02T10:00:00.000Z", seller_contacts: [], buyer_contacts: [], matched_property_id: null, mynotary_operation_id: "op-2", raw_payload: {} },
    ];
    const summary = await backfillReviewRequestsFromMyNotary({ now: new Date("2026-12-16T12:00:00.000Z") });

    expect(filters.in).toEqual(["contract_kind", ["lease", "preliminary_sale"]]);
    expect(filters.gte).toEqual(["signed_at", "2025-12-16T12:00:00.000Z"]);
    expect(capture).toHaveBeenCalledTimes(1);
    expect(capture.mock.calls[0][0]).toMatchObject({
      documentId: "doc-1",
      contractKind: "lease",
      propertyId: "prop-1",
      propertyAddress: "1 rue de France, Nice",
      requireValidation: true,
    });
    expect(summary).toEqual({ contracts: 2, contractsWithoutContacts: 1, inserted: 2, excluded: 1, alreadyKnown: 0, failed: 0 });
  });

  it("un contrat en erreur n'arrête pas le rattrapage", async () => {
    documents = [
      { id: "doc-1", contract_kind: "lease", signed_at: "2026-11-02T10:00:00.000Z", seller_contacts: [{ email: "a@example.org" }], buyer_contacts: [], matched_property_id: null, mynotary_operation_id: "op-1", raw_payload: {} },
      { id: "doc-2", contract_kind: "lease", signed_at: "2026-11-03T10:00:00.000Z", seller_contacts: [{ email: "b@example.org" }], buyer_contacts: [], matched_property_id: null, mynotary_operation_id: "op-2", raw_payload: {} },
    ];
    capture.mockRejectedValueOnce(new Error("boom"));
    const summary = await backfillReviewRequestsFromMyNotary({ now: new Date("2026-12-16T12:00:00.000Z") });
    expect(summary.failed).toBe(1);
    expect(summary.inserted).toBe(2);
  });
});
