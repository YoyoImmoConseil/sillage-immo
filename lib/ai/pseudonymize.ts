// Pseudonymisation avant envoi à un modèle distant (lot 0B, chantier G).
//
// Deux mécanismes :
//   1. les valeurs connues (noms, mails, téléphones tirés de la fiche) sont
//      remplacées par des jetons stables ("[personne 1]", "[mail 1]") ; la
//      table de correspondance reste dans le processus et permet de rétablir
//      les vraies valeurs dans la réponse du modèle ;
//   2. ce qui ressemble à un mail, un téléphone ou un IBAN dans le texte libre
//      est masqué sans retour possible (même logique que lib/ai/pii-mask.ts).
//
// La table de correspondance n'est jamais envoyée ni journalisée.

import { maskPiiInText } from "./pii-mask";

export type KnownValueKind = "personne" | "mail" | "telephone" | "adresse";

export type KnownValue = {
  kind: KnownValueKind;
  value: string | null | undefined;
};

const IBAN_RE =
  /\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]{4}){3,7}(?:[ ]?[A-Z0-9]{1,4})?\b/g;

// Dates et horodatages ISO : le masque des téléphones, volontairement large,
// les prendrait pour des numéros. On les met à l'abri le temps du masquage.
const ISO_DATE_RE =
  /\b\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?/g;

const maskFreeText = (text: string): string => {
  const dates: string[] = [];
  const shielded = text.replace(ISO_DATE_RE, (match) => {
    dates.push(match);
    return `\u0000d${dates.length - 1}\u0000`;
  });
  return maskPiiInText(shielded).replace(
    /\u0000d(\d+)\u0000/g,
    (_, index) => dates[Number(index)],
  );
};

const escapeRegExp = (value: string) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export type Pseudonymizer = {
  /** Remplace les valeurs connues par des jetons, puis masque le reste. */
  apply: (text: string) => string;
  /** Rétablit les valeurs connues dans une réponse du modèle. */
  restore: (text: string) => string;
  /** Nombre de valeurs connues suivies (pour les journaux, sans les valeurs). */
  trackedCount: number;
};

export const createPseudonymizer = (
  known: readonly KnownValue[] = [],
): Pseudonymizer => {
  const counters: Record<KnownValueKind, number> = {
    personne: 0,
    mail: 0,
    telephone: 0,
    adresse: 0,
  };
  const byValue = new Map<string, string>();
  const byToken = new Map<string, string>();

  for (const entry of known) {
    const value = entry.value?.trim();
    // Une valeur trop courte remplacerait des morceaux de mots sans rapport.
    if (!value || value.length < 3) continue;
    const key = value.toLowerCase();
    if (byValue.has(key)) continue;
    counters[entry.kind] += 1;
    const token = `[${entry.kind} ${counters[entry.kind]}]`;
    byValue.set(key, token);
    byToken.set(token, value);
  }

  // Les valeurs longues d'abord : "Marie Dupont" avant "Dupont".
  const ordered = [...byValue.entries()].sort(
    (a, b) => b[0].length - a[0].length,
  );

  const apply = (text: string): string => {
    if (typeof text !== "string" || text.length === 0) return text;
    let out = text;
    for (const [value, token] of ordered) {
      out = out.replace(new RegExp(escapeRegExp(value), "gi"), token);
    }
    out = out.replace(IBAN_RE, "[iban masqué]");
    return maskFreeText(out);
  };

  const restore = (text: string): string => {
    if (typeof text !== "string" || text.length === 0) return text;
    let out = text;
    for (const [token, value] of byToken) {
      out = out.split(token).join(value);
    }
    return out;
  };

  return { apply, restore, trackedCount: byToken.size };
};
