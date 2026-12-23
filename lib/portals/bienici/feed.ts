/**
 * Flux « single zip » de Bien'ici (spécification jointe au ticket ## 566164 ##,
 * copie dans les fichiers du projet sous passerelles/bienici-*) :
 * - un zip (nom libre) avec exactement agences.csv et annonces.csv (casse comprise) ;
 * - agences.csv : UTF-8, ligne d'en-tête, séparateur « ; », valeurs entre guillemets ;
 * - annonces.csv : Poliris 4.12 (334 champs), UTF-8, sans en-tête, champ 1 = techId
 *   de l'agence, champ 175 = identifiant d'annonce unique et constant ;
 * - « annule et remplace » : chaque zip contient toutes les annonces.
 *
 * Règles de qualité ajoutées à celles du flux Poliris (déjà validées par Figaro) :
 * - location d'habitation classée G : écartée par Bien'ici, on ne l'envoie pas ;
 * - photos en JPG, JPEG ou PNG seulement.
 */
import {
  SILLAGE_ADDRESS_CITY,
  SILLAGE_ADDRESS_POSTAL_CODE,
  SILLAGE_ADDRESS_STREET,
  SILLAGE_CONTACT_EMAIL,
  SILLAGE_LEGAL,
  SILLAGE_PHONE_DISPLAY,
} from "@/lib/brand/company";
import type { PolirisFields } from "@/lib/portals/poliris/format";
import type { PolirisListingResult } from "@/lib/portals/poliris/mapper";

/** Identifiant de l'agence dans le flux (techId), repris au champ 1 de chaque annonce. */
export const BIENICI_AGENCY_TECH_ID = "SILLAGE";

const AGENCY_COLUMNS = [
  "techId",
  "name",
  "corporateName",
  "street",
  "postalCode",
  "city",
  "rcs",
  "siret",
  "cardNumber",
  "network",
  "contactFirstName",
  "contactLastName",
  "phone",
  "fax",
  "email",
  "logoUrl",
  "saleEmail",
  "salePhone",
  "rentalEmail",
  "rentalPhone",
  "website",
] as const;

const csvCell = (value: string) => `"${value.replace(/"/g, "'").replace(/[\r\n]+/g, " ")}"`;

export const buildBieniciAgencesCsv = (input: { siteUrl: string }) => {
  const values: Record<(typeof AGENCY_COLUMNS)[number], string> = {
    techId: BIENICI_AGENCY_TECH_ID,
    name: SILLAGE_LEGAL.tradeName,
    corporateName: SILLAGE_LEGAL.legalName,
    street: SILLAGE_ADDRESS_STREET,
    postalCode: SILLAGE_ADDRESS_POSTAL_CODE,
    city: SILLAGE_ADDRESS_CITY,
    rcs: SILLAGE_LEGAL.rcs,
    siret: "",
    cardNumber: SILLAGE_LEGAL.professionalCard.split(" — ")[0],
    network: "",
    contactFirstName: "",
    contactLastName: "",
    phone: SILLAGE_PHONE_DISPLAY,
    fax: "",
    email: SILLAGE_CONTACT_EMAIL,
    logoUrl: "",
    saleEmail: "",
    salePhone: "",
    rentalEmail: "",
    rentalPhone: "",
    website: input.siteUrl,
  };
  const header = AGENCY_COLUMNS.join(";");
  const row = AGENCY_COLUMNS.map((column) => csvCell(values[column])).join(";");
  return `${header}\r\n${row}\r\n`;
};

const PHOTO_FIELDS = [
  ...Array.from({ length: 9 }, (_, i) => ({ photo: 85 + i, title: 94 + i })),
  ...Array.from({ length: 11 }, (_, i) => ({ photo: 164 + i, title: 274 + i })),
  ...Array.from({ length: 10 }, (_, i) => ({ photo: 264 + i, title: 285 + i })),
];

/** Le flux Poliris accepte GIF et BMP ; Bien'ici non. */
const REFUSED_IMAGE = /\.(gif|bmp)(\?|$)/i;

/**
 * Adapte une annonce Poliris au flux Bien'ici : techId de l'agence, contrôles
 * propres au portail, photos dans les formats acceptés (les autres sont
 * retirées et les suivantes remontées pour garder les emplacements contigus).
 */
export const adaptForBienici = (result: PolirisListingResult): PolirisListingResult => {
  const fields: PolirisFields = { ...result.fields, 1: BIENICI_AGENCY_TECH_ID };
  const errors = [...result.errors];
  const warnings = [...result.warnings];

  if (fields[3] === "location" && fields[177] === "G" && fields[4] !== "parking/box" && fields[4] !== "terrain") {
    errors.push("Location classée G au DPE : écartée par Bien'ici.");
  }

  const photos: Array<{ url: string; title: unknown }> = [];
  let dropped = 0;
  for (const slot of PHOTO_FIELDS) {
    const url = fields[slot.photo];
    delete fields[slot.photo];
    const title = fields[slot.title];
    delete fields[slot.title];
    if (typeof url !== "string" || !url) continue;
    if (REFUSED_IMAGE.test(url)) dropped += 1;
    else photos.push({ url, title });
  }
  photos.forEach((photo, index) => {
    const slot = PHOTO_FIELDS[index];
    fields[slot.photo] = photo.url;
    if (typeof photo.title === "string" && photo.title) fields[slot.title] = photo.title;
  });
  if (dropped > 0) warnings.push(`${dropped} photo(s) retirée(s) : Bien'ici n'accepte que JPG, JPEG et PNG.`);

  return { ...result, fields, errors, warnings };
};
