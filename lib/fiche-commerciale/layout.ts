/**
 * Mise en page de la fiche commerciale A4 (points PDF). Les cotes viennent de
 * la maquette Canva DAHeijHMF5w, lue en pixels (794 × 1123) : 1 px = 0,75 pt.
 *
 * Règle validée par Yoann (23/12/2026) : le descriptif est imprimé en entier,
 * de 11 à 9 pt réels, jamais moins. S'il ne tient pas à 9 pt, la photo
 * principale descend de 420 à 240 px. S'il ne tient toujours pas, la fiche sort
 * quand même (suite sur une page dédiée) avec un avertissement chiffré.
 */
export const px = (value: number) => value * 0.75;

export const SHEET_PAGE = { width: 595.28, height: 841.89 } as const;
export const SHEET_MARGIN = px(40);
export const SHEET_CONTENT_WIDTH = px(714);

export const DESCRIPTION_SIZE = { max: 11, min: 9, step: 0.25 } as const;
/** Interligne : 1,3 à 9 pt, 1,4 à 11 pt. */
export const descriptionLineHeight = (size: number) => 1.3 + (size - DESCRIPTION_SIZE.min) * 0.05;
export const PHOTO_HEIGHT = { max: px(420), min: px(240), step: px(4) } as const;
export const SIDEBAR_SIZE = { max: 8.5, min: 6.75, step: 0.25, lineHeight: 1.5 } as const;
export const ADVICE_SIZE = 9;
export const ADVICE_LINE_HEIGHT = 1.3;

export const BAND_HEIGHT = px(130);
export const COLUMN = { left: SHEET_MARGIN, width: px(445) } as const;
export const SIDEBAR = { left: px(510), width: px(244), padding: px(15) } as const;
export const DPE_WIDTH = px(470);
/** Filet et mentions légales, remontés par rapport à la maquette pour rester imprimables. */
export const FOOTER_RULE_TOP = px(1078);
export const FOOTER_TEXT_TOP = px(1084);

/** Hauteurs fixes de la colonne de gauche. */
export const CONTENT_GAP = px(20);
export const HEADING_HEIGHT = px(29);
export const ADVICE_GAP = px(14);
export const ADVICE_HEADING_HEIGHT = px(23);
export const BOTTOM_GAP = px(16);
/** Titres, carrés A à G et valeurs du DPE, au-dessus du paragraphe réglementaire. */
export const DPE_SCALES_HEIGHT = px(66);
export const DPE_LINE_HEIGHT = 1.2;
/** Bloc contact et QR : hauteur minimale du bas de page. */
export const CONTACT_HEIGHT = px(110);
const SIDEBAR_HEADING_HEIGHT = px(25);
const SIDEBAR_BLOCK_GAP = px(12);

export type WrapText = (text: string, size: number, width: number) => string[];

export type SheetLayoutInput = {
  description: string;
  advice: string | null;
  highlights: string[];
  facts: string[];
  energyParagraph: string;
  hasScales: boolean;
  /** Découpe avec la police du corps de texte (Hanken Grotesk). */
  wrap: WrapText;
  /** Découpe avec la police des points forts (Montserrat). */
  wrapHighlight: WrapText;
};

export type SheetSidebar = {
  size: number;
  /** Une entrée par point fort, déjà découpée en lignes. */
  highlights: string[][];
  facts: string[];
  height: number;
};

export type SheetLayout = {
  photoHeight: number;
  descriptionSize: number;
  descriptionLines: string[];
  /** Lignes qui ne tiennent pas en page 1 (page « Le bien (suite) »). */
  overflowLines: string[];
  /** Nombre de caractères à retirer dans SweepBright pour tenir en page 1. */
  excessCharacters: number;
  adviceLines: string[];
  energyLines: string[];
  contentTop: number;
  bottomTop: number;
  sidebar: SheetSidebar;
};

const buildSidebar = (input: SheetLayoutInput, size: number): SheetSidebar => {
  const inner = SIDEBAR.width - 2 * SIDEBAR.padding;
  const highlights = input.highlights.map((line) => input.wrapHighlight(line, size, inner - px(16)));
  const facts = input.facts.flatMap((line) => input.wrap(line, size, inner));
  const blocks = [highlights.flat().length, facts.length].filter((count) => count > 0);
  const height =
    blocks.length === 0
      ? 0
      : 2 * SIDEBAR.padding +
        blocks.reduce((sum, count) => sum + SIDEBAR_HEADING_HEIGHT + count * size * SIDEBAR_SIZE.lineHeight, 0) +
        (blocks.length - 1) * SIDEBAR_BLOCK_GAP;
  return { size, highlights, facts, height };
};

