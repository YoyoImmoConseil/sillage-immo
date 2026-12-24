import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * « Générer la fiche commerciale » : rien n'est déposé ni envoyé quand une donnée
 * obligatoire manque ; sinon dépôt dans le bucket, trace en base, mail avec
 * pièce jointe + lien 7 jours ; un mail en échec n'annule pas la génération.
 */

vi.mock("server-only", () => ({}));

const state = vi.hoisted(() => ({
  uploads: [] as Array<{ path: string; size: number; options: Record<string, unknown> }>,
  inserts: [] as Array<Record<string, unknown>>,
  updates: [] as Array<Record<string, unknown>>,
  signed: [] as Array<{ path: string; ttl: number }>,
  emails: [] as Array<Record<string, unknown>>,
  buildResult: null as null | { pdf: Buffer | null; errors: string[]; warnings: string[]; content: Record<string, unknown>; fileName: string },
  emailBehaviour: "ok" as "ok" | "throw" | "not_configured",
}));

vi.mock("@/lib/supabase/admin", () => ({
  supabaseAdmin: {
    storage: {
      from: (bucket: string) => ({
        upload: async (path: string, body: Buffer, options: Record<string, unknown>) => {
          state.uploads.push({ path: `${bucket}/${path}`, size: body.length, options });
          return { error: null };
        },
        createSignedUrl: async (path: string, ttl: number) => {
          state.signed.push({ path, ttl });
          return { data: { signedUrl: `https://signed.test/${path}?ttl=${ttl}` }, error: null };
        },
      }),
    },
    from: () => ({
      insert: (row: Record<string, unknown>) => {
        state.inserts.push(row);
        return { select: () => ({ single: async () => ({ data: { id: "sheet-1", created_at: "2026-12-24T10:00:00Z", email_error: null, ...row }, error: null }) }) };
      },
      update: (patch: Record<string, unknown>) => {
        state.updates.push(patch);
        return { eq: async () => ({ error: null }) };
      },
    }),
  },
}));

vi.mock("@/services/fiche-commerciale/sheet.service", () => ({
  buildCommercialSheet: async () => state.buildResult,
}));

vi.mock("@/lib/email/commercial-sheet", () => ({
  sendCommercialSheetEmail: async (input: Record<string, unknown>) => {
    state.emails.push(input);
    if (state.emailBehaviour === "throw") throw new Error("Resend email failed: boom");
    if (state.emailBehaviour === "not_configured") return { sent: false as const, reason: "email_not_configured" as const };
    return { sent: true as const, provider: "resend" as const };
  },
}));

import { PRINT_EMAIL_LINK_TTL_SECONDS } from "@/services/print/archive.service";
import { generateCommercialSheet } from "@/services/fiche-commerciale/sheet-generation.service";

const content = { galleryTitle: "2 pièces · Nice Église Russe", price: "195 000 €", contact: { name: "Yoann Test" } };
const requester = { email: "test@example.com", firstName: "Yoann" };
const contact = { name: "Yoann Test", mobile: null, email: "test@example.com", slug: "yoann" };

beforeEach(() => {
  state.uploads.length = 0;
  state.inserts.length = 0;
  state.updates.length = 0;
  state.signed.length = 0;
  state.emails.length = 0;
  state.emailBehaviour = "ok";
  state.buildResult = {
    pdf: Buffer.alloc(2048, 1),
    errors: [],
    warnings: ["Photo de la carte : définition faible"],
    content,
    fileName: "fiche-commerciale-nice-eglise-russe-06000.pdf",
  };
});

describe("generateCommercialSheet", () => {
  it("refuse sans rien déposer ni envoyer quand une donnée obligatoire manque", async () => {
    state.buildResult = { pdf: null, errors: ["Copropriété : charges courantes annuelles absentes dans SweepBright."], warnings: [], content, fileName: "x.pdf" };
    const result = await generateCommercialSheet({ propertyId: "prop-1", contact, requester });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors).toHaveLength(1);
    expect(state.uploads).toHaveLength(0);
    expect(state.inserts).toHaveLength(0);
    expect(state.emails).toHaveLength(0);
  });

  it("dépose le PDF, trace la génération et envoie le mail avec pièce jointe et lien 7 jours", async () => {
    const result = await generateCommercialSheet({ propertyId: "prop-1", contact, requester });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(state.uploads).toHaveLength(1);
    expect(state.uploads[0].path).toMatch(/^commercial-sheets\/properties\/prop-1\/.+\.pdf$/);
    expect(state.uploads[0].options).toMatchObject({ contentType: "application/pdf", upsert: false });

    expect(state.inserts).toHaveLength(1);
    expect(state.inserts[0]).toMatchObject({
      property_id: "prop-1",
      file_name: "fiche-commerciale-nice-eglise-russe-06000.pdf",
      file_size: 2048,
      generated_by: "test@example.com",
      warnings: ["Photo de la carte : définition faible"],
    });
    expect((state.inserts[0].content as Record<string, unknown>).price).toBe("195 000 €");

    expect(state.signed[0].ttl).toBe(PRINT_EMAIL_LINK_TTL_SECONDS);
    expect(result.sheet).toMatchObject({ contactName: "Yoann Test", price: "195 000 €", emailError: null });

    expect(state.emails).toHaveLength(1);
    expect(state.emails[0]).toMatchObject({
      to: "test@example.com",
      firstName: "Yoann",
      propertyLabel: "2 pièces · Nice Église Russe",
      priceLine: "195 000 €",
      downloadUrl: result.sheet.downloadUrl,
    });
    expect((state.emails[0].attachment as { filename: string }).filename).toBe("fiche-commerciale-nice-eglise-russe-06000.pdf");
    expect(result.email).toEqual({ sent: true, to: "test@example.com", attached: true });
    expect(state.updates[0]).toEqual({ email_sent_to: "test@example.com" });
  });

  it("garde le PDF et le lien quand le mail échoue, et note l'erreur", async () => {
    state.emailBehaviour = "throw";
    const result = await generateCommercialSheet({ propertyId: "prop-1", contact, requester });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.email).toEqual({ sent: false, to: "test@example.com", reason: "Resend email failed: boom" });
    expect(state.updates[0]).toEqual({ email_error: "Resend email failed: boom" });
    expect(state.uploads).toHaveLength(1);
  });

  it("joint le PDF seulement sous le plafond de pièce jointe", async () => {
    state.buildResult = { ...state.buildResult!, pdf: Buffer.alloc(16 * 1024 * 1024, 1) };
    const result = await generateCommercialSheet({ propertyId: "prop-1", contact, requester });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(state.emails[0].attachment).toBeNull();
    expect(result.email).toEqual({ sent: true, to: "test@example.com", attached: false });
  });
});
