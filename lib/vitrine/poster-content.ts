import type { Database } from "@/types/db/supabase";
import { fromCents } from "@/lib/properties/money";
import { inferListingTransactionKind } from "@/lib/properties/listing-price";
import { buildPropertyDerivedFields } from "@/services/properties/property-presentation";
import { buildCondoMentions } from "@/lib/print/condo";
import { buildEnergySection, type EnergyBlock } from "@/lib/print/energy";
import { NBSP, asNumber, asRecord, formatArea, formatEuros, formatLegalEuros, plural, readPath } from "@/lib/print/format";
import { buildSaleFeeMentions } from "@/lib/print/sale-fees";
import { VITRINE_FOOTER, VITRINE_HEADLINE, VITRINE_PROPERTY_TYPE_LABELS } from "./poster-copy";
import {
  CLOSED_POSTER_MODELS,
  VITRINE_POSTER_HEADLINES,
  VITRINE_RIBBONS,
  resolveVitrinePosterModel,
  type VitrinePosterModel,
  type VitrineRibbonSpec,
} from "./poster-status";
import { isDetailPageServed } from "@/lib/properties/canonical-types";
import { VITRINE_HIGHLIGHTS_MIN } from "@/lib/properties/vitrine-editorial";

type PropertyRow = Database["public"]["Tables"]["properties"]["Row"];
type ListingRow = Pick<
  Database["public"]["Tables"]["property_listings"]["Row"],
  "price_amount" | "canonical_path" | "business_type" | "is_published" | "publication_status"
>;

/**
 * Contenu textuel de l'affiche, entièrement calculé : le rendu PDF n'a plus
 * qu'à placer ces chaînes. Toutes les règles métier vivent ici, testables
 * sans base ni PDF.
 */
export type VitrinePosterContent = {
  /** Modèle d'affiche selon le statut (null si le statut est bloquant). */
  model: VitrinePosterModel | null;
  modelLabel: string | null;
  /** Ruban d'angle à dessiner (null pour À vendre / À louer). */
  ribbon: VitrineRibbonSpec | null;
  headline: string;
  typeLine: string;
  locationLine: string;
  priceLine: string;
  legalLines: string[];
  highlights: string[];
  characteristicsLine: string;
  reference: string | null;
  energy: EnergyBlock;
  dpeParagraph: string;
  qrUrl: string;
  footer: string;
};

export type VitrinePosterContentResult = {
  content: VitrinePosterContent;
  /** Manques bloquants : l'affiche ne doit pas être produite. */
  errors: string[];
  /** Points à vérifier, l'affiche est produite quand même. */
  warnings: string[];
};

const propertyTypeLabel = (propertyType: string | null) => {
  const key = (propertyType ?? "").trim().toLowerCase();
  return VITRINE_PROPERTY_TYPE_LABELS[key] ?? (key ? key[0].toUpperCase() + key.slice(1) : "Bien");
};

const buildReference = (raw: Record<string, unknown> | null) => {
  const candidate =
    readPath(raw, ["mandate", "number"]) ?? readPath(raw, ["settings", "reference"]) ?? null;
  if (candidate === null || candidate === undefined) return null;
  const text = String(candidate).trim();
  return /^\d{1,8}$/.test(text) ? text : null;
};

