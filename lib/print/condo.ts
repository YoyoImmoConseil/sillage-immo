import type { Database } from "@/types/db/supabase";
import { asNumber, asRecord, formatEuros, plural, readPath } from "./format";

type PropertyRow = Database["public"]["Tables"]["properties"]["Row"];

/** Types de biens qui ne sont jamais en copropriété par nature. */
const NON_CONDO_PROPERTY_TYPES = new Set(["house", "villa", "townhouse", "land", "building", "warehouse"]);

const isNonCondoType = (propertyType: string | null) =>
  NON_CONDO_PROPERTY_TYPES.has((propertyType ?? "").trim().toLowerCase());

/** Mentions de copropriété d'une vente (lots, charges, procédure L721-1 CCH). */
export const buildCondoMentions = (
  property: Pick<PropertyRow, "raw_payload" | "legal" | "property_type">
): { isCondo: boolean; lines: string[]; errors: string[] } => {
  const raw = asRecord(property.raw_payload);
  const totalLots = asNumber(readPath(raw, ["building", "units_of_building"]));
  const residentialLots = asNumber(readPath(raw, ["building", "construction", "residential_lots"]));
  const annualCharges = asNumber(readPath(raw, ["price_yearly_budgeted_building_costs", "amount"]));
  const lots = totalLots ?? residentialLots;
  if (lots === null && isNonCondoType(property.property_type)) {
    return { isCondo: false, lines: [], errors: [] };
  }

  const lines: string[] = [];
  const errors: string[] = [];
  if (lots === null) {
    errors.push("Copropriété : nombre de lots absent dans SweepBright (ou bien à marquer hors copropriété).");
  } else if (totalLots !== null && residentialLots !== null && residentialLots < totalLots) {
    lines.push(
      `Copropriété de ${plural(totalLots, "lot", "lots")}, dont ${plural(residentialLots, "lot d'habitation", "lots d’habitation")}`
    );
  } else {
    lines.push(`Copropriété de ${plural(lots, "lot", "lots")}`);
  }

  if (annualCharges !== null && annualCharges > 0) {
    lines.push(`Charges courantes : ${formatEuros(annualCharges)}/an (quote-part)`);
  } else {
    errors.push("Copropriété : charges courantes annuelles absentes dans SweepBright.");
  }

  const litigation = readPath(property.legal, ["regulations", "ongoing_litigation"]);
  if (litigation === true) {
    lines.push("Procédure en cours (art. L721-1 CCH)");
  } else if (litigation === false) {
    lines.push("Aucune procédure en cours (art. L721-1 CCH)");
  } else {
    errors.push("Copropriété : « procédure en cours » non renseignée dans SweepBright (case à cocher oui/non).");
  }
  return { isCondo: true, lines, errors };
};
