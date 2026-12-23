import { describe, expect, it } from "vitest";
import { SILLAGE_FEES } from "@/lib/brand/company";
import { isBuyerFeeSale } from "@/lib/properties/sale-fees";
import { buildPropertySaleSnapshot } from "@/services/properties/property-presentation";
import type { Database } from "@/types/db/supabase";

type PropertyRow = Database["public"]["Tables"]["properties"]["Row"];
const withPayload = (raw_payload: Record<string, unknown>) => ({ raw_payload }) as unknown as PropertyRow;

describe("honoraires de vente — barème du 23/12/2026", () => {
  it("210 000 € à la charge du vendeur : 6 % du prix honoraires inclus, soit 12 600 € TTC", () => {
    expect(SILLAGE_FEES.saleTiers).toContainEqual({ range: "De 200 001 € à 500 000 €", fee: "6 %" });
    const price = buildPropertySaleSnapshot(withPayload({ vendor_percentage: 6 }), 210000);
    expect(price.feeChargeBearer).toBe("vendor");
    expect(price.feeAmountCents).toBe(1_260_000);
  });

  it("vente à la charge de l'acquéreur : repérée, qu'elle soit au pourcentage ou au forfait", () => {
    expect(isBuyerFeeSale({ buyer_percentage: 5 }, "sale")).toBe(true);
    expect(isBuyerFeeSale({ buyer_fixed_fee: 5000 }, "sale")).toBe(true);
    expect(isBuyerFeeSale({ vendor_percentage: 6, buyer_percentage: 0 }, "sale")).toBe(false);
    expect(isBuyerFeeSale(null, "sale")).toBe(false);
  });

  it("location : les honoraires du locataire ne bloquent rien", () => {
    expect(isBuyerFeeSale({ buyer_fixed_fee: 301.7 }, "let")).toBe(false);
  });
});
