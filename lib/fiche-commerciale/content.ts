import type { Database } from "@/types/db/supabase";
import { getGeneralConditionLabel } from "@/lib/i18n/domain";
import { SILLAGE_PHONE_RAW } from "@/lib/brand/company";
import { buildCondoMentions } from "@/lib/print/condo";
import { buildEnergySection, type EnergyBlock } from "@/lib/print/energy";
import { asNumber, asRecord, formatArea, formatEuros, plural, readPath } from "@/lib/print/format";
import { buildLegalFooter } from "@/lib/print/legal-footer";
import { buildSaleFeeMentions } from "@/lib/print/sale-fees";
import { isDetailPageServed } from "@/lib/properties/canonical-types";
import { inferListingTransactionKind } from "@/lib/properties/listing-price";
import { formatPhoneDisplay } from "@/lib/team/card";
import { buildPropertyDerivedFields } from "@/services/properties/property-presentation";
import { buildSheetTitle, displayQuartier, shortSheetTitle } from "./title";

type PropertyRow = Database["public"]["Tables"]["properties"]["Row"];
type ListingRow = Pick<
  Database["public"]["Tables"]["property_listings"]["Row"],
  "price_amount" | "canonical_path" | "is_published" | "publication_status"
>;

/** Collaborateur connecté qui émet la fiche (et non le négociateur de l'annonce). */
export type SheetContact = {
  name: string;
  mobile: string | null;
  email: string | null;
  /** Identifiant de sa carte de visite, porté par le QR. */
  slug: string | null;
};

export type CommercialSheetContent = {
  kicker: string;
  title: string;
  galleryTitle: string;
  price: string;
  feeLines: string[];
  description: string;
  advice: string | null;
  highlights: string[];
  facts: string[];
  energy: EnergyBlock;
  energyParagraph: string;
  contact: SheetContact;
  agencyPhone: string;
  qrUrl: string;
  qrCaption: string;
  callToAction: string;
  footer: string;
};

export const COMMERCIAL_SHEET_GALLERY_MIN_PHOTOS = 6;
export const SHEET_ADVISOR_PARAM = "conseiller";
const AGENCY_PHONE = formatPhoneDisplay(SILLAGE_PHONE_RAW);

const SELLABLE_STATUSES = new Set(["available", "option", "agreement"]);

const ENERGY_LABELS: Array<[string, string]> = [
  ["gas", "gaz"],
  ["electricity", "électricité"],
  ["heat_pump", "pompe à chaleur"],
  ["fuel", "fioul"],
  ["geothermal", "géothermie"],
];
const HEATING_LABELS: Array<[string, string]> = [
  ["individual_heating", "individuel"],
  ["central_heating", "central"],
  ["central_heating_building", "collectif"],
];

const collapse = (value: string | null | undefined) =>
  (value ?? "")
    .replace(/\u202f/g, "\u00a0")
    .replace(/[\u200b\u200d\ufeff\ufe0e\ufe0f]/g, "")
    .replace(/[^\S\u00a0]+/g, " ")
    .trim();

const positive = (value: unknown) => {
  const number = asNumber(value);
  return number !== null && number > 0 ? number : null;
};

const checkedLabels = (root: unknown, labels: Array<[string, string]>) =>
  labels.filter(([key]) => asRecord(root)?.[key] === true).map(([, label]) => label);

const joinLine = (parts: Array<string | null>) => parts.filter(Boolean).join(" · ") || null;

const ordinalFloor = (floor: number) => (floor === 1 ? "1er" : `${floor}e`);

const buildFloorLine = (floor: number | null, totalFloors: number | null) => {
  if (floor === null || floor < 0) return null;
  if (floor === 0) return "Rez-de-chaussée";
  return `${ordinalFloor(floor)} étage${totalFloors !== null && totalFloors >= floor ? ` sur ${totalFloors}` : ""}`;
};