export const SIDEBAR_METRICS = { headingHeight: SIDEBAR_HEADING_HEIGHT, blockGap: SIDEBAR_BLOCK_GAP } as const;

/** Hauteur du bas de page : le paragraphe DPE est écrit au corps du descriptif. */
const bottomHeight = (energyLines: number, size: number, hasScales: boolean) =>
  Math.max(CONTACT_HEIGHT, (hasScales ? DPE_SCALES_HEIGHT : 0) + energyLines * size * DPE_LINE_HEIGHT);

export const computeSheetLayout = (input: SheetLayoutInput): SheetLayout => {
  const adviceLines = input.advice ? input.wrap(input.advice, ADVICE_SIZE, COLUMN.width) : [];
  const adviceHeight =
    adviceLines.length > 0
      ? ADVICE_GAP + ADVICE_HEADING_HEIGHT + adviceLines.length * ADVICE_SIZE * ADVICE_LINE_HEIGHT
      : 0;

  const at = (size: number) => {
    const energyLines = input.wrap(input.energyParagraph, size, DPE_WIDTH);
    const bottomTop = FOOTER_RULE_TOP - px(8) - bottomHeight(energyLines.length, size, input.hasScales);
    const lines = input.wrap(input.description, size, COLUMN.width);
    /** Hauteur disponible sous le bandeau pour une hauteur de photo donnée. */
    const room = (photoHeight: number) => bottomTop - BOTTOM_GAP - (photoHeight + BAND_HEIGHT + CONTENT_GAP);
    const capacity = (photoHeight: number) =>
      Math.max(0, Math.floor((room(photoHeight) - HEADING_HEIGHT - adviceHeight) / (size * descriptionLineHeight(size)) + 1e-6));
    return { size, energyLines, bottomTop, lines, room, capacity };
  };
  type Candidate = ReturnType<typeof at>;

  const sidebarFor = (room: number): SheetSidebar | null => {
    for (let size: number = SIDEBAR_SIZE.max; size >= SIDEBAR_SIZE.min; size -= SIDEBAR_SIZE.step) {
      const sidebar = buildSidebar(input, size);
      if (sidebar.height <= room) return sidebar;
    }
    return null;
  };
  const fits = (candidate: Candidate, photoHeight: number) =>
    candidate.lines.length <= candidate.capacity(photoHeight) ? sidebarFor(candidate.room(photoHeight)) : null;

  const result = (candidate: Candidate, photoHeight: number, sidebar: SheetSidebar): SheetLayout => {
    const kept = candidate.lines.slice(0, candidate.capacity(photoHeight));
    const overflowLines = candidate.lines.slice(kept.length);
    return {
      photoHeight,
      descriptionSize: candidate.size,
      descriptionLines: kept,
      overflowLines,
      excessCharacters: overflowLines.join(" ").length,
      adviceLines,
      energyLines: candidate.energyLines,
      contentTop: photoHeight + BAND_HEIGHT + CONTENT_GAP,
      bottomTop: candidate.bottomTop,
      sidebar,
    };
  };

  for (let size: number = DESCRIPTION_SIZE.max; size >= DESCRIPTION_SIZE.min; size -= DESCRIPTION_SIZE.step) {
    const candidate = at(size);
    const sidebar = fits(candidate, PHOTO_HEIGHT.max);
    if (sidebar) return result(candidate, PHOTO_HEIGHT.max, sidebar);
  }
  const smallest = at(DESCRIPTION_SIZE.min);
  for (let height = PHOTO_HEIGHT.max - PHOTO_HEIGHT.step; height >= PHOTO_HEIGHT.min - 1e-6; height -= PHOTO_HEIGHT.step) {
    const sidebar = fits(smallest, height);
    if (sidebar) return result(smallest, height, sidebar);
  }
  const room = smallest.room(PHOTO_HEIGHT.min);
  return result(smallest, PHOTO_HEIGHT.min, sidebarFor(room) ?? buildSidebar(input, SIDEBAR_SIZE.min));
};
