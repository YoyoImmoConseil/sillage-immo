/**
 * Pied de page légal des supports imprimés : une seule base, une fin propre à
 * chaque support (décision de Yoann du 23/12/2026).
 */
const IDENTITY = "Sillage Immo · IMMO CONSEIL, SARL au capital de 8 003,57 € · 35 rue Arson, 06300 Nice";
const REGISTRATION =
  "RCS Nice 344 290 705 · Carte professionnelle CPI 0605 2018 000 036 059 délivrée par la CCI Nice Côte d’Azur · " +
  "Garantie financière QBE 110 000 €";

export const buildLegalFooter = (input: { phone?: string; ending: string }) =>
  [IDENTITY, input.phone, REGISTRATION, input.ending].filter(Boolean).join(" · ");
