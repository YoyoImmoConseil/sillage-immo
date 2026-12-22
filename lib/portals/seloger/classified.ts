/**
 * Annonce Sillage → « AvivClassified » de l'API SeLoger Classifieds V4
 * (OpenAPI 4.0.9, copie dans les fichiers du projet sous passerelles/seloger-api-v4).
 *
 * On part du résultat Poliris (lib/portals/poliris/mapper.ts), déjà contrôlé et
 * validé par Figaro Immobilier, pour garder une seule lecture des données du
 * bien. On y ajoute les règles propres à SeLoger (consignes de Céline Raynaud,
 * 21/12/2026) :
 * - DPE : lettre ET valeur obligatoires, sinon l'annonce n'est pas intégrée.
 *   Pendant les tests (consigne de Yoann, 21/12), on n'envoie que des annonces
 *   complètes : lettre A à G et valeur pour le DPE comme pour le GES, donc pas
 *   de « non soumis » ;
 * - surface dans spaces.overallSpace ;
 * - adresse exacte et coordonnées GPS ;
 * - une annonce par type de bien et de transaction (une annonce Sillage = une
 *   annonce SeLoger, l'identifiant de l'annonce sert de clé).
 */
import type { Database } from "@/types/db/supabase";
import { buildPolirisListing, type PolirisListingResult } from "@/lib/portals/poliris/mapper";
import type { PolirisFields, PolirisValue } from "@/lib/portals/poliris/format";

type ListingRow = Database["public"]["Tables"]["property_listings"]["Row"];
type PropertyRow = Database["public"]["Tables"]["properties"]["Row"];
type MediaRow = Database["public"]["Tables"]["property_media"]["Row"];

export const SELOGER_SOURCE_SYSTEM = "SillageImmo";
export const SELOGER_SOURCE_VERSION = "1.0.0";

export type SelogerContext = {
  /** Site de l'agence, sans slash final. */
  siteUrl: string;
  feeScaleUrl: string | null;
};

export type SelogerClassified = {
  portals: string[];
  data: Record<string, unknown>;
  media?: Array<Record<string, unknown>>;
};

export type SelogerClassifiedResult = {
  listingId: string;
  propertyId: string;
  /** Clé stable chez SeLoger (metaData.source.offererEstateId). */
  offererEstateId: string;
  reference: string;
  title: string;
  businessType: "sale" | "rental";
  payload: SelogerClassified;
  errors: string[];
  warnings: string[];
};

const ESTATE_TYPES: Record<string, string> = {
  appartement: "APARTMENT",
  "loft/atelier/surface": "APARTMENT",
  "maison/villa": "HOUSE",
  immeuble: "HOUSE",
  terrain: "PLOT",
  "parking/box": "PARKING",
  bureaux: "OFFICE",
  local: "TRADING",
  boutique: "TRADING",
};

const APARTMENT_SUB_TYPES: Record<string, string> = {
  studio: "STUDIO",
  loft: "LOFT",
  penthouse: "PENTHOUSE",
  duplex: "MULTI_STOREY",
  triplex: "MULTI_STOREY",
};

const HOUSE_SUB_TYPES: Record<string, string> = {
  villa: "VILLA",
  townhouse: "TOWN_HOUSE",
  town_house: "TOWN_HOUSE",
  village_house: "TOWN_HOUSE",
  mas: "PROVENCAL_FARMHOUSE",
  bastide: "PROVENCAL_FARMHOUSE",
  chalet: "CHALET",
  farmhouse: "FARMHOUSE",
  mansion: "MANSION",
};

const num = (value: PolirisValue) => (typeof value === "number" && Number.isFinite(value) ? value : null);
const str = (value: PolirisValue) => (typeof value === "string" && value.trim() ? value.trim() : null);
const yesNo = (value: PolirisValue) => (typeof value === "boolean" ? (value ? "YES" : "NO") : undefined);
const round2 = (value: number) => Math.round(value * 100) / 100;

/** Texte Poliris (sauts de ligne en <br>) → texte simple. */
const plainText = (value: PolirisValue) => str(value)?.replace(/<br>/g, "\n") ?? null;

const isGrade = (value: PolirisValue): value is string => typeof value === "string" && /^[A-G]$/.test(value);

