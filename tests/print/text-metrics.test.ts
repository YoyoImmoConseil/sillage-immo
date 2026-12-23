import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { measurePrintText } from "@/services/print/text-metrics";

describe("measurePrintText — Montserrat Bold embarquée", () => {
  it("mesure les valeurs DPE à 13,5 pt dans les ordres de grandeur attendus", () => {
    const energy = measurePrintText("sans-bold", "282\u00a0kWh/m²/an", 13.5);
    const climate = measurePrintText("sans-bold", "61\u00a0kg CO₂/m²/an", 13.5);
    expect(energy).toBeGreaterThan(95);
    expect(energy).toBeLessThan(125);
    expect(climate).toBeGreaterThan(100);
    expect(climate).toBeLessThan(130);
    // Proportionnel au corps.
    expect(measurePrintText("sans-bold", "282\u00a0kWh/m²/an", 27)).toBeCloseTo(energy * 2, 6);
  });

  it("les glyphes utilisés (², ₂, espace insécable) existent dans la police", () => {
    const notdef = measurePrintText("sans-bold", "\uFFFF", 10);
    for (const glyph of ["²", "₂", "\u00a0", "/"]) {
      expect(measurePrintText("sans-bold", glyph, 10), glyph).not.toBe(notdef);
    }
  });
});
