// Déclaration minimale de fontkit (dépendance de @react-pdf/renderer, sans
// typage livré) : juste ce qu'utilise services/print/text-metrics.ts.
declare module "fontkit" {
  export interface FontkitGlyphRun {
    advanceWidth: number;
  }
  export interface FontkitFont {
    unitsPerEm: number;
    capHeight: number;
    ascent: number;
    descent: number;
    layout(text: string): FontkitGlyphRun;
    hasGlyphForCodePoint(codePoint: number): boolean;
  }
  export function openSync(path: string): FontkitFont;
}