export const buildVitrinePosterContent = (input: {
  property: PropertyRow;
  listing: ListingRow | null;
  siteUrl: string;
}): VitrinePosterContentResult => {
  const { property, listing } = input;
  const errors: string[] = [];
  const warnings: string[] = [];
  const raw = asRecord(property.raw_payload);
  const transaction = inferListingTransactionKind(property.negotiation);
  const priceAmount = listing?.price_amount ?? asNumber(readPath(raw, ["price", "amount"]));
  const derived = buildPropertyDerivedFields(property, priceAmount);

  // --- Modèle selon le statut ---------------------------------------------
  const resolution = resolveVitrinePosterModel({
    availabilityStatus: property.availability_status,
    transaction,
  });
  const model = resolution.ok ? resolution.model : null;
  const modelLabel = resolution.ok ? resolution.label : null;
  const ribbon = model ? VITRINE_RIBBONS[model] : null;
  if (!resolution.ok) {
    errors.push(resolution.error);
  }
  // Vendu / loué : le QR doit mener à une page encore en ligne (bandeau
  // « Vendu » / « Loué », appel à l'estimation). Même règle que le site public.
  if (model && CLOSED_POSTER_MODELS.has(model)) {
    const pageOnline =
      Boolean(listing?.canonical_path) &&
      isDetailPageServed({
        availabilityStatus: property.availability_status,
        isPublished: listing?.is_published,
        publicationStatus: listing?.publication_status,
      });
    if (!pageOnline) {
      errors.push("La page publique de ce bien n'est plus en ligne : le QR mènerait à une page morte.");
    }
  }

  // --- En-tête de la carte -------------------------------------------------
  const headline = model ? VITRINE_POSTER_HEADLINES[model] : VITRINE_HEADLINE[transaction];

  const typeParts: string[] = [propertyTypeLabel(property.property_type).toUpperCase()];
  if (typeof derived.rooms.roomCount === "number" && derived.rooms.roomCount > 0) {
    typeParts[0] += ` ${plural(derived.rooms.roomCount, "PIÈCE", "PIÈCES")}`;
  }
  // Location : le caractère meublé est une mention obligatoire (arrêté du
  // 10 janvier 2017) ; SweepBright le donne dans features.comfort.furnished.
  const isFurnished = readPath(raw, ["features", "comfort", "furnished"]) === true;
  if (transaction === "rental" && isFurnished) {
    typeParts[0] += " MEUBLÉ";
  }
  // Location : seule la surface habitable (R. 111-2 CCH) est admise ; le Carrez
  // ne la remplace pas. Vente : habitable si connue, sinon Carrez.
  const livingArea =
    typeof derived.surfaces.livingArea === "number" && derived.surfaces.livingArea > 0 ? derived.surfaces.livingArea : null;
  const carrezArea =
    typeof derived.surfaces.loiCarrezArea === "number" && derived.surfaces.loiCarrezArea > 0
      ? derived.surfaces.loiCarrezArea
      : null;
  const headlineArea = transaction === "rental" ? livingArea : (livingArea ?? carrezArea);
  if (headlineArea !== null) {
    typeParts.push(formatArea(headlineArea));
  }
  if (transaction === "rental" && livingArea === null) {
    errors.push("Surface habitable absente dans SweepBright : mention obligatoire pour une location (le Carrez ne la remplace pas).");
  }
  const typeLine = typeParts.join(" · ");

  // Ville · quartier, sans code postal (décision du 21/10 : il allongeait la
  // ligne jusqu'à la faire passer sur deux lignes avec les quartiers composés).
  const city = (property.city ?? "Nice").trim();
  const quartier = (property.vitrine_quartier ?? "").trim();
  if (!quartier) {
    warnings.push("Quartier non renseigné sur la fiche vitrine : la ligne de localisation n'affiche que la ville.");
  }
  const locationLine = `${city.toUpperCase()}${quartier ? ` · ${quartier.toUpperCase()}` : ""}`;

  // --- Prix et mentions légales ---------------------------------------------
  const legalLines: string[] = [];
  let priceLine = "Prix sur demande";
  if (derived.price.kind === "sale") {
    if (typeof priceAmount !== "number" || priceAmount <= 0) {
      errors.push("Prix de vente absent dans SweepBright.");
    } else {
      priceLine = formatEuros(priceAmount);
    }
    const fees = buildSaleFeeMentions(derived.price.feeChargeBearer);
    legalLines.push(...fees.lines);
    errors.push(...fees.errors);
  } else {
    // Mentions de l'arrêté du 10 janvier 2017 (art. 4), une par ligne pour
    // tenir dans la carte : loyer CC « / mois », provisions sur charges,
    // complément de loyer s'il existe, dépôt de garantie, honoraires TTC à la
    // charge du locataire et, à part, la part état des lieux. Centimes écrits
    // quand il y en a. Décision du 26/10/2026.
    const price = derived.price;
    const rent = price.rentIncludingChargesCents ?? price.rentExcludingChargesCents;
    if (typeof rent !== "number") {
      errors.push("Loyer absent dans SweepBright.");
    } else {
      priceLine = `${formatEuros(fromCents(rent))}${NBSP}/ mois`;
      legalLines.push("Loyer charges comprises");
    }
    if (typeof price.chargesProvisionCents === "number") {
      legalLines.push(`Provisions sur charges : ${formatLegalEuros(price.chargesProvisionCents)}${NBSP}/ mois`);
    } else {
      warnings.push("Provisions sur charges absentes dans SweepBright : le montant des charges n'est pas affiché.");
    }
    if (typeof price.rentSupplementCents === "number" && price.rentSupplementCents > 0) {
      legalLines.push(`Complément de loyer : ${formatLegalEuros(price.rentSupplementCents)}${NBSP}/ mois`);
    }
    if (typeof price.securityDepositCents === "number") {
      legalLines.push(`Dépôt de garantie : ${formatLegalEuros(price.securityDepositCents)}`);
    } else {
      warnings.push("Dépôt de garantie absent dans SweepBright : la mention n'est pas affichée.");
    }
    if (typeof price.totalTenantFeesCents === "number") {
      legalLines.push(`Honoraires à la charge du locataire : ${formatLegalEuros(price.totalTenantFeesCents)} TTC`);
      if (typeof price.inventoryReportFeesCents === "number") {
        legalLines.push(`dont état des lieux : ${formatLegalEuros(price.inventoryReportFeesCents)} TTC`);
      } else {
        warnings.push("Honoraires d'état des lieux absents dans SweepBright : la part état des lieux n'est pas affichée.");
      }
    } else {
      errors.push("Honoraires à la charge du locataire absents dans SweepBright : mention obligatoire pour une location.");
    }
  }

  // --- Copropriété -----------------------------------------------------------
  if (transaction === "sale") {
    const condo = buildCondoMentions(property);
    legalLines.push(...condo.lines);
    errors.push(...condo.errors);
  }

  // --- Points forts -----------------------------------------------------------
  const highlights = Array.isArray(property.vitrine_highlights)
    ? property.vitrine_highlights.filter((line): line is string => typeof line === "string" && line.trim().length > 0)
    : [];
  if (highlights.length < VITRINE_HIGHLIGHTS_MIN) {
    errors.push(
      `Points forts : ${highlights.length} ligne${highlights.length > 1 ? "s" : ""} saisie${highlights.length > 1 ? "s" : ""}, minimum ${VITRINE_HIGHLIGHTS_MIN} (bloc « Fiche vitrine » de la fiche du bien).`
    );
  }

  // --- Ligne de caractéristiques -------------------------------------------------
  const characteristics: string[] = [];
  if (transaction === "rental") {
    if (livingArea !== null) characteristics.push(`${formatArea(livingArea)} habitables`);
  } else if (carrezArea !== null) {
    characteristics.push(`${formatArea(carrezArea)} Carrez`);
  } else if (livingArea !== null) {
    characteristics.push(`${formatArea(livingArea)} habitables`);
  }
  if (typeof derived.surfaces.plotArea === "number" && derived.surfaces.plotArea > 0) {
    characteristics.push(`terrain de ${formatArea(derived.surfaces.plotArea)}`);
  }
  if (typeof derived.rooms.livingRooms === "number" && derived.rooms.livingRooms > 0) {
    characteristics.push(plural(derived.rooms.livingRooms, "pièce de vie", "pièces de vie"));
  }
  if (typeof derived.rooms.bedrooms === "number" && derived.rooms.bedrooms > 0) {
    characteristics.push(plural(derived.rooms.bedrooms, "chambre", "chambres"));
  }
  const bathrooms = asNumber(raw?.bathrooms) ?? property.bathrooms;
  if (typeof bathrooms === "number" && bathrooms > 0) {
    characteristics.push(plural(bathrooms, "salle de bains", "salles de bains"));
  }
  const showerRooms = asNumber(raw?.shower_rooms);
  if (typeof showerRooms === "number" && showerRooms > 0) {
    characteristics.push(plural(showerRooms, "salle de douche", "salles de douche"));
  }
  if (readPath(raw, ["features", "heating_cooling", "air_conditioning"]) === true) {
    characteristics.push("climatisation");
  }
  if (derived.amenities.hasElevator === true) characteristics.push("ascenseur");
  if (typeof derived.rooms.floor === "number" && derived.rooms.floor > 0 && typeof derived.rooms.totalFloors === "number") {
    if (derived.rooms.isTopFloor) {
      characteristics.push("dernier étage");
    } else if (derived.rooms.floor === derived.rooms.totalFloors - 1) {
      characteristics.push("avant-dernier étage");
    }
  }
  if (derived.amenities.hasBalcony === true) {
    characteristics.push(
      typeof derived.surfaces.balconyArea === "number" && derived.surfaces.balconyArea > 0
        ? `balcon de ${formatArea(derived.surfaces.balconyArea)}`
        : "balcon"
    );
  }
  if (derived.amenities.hasTerrace === true) {
    characteristics.push(
      typeof derived.surfaces.terraceArea === "number" && derived.surfaces.terraceArea > 0
        ? `terrasse de ${formatArea(derived.surfaces.terraceArea)}`
        : "terrasse"
    );
  }
  if (derived.amenities.seaView) characteristics.push("vue mer");
  if (derived.amenities.exposure) characteristics.push(`exposition ${derived.amenities.exposure.toLowerCase()}`);
  if (derived.amenities.hasParking === true) characteristics.push("parking");
  if (derived.amenities.hasCellar === true) characteristics.push("cave");
  // Espace insécable avant le point médian : une ligne ne commence jamais par « · ».
  const characteristicsLine = characteristics.join(`${NBSP}· `);

  // --- Référence (masquée si absente ou non numérique) --------------------------
  const reference = buildReference(raw);
  if (!reference) {
    warnings.push("Numéro de mandat absent ou non numérique dans SweepBright : la ligne « Référence » est masquée.");
  }

  // --- DPE ----------------------------------------------------------------------
  const energySection = buildEnergySection(property);
  errors.push(...energySection.errors);
  warnings.push(...energySection.warnings);

  // --- QR -----------------------------------------------------------------------
  const siteUrl = input.siteUrl.trim().replace(/\/$/, "");
  const canonicalPath = listing?.canonical_path ?? null;
  if (!siteUrl || !canonicalPath) {
    errors.push("Adresse publique de l'annonce introuvable (QR code).");
  }
  const qrUrl = siteUrl && canonicalPath ? `${siteUrl}${canonicalPath}` : "";

  return {
    content: {
      model,
      modelLabel,
      ribbon,
      headline,
      typeLine,
      locationLine,
      priceLine,
      legalLines,
      highlights,
      characteristicsLine,
      reference,
      energy: energySection.energy,
      dpeParagraph: energySection.paragraph,
      qrUrl,
      footer: VITRINE_FOOTER,
    },
    errors,
    warnings,
  };
};
