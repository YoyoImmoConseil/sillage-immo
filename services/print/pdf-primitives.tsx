import path from "node:path";
import { Font, Rect, Svg, Text } from "@react-pdf/renderer";
import React from "react";

import { COLORS, FONTS } from "@/lib/print/brand";

/** Briques react-pdf communes à la fiche vitrine et à la fiche commerciale. */

export type PrintImage = { data: Buffer; format: "jpg" | "png" };
export type PrintLogo = PrintImage & { width: number; height: number };

// --- Polices -------------------------------------------------------------------

const FONT_DIR = path.join(process.cwd(), "assets", "vitrine", "fonts");

let fontsRegistered = false;
export const registerPrintFonts = () => {
  if (fontsRegistered) return;
  fontsRegistered = true;
  Font.register({
    family: FONTS.serif,
    fonts: [
      { src: path.join(FONT_DIR, "PlayfairDisplay-Regular.ttf"), fontWeight: 400 },
      { src: path.join(FONT_DIR, "PlayfairDisplay-Bold.ttf"), fontWeight: 700 },
    ],
  });
  Font.register({
    family: FONTS.sans,
    fonts: [
      { src: path.join(FONT_DIR, "Montserrat-Regular.ttf"), fontWeight: 400 },
      { src: path.join(FONT_DIR, "Montserrat-Bold.ttf"), fontWeight: 700 },
    ],
  });
  Font.register({
    family: FONTS.text,
    fonts: [
      // Hanken Grotesk (OFL) : successeur libre de HK Grotesk, même dessin,
      // jeu de glyphes complet (« m² » notamment, absent du sous-ensemble
      // HK Grotesk du site).
      { src: path.join(FONT_DIR, "HankenGrotesk-Regular.ttf"), fontWeight: 400 },
      { src: path.join(FONT_DIR, "HankenGrotesk-Bold.ttf"), fontWeight: 700 },
    ],
  });
  // Pas de césure : les mots de l'affiche ne doivent jamais être coupés.
  Font.registerHyphenationCallback((word) => [word]);
};

// Décalage entre le haut de la boîte de texte react-pdf (lineHeight = 1) et le
// haut des capitales, en fraction de la taille : calibré sur le rendu réel pour
// retomber sur les cotes mesurées de la V2.
const CAP_TOP_OFFSET: Record<string, number> = {
  [FONTS.serif]: 0.3,
  [FONTS.sans]: 0.05,
  [FONTS.text]: 0.22,
};

type AbsTextProps = {
  font: string;
  size: number;
  weight?: 400 | 700;
  color?: string;
  top: number;
  left?: number;
  width?: number;
  align?: "left" | "center" | "right";
  lineHeight?: number;
  children: string;
};

/** Texte positionné par le haut de ses capitales, comme mesuré sur la V2. */
export const AbsText = ({
  font,
  size,
  weight = 400,
  color = COLORS.sand,
  top,
  left = 0,
  width,
  align = "left",
  lineHeight = 1,
  children,
}: AbsTextProps) => (
  <Text
    style={{
      position: "absolute",
      top: top - CAP_TOP_OFFSET[font] * size,
      left,
      width,
      fontFamily: font,
      fontSize: size,
      fontWeight: weight,
      color,
      textAlign: align,
      lineHeight,
    }}
  >
    {children}
  </Text>
);

/** QR vectoriel : `modules[y][x]` vrai pour un module sombre. */
export const QrCode = ({
  modules,
  left,
  top,
  size,
}: {
  modules: boolean[][];
  left: number;
  top: number;
  size: number;
}) => {
  const count = modules.length;
  if (count === 0) return null;
  return (
    <Svg style={{ position: "absolute", left, top }} width={size} height={size} viewBox={`0 0 ${count} ${count}`}>
      {modules.flatMap((row, y) =>
        row.map((dark, x) =>
          dark ? <Rect key={`${x}-${y}`} x={x} y={y} width={1.02} height={1.02} fill={COLORS.navy} /> : null
        )
      )}
    </Svg>
  );
};
