import "server-only";
import path from "node:path";
import { openSync, type FontkitFont } from "fontkit";

/**
 * Mesure de texte avec les polices embarquées des supports imprimés (les mêmes
 * fichiers que ceux enregistrés dans react-pdf), pour décider d'un placement
 * avant le rendu — par exemple la valeur DPE, dehors ou dans la flèche.
 */
export type PrintFontFace = "sans-regular" | "sans-bold" | "serif-regular" | "serif-bold" | "text-regular" | "text-bold";

const FONT_DIR = path.join(process.cwd(), "assets", "vitrine", "fonts");
const FONT_FILES: Record<PrintFontFace, string> = {
  "sans-regular": "Montserrat-Regular.ttf",
  "sans-bold": "Montserrat-Bold.ttf",
  "serif-regular": "PlayfairDisplay-Regular.ttf",
  "serif-bold": "PlayfairDisplay-Bold.ttf",
  "text-regular": "HankenGrotesk-Regular.ttf",
  "text-bold": "HankenGrotesk-Bold.ttf",
};

const cache = new Map<PrintFontFace, FontkitFont>();

const loadFont = (face: PrintFontFace): FontkitFont => {
  const cached = cache.get(face);
  if (cached) return cached;
  const font = openSync(path.join(FONT_DIR, FONT_FILES[face]));
  cache.set(face, font);
  return font;
};

/** Largeur d'avance du texte (pt) à la taille donnée, sans interlettrage. */
export const measurePrintText = (face: PrintFontFace, text: string, size: number): number => {
  const font = loadFont(face);
  return (font.layout(text).advanceWidth / font.unitsPerEm) * size;
};

const wordWidths = new Map<string, number>();

/** Largeur d'un mot au corps 1, mémorisée : l'essai de chaque corps relit les mêmes mots. */
const measureWord = (face: PrintFontFace, word: string): number => {
  const key = `${face}|${word}`;
  const known = wordWidths.get(key);
  if (known !== undefined) return known;
  const width = measurePrintText(face, word, 1);
  if (wordWidths.size > 20_000) wordWidths.clear();
  wordWidths.set(key, width);
  return width;
};

/**
 * Découpe le texte en lignes d'au plus `maxWidth` points (retour à la ligne aux
 * espaces ordinaires, jamais sur une espace insécable). Le document imprime ces
 * lignes telles quelles : ce qui est calculé ici est ce qui sort sur le papier.
 */
export const wrapPrintText = (face: PrintFontFace, text: string, size: number, maxWidth: number): string[] => {
  const lines: string[] = [];
  let line = "";
  let width = 0;
  for (const word of text.split(" ").filter(Boolean)) {
    const wordWidth = measureWord(face, word) * size;
    const nextWidth = width + measureWord(face, " ") * size + wordWidth;
    if (line && nextWidth > maxWidth) {
      lines.push(line);
      line = word;
      width = wordWidth;
    } else {
      width = line ? nextWidth : wordWidth;
      line = line ? `${line} ${word}` : word;
    }
  }
  if (line) lines.push(line);
  return lines;
};

/** Plus grand corps (pas de 0,25 pt) auquel le texte tient sur une ligne, sans descendre sous `min`. */
export const fitPrintText = (face: PrintFontFace, text: string, size: number, min: number, maxWidth: number) => {
  let fitted = size;
  while (fitted > min && measurePrintText(face, text, fitted) > maxWidth) fitted = Math.max(min, fitted - 0.25);
  return fitted;
};

/** Caractères sans dessin dans la police (emoji, puces spéciales…), qui s'imprimeraient en carré vide. */
export const findMissingGlyphs = (face: PrintFontFace, text: string): string[] => {
  const font = loadFont(face);
  return [...new Set(Array.from(text))].filter((char) => !font.hasGlyphForCodePoint(char.codePointAt(0) as number));
};
