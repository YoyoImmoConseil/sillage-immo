import { describe, expect, it } from "vitest";

import { renderReviewDigestEmail, type ReviewDigestLine } from "@/lib/email/review-digest";

const line = (overrides: Partial<ReviewDigestLine> = {}): ReviewDigestLine => ({
  fullName: "Camille Durand",
  phone: "+33 6 12 34 56 78",
  email: "camille@example.org",
  contextLabel: "Acte · vendeur",
  step: 1,
  propertyLabel: "Rue Exemple, 06000 Nice",
  advisorName: "Yoann Uzzan",
  clicked: false,
  ...overrides,
});

describe("récapitulatif quotidien des demandes d'avis", () => {
  it("liste chaque client avec son téléphone cliquable", () => {
    const mail = renderReviewDigestEmail({ lines: [line(), line({ fullName: "Sam <Martin>", phone: null, step: 2, clicked: true })], dateLabel: "jeudi 17 décembre", adminUrl: "https://example.org/admin/avis-google" });
    expect(mail.subject).toContain("2 mails partis le jeudi 17 décembre");
    expect(mail.html).toContain('href="tel:+33612345678"');
    expect(mail.html).toContain("Sam &lt;Martin&gt;");
    expect(mail.html).toContain("pas de numéro");
    expect(mail.html).toContain("relance 1");
    expect(mail.html).toContain("a déjà cliqué");
    expect(mail.text).toContain("Camille Durand | +33 6 12 34 56 78");
  });

  it("accorde le sujet au singulier", () => {
    const mail = renderReviewDigestEmail({ lines: [line()], dateLabel: "jeudi 17 décembre", adminUrl: "https://example.org" });
    expect(mail.subject).toContain("1 mail parti le");
  });
});
