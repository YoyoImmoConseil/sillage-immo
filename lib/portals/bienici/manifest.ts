import { createHash } from "node:crypto";

/** Au plus 5 annonces en recette. */
export const BIENICI_RECETTE_MAX_LISTINGS = 5;

/** Date fixe des entrées du zip : le même contenu donne toujours le même zip. */
export const BIENICI_ZIP_FIXED_DATE = new Date(2026, 0, 1, 0, 0, 0);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const sha256 = (data: Buffer | string) => createHash("sha256").update(data).digest("hex");

/**
 * Liste d'annonces de recette choisie à la main (BIENICI_RECETTE_LISTING_IDS).
 * Vide, mal formée ou trop longue : on refuse, jamais de repli sur « tout ».
 */
export const parseRecetteListingIds = (raw: string): string[] => {
  const ids = Array.from(new Set(raw.split(/[\s,;]+/).map((id) => id.trim().toLowerCase()).filter(Boolean)));
  if (ids.length === 0) throw new Error("BIENICI_RECETTE_LISTING_IDS est vide : aucune annonce de recette choisie.");
  const invalid = ids.filter((id) => !UUID.test(id));
  if (invalid.length > 0) throw new Error(`Identifiant d'annonce invalide dans BIENICI_RECETTE_LISTING_IDS : ${invalid.join(", ")}.`);
  if (ids.length > BIENICI_RECETTE_MAX_LISTINGS) {
    throw new Error(`Recette limitée à ${BIENICI_RECETTE_MAX_LISTINGS} annonces (${ids.length} demandées).`);
  }
  return ids.sort();
};

export type BieniciSkipped = { listingId: string; propertyId: string; reason: string };

export type BieniciManifest = {
  /** Annonces attendues (liste de recette), triées. */
  expectedListingIds: string[];
  /** Annonces réellement présentes dans annonces.csv, triées. */
  includedListingIds: string[];
  includedReferences: string[];
  agencesSha256: string;
  annoncesSha256: string;
  zipSha256: string;
  zipBytes: number;
};

/**
 * Raisons qui interdisent le dépôt. Vide = dépôt possible.
 * « Annule et remplace » : tout écart avec la liste attendue retirerait des
 * annonces chez Bien'ici, donc on bloque au lieu de déposer un flux partiel.
 */
export const findBlockingReasons = (input: {
  expectedListingIds: string[];
  loadedListingIds: string[];
  includedListingIds: string[];
  excluded: Array<{ listingId: string; errors: string[] }>;
  skipped: BieniciSkipped[];
}): string[] => {
  const reasons: string[] = [];
  if (input.expectedListingIds.length === 0) reasons.push("Aucune annonce attendue.");
  if (input.includedListingIds.length === 0) reasons.push("Flux vide : il retirerait toutes les annonces.");
  const loaded = new Set(input.loadedListingIds);
  const included = new Set(input.includedListingIds);
  for (const id of input.expectedListingIds) {
    if (!loaded.has(id)) reasons.push(`Annonce ${id} introuvable ou non publiée.`);
  }
  for (const item of input.skipped) reasons.push(`Annonce ${item.listingId} écartée : ${item.reason}.`);
  for (const item of input.excluded) reasons.push(`Annonce ${item.listingId} écartée : ${item.errors.join(" ; ")}.`);
  for (const id of input.includedListingIds) {
    if (!input.expectedListingIds.includes(id)) reasons.push(`Annonce ${id} présente sans être attendue.`);
  }
  for (const id of input.expectedListingIds) {
    if (loaded.has(id) && !included.has(id) && !reasons.some((reason) => reason.includes(id))) {
      reasons.push(`Annonce ${id} absente du fichier.`);
    }
  }
  return reasons;
};

/** Écarts entre le manifeste validé (aperçu) et celui du fichier à transmettre. */
export const compareManifests = (
  validated: { zipSha256: string; listingIds: string[] },
  current: BieniciManifest
): string[] => {
  const differences: string[] = [];
  const a = [...validated.listingIds].map((id) => id.toLowerCase()).sort();
  const b = current.includedListingIds;
  if (a.length !== b.length || a.some((id, index) => id !== b[index])) {
    differences.push("La liste des annonces a changé depuis l'aperçu validé.");
  }
  if (validated.zipSha256.toLowerCase() !== current.zipSha256) {
    differences.push("Le contenu du zip a changé depuis l'aperçu validé (empreinte différente).");
  }
  return differences;
};
