import type { Database } from "@/types/db/supabase";

/**
 * Seule source du texte envoyé au modèle pour un bien. Deux règles :
 *  1. champs structurés : liste fermée, nombres et codes contrôlés ;
 *  2. textes libres (titre, descriptif, quartier, ville) : nettoyés AVANT
 *     l'envoi, phrase par phrase. Au moindre doute la phrase est retirée ; si
 *     les propriétaires du bien sont inconnus, titre et descriptif ne partent pas.
 */
type PropertyRow = Database["public"]["Tables"]["properties"]["Row"];

const asRecord = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;

const readPath = (root: unknown, path: string[]): unknown =>
  path.reduce<unknown>((current, key) => asRecord(current)?.[key], root);

const plain = (value: string) => value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const squash = (value: string) => plain(value).replace(/[^a-z0-9]/g, "");
const words = (value: string) => plain(value).split(/[^a-z0-9]+/).filter(Boolean);

const STREET_TYPES =
  "rue|r|avenue|ave|av|boulevard|blvd|bld|bd|impasse|imp|chemin|che|ch|allees?|all|place|pl|promenade|prom|quai|route|rte|square|sq|corniche|montee|traverse|passage|cours|voie|sentier|residence|lotissement";
const LINK_WORDS = new Set(["de", "du", "des", "la", "le", "les", "l", "d", "et", "a", "au", "aux", "bis", "ter", "the"]);

const EMAIL = /@|[([]\s*(?:at|arobase)\s*[)\]]|\barobase\b/;
const PHONE = /(?:\d[^\p{L}\d]*){9,}/u;
const NUMBERED_STREET = new RegExp(`\\d\\s*(?:bis|ter|quater|[a-d])?[\\s,]+(?:${STREET_TYPES})\\b`);
const NAMED_STREET = new RegExp(`\\b(?:${STREET_TYPES})\\s+(?:de|du|des|d|l|la|le|les|saint|sainte|st|ste)\\b`);
const CAPITALIZED_STREET = new RegExp(`(?<![\\p{L}\\d])(?:${STREET_TYPES})\\.?\\s+\\p{Lu}`, "u");
const PERSON =
  /\b(?:mr|mme|mlle|messieurs|mesdames|monsieur|madame|mademoiselle|maitre|famille|consorts|succession|indivision|proprietaires?|vendeurs?|vendeuses?|bailleurs?|locataires?|contact(?:er|ez)?|tel|telephones?|portable|mobile|e-?mail|mail|courriel|appel(?:er|ez)|joindre|digicode|code)\b/;
const CIVILITY = /(?<![\p{L}\d])M\.?\s+\p{Lu}/u;

type Known = { long: string[]; short: Set<string>; hasOwner: boolean };

/** Noms, coordonnées et rue du bien, lus dans nos propres données pour être cherchés dans les textes. */
const collectKnown = (property: PropertyRow): Known => {
  const tokens = new Set<string>();
  const add = (value: unknown) => {
    if (typeof value !== "string") return;
    for (const word of words(value)) if (word.length > 1 && !LINK_WORDS.has(word)) tokens.add(word);
  };
  let hasOwner = false;
  const visit = (value: unknown, key: string): void => {
    if (Array.isArray(value)) return value.forEach((item) => visit(item, key));
    const record = asRecord(value);
    if (record) return Object.entries(record).forEach(([child, item]) => visit(item, child));
    if (typeof value !== "string" || !value.trim()) return;
    if (/name|company|denomination/i.test(key)) {
      hasOwner = true;
      add(value);
    } else if (/mail/i.test(key) || value.includes("@")) add(value.split("@")[0]);
  };
  visit(readPath(property.raw_payload, ["vendors"]), "vendors");

  const long = [...tokens].filter((token) => token.length >= 5);
  const short = new Set([...tokens].filter((token) => token.length < 5));
  const street = words(property.street ?? "")
    .filter((word) => !LINK_WORDS.has(word) && !new RegExp(`^(?:${STREET_TYPES})$`).test(word))
    .join("");
  if (street.length >= 3) long.push(street);
  return { long, short, hasOwner };
};

