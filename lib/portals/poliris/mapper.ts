import type { Database } from "@/types/db/supabase";
import { resolveLocalizedText } from "@/lib/i18n/localized-content";
import { normalizeListingDescriptionFees } from "@/lib/properties/listing-description";
import { fromCents } from "@/lib/properties/money";
import { buildPropertyDerivedFields } from "@/services/properties/property-presentation";
import { formatPolirisDate, sanitizePolirisText, type PolirisFields } from "./format";

type ListingRow = Database["public"]["Tables"]["property_listings"]["Row"];
type PropertyRow = Database["public"]["Tables"]["properties"]["Row"];
type MediaRow = Database["public"]["Tables"]["property_media"]["Row"];

export type PolirisContext = {
  /** Identifiant agence fourni par le portail (Figaro Immobilier : 140081). */
  agencyId: string;
  /** Site de l'agence, sans slash final (champ 137). */
  siteUrl: string;
  /** Barème des honoraires (champ 307), identique sur toutes les annonces. */
  feeScaleUrl: string | null;
};

export type PolirisListingResult = {
  listingId: string;
  propertyId: string;
  reference: string;
  title: string;
  fields: PolirisFields;
  /** Champ obligatoire manquant : l'annonce n'est pas exportée. */
  errors: string[];
  /** Donnée absente ou supposée : l'annonce part, à vérifier. */
  warnings: string[];
};

const asRecord = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;

const readPath = (root: unknown, path: string[]): unknown => {
  let current: unknown = root;
  for (const key of path) {
    const record = asRecord(current);
    if (!record) return undefined;
    current = record[key];
  }
  return current;
};

const asString = (value: unknown) =>
  typeof value === "string" && value.trim() ? value.trim() : typeof value === "number" ? String(value) : null;

const asNumber = (value: unknown) => {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value.replace(",", "."));
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
};

const positive = (value: number | null | undefined) => (typeof value === "number" && value > 0 ? value : null);

const euros = (cents: number | null | undefined) => (typeof cents === "number" ? fromCents(cents) : null);

const amenityTokens = (raw: Record<string, unknown> | null) =>
  Array.isArray(raw?.amenities)
    ? raw.amenities.filter((item): item is string => typeof item === "string").map((item) => item.toLowerCase())
    : [];

/** Type de bien SweepBright → valeur fermée du champ 4. */
const POLIRIS_PROPERTY_TYPES: Record<string, string> = {
  apartment: "appartement",
  appartement: "appartement",
  flat: "appartement",
  penthouse: "appartement",
  studio: "appartement",
  duplex: "appartement",
  triplex: "appartement",
  loft: "loft/atelier/surface",
  house: "maison/villa",
  maison: "maison/villa",
  villa: "maison/villa",
  land: "terrain",
  terrain: "terrain",
  parking: "parking/box",
  garage: "parking/box",
  office: "bureaux",
  bureau: "bureaux",
  commercial: "local",
  shop: "boutique",
  retail: "boutique",
  building: "immeuble",
  immeuble: "immeuble",
};

/** Sous-type SweepBright → liste fermée du champ 181 (sinon vide). */
const POLIRIS_SUB_TYPES: Record<string, string> = {
  villa: "villa",
  loft: "loft",
  duplex: "duplex",
  triplex: "triplex",
  mas: "mas",
  bastide: "bastide",
  chalet: "chalet",
  townhouse: "maison de ville",
  town_house: "maison de ville",
  village_house: "maison de village",
  farmhouse: "ferme",
  mansion: "maison de maître",
  studio: "studette",
};

const TYPE_LABELS: Record<string, string> = {
  appartement: "Appartement",
  "maison/villa": "Maison",
  terrain: "Terrain",
  "parking/box": "Parking",
  bureaux: "Bureaux",
  local: "Local commercial",
  boutique: "Boutique",
  immeuble: "Immeuble",
  "loft/atelier/surface": "Loft",
  inconnu: "Bien",
};

