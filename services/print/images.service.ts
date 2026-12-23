import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import type { PrintImage, PrintLogo } from "./pdf-primitives";

export type PreparedPhoto = {
  image: PrintImage;
  sourceWidth: number;
  sourceHeight: number;
  warning: string | null;
};

const fetchBytes = async (url: string) => {
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) {
    throw new Error(`Photo inaccessible (${response.status}) : ${url}`);
  }
  return Buffer.from(await response.arrayBuffer());
};

/**
 * Recadre la photo au format exact de son emplacement (« cover », centré),
 * plafonne la largeur à `maxWidthPx` et la réencode en JPEG. En dessous de
 * `warnBelowPx` (côté long), un avertissement cite le support (`printLabel`). Les
 * dimensions d'origine ne sont pas stockées en base : elles sont mesurées ici.
 */
export const preparePrintPhoto = async (input: {
  url: string;
  label: string;
  /** Emplacement dans la page ; seul son ratio compte. */
  slot: { w: number; h: number };
  maxWidthPx: number;
  warnBelowPx: number;
  printLabel: string;
}): Promise<PreparedPhoto> => {
  const source = await fetchBytes(input.url);
  const meta = await sharp(source).rotate().metadata();
  const sourceWidth = meta.width ?? 0;
  const sourceHeight = meta.height ?? 0;
  const ratio = input.slot.w / input.slot.h;
  // Côté long plafonné ; côté court déduit du ratio de l'emplacement.
  const targetWidth = Math.min(input.maxWidthPx, Math.max(sourceWidth, 1));
  const targetHeight = Math.round(targetWidth / ratio);
  const data = await sharp(source)
    .rotate()
    .resize({ width: targetWidth, height: targetHeight, fit: "cover", position: "centre", withoutEnlargement: true })
    .jpeg({ quality: 86, mozjpeg: true })
    .toBuffer();
  const longSide = Math.max(sourceWidth, sourceHeight);
  const warning =
    longSide > 0 && longSide < input.warnBelowPx
      ? `${input.label} : définition faible (${sourceWidth} × ${sourceHeight} px, en dessous de ${input.warnBelowPx} px), l'impression ${input.printLabel} peut manquer de netteté.`
      : null;
  return { image: { data, format: "jpg" }, sourceWidth, sourceHeight, warning };
};

let logoCache: PrintLogo | null = null;
export const loadPrintLogo = async (): Promise<PrintLogo> => {
  if (logoCache) return logoCache;
  const file = path.join(process.cwd(), "assets", "vitrine", "logo-sillage-sand.png");
  const data = await readFile(file);
  const meta = await sharp(data).metadata();
  logoCache = { data, format: "png", width: meta.width ?? 1400, height: meta.height ?? 1272 };
  return logoCache;
};
