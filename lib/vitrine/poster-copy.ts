import { buildLegalFooter } from "@/lib/print/legal-footer";

/**
 * Fiche vitrine — textes constants de l'affiche (pied de page, QR, titres).
 * La raison sociale vient du pied de page commun (`lib/print/legal-footer.ts`).
 */

export const VITRINE_FOOTER = buildLegalFooter({
  phone: "04 23 45 04 85",
  ending: "Barème des honoraires consultable en agence et sur sillage-immo.com",
});

export const VITRINE_QR_CAPTION = "SCANNEZ · FICHE & VISITE 3D";
export const VITRINE_DPE_TITLE = "PERFORMANCE ÉNERGÉTIQUE ET CLIMATIQUE";
export const VITRINE_ENERGY_SCALE_LABEL = "Classe énergie";
export const VITRINE_CLIMATE_SCALE_LABEL = "Classe climat (gaz à effet de serre)";

export const VITRINE_HEADLINE = {
  sale: "Bien à vendre",
  rental: "Bien à louer",
} as const;

export const VITRINE_PROPERTY_TYPE_LABELS: Record<string, string> = {
  apartment: "Appartement",
  flat: "Appartement",
  studio: "Studio",
  duplex: "Duplex",
  penthouse: "Penthouse",
  loft: "Loft",
  house: "Maison",
  villa: "Villa",
  townhouse: "Maison de ville",
  land: "Terrain",
  parking: "Parking",
  garage: "Garage",
  office: "Bureaux",
  commercial: "Local commercial",
  retail: "Local commercial",
  building: "Immeuble",
  warehouse: "Entrepôt",
};
