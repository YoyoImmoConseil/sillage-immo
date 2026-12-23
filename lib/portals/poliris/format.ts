/**
 * Poliris « Annonces.csv » syntax, as specified by Figaro Immobilier
 * (doc FCMS Poliris v1.05, 07/10/2026, copied in the project files under
 * passerelles/). The same layout is the historical SeLoger Poliris 4.x format,
 * so it can serve other portals too.
 *
 * - one listing per line, no header, exactly 334 fields in rank order;
 * - every field wrapped in straight double quotes, separated by `!#`;
 * - no line breaks inside a field (`<br>` instead), no `"` (→ `'`), no `|`;
 * - decimals with a dot, no thousands separator; booleans OUI / NON;
 *   dates JJ/MM/AAAA.
 */

export const POLIRIS_FIELD_COUNT = 334;

export type PolirisValue = string | number | boolean | null | undefined;

/** Field values keyed by their 1-based rank in the Poliris spec. */
export type PolirisFields = Partial<Record<number, PolirisValue>>;

export const formatPolirisDecimal = (value: number) => {
  if (!Number.isFinite(value)) return "";
  // Two decimals max, trailing zeros dropped: 25.96, 1300000, 4.5.
  return String(Math.round(value * 100) / 100);
};

export const formatPolirisDate = (value: string | Date | null | undefined) => {
  if (!value) return "";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const dd = String(date.getUTCDate()).padStart(2, "0");
  const mm = String(date.getUTCMonth() + 1).padStart(2, "0");
  return `${dd}/${mm}/${date.getUTCFullYear()}`;
};

/** Plain text → Poliris-safe text (line breaks as <br>, no HTML, no `"` or `|`). */
export const sanitizePolirisText = (value: string, maxLength?: number) => {
  let text = value
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/["\u201c\u201d]/g, "'")
    .replace(/\|/g, "/")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (maxLength && text.length > maxLength) {
    text = text.slice(0, maxLength - 1).trimEnd() + "…";
  }
  return text.replace(/\n/g, "<br>");
};

const formatValue = (value: PolirisValue) => {
  if (value === null || value === undefined) return "";
  if (typeof value === "boolean") return value ? "OUI" : "NON";
  if (typeof value === "number") return formatPolirisDecimal(value);
  // Already formatted strings still go through the minimal escaping, so no
  // caller can break the line structure.
  return value.replace(/["\u201c\u201d]/g, "'").replace(/\|/g, "/").replace(/\r?\n/g, "<br>");
};

/**
 * Figaro (doc FCMS v1.05) termine chaque ligne par « !# » ; l'exemple de
 * Bien'ici (Poliris 4.12) n'en met pas après le dernier champ.
 */
export type PolirisLineOptions = { trailingSeparator?: boolean };

export const serializePolirisLine = (fields: PolirisFields, options: PolirisLineOptions = {}) => {
  const cells: string[] = [];
  for (let rank = 1; rank <= POLIRIS_FIELD_COUNT; rank += 1) {
    cells.push(`"${formatValue(fields[rank])}"`);
  }
  return `${cells.join("!#")}${options.trailingSeparator === false ? "" : "!#"}`;
};

export const serializePolirisFile = (lines: PolirisFields[], options: PolirisLineOptions = {}) =>
  lines.map((line) => serializePolirisLine(line, options)).join("\r\n") + (lines.length ? "\r\n" : "");