/** Lignes « En bref » : une valeur vide, nulle ou négative ne produit aucune ligne. */
const buildFacts = (property: PropertyRow, condoLines: string[]): string[] => {
  const raw = asRecord(property.raw_payload);
  const derived = buildPropertyDerivedFields(property, null);
  const { surfaces, rooms, amenities } = derived;
  const livingArea = positive(surfaces.livingArea);
  const carrezArea = positive(surfaces.loiCarrezArea);
  const plotArea = positive(surfaces.plotArea);
  const count = (value: unknown, one: string, many: string) => {
    const number = positive(value);
    return number === null ? null : plural(number, one, many);
  };
  const withArea = (label: string, area: number | null) => (positive(area) ? `${label} ${formatArea(area as number)}` : label);

  const year = positive(readPath(raw, ["building", "construction", "year"]));
  const condition = property.general_condition ? getGeneralConditionLabel(property.general_condition, "fr") : null;
  const heating = checkedLabels(readPath(raw, ["features", "heating_cooling"]), HEATING_LABELS);
  const energies = checkedLabels(readPath(raw, ["features", "energy"]), ENERGY_LABELS);
  const propertyTax = positive(readPath(raw, ["price_property_taxes", "amount"]));
  const rent =
    readPath(raw, ["occupancy", "occupied"]) === true ? positive(readPath(raw, ["occupancy", "current_rent", "amount"])) : null;

  const lines: Array<string | null> = [
    livingArea ? `Surface habitable : ${formatArea(livingArea)}` : null,
    carrezArea ? `Surface Carrez : ${formatArea(carrezArea)}` : null,
    plotArea ? `Terrain : ${formatArea(plotArea)}` : null,
    joinLine([
      count(rooms.roomCount, "pièce", "pièces"),
      count(asNumber(raw?.bedrooms) ?? property.bedrooms, "chambre", "chambres"),
    ]),
    joinLine([
      count(raw?.shower_rooms, "salle d’eau", "salles d’eau"),
      count(asNumber(raw?.bathrooms) ?? property.bathrooms, "salle de bains", "salles de bains"),
      count(raw?.toilets, "WC", "WC"),
    ]),
    joinLine([buildFloorLine(asNumber(rooms.floor), positive(rooms.totalFloors)), year ? `construction ${year}` : null]),
    condition ? `État : ${condition.charAt(0).toLowerCase()}${condition.slice(1)}` : null,
    heating.length > 0 ? `Chauffage : ${heating.join(", ")}` : null,
    energies.length > 0 ? `Énergie : ${energies.join(", ")}` : null,
    joinLine([
      readPath(raw, ["features", "heating_cooling", "air_conditioning"]) === true ? "climatisation" : null,
      readPath(raw, ["features", "ecology", "double_glazing"]) === true ? "double vitrage" : null,
      amenities.hasElevator === true ? "ascenseur" : null,
      readPath(raw, ["features", "comfort", "accessibility"]) === true ? "accès PMR" : null,
    ]),
    joinLine([
      amenities.hasBalcony === true ? withArea("balcon", surfaces.balconyArea) : null,
      amenities.hasTerrace === true ? withArea("terrasse", surfaces.terraceArea) : null,
      amenities.hasParking === true ? "parking" : null,
      amenities.hasCellar === true ? "cave" : null,
    ]),
    ...condoLines,
    propertyTax ? `Taxe foncière : ${formatEuros(propertyTax)}/an` : null,
    rent ? `Loyer actuel : ${formatEuros(rent, { decimals: Number.isInteger(rent) ? 0 : 2 })}/mois` : null,
  ];
  return lines
    .filter((line): line is string => Boolean(line))
    .map((line) => line.charAt(0).toLocaleUpperCase("fr-FR") + line.slice(1));
};

const statusError = (status: string | null) => {
  const value = (status ?? "").trim().toLowerCase();
  if (SELLABLE_STATUSES.has(value)) return null;
  if (value === "under_contract") {
    return "Bien au statut « under_contract » : sa page publique n'est plus en ligne, le QR mènerait à une page introuvable.";
  }
  return value
    ? `Statut SweepBright « ${value} » : la fiche commerciale est réservée aux ventes en cours.`
    : "Statut du bien absent dans SweepBright.";
};