const PHOTO_FIELDS = [
  ...Array.from({ length: 9 }, (_, i) => ({ photo: 85 + i, title: 94 + i })),
  ...Array.from({ length: 11 }, (_, i) => ({ photo: 164 + i, title: 274 + i })),
  ...Array.from({ length: 10 }, (_, i) => ({ photo: 264 + i, title: 285 + i })),
];

const ACCEPTED_IMAGE = /\.(jpe?g|png|gif|bmp)(\?|$)/i;
const ACCEPTED_CONTENT_TYPES = new Set(["image/jpeg", "image/jpg", "image/png", "image/gif", "image/bmp"]);

const isAcceptedImage = (media: MediaRow, url: string) => {
  if (media.content_type) return ACCEPTED_CONTENT_TYPES.has(media.content_type.toLowerCase());
  return ACCEPTED_IMAGE.test(url);
};

/**
 * Référence d'annonce (champ 2, 20 caractères max) : elle doit rester
 * constante pendant toute la vie de l'annonce, c'est la clé de mise à jour et
 * de suppression côté portail. Elle dérive donc de l'identifiant interne de
 * l'annonce, jamais d'un champ saisi (mandat, titre) qui peut changer.
 */
export const buildPolirisReference = (listing: Pick<ListingRow, "id" | "business_type">) =>
  `SIL${listing.business_type === "rental" ? "L" : "V"}${listing.id.replace(/-/g, "").slice(0, 10).toUpperCase()}`;

const digitsPhone = (value: unknown) => {
  const text = asString(value);
  if (!text) return null;
  let digits = text.replace(/[^\d+]/g, "");
  if (digits.startsWith("+33")) digits = `0${digits.slice(3)}`;
  return /^0\d{9}$/.test(digits) ? digits : null;
};

const dpeVersion = (date: string | null) => {
  if (!date) return null;
  return date < "2021-07-01" ? "DPE_v01-2011" : "DPE_v07-2021";
};

/** Types sans obligation de DPE dans le flux (pas de surface chauffée). */
const DPE_EXEMPT_TYPES = new Set(["terrain", "parking/box"]);

const normalizeLabel = (value: string | null) => {
  const label = value?.trim().toUpperCase() ?? null;
  if (!label) return null;
  if (/^[A-G]$/.test(label)) return label;
  if (["NS", "NON SOUMIS", "NOT_APPLICABLE", "EXEMPT"].includes(label)) return "NS";
  return null;
};

