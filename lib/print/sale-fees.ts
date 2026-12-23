import { BUYER_FEES_NOT_ALLOWED_MESSAGE } from "@/lib/properties/sale-fees";
import type { PropertyFeeChargeBearer } from "@/types/domain/properties";

/** Mention d'honoraires d'une vente, commune aux supports imprimés. */
export const buildSaleFeeMentions = (bearer: PropertyFeeChargeBearer): { lines: string[]; errors: string[] } => {
  if (bearer === "vendor") return { lines: ["Honoraires à la charge du vendeur"], errors: [] };
  if (bearer === "buyer") return { lines: [], errors: [BUYER_FEES_NOT_ALLOWED_MESSAGE] };
  return { lines: [], errors: ["Charge des honoraires non renseignée dans SweepBright (ni vendeur ni acquéreur)."] };
};
