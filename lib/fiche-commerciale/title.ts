import { humanizeListingTitle } from "@/lib/properties/listing-title";
import { deriveVitrineQuartierFromTitle } from "@/lib/properties/vitrine-editorial";

const SEPARATORS = /^[\s,:;|–—-]+/;
const STREET_START = /^(avenue|rue|boulevard|bd|place|quai|promenade|chemin|route|impasse|passage|square|corniche|montée|traverse|allée)\b/i;

const fold = (value: string) =>
  Array.from(value)
    .map((char) => char.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()[0] ?? char)
    .join("");

/** Retire `prefix` en tête de `title` s'il y est comme mot entier (casse et accents ignorés). */
const stripLeading = (title: string, prefix: string | null) => {
  if (!prefix || !fold(title).startsWith(fold(prefix))) return title;
  const rest = Array.from(title).slice(Array.from(prefix).length).join("");
  if (/^[\p{L}\p{N}]/u.test(rest)) return title;
  return rest.replace(SEPARATORS, "");
};

/**
 * Titre de l'annonce pour la fiche : la ville et le quartier, déjà écrits dans
 * l'accroche, sont retirés en tête, et les capitales passent en casse normale
 * (règle du site). Un nom de rue est gardé : l'accroche ne le dit pas.
 */
export const buildSheetTitle = (input: { title: string | null; city: string | null; quartier: string | null }) => {
  const full = (input.title ?? "").replace(/\s+/g, " ").trim();
  let title = stripLeading(full, (input.city ?? "").trim() || null);
  if (input.quartier) {
    const derived = deriveVitrineQuartierFromTitle(full);
    const before = title;
    title = stripLeading(title, input.quartier);
    if (title === before && derived && !STREET_START.test(derived)) title = stripLeading(title, derived);
  }
  // Segment par segment : « AVENUE PAUL ARÈNE – Studio lumineux » mêle les deux casses.
  const shown = (title || full)
    .split(/\s+[|–—]\s+/)
    .map((segment) => humanizeListingTitle(segment) ?? "")
    .join(" – ");
  return shown.charAt(0).toLocaleUpperCase("fr-FR") + shown.slice(1);
};

/** Premier segment du titre, pour le bandeau de la galerie. */
export const shortSheetTitle = (title: string) => title.split(" – ")[0] ?? title;

const LOWERCASE_WORDS = new Set(["de", "des", "du", "la", "le", "les", "et", "sur"]);

/** « PARC IMPERIAL » → « Parc Imperial » ; une saisie en casse mixte est gardée. */
export const displayQuartier = (quartier: string) =>
  quartier !== quartier.toLocaleUpperCase("fr-FR")
    ? quartier
    : quartier
        .toLocaleLowerCase("fr-FR")
        .split(/(?<=[ -])/)
        .map((word, index) =>
          index > 0 && LOWERCASE_WORDS.has(word.replace(/[ -]$/, "")) ? word : word.charAt(0).toLocaleUpperCase("fr-FR") + word.slice(1)
        )
        .join("");
