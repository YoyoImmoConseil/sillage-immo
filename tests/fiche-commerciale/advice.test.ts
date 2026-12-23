import { describe, expect, it } from "vitest";
import {
  COMMERCIAL_ADVICE_MAX_LENGTH,
  adviceLength,
  fitSuggestedAdvice,
  normalizeCommercialAdvice,
  validateCommercialAdvice,
} from "@/lib/fiche-commerciale/advice";

describe("avis du conseiller", () => {
  it("réduit les espaces et rend null quand il n'y a pas de texte", () => {
    expect(normalizeCommercialAdvice("  Beau\n\n volume. ")).toBe("Beau volume.");
    expect(normalizeCommercialAdvice(" \n ")).toBeNull();
    expect(normalizeCommercialAdvice(undefined)).toBeNull();
  });

  it("accepte 350 caractères, refuse 351", () => {
    expect(validateCommercialAdvice("é".repeat(350))).toBeNull();
    expect(validateCommercialAdvice("é".repeat(351))).toMatch(/351 caractères/);
    expect(validateCommercialAdvice(null)).toBeNull();
  });

  it("suggestion trop longue : garde des phrases entières, jamais une phrase coupée", () => {
    const sentence = `${"mot ".repeat(40).trim()}.`;
    const fitted = fitSuggestedAdvice([sentence, sentence, sentence].join(" "));
    expect(fitted).toBe(`${sentence} ${sentence}`);
    expect(adviceLength(fitted ?? "")).toBeLessThanOrEqual(COMMERCIAL_ADVICE_MAX_LENGTH);
    expect(fitSuggestedAdvice("a".repeat(400))).toBeNull();
  });
});