/** Supprime récursivement les clés vides : SeLoger refuse les objets incomplets. */
const compact = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(compact).filter((item) => item !== undefined);
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .map(([key, item]) => [key, compact(item)] as const)
      .filter(([, item]) => item !== undefined);
    return entries.length > 0 ? Object.fromEntries(entries) : undefined;
  }
  return value === null || value === "" ? undefined : value;
};

const parsePolirisDate = (value: PolirisValue) => {
  const match = typeof value === "string" ? value.match(/^(\d{2})\/(\d{2})\/(\d{4})$/) : null;
  return match ? `${match[3]}-${match[2]}-${match[1]}` : null;
};

const subTypeFor = (estateType: string, polirisType: string, subTypeRaw: string, typeRaw: string) => {
  if (estateType === "APARTMENT") {
    if (polirisType === "loft/atelier/surface") return { apartment: "LOFT" };
    const value = APARTMENT_SUB_TYPES[subTypeRaw] ?? APARTMENT_SUB_TYPES[typeRaw];
    return value ? { apartment: value } : undefined;
  }
  if (estateType === "HOUSE") {
    if (polirisType === "immeuble") return { house: "APARTMENT_HOUSE" };
    return { house: HOUSE_SUB_TYPES[subTypeRaw] ?? HOUSE_SUB_TYPES[typeRaw] ?? "SINGLE_FAMILY_HOUSE" };
  }
  if (estateType === "PLOT") return { plot: "LIVING" };
  if (estateType === "PARKING") return { parking: typeRaw === "garage" ? "GARAGE" : "PARKING_AREA" };
  if (estateType === "OFFICE") return { office: "OFFICE_SPACE" };
  if (estateType === "TRADING") return { trading: "STORE" };
  return undefined;
};

/** Expositions Poliris (champs 35 à 38) → valeur unique de propertyOrientation. */
const orientationFor = (f: PolirisFields) => {
  const south = f[35] === true;
  const east = f[36] === true;
  const west = f[37] === true;
  const north = f[38] === true;
  if (south && north) return "SOUTH_NORTH";
  if (east && west) return "EAST_WEST";
  if (south) return east ? "SOUTH_EAST" : west ? "SOUTH_WEST" : "SOUTH";
  if (north) return east ? "NORTH_EAST" : west ? "NORTH_WEST" : "NORTH";
  if (east) return "EAST";
  if (west) return "WEST";
  return null;
};

const PHOTO_SLOTS = [
  ...Array.from({ length: 9 }, (_, i) => ({ photo: 85 + i, title: 94 + i })),
  ...Array.from({ length: 11 }, (_, i) => ({ photo: 164 + i, title: 274 + i })),
  ...Array.from({ length: 10 }, (_, i) => ({ photo: 264 + i, title: 285 + i })),
];

/**
 * SeLoger ne retélécharge une photo que si son horodatage change : on ajoute
 * à l'URL la date de mise à jour du média.
 */
const withTimestamp = (url: string, stamp: string | null) => {
  if (!stamp) return url;
  const value = `timestamp=${encodeURIComponent(stamp.slice(0, 19))}`;
  return `${url}${url.includes("?") ? "&" : "?"}${value}`;
};

const buildMedia = (fields: PolirisFields, media: MediaRow[]) => {
  const stampByUrl = new Map<string, string | null>();
  for (const item of media) {
    const url = item.cached_url ?? item.remote_url;
    if (url) stampByUrl.set(url, item.updated_at ?? item.created_at);
  }
  const result: Array<Record<string, unknown>> = [];
  for (const slot of PHOTO_SLOTS) {
    const url = str(fields[slot.photo]);
    if (!url) continue;
    // L'API limite l'URL à 256 caractères : sans place pour l'horodatage, on
    // envoie l'URL nue ; au-delà, la photo ne peut pas partir.
    const stamped = withTimestamp(url, stampByUrl.get(url) ?? null);
    const full = stamped.length <= 256 ? stamped : url;
    if (full.length > 256) continue;
    const title = plainText(fields[slot.title]);
    result.push(
      compact({
        mediaType: "PICTURE",
        ...(result.length === 0 ? { category: "COVER_PICTURE", tags: ["COVER_PICTURE"] } : {}),
        title: title ?? undefined,
        url: full,
      }) as Record<string, unknown>
    );
  }
  return result;
};

