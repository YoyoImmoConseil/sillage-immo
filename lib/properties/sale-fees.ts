import { inferListingTransactionKind } from "@/lib/properties/listing-price";
import type { PropertyFeeChargeBearer } from "@/types/domain/properties";

/**
 * Le barème de l'agence ne prévoit que des honoraires à la charge du vendeur
 * (décision de Yoann du 23/12/2026). Message interne : ne jamais l'afficher
 * côté public.
 */
export const BUYER_FEES_NOT_ALLOWED_MESSAGE =
  "Mandat charge acquéreur non prévu par le barème : contacter Yoann";

const isPositive = (value: unknown) => {
  const amount = typeof value === "string" ? Number(value.replace(",", ".")) : value;
  return typeof amount === "number" && Number.isFinite(amount) && amount > 0;
};

export const inferFeeChargeBearer = (payload: unknown): PropertyFeeChargeBearer => {
  const estate = payload && typeof payload === "object" ? (payload as Record<string, unknown>) : null;
  if (isPositive(estate?.buyer_fixed_fee) || isPositive(estate?.buyer_percentage)) return "buyer";
  if (isPositive(estate?.vendor_fixed_fee) || isPositive(estate?.vendor_percentage)) return "vendor";
  return null;
};

/** En location, `buyer_*` porte les honoraires du locataire : seule la vente est concernée. */
export const isBuyerFeeSale = (payload: unknown, negotiation: string | null | undefined) =>
  inferListingTransactionKind(negotiation) === "sale" && inferFeeChargeBearer(payload) === "buyer";