const isThirdPartyVideo = (url: string | null) =>
  Boolean(url && /^https?:\/\/(www\.)?(youtube\.com|youtu\.be|vimeo\.com|player\.vimeo\.com)\//i.test(url));

export const buildPolirisListing = (input: {
  listing: ListingRow;
  property: PropertyRow;
  media: MediaRow[];
  context: PolirisContext;
}): PolirisListingResult => {
  const { listing, property, media, context } = input;
  const raw = asRecord(property.raw_payload);
  const legal = asRecord(property.legal);
  const derived = buildPropertyDerivedFields(property, listing.price_amount);
  const errors: string[] = [];
  const warnings: string[] = [];
  const f: PolirisFields = {};
  const isRental = listing.business_type === "rental";
  const reference = buildPolirisReference(listing);

  // --- Identification ------------------------------------------------------
  f[1] = context.agencyId;
  f[2] = reference;
  f[3] = isRental ? "location" : "vente";
  f[175] = listing.id.replace(/-/g, "").slice(0, 30);

  const typeKey = (property.property_type ?? listing.property_type ?? "").trim().toLowerCase();
  const polirisType = POLIRIS_PROPERTY_TYPES[typeKey] ?? "inconnu";
  if (polirisType === "inconnu") warnings.push(`Type de bien « ${typeKey || "vide"} » non reconnu : envoyé « inconnu ».`);
  f[4] = polirisType;
  const subType = POLIRIS_SUB_TYPES[(property.sub_type ?? "").trim().toLowerCase()];
  if (subType) f[181] = subType;

  // --- Localisation -----------------------------------------------------------
  const postalCode = (property.postal_code ?? listing.postal_code ?? "").replace(/\s+/g, "");
  if (!/^\d{5}$/.test(postalCode)) errors.push("Code postal absent ou incomplet.");
  const city = (property.city ?? listing.city ?? "").trim();
  if (!city) errors.push("Ville absente.");
  f[5] = postalCode;
  f[6] = city;
  f[7] = "France";
  const street = [property.street_number, property.street].filter(Boolean).join(" ").trim();
  if (street) f[8] = sanitizePolirisText(street, 128);
  if (typeof property.latitude === "number" && typeof property.longitude === "number") {
    f[298] = property.latitude;
    f[299] = property.longitude;
  } else if (!street) {
    warnings.push("Ni adresse ni coordonnées GPS : le portail ne pourra pas géolocaliser le bien.");
  }

  // --- Prix et honoraires (loi ALUR) ----------------------------------------------
  const price = derived.price;
  if (price.kind === "rental") {
    const rentCc = euros(price.rentIncludingChargesCents);
    if (!rentCc) errors.push("Loyer charges comprises absent.");
    f[11] = rentCc;
    f[13] = true;
    f[15] = euros(price.totalTenantFeesCents) ?? 0;
    if (price.totalTenantFeesCents === null) warnings.push("Honoraires locataire absents : envoyés à 0.");
    f[23] = euros(price.chargesProvisionCents) ?? 0;
    // SweepBright ne dit pas comment les charges sont réglées. La provision
    // avec régularisation annuelle est le cas du bail nu ; à confirmer bien
    // par bien tant que la donnée n'existe pas dans le logiciel.
    f[304] = "2";
    warnings.push("Modalité des charges non renseignée : envoyée « provision avec régularisation annuelle ».");
    f[305] = euros(price.rentSupplementCents);
    f[306] = euros(price.inventoryReportFeesCents);
    f[161] = euros(price.securityDepositCents);
    f[331] = euros(price.rentExcludingChargesCents);
    const furnished = readPath(raw, ["features", "comfort", "furnished"]);
    if (typeof furnished === "boolean") f[26] = furnished;
  } else {
    const salePrice = positive(listing.price_amount);
    if (!salePrice) errors.push("Prix de vente absent.");
    f[11] = salePrice;
    if (price.feeChargeBearer === "buyer" && salePrice) {
      const buyerPercentage = positive(asNumber(raw?.buyer_percentage));
      const feeEuros = euros(price.feeAmountCents);
      let netPrice: number | null = null;
      let percentage: number | null = null;
      if (buyerPercentage) {
        percentage = buyerPercentage;
        netPrice = Math.round(salePrice / (1 + buyerPercentage / 100));
      } else if (feeEuros && feeEuros < salePrice) {
        netPrice = salePrice - feeEuros;
        percentage = (feeEuros / netPrice) * 100;
      }
      if (netPrice === null || percentage === null) {
        errors.push("Honoraires à la charge de l'acquéreur sans montant ni pourcentage exploitable.");
      }
      f[302] = "1";
      f[15] = percentage;
      f[303] = netPrice;
    } else if (price.feeChargeBearer === "vendor") {
      f[302] = "2";
      f[15] = 0;
    } else {
      errors.push("Charge des honoraires (acquéreur ou vendeur) non renseignée.");
    }
  }
  if (context.feeScaleUrl) f[307] = context.feeScaleUrl;

  // --- Copropriété (loi ALUR) ----------------------------------------------
  const lotCount = positive(derived.condo.lotCount);
  if (lotCount) {
    f[258] = true;
    f[259] = lotCount;
    f[260] = positive(derived.condo.annualCharges);
    const litigation = readPath(legal, ["regulations", "ongoing_litigation"]);
    if (typeof litigation === "boolean") f[261] = litigation;
  }

  // --- Surfaces, pièces, étages ---------------------------------------------
  f[16] = positive(property.living_area ?? listing.living_area);
  f[17] = positive(property.plot_area);
  f[18] = positive(derived.rooms.roomCount);
  f[19] = positive(derived.rooms.bedrooms);
  if (typeof derived.rooms.floor === "number" && derived.rooms.floor >= 0) f[24] = derived.rooms.floor;
  f[25] = positive(derived.rooms.totalFloors);
  f[27] = positive(asNumber(readPath(raw, ["building", "construction", "year"])));
  f[29] = positive(derived.rooms.bathrooms);
  f[30] = positive(asNumber(raw?.shower_rooms));
  f[216] = positive(derived.surfaces.livingRoomArea);

  // --- Équipements --------------------------------------------------------
  const tokens = amenityTokens(raw);
  const has = (...needles: string[]) => tokens.some((token) => needles.some((needle) => token.includes(needle)));
  const amenities = derived.amenities;
  const exposure = (amenities.exposure ?? "").toLowerCase();
  if (exposure) {
    const sides = exposure.split(/[-\s/]+/);
    f[35] = sides.includes("sud");
    f[36] = sides.includes("est");
    f[37] = sides.includes("ouest");
    f[38] = sides.includes("nord");
  }
  if (amenities.hasBalcony) {
    f[39] = 1;
    f[40] = positive(derived.surfaces.balconyArea);
  }
  if (typeof amenities.hasElevator === "boolean") f[41] = amenities.hasElevator;
  if (amenities.hasCellar) f[42] = true;
  if (typeof amenities.hasTerrace === "boolean") f[48] = amenities.hasTerrace;
  if (amenities.hasTerrace) f[329] = positive(derived.surfaces.terraceArea);
  if (readPath(raw, ["features", "heating_cooling", "air_conditioning"]) === true || has("air_conditioning")) f[64] = true;
  if (has("pool", "swimming")) f[65] = true;
  if (amenities.seaView) f[160] = true;

  // --- Textes ---------------------------------------------------------------
  const typeLabel = TYPE_LABELS[polirisType] ?? "Bien";
  const rooms = positive(derived.rooms.roomCount);
  const surface = positive(property.living_area ?? listing.living_area);
  const generatedTitle = [
    typeLabel,
    rooms ? `${rooms} pièce${rooms > 1 ? "s" : ""}` : null,
    surface ? `${String(Math.round(surface * 100) / 100).replace(".", ",")} m²` : null,
  ]
    .filter(Boolean)
    .join(" ");
  const ownTitle = resolveLocalizedText({
    locale: "fr",
    field: "title",
    fallback: listing.title ?? property.title,
    sources: [listing.listing_metadata, property.metadata, property.raw_payload],
  });
  // Les titres SweepBright sont souvent des phrases en capitales de plus de
  // 64 caractères : on préfère alors un libellé court et régulier.
  const title = ownTitle && ownTitle.length <= 64 ? ownTitle : generatedTitle;
  f[20] = sanitizePolirisText(title, 64);

  const description = normalizeListingDescriptionFees({
    description: resolveLocalizedText({
      locale: "fr",
      field: "description",
      fallback: property.description,
      sources: [property.metadata, property.raw_payload],
    }),
    price,
    locale: "fr",
  });
  if (!description || description.trim().length < 50) errors.push("Descriptif absent ou trop court.");
  if (description) f[21] = sanitizePolirisText(description, 4000);

  // --- DPE ------------------------------------------------------------------
  const energy = derived.energy;
  const energyRaw = asRecord(legal?.energy);
  const dpeLabel = normalizeLabel(energy.dpeLabel);
  const gesLabel = normalizeLabel(energy.gesLabel);
  if (dpeLabel) {
    f[177] = dpeLabel;
    if (dpeLabel !== "NS") f[176] = energy.dpeValue !== null ? Math.round(energy.dpeValue) : null;
  } else if (!DPE_EXEMPT_TYPES.has(polirisType)) {
    // Les portails refusent une annonce sans DPE (étiquette ou « non soumis ») :
    // on l'écarte du flux plutôt que de l'envoyer vide.
    errors.push("Étiquette DPE absente (ni classe A à G, ni « non soumis »).");
  }
  if (dpeLabel && dpeLabel !== "NS" && !gesLabel) {
    errors.push("Étiquette GES absente alors que le DPE est renseigné.");
  }
  if (gesLabel) {
    f[179] = gesLabel;
    if (gesLabel !== "NS") f[178] = energy.gesValue !== null ? Math.round(energy.gesValue) : null;
  }
  const dpeDate = asString(energyRaw?.dpe_date);
  if (dpeDate) {
    f[324] = formatPolirisDate(dpeDate);
    f[325] = dpeVersion(dpeDate.slice(0, 10));
  }
  const costMin = positive(asNumber(readPath(energyRaw, ["estimated_energy_costs", "minimum", "amount"])));
  const costMax = positive(asNumber(readPath(energyRaw, ["estimated_energy_costs", "maximum", "amount"])));
  const costYear = asNumber(readPath(energyRaw, ["estimated_energy_costs", "year"]));
  if (costMin && costMax) {
    f[326] = costMin;
    f[327] = costMax;
    if (costYear) f[328] = `01/01/${costYear}`;
  }

  // --- Photos et plans (30 au plus, positions imposées) -------------------------
  const visuals = media
    .filter((item) => item.kind === "image" || item.kind === "plan")
    .sort((a, b) => (a.kind === b.kind ? a.ordinal - b.ordinal : a.kind === "image" ? -1 : 1));
  let photoIndex = 0;
  let skipped = 0;
  for (const item of visuals) {
    if (photoIndex >= PHOTO_FIELDS.length) break;
    const url = item.cached_url ?? item.remote_url;
    if (!url || !/^https?:\/\//.test(url) || !isAcceptedImage(item, url)) {
      skipped += 1;
      continue;
    }
    if (!item.cached_url && item.expires_at) {
      warnings.push("Photo servie par un lien SweepBright temporaire (pas encore copiée dans notre stockage).");
    }
    const slot = PHOTO_FIELDS[photoIndex];
    f[slot.photo] = url;
    if (item.title) f[slot.title] = sanitizePolirisText(item.title, 256);
    photoIndex += 1;
  }
  if (skipped > 0) warnings.push(`${skipped} visuel(s) écarté(s) : format non accepté (JPG, PNG, GIF, BMP) ou lien absent.`);
  if (photoIndex === 0) warnings.push("Aucune photo.");

  // --- Liens, contact, mandat -------------------------------------------------
  if (property.virtual_tour_url?.startsWith("https://")) f[104] = property.virtual_tour_url;
  if (isThirdPartyVideo(property.video_url)) f[142] = property.video_url;
  f[137] = context.siteUrl;

  const negotiator = asRecord(property.negotiator);
  const negotiatorName = [asString(negotiator?.first_name), asString(negotiator?.last_name)]
    .filter(Boolean)
    .join(" ");
  if (negotiatorName) {
    f[106] = sanitizePolirisText(negotiatorName, 64);
    f[123] = sanitizePolirisText(negotiatorName, 50);
  }
  const negotiatorPhone = digitsPhone(negotiator?.phone ?? negotiator?.mobile);
  if (negotiatorPhone) f[105] = negotiatorPhone;
  const negotiatorEmail = asString(negotiator?.email);
  if (negotiatorEmail && negotiatorEmail.length <= 64) f[107] = negotiatorEmail;

  const mandate = asString(readPath(raw, ["mandate", "number"]));
  if (mandate) f[112] = mandate.slice(0, 15);
  const mandateDate = asString(readPath(raw, ["mandate", "start_date"]));
  if (mandateDate) f[113] = formatPolirisDate(mandateDate);
  const exclusive = readPath(raw, ["mandate", "exclusive"]);
  if (typeof exclusive === "boolean") f[83] = exclusive;

  return {
    listingId: listing.id,
    propertyId: property.id,
    reference,
    title,
    fields: f,
    errors,
    warnings,
  };
};
