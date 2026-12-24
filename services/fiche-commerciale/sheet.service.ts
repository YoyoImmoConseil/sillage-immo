import "server-only";
import { renderToBuffer, type DocumentProps } from "@react-pdf/renderer";
import { createElement, type ReactElement } from "react";
import {
  COMMERCIAL_SHEET_GALLERY_MIN_PHOTOS,
  buildCommercialSheetContent,
  type CommercialSheetContent,
  type SheetContact,
} from "@/lib/fiche-commerciale/content";
import { SHEET_PAGE, computeSheetLayout, type SheetLayout } from "@/lib/fiche-commerciale/layout";
import { slugifyFileName } from "@/lib/print/format";
import { buildQrModules } from "@/lib/print/qr";
import { SITE_URL } from "@/lib/seo/site";
import { loadPrintLogo, preparePrintPhoto } from "@/services/print/images.service";
import type { PrintImage } from "@/services/print/pdf-primitives";
import { loadPrintProperty, printMediaUrl } from "@/services/print/property-bundle";
import { findMissingGlyphs, wrapPrintText } from "@/services/print/text-metrics";
import { CommercialSheetDocument, gallerySlots, type GalleryPhoto } from "./sheet-document";

export type CommercialSheetResult = {
  content: CommercialSheetContent;
  layout: SheetLayout;
  pdf: Buffer | null;
  fileName: string;
  errors: string[];
  warnings: string[];
  /** Statut SweepBright lu au moment du rendu. */
  availabilityStatus: string | null;
};

/** 2,2 px par point (≈ 160 dpi), en dessous l'impression manque de netteté. */
const MIN_PIXELS_PER_POINT = 2.2;
const MAX_PIXELS_PER_POINT = 3.2;

const photoLimits = (width: number) => ({
  maxWidthPx: Math.round(width * MAX_PIXELS_PER_POINT),
  warnBelowPx: Math.round(width * MIN_PIXELS_PER_POINT),
  printLabel: "A4",
});

/**
 * Adapte les caractères que la police ne sait pas dessiner : « 3ᵉ » devient
 * « 3e » (équivalent Unicode), un emoji est retiré et signalé.
 */
const printable = (label: string, text: string, warnings: string[]) => {
  const isMissing = (value: string) => findMissingGlyphs("text-regular", value).length > 0;
  const dropped: string[] = [];
  let result = text;
  for (const char of findMissingGlyphs("text-regular", text)) {
    const equivalent = char.normalize("NFKC");
    const usable = equivalent !== char && !isMissing(equivalent);
    if (!usable) dropped.push(char);
    result = result.replaceAll(char, usable ? equivalent : "");
  }
  if (dropped.length > 0) warnings.push(`${label} : caractères non imprimables ignorés (${dropped.join(" ")}).`);
  return result.replace(/ {2,}/g, " ").trim();
};

/**
 * Assemble la fiche commerciale A4. Sans `force`, un manque bloquant renvoie
 * `pdf: null` ; avec, la fiche sort filigranée. `render: false` s'arrête au
 * diagnostic (photos mesurées, PDF non produit).
 */
export const buildCommercialSheet = async (input: {
  propertyId: string;
  contact: SheetContact;
  force?: boolean;
  render?: boolean;
}): Promise<CommercialSheetResult> => {
  const { property, listing, media } = await loadPrintProperty(input.propertyId);
  if (!property) throw new Error("Bien introuvable.");

  const built = buildCommercialSheetContent({ property, listing, contact: input.contact, siteUrl: SITE_URL });
  const errors = [...built.errors];
  const warnings = [...built.warnings];
  const content: CommercialSheetContent = {
    ...built.content,
    description: printable("Descriptif", built.content.description, warnings),
    advice: built.content.advice ? printable("Avis du conseiller", built.content.advice, warnings) : null,
  };

  const layout = computeSheetLayout({
    description: content.description,
    advice: content.advice,
    highlights: content.highlights,
    facts: content.facts,
    energyParagraph: content.energyParagraph,
    hasScales: content.energy.kind === "scales",
    wrap: (text, size, width) => wrapPrintText("text-regular", text, size, width),
    wrapHighlight: (text, size, width) => wrapPrintText("sans-regular", text, size, width),
  });
  if (layout.excessCharacters > 0) {
    warnings.push(
      `Descriptif trop long : ${layout.excessCharacters} caractères à retirer dans SweepBright pour tenir en page 1. ` +
        "La fin du texte est imprimée sur une page supplémentaire."
    );
  }

  const hasGallery = media.length >= COMMERCIAL_SHEET_GALLERY_MIN_PHOTOS;
  if (media.length === 0) {
    errors.push("Aucune photo sur le bien.");
  } else if (!hasGallery) {
    warnings.push(
      `${media.length} photo${media.length > 1 ? "s" : ""} seulement : la page « En images » demande au moins ${COMMERCIAL_SHEET_GALLERY_MIN_PHOTOS} photos, la fiche tient sur une page.`
    );
  }

  const fileName = `fiche-commerciale-${slugifyFileName(`${property.city ?? ""} ${property.vitrine_quartier ?? ""} ${content.title}`).slice(0, 80) || property.id}.pdf`;
  if (errors.length > 0 && !input.force) return { content, layout, pdf: null, fileName, errors, warnings, availabilityStatus: property.availability_status };

  const prepare = async (url: string | null, label: string, slot: { w: number; h: number }): Promise<PrintImage | null> => {
    if (!url) return null;
    const prepared = await preparePrintPhoto({ url, label, slot, ...photoLimits(slot.w) });
    if (prepared.warning) warnings.push(prepared.warning);
    return prepared.image;
  };
  // Photos dans l'ordre SweepBright : la 1re en couverture, les suivantes en galerie.
  const galleryMedia = hasGallery ? media.slice(1, 7) : [];
  const slots = gallerySlots(galleryMedia.length);
  const [mainPhoto, ...galleryImages] = await Promise.all([
    prepare(printMediaUrl(media[0]), "Photo principale", { w: SHEET_PAGE.width, h: layout.photoHeight }),
    ...galleryMedia.map((row, index) =>
      prepare(printMediaUrl(row), `Photo ${index + 2}`, { w: slots[index].width, h: slots[index].height })
    ),
  ]);
  if (input.render === false) return { content, layout, pdf: null, fileName, errors, warnings, availabilityStatus: property.availability_status };

  const gallery = galleryImages.flatMap((image, index): GalleryPhoto[] => (image ? [{ image, ...slots[index] }] : []));
  const element = createElement(CommercialSheetDocument, {
    content,
    layout,
    mainPhoto,
    gallery,
    logo: await loadPrintLogo(),
    qrModules: buildQrModules(content.qrUrl),
    draftWatermark: errors.length > 0 ? "APERÇU · DONNÉES INCOMPLÈTES" : null,
  }) as unknown as ReactElement<DocumentProps>;
  const pdf = await renderToBuffer(element);
  return { content, layout, pdf: Buffer.from(pdf), fileName, errors, warnings, availabilityStatus: property.availability_status };
};
