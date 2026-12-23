import { fromCents } from "@/lib/properties/money";

/** Lecture et mise en forme communes aux supports imprimés. */

export const asRecord = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;

export const asNumber = (value: unknown): number | null => {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value.replace(",", "."));
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
};

export const readPath = (root: unknown, path: string[]): unknown => {
  let current: unknown = root;
  for (const key of path) {
    const record = asRecord(current);
    if (!record) return undefined;
    current = record[key];
  }
  return current;
};

export const NBSP = " ";

export const formatEuros = (amount: number, options?: { decimals?: number }) => {
  const decimals = options?.decimals ?? 0;
  const formatted = new Intl.NumberFormat("fr-FR", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(amount);
  // Intl sépare les milliers par une espace fine insécable (U+202F) que les
  // polices embarquées n'ont pas : on la remplace par l'espace insécable.
  return `${formatted.replace(/[\u202f\u00a0 ]/g, NBSP)}${NBSP}€`;
};

/**
 * Montant légal en centimes : les centimes ne s'écrivent que s'il y en a
 * (« 392,21 € TTC » mais « 830 € »). Un montant d'honoraires arrondi sur
 * l'affiche serait inexact face au bail et au site, qui écrivent les centimes.
 */
export const formatLegalEuros = (cents: number) =>
  formatEuros(fromCents(cents), { decimals: cents % 100 === 0 ? 0 : 2 });

// « 32,18 m² », « 4,70 m² », « 89 m² » : deux décimales dès qu'il y en a.
export const formatArea = (value: number) => {
  const decimals = Number.isInteger(value) ? 0 : 2;
  const formatted = new Intl.NumberFormat("fr-FR", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
    .format(value)
    .replace(/[\u202f\u00a0 ]/g, NBSP);
  return `${formatted}${NBSP}m²`;
};

export const formatPercent = (value: number) =>
  `${new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(value)}${NBSP}%`;

export const plural = (count: number, singular: string, pluralForm: string) =>
  `${count}${NBSP}${count > 1 ? pluralForm : singular}`;

export const sentence = (parts: Array<string | null>) =>
  parts.filter((part): part is string => Boolean(part)).join(" ");

/** « NICE · ÉGLISE RUSSE » → « nice-eglise-russe », pour les noms de fichiers. */
export const slugifyFileName = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