export const buildCommercialSheetContent = (input: {
  property: PropertyRow;
  listing: ListingRow | null;
  contact: SheetContact;
  siteUrl: string;
}): { content: CommercialSheetContent; errors: string[]; warnings: string[] } => {
  const { property, listing, contact } = input;
  const errors: string[] = [];
  const warnings: string[] = [];
  const raw = asRecord(property.raw_payload);

  if (inferListingTransactionKind(property.negotiation) !== "sale") {
    errors.push("Fiche commerciale réservée aux ventes : la version location n'est pas encore prévue.");
  }
  const blockedStatus = statusError(property.availability_status);
  if (blockedStatus) errors.push(blockedStatus);

  // --- Bandeau -----------------------------------------------------------------
  const city = collapse(property.city);
  const quartier = collapse(property.vitrine_quartier) || null;
  if (!city) errors.push("Ville absente dans SweepBright.");
  if (!collapse(property.title)) errors.push("Titre de l'annonce absent dans SweepBright.");
  if (!quartier) warnings.push("Quartier non renseigné (bloc « Fiche vitrine ») : l'accroche n'affiche que la ville.");
  const place = [city, quartier].filter(Boolean).join(" · ").toLocaleUpperCase("fr-FR");
  const kicker = `À VENDRE · ${place}${property.postal_code ? ` (${property.postal_code})` : ""}`;
  const title = buildSheetTitle({ title: collapse(property.title), city, quartier });

  const priceAmount = positive(listing?.price_amount ?? readPath(raw, ["price", "amount"]));
  if (priceAmount === null) errors.push("Prix de vente absent dans SweepBright.");
  const derived = buildPropertyDerivedFields(property, priceAmount);
  const fees = buildSaleFeeMentions(derived.price.kind === "sale" ? derived.price.feeChargeBearer : null);
  errors.push(...fees.errors);

  // --- Textes ------------------------------------------------------------------
  const description = collapse(property.description);
  if (!description) errors.push("Descriptif absent dans SweepBright.");
  const highlights = Array.isArray(property.vitrine_highlights)
    ? property.vitrine_highlights.map((line) => (typeof line === "string" ? collapse(line) : "")).filter(Boolean)
    : [];

  const condo = buildCondoMentions(property);
  errors.push(...condo.errors);
  const energy = buildEnergySection(property);
  errors.push(...energy.errors);
  warnings.push(...energy.warnings);

  // --- Contact et QR -------------------------------------------------------------
  if (!contact.mobile) {
    warnings.push("Votre profil n'a pas de téléphone mobile : seul le numéro de l'agence apparaît sur la fiche.");
  }
  const siteUrl = input.siteUrl.replace(/\/+$/, "");
  const online =
    Boolean(listing?.canonical_path) &&
    isDetailPageServed({
      availabilityStatus: property.availability_status,
      isPublished: listing?.is_published,
      publicationStatus: listing?.publication_status,
    });
  let qrUrl = "";
  if (listing?.canonical_path && online) {
    qrUrl = `${siteUrl}${listing.canonical_path}`;
    if (contact.slug) qrUrl += `?${SHEET_ADVISOR_PARAM}=${encodeURIComponent(contact.slug)}`;
  } else if (!blockedStatus) {
    errors.push("La page publique de l'annonce est introuvable ou hors ligne (QR code).");
  }

  const hasTour = Boolean(collapse(property.virtual_tour_url));
  const reach = [
    `appelez ${contact.name} au ${contact.mobile ?? AGENCY_PHONE}`,
    contact.email ? `écrivez à ${contact.email}` : null,
  ].filter(Boolean);

  return {
    content: {
      kicker,
      title,
      galleryTitle: [shortSheetTitle(title), [city, quartier && displayQuartier(quartier)].filter(Boolean).join(" ")].filter(Boolean).join(" · "),
      price: priceAmount === null ? "" : formatEuros(priceAmount),
      feeLines: fees.lines,
      description,
      advice: collapse(property.commercial_advice) || null,
      highlights,
      facts: buildFacts(property, condo.lines),
      energy: energy.energy,
      energyParagraph: energy.paragraph,
      contact,
      agencyPhone: AGENCY_PHONE,
      qrUrl,
      qrCaption: hasTour ? "Fiche & visite 3D" : "Fiche en ligne",
      callToAction:
        `${hasTour ? "Toutes les photos et la visite virtuelle 3D sont" : "Toutes les photos sont"} sur sillage-immo.com. ` +
        `Pour organiser une visite, ${reach.join(" ou ")}.`,
      footer: buildLegalFooter({ ending: "Document non contractuel" }),
    },
    errors,
    warnings,
  };
};