const isSensitive = (value: string, known: Known) => {
  const text = value.normalize("NFKC");
  const flat = plain(text);
  const packed = squash(text);
  return (
    EMAIL.test(flat) ||
    PHONE.test(text) ||
    NUMBERED_STREET.test(flat) ||
    NAMED_STREET.test(flat.replace(/['’]/g, " ")) ||
    CAPITALIZED_STREET.test(text) ||
    PERSON.test(flat) ||
    CIVILITY.test(text) ||
    known.long.some((token) => packed.includes(token)) ||
    words(text).some((word) => known.short.has(word))
  );
};

const cleanText = (value: string | null | undefined, known: Known) =>
  (value ?? "")
    .normalize("NFC")
    .replace(/\p{Cf}/gu, "")
    .replace(/\s+/g, " ")
    // « M. », « R. », « Tél. » ne terminent pas une phrase.
    .replace(/(?<![\p{L}\d])(M|Mr|Mme|R|Av|Ave|Bd|Bld|Ch|Pl|Imp|Rte|St|Ste|T[ée]l)\.\s/giu, "$1 ")
    .split(/(?<=[.!?…;])\s+/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence && !isSensitive(sentence, known))
    .join(" ");

export const buildPropertyPrompt = (property: PropertyRow, options?: { quartier?: string | null }): string => {
  const known = collectKnown(property);
  const raw = property.raw_payload;
  const facts: string[] = [];
  const number = (label: string, value: unknown) => {
    if (typeof value === "number" && Number.isFinite(value)) facts.push(`${label} : ${value}`);
  };
  const isCode = (value: unknown): value is string =>
    typeof value === "string" && /^[a-z][a-z0-9_-]{0,39}$/i.test(value) && !isSensitive(value.replace(/[_-]/g, " "), known);
  const code = (label: string, value: unknown) => {
    if (value === true) facts.push(`${label} : oui`);
    else if (isCode(value)) facts.push(`${label} : ${value}`);
  };

  code("Type", property.property_type);
  const city = cleanText(property.city, known);
  if (city) facts.push(`Ville : ${city}`);
  number("Surface habitable (m²)", property.living_area);
  number("Surface Carrez (m²)", readPath(raw, ["sizes", "loi_carrez_area", "size"]));
  number("Pièces", property.rooms);
  number("Chambres", property.bedrooms);
  number("Salles de bain", property.bathrooms);
  number("Étage", property.floor);
  code("Terrasse", property.has_terrace);
  code("Ascenseur", property.has_elevator);
  code("État général", property.general_condition);
  const amenities = readPath(raw, ["amenities"]);
  const amenityCodes = (
    Array.isArray(amenities)
      ? amenities
      : Object.entries(asRecord(amenities) ?? {}).flatMap(([key, value]) => (value === true ? [key] : []))
  ).filter(isCode);
  if (amenityCodes.length > 0) facts.push(`Équipements : ${amenityCodes.join(", ")}`);
  code("Climatisation", readPath(raw, ["features", "heating_cooling", "air_conditioning"]));
  code("Orientation", readPath(raw, ["orientation"]));
  number("Année de construction", readPath(raw, ["building", "construction", "year"]));
  code("DPE", readPath(property.legal, ["energy", "dpe"]) ?? readPath(property.legal, ["energy", "epc_value"]));
  code("Vue", readPath(raw, ["view"]));

  const quartier = cleanText(options?.quartier, known);
  const structured = `${quartier ? `Quartier : ${quartier}\n` : ""}Caractéristiques :\n- ${facts.join("\n- ") || "aucune"}`;
  if (!known.hasOwner) return structured;

  const title = cleanText(property.title, known);
  const description = cleanText(property.description, known).slice(0, 4000);
  // Une donnée coupée entre deux phrases gardées ne se voit que sur l'ensemble.
  const free = `${title} ${description}`;
  if (PHONE.test(free) || known.long.some((token) => squash(free).includes(token))) return structured;
  return `${title ? `Titre : ${title}\n` : ""}${structured}${description ? `\n\nDescription :\n${description}` : ""}`;
};
