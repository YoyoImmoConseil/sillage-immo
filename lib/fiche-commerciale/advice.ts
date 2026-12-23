/**
 * Fiche commerciale — règles pures de « l'avis du conseiller », partagées entre
 * le service, la route et le composant client.
 */

export const COMMERCIAL_ADVICE_MAX_LENGTH = 350;

/** Longueur en caractères affichés : « é » ou « ² » comptent pour 1. */
export const adviceLength = (value: string) => Array.from(value).length;

/** Un seul paragraphe, espaces réduits ; null si vide. */
export const normalizeCommercialAdvice = (input: unknown): string | null => {
  if (typeof input !== "string") return null;
  const value = input.replace(/\s+/g, " ").trim();
  return value.length > 0 ? value : null;
};

export const validateCommercialAdvice = (advice: string | null): string | null => {
  const length = adviceLength(advice ?? "");
  return length > COMMERCIAL_ADVICE_MAX_LENGTH
    ? `Avis du conseiller : ${length} caractères, maximum ${COMMERCIAL_ADVICE_MAX_LENGTH}.`
    : null;
};

/**
 * Ramène une proposition trop longue à ses premières phrases entières. Ne sert
 * qu'aux suggestions : un texte saisi n'est jamais coupé.
 */
export const fitSuggestedAdvice = (advice: string): string | null => {
  let kept = "";
  for (const sentence of advice.split(/(?<=[.!?…])\s+/)) {
    const next = kept ? `${kept} ${sentence}` : sentence;
    if (adviceLength(next) > COMMERCIAL_ADVICE_MAX_LENGTH) break;
    kept = next;
  }
  return kept || null;
};
