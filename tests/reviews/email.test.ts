import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));

import { renderReviewRequestEmail } from "@/lib/email/review-request";
import { resolveSender } from "@/lib/reactivation/model";
import { REVIEW_CONTEXTS } from "@/lib/reviews/model";

const reviewUrl = "https://sillage-immo.com/avis-google/jeton";
const stopUrl = "https://sillage-immo.com/avis-google/jeton/stop";
const advisorOf = (key: "yoann" | "jordan" | "laura") => {
  const sender = resolveSender(key, {});
  return { firstName: sender.firstName, displayName: sender.displayName, role: sender.role };
};
const base = { firstName: "Camille", advisor: advisorOf("jordan"), reviewUrl, stopUrl };

describe("mails de demande d'avis Google", () => {
  it("rend les 24 mails avec le bouton, la désinscription et la signature du conseiller", () => {
    for (const context of REVIEW_CONTEXTS) {
      for (const step of [1, 2, 3] as const) {
        const mail = renderReviewRequestEmail({ ...base, context, step });
        expect(mail.subject.length).toBeGreaterThan(5);
        expect(mail.html).toContain(`href="${reviewUrl}"`);
        expect(mail.html).toContain(`href="${stopUrl}"`);
        expect(mail.html).toContain("Bonjour Camille,");
        expect(mail.html).toContain("Jordan S.");
        expect(mail.html).not.toContain("{p");
        expect(mail.subject).not.toContain("{");
        expect(mail.text).toContain(reviewUrl);
        expect(mail.text).toContain(stopUrl);
      }
    }
  });

  it("Jordan ne signe jamais de son nom complet", () => {
    const mail = renderReviewRequestEmail({ ...base, context: "visite", step: 1 });
    expect(mail.html).not.toMatch(/Jordan S[a-z]/);
    expect(mail.subject).toBe("Camille, notez votre visite avec Jordan");
  });

  it("porte les titres demandés par Yoann", () => {
    expect(renderReviewRequestEmail({ ...base, context: "visite", step: 1 }).html).toContain("Notez notre conseiller");
    expect(renderReviewRequestEmail({ ...base, context: "promesse-vendeur", step: 1 }).html).toContain("Félicitations, votre bien a trouvé preneur !");
    expect(renderReviewRequestEmail({ ...base, context: "promesse-acquereur", step: 1 }).subject).toBe("Félicitations Camille !");
    expect(renderReviewRequestEmail({ ...base, context: "acte-vendeur", step: 1 }).html).toContain("famille Sillage Immo");
  });

  it("ne demande jamais une bonne note et ne promet rien en échange", () => {
    for (const context of REVIEW_CONTEXTS) {
      for (const step of [1, 2, 3] as const) {
        const { html } = renderReviewRequestEmail({ ...base, context, step });
        expect(html).not.toMatch(/5 étoiles|cinq étoiles|bonne note|cadeau|offert|réduction/i);
      }
    }
  });

  it("le mécontent est invité à répondre, sans être détourné de Google", () => {
    const mail = renderReviewRequestEmail({ ...base, context: "bail", step: 1 });
    expect(mail.html).toContain("Quelque chose ne vous a pas plu ?");
    expect(mail.html.indexOf(reviewUrl)).toBeLessThan(mail.html.indexOf("Quelque chose ne vous a pas plu"));
  });

  it("le bandeau, le bouton et la pastille sont des images (mode sombre de Gmail sur iPhone)", () => {
    const mail = renderReviewRequestEmail({ ...base, context: "visite", step: 1 });
    expect(mail.html).toContain("/email/avis/bandeau.png");
    expect(mail.html).toContain("/email/avis/bouton-donner-mon-avis.png");
    expect(mail.html).toContain('alt="Donner mon avis sur Google"');
  });

  it("sans prénom ni photo, le mail reste propre", () => {
    const mail = renderReviewRequestEmail({ ...base, firstName: null, context: "bail-proprietaire", step: 1 });
    expect(mail.html).toContain("Bonjour,");
    expect(mail.subject).toBe("Votre bien est loué");
    // Seules restent les images de marque (bandeau, bouton, pastille) : pas de photo du bien.
    expect(mail.html.match(/<img/g)?.length).toBe(3);
    expect(mail.html).not.toContain('alt="" style="display:block;width:100%');
    expect(renderReviewRequestEmail({ ...base, firstName: null, context: "promesse-vendeur", step: 1 }).subject).toBe("Félicitations !");
  });

  it("avec une photo, elle arrive en tête avec sa légende", () => {
    const mail = renderReviewRequestEmail({ ...base, context: "visite", step: 1, photoUrl: "https://cdn.example/p.jpg", propertyLabel: "3 pièces, Nice" });
    expect(mail.html).toContain('src="https://cdn.example/p.jpg"');
    expect(mail.html).toContain("Le bien que vous avez visité · 3 pièces, Nice");
  });
});
