import "server-only";
import { renderToBuffer, type DocumentProps } from "@react-pdf/renderer";
import { createElement, type ReactElement } from "react";
import { SITE_URL } from "@/lib/seo/site";
import { buildVitrinePosterContent, type VitrinePosterContent } from "@/lib/vitrine/poster-content";
import { buildQrModules } from "@/lib/print/qr";
import { CARD_PHOTO, MAIN_PHOTO } from "@/lib/vitrine/poster-layout";
import { loadPrintLogo, preparePrintPhoto } from "@/services/print/images.service";
import type { PrintImage } from "@/services/print/pdf-primitives";
import { loadPrintProperty, printMediaUrl, type PrintMediaRow } from "@/services/print/property-bundle";
import { slugifyFileName } from "@/lib/print/format";
import { VitrinePosterDocument } from "./poster-document";

export type VitrinePosterDiagnostics = {
  errors: string[];
  warnings: string[];
};

export type VitrinePosterResult = VitrinePosterDiagnostics & {
  content: VitrinePosterContent;
  pdf: Buffer | null;
  fileName: string;
  /** Statut SweepBright lu (ou simulé en recette) au moment du rendu. */
  availabilityStatus: string | null;
};

/** Plafond de largeur des photos (décision validée) et seuil d'alerte. */
const PHOTO_LIMITS = { maxWidthPx: 3500, warnBelowPx: 1600, printLabel: "A3" } as const;

/**
 * Assemble les données, prépare les photos, rend le PDF A3.
 *
 * `force` : rend malgré des manques bloquants (aperçu de travail, filigrané).
 * Sans `force`, un manque bloquant renvoie `pdf: null` avec la liste des
 * erreurs, et aucune photo n'est téléchargée.
 */
export const buildVitrinePoster = async (input: {
  propertyId: string;
  force?: boolean;
  /**
   * Recette : simule un statut SweepBright (option, agreement, sold, rented…)
   * sans toucher à la base. Le rendu est filigrané « statut simulé ».
   */
  simulateStatus?: string | null;
}): Promise<VitrinePosterResult> => {
  const bundle = await loadPrintProperty(input.propertyId);
  if (!bundle.property) {
    throw new Error("Bien introuvable.");
  }
  const { listing, media } = bundle;
  const property = input.simulateStatus
    ? { ...bundle.property, availability_status: input.simulateStatus }
    : bundle.property;

  const built = buildVitrinePosterContent({
    property,
    listing: listing
      ? {
          price_amount: listing.price_amount,
          canonical_path: listing.canonical_path,
          business_type: listing.business_type,
          is_published: listing.is_published,
          publication_status: listing.publication_status,
        }
      : null,
    // Même URL canonique que le SEO : le QR d'une affiche imprimée depuis une
    // preview doit pointer vers le site public, jamais vers la preview.
    siteUrl: SITE_URL,
  });
  const errors = [...built.errors];
  const warnings = [...built.warnings];

  if (media.length === 0) {
    errors.push("Aucune photo sur le bien.");
  } else if (media.length === 1) {
    warnings.push("Une seule photo : l'encart photo de la carte reprend la photo principale.");
  }

  const fileName = `fiche-vitrine-${slugifyFileName(built.content.locationLine) || property.id}.pdf`;

  if (errors.length > 0 && !input.force) {
    return { content: built.content, pdf: null, fileName, errors, warnings, availabilityStatus: property.availability_status };
  }

  // Photos choisies dans l'admin (par identifiant SweepBright, stable entre
  // deux synchronisations) ; sinon 1re et 2e photo du carrousel.
  const pickMedia = (ref: string | null, fallback: PrintMediaRow | null, label: string) => {
    if (!ref) return fallback;
    const chosen = media.find((row) => row.remote_media_id === ref) ?? null;
    if (!chosen) {
      warnings.push(`${label} : la photo choisie n'existe plus dans SweepBright, photo par défaut utilisée.`);
      return fallback;
    }
    return chosen;
  };
  const mainMedia = pickMedia(property.vitrine_main_media_ref, media[0] ?? null, "Grande photo");
  const cardMedia = pickMedia(property.vitrine_card_media_ref, media[1] ?? media[0] ?? null, "Photo de la carte");

  let mainPhoto: PrintImage | null = null;
  let cardPhoto: PrintImage | null = null;
  const mainUrl = printMediaUrl(mainMedia);
  const cardUrl = printMediaUrl(cardMedia);
  if (mainUrl) {
    const prepared = await preparePrintPhoto({ url: mainUrl, label: "Photo principale", slot: MAIN_PHOTO, ...PHOTO_LIMITS });
    mainPhoto = prepared.image;
    if (prepared.warning) warnings.push(prepared.warning);
  }
  if (cardUrl) {
    const prepared = await preparePrintPhoto({ url: cardUrl, label: "Photo de la carte", slot: CARD_PHOTO, ...PHOTO_LIMITS });
    cardPhoto = prepared.image;
    if (prepared.warning) warnings.push(prepared.warning);
  }

  const logo = await loadPrintLogo();
  const qrModules = buildQrModules(built.content.qrUrl);

  const element = createElement(VitrinePosterDocument, {
    content: built.content,
    mainPhoto,
    cardPhoto,
    logo,
    qrModules,
    draftWatermark: input.simulateStatus
      ? "APERÇU · STATUT SIMULÉ"
      : errors.length > 0
        ? "APERÇU · DONNÉES INCOMPLÈTES"
        : null,
  }) as unknown as ReactElement<DocumentProps>;
  const pdf = await renderToBuffer(element);

  return { content: built.content, pdf: Buffer.from(pdf), fileName, errors, warnings, availabilityStatus: property.availability_status };
};