export const buildSelogerClassified = (input: {
  listing: ListingRow;
  property: PropertyRow;
  media: MediaRow[];
  context: SelogerContext;
}): SelogerClassifiedResult => {
  const { listing, property, media, context } = input;
  const poliris: PolirisListingResult = buildPolirisListing({
    listing,
    property,
    media,
    context: { agencyId: "SELOGER", siteUrl: context.siteUrl, feeScaleUrl: context.feeScaleUrl },
  });
  const f = poliris.fields;
  const errors = [...poliris.errors];
  const warnings = [...poliris.warnings];
  const isRental = listing.business_type === "rental";

  // --- Type de bien ---------------------------------------------------------
  const polirisType = String(f[4] ?? "inconnu");
  const estateType = ESTATE_TYPES[polirisType];
  if (!estateType) errors.push(`Type de bien « ${polirisType} » sans équivalent SeLoger.`);
  const typeRaw = (property.property_type ?? listing.property_type ?? "").trim().toLowerCase();
  const subTypeRaw = (property.sub_type ?? "").trim().toLowerCase();
  const estateSubType = estateType ? subTypeFor(estateType, polirisType, subTypeRaw, typeRaw) : undefined;

  // --- Adresse ----------------------------------------------------------------
  const houseNumber = (property.street_number ?? "").trim();
  const street = (property.street ?? "").trim();
  if (!street) errors.push("Rue absente : SeLoger demande l'adresse exacte.");
  if (!houseNumber) warnings.push("Numéro de rue absent.");
  const lat = num(f[298]);
  const lon = num(f[299]);
  if (lat === null || lon === null) warnings.push("Coordonnées GPS absentes.");

  // --- DPE complet (lettre + valeur, DPE et GES) -------------------------------
  const dpeClass = f[177];
  const dpeValue = num(f[176]);
  const gesClass = f[179];
  const gesValue = num(f[178]);
  if (!isGrade(dpeClass) || dpeValue === null) errors.push("DPE incomplet : lettre A à G et valeur exigées.");
  if (!isGrade(gesClass) || gesValue === null) errors.push("GES incomplet : lettre A à G et valeur exigées.");
  const dpeDate = parsePolirisDate(f[324]);
  const certificateType = f[325] === "DPE_v01-2011" ? "DPE_V01_2011" : "DPE_V07_2021";
  if (!dpeDate) warnings.push("Date du DPE absente : version 2021 supposée.");

  // --- Prix ---------------------------------------------------------------------
  const price = num(f[11]);
  let prices: Record<string, unknown>;
  let priceNote: string | null = null;
  if (isRental) {
    const charges = num(f[23]) ?? 0;
    const baseRent = num(f[331]) ?? (price !== null ? round2(price - charges) : null);
    if (baseRent === null) errors.push("Loyer hors charges absent.");
    const tenantFees = num(f[15]);
    const inventoryFees = num(f[306]);
    const deposit = num(f[161]);
    prices = {
      currency: "EUR",
      rent: {
        baseRent: baseRent !== null ? { amount: baseRent } : undefined,
        totalRent: price !== null ? { amount: price } : undefined,
        operatingCosts: { amount: charges },
        priceTimeUnit: "MONTH",
        depositNote: deposit !== null ? { fr: `${deposit} €` } : undefined,
      },
      brokerageFee: tenantFees !== null ? { amount: tenantFees, isVatIncluded: true } : undefined,
    };
    const parts = [
      price !== null ? `Loyer ${price} € charges comprises dont ${charges} € de provision sur charges.` : null,
      tenantFees !== null
        ? `Honoraires à la charge du locataire : ${tenantFees} € TTC${inventoryFees !== null ? ` dont ${inventoryFees} € TTC d'état des lieux` : ""}.`
        : null,
      deposit !== null ? `Dépôt de garantie : ${deposit} €.` : null,
    ];
    priceNote = parts.filter(Boolean).join(" ");
  } else {
    const netPrice = num(f[303]);
    const percent = num(f[15]);
    const buyerPays = f[302] === "1";
    prices = {
      currency: "EUR",
      buy: { price: price !== null ? { amount: price } : undefined },
      brokerageFee:
        buyerPays && price !== null && netPrice !== null
          ? { amount: round2(price - netPrice), isVatIncluded: true }
          : undefined,
    };
    priceNote =
      buyerPays && percent !== null && netPrice !== null
        ? `Honoraires à la charge de l'acquéreur : ${round2(percent)} % TTC du prix hors honoraires (${netPrice} €).`
        : f[302] === "2"
          ? "Honoraires à la charge du vendeur."
          : null;
  }
  if (priceNote && context.feeScaleUrl) priceNote = `${priceNote} Barème : ${context.feeScaleUrl}`;

  // --- Surfaces, pièces, équipements ---------------------------------------------
  const livingSpace = num(f[16]);
  const orientation = orientationFor(f);

  const data = compact({
    estateType,
    estateSubType,
    distributionType: isRental ? "RENT" : "BUY",
    location: {
      country: "FR",
      postalcode: str(f[5]) ?? "",
      city: str(f[6]) ?? "",
      street,
      houseNumber,
      floorNumber: num(f[24]) ?? undefined,
      mapdisplayprecision: "PARTIAL",
      geometry: lat !== null && lon !== null ? { type: "Point", coordinates: [lon, lat] } : undefined,
    },
    prices: { ...prices, priceNote: priceNote ? { fr: priceNote } : undefined },
    spaces: {
      spaceMeasureUnit: "SQUARE_METER",
      overallSpace: livingSpace ?? undefined,
      plotSpace: num(f[17]) ?? undefined,
      residential: {
        livingSpace: livingSpace ?? undefined,
        livingRoomSpace: num(f[216]) ?? undefined,
        balconySpace: num(f[40]) ?? undefined,
        terraceSpace: num(f[329]) ?? undefined,
      },
    },
    structure: {
      rooms: {
        numberOfRooms: num(f[18]) ?? undefined,
        numberOfBedRooms: num(f[19]) ?? undefined,
        numberOfBathRooms: (num(f[29]) ?? 0) + (num(f[30]) ?? 0) || undefined,
        numberOfBalconies: num(f[39]) ?? undefined,
        numberOfTerraces: f[48] === true ? 1 : undefined,
      },
      building: {
        numberOfFloors: num(f[25]) ?? undefined,
        cellar: f[42] === true ? "YES" : undefined,
        elevator: { person: yesNo(f[41]) },
        withView: f[160] === true ? { seaView: true } : undefined,
      },
    },
    features: {
      aircondition: f[64] === true ? "YES" : undefined,
      furnished: isRental && typeof f[26] === "boolean" ? (f[26] ? "FULL" : "NO") : undefined,
      propertyOrientation: orientation ?? undefined,
      residential: f[65] === true ? { swimmingPool: "YES" } : undefined,
    },
    texts: {
      headline: { fr: plainText(f[20]) ?? poliris.title },
      description: { fr: plainText(f[21]) ?? undefined },
    },
    energy: {
      countrySpecific: {
        fr: {
          energyCertificate: {
            certificateType,
            efficiencyClass: isGrade(dpeClass) ? dpeClass : undefined,
            overallEnergyNeed: dpeValue ?? undefined,
            GHGEmissionClass: isGrade(gesClass) ? gesClass : undefined,
            GHGEmission: gesValue ?? undefined,
            releaseDate: dpeDate ?? undefined,
            energyConsumptionCostMin: num(f[326]) ?? undefined,
            energyConsumptionCostMax: num(f[327]) ?? undefined,
            yearOfConsumptionCostEstimation: Number(String(f[328] ?? "").slice(-4)) || undefined,
          },
        },
      },
    },
    metaData: {
      source: {
        sourceSystem: SELOGER_SOURCE_SYSTEM,
        sourceSystemVersion: SELOGER_SOURCE_VERSION,
        offererMarketingKey: poliris.reference,
        offererEstateId: listing.id,
      },
    },
  }) as Record<string, unknown>;

  // compact() retire les chaînes vides ; l'API les veut présentes (« empty string »).
  const location = data.location as Record<string, unknown>;
  for (const key of ["postalcode", "city", "street", "houseNumber"]) location[key] ??= "";

  const pictures = buildMedia(f, media);
  if (pictures.length === 0) warnings.push("Aucune photo envoyée.");

  return {
    listingId: listing.id,
    propertyId: property.id,
    offererEstateId: listing.id,
    reference: poliris.reference,
    title: String(f[20] ?? poliris.title),
    businessType: isRental ? "rental" : "sale",
    payload: { portals: ["SL"], data, ...(pictures.length > 0 ? { media: pictures } : {}) },
    errors,
    warnings,
  };
};
