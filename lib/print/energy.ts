import { buildPropertyEnergySnapshot } from "@/services/properties/property-presentation";
import type { Database } from "@/types/db/supabase";
import {
  DPE_BLANK_SENTENCE,
  DPE_EXEMPT_SENTENCE,
  GEORISQUES_SENTENCE,
  dpeClassesSentence,
  dpeExcessiveSentence,
  resolveDpeStatus,
  type DpeClass,
} from "./dpe";
import { asNumber, formatEuros, readPath, sentence } from "./format";

type PropertyRow = Database["public"]["Tables"]["properties"]["Row"];

export type EnergyBlock =
  | {
      kind: "scales";
      energyClass: DpeClass;
      energyValue: number | null;
      climateClass: DpeClass;
      climateValue: number | null;
    }
  | { kind: "text" };

/** Échelles DPE et mentions réglementaires, communes aux supports imprimés. */
export const buildEnergySection = (
  property: PropertyRow
): { energy: EnergyBlock; paragraph: string; errors: string[]; warnings: string[] } => {
  const errors: string[] = [];
  const warnings: string[] = [];
  const energySnapshot = buildPropertyEnergySnapshot(property);
  const dpeStatus = resolveDpeStatus(energySnapshot.dpeLabel, energySnapshot.gesLabel);
  const costMin = asNumber(readPath(property.legal, ["energy", "estimated_energy_costs", "minimum", "amount"]));
  const costMax = asNumber(readPath(property.legal, ["energy", "estimated_energy_costs", "maximum", "amount"]));
  const costYear = asNumber(readPath(property.legal, ["energy", "estimated_energy_costs", "year"]));

  let energy: EnergyBlock = { kind: "text" };
  let paragraph = "";
  if (dpeStatus.kind === "scales") {
    energy = {
      kind: "scales",
      energyClass: dpeStatus.energyClass,
      energyValue: energySnapshot.dpeValue,
      climateClass: dpeStatus.climateClass,
      climateValue: energySnapshot.gesValue,
    };
    const excessive = dpeStatus.energyClass === "F" || dpeStatus.energyClass === "G";
    let costSentence: string | null = null;
    if (typeof costMin === "number" && typeof costMax === "number") {
      costSentence = `Montant estimé des dépenses annuelles d’énergie pour un usage standard : entre ${formatEuros(costMin)} et ${formatEuros(costMax)} par an.`;
      if (typeof costYear === "number") {
        costSentence += ` Prix moyens des énergies indexés au 1er janvier ${costYear} (abonnements compris).`;
      } else {
        warnings.push("DPE : année de référence des prix de l'énergie absente dans SweepBright.");
      }
    } else {
      errors.push("DPE : fourchette des dépenses annuelles d’énergie absente dans SweepBright.");
    }
    paragraph = sentence([
      dpeClassesSentence(dpeStatus.energyClass, dpeStatus.climateClass),
      excessive ? dpeExcessiveSentence(dpeStatus.energyClass) : null,
      costSentence,
      GEORISQUES_SENTENCE,
    ]);
    if (energySnapshot.dpeValue === null || energySnapshot.gesValue === null) {
      warnings.push("DPE : consommation (kWh/m²/an) ou émissions (kg CO₂/m²/an) absentes : la valeur n'est pas affichée à côté de la flèche.");
    }
  } else if (dpeStatus.kind === "blank") {
    paragraph = sentence([DPE_BLANK_SENTENCE, GEORISQUES_SENTENCE]);
  } else if (dpeStatus.kind === "exempt") {
    paragraph = sentence([DPE_EXEMPT_SENTENCE, GEORISQUES_SENTENCE]);
  } else {
    errors.push("DPE : classe énergie ou classe climat absente dans SweepBright.");
    paragraph = GEORISQUES_SENTENCE;
  }

  return { energy, paragraph, errors, warnings };
};
