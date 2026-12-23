import "server-only";
import { UTILITY_CHAT_MODEL, callOpenAiChat } from "@/lib/ai/openai";
import {
  COMMERCIAL_ADVICE_MAX_LENGTH,
  fitSuggestedAdvice,
  normalizeCommercialAdvice,
  validateCommercialAdvice,
} from "@/lib/fiche-commerciale/advice";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { describePropertyForLlm } from "@/services/properties/vitrine.service";
import type { Database } from "@/types/db/supabase";

type PropertyRow = Database["public"]["Tables"]["properties"]["Row"];

export type CommercialAdvice = {
  advice: string | null;
  updatedAt: string | null;
  updatedBy: string | null;
};

export class CommercialAdviceValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CommercialAdviceValidationError";
  }
}

/**
 * Enregistre l'avis du conseiller. Seules les colonnes `commercial_advice*`
 * sont écrites : `updated_at` et `last_synced_at` appartiennent à la
 * synchronisation SweepBright.
 */
export const saveCommercialAdvice = async (input: {
  propertyId: string;
  advice: unknown;
  updatedBy: string | null;
}): Promise<CommercialAdvice> => {
  const advice = normalizeCommercialAdvice(input.advice);
  const invalid = validateCommercialAdvice(advice);
  if (invalid) throw new CommercialAdviceValidationError(invalid);

  const { data, error } = await supabaseAdmin
    .from("properties")
    .update({
      commercial_advice: advice,
      commercial_advice_updated_at: new Date().toISOString(),
      commercial_advice_updated_by: input.updatedBy,
    })
    .eq("id", input.propertyId)
    .select("commercial_advice, commercial_advice_updated_at, commercial_advice_updated_by")
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Bien introuvable.");
  const row = data as Pick<
    PropertyRow,
    "commercial_advice" | "commercial_advice_updated_at" | "commercial_advice_updated_by"
  >;
  return {
    advice: row.commercial_advice,
    updatedAt: row.commercial_advice_updated_at,
    updatedBy: row.commercial_advice_updated_by,
  };
};

/** Propose un avis à relire ; rien n'est enregistré. */
export const suggestCommercialAdvice = async (propertyId: string): Promise<string> => {
  const { data, error } = await supabaseAdmin.from("properties").select("*").eq("id", propertyId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Bien introuvable.");
  const property = data as PropertyRow;
  const description = (property.description ?? "").replace(/\s+/g, " ").trim().slice(0, 4000);

  const result = await callOpenAiChat({
    model: UTILITY_CHAT_MODEL,
    temperature: 0.5,
    maxTokens: 400,
    responseFormat: { type: "json_object" },
    messages: [
      {
        role: "system",
        content:
          "Tu rédiges « L'avis de votre conseiller Sillage », un court encart imprimé sur la fiche d'un bien en vente à Nice. " +
          `Deux ou trois phrases, ${COMMERCIAL_ADVICE_MAX_LENGTH - 50} caractères MAXIMUM (espaces compris), en français, ` +
          "ton posé et personnel d'un conseiller qui connaît le bien, sans emoji, sans superlatif creux ni point d'exclamation. " +
          "Dis ce qui distingue ce bien et à quel projet il convient (résidence, pied-à-terre, investissement), sans jamais viser " +
          "l'âge, l'origine, la situation de famille ou toute autre caractéristique des personnes. " +
          "Appuie-toi uniquement sur les informations fournies : n'invente rien, ne cite ni prix, ni honoraires, ni rendement, " +
          "ni promesse de plus-value. Ne recopie pas la description. " +
          'Réponds strictement en JSON valide : {"advice": string}.',
      },
      {
        role: "user",
        content:
          `Titre : ${property.title ?? "—"}\n` +
          `Quartier : ${property.vitrine_quartier ?? "non précisé"}\n` +
          `Caractéristiques :\n- ${describePropertyForLlm(property).join("\n- ") || "aucune"}\n\n` +
          `Description :\n${description || "aucune"}`,
      },
    ],
    toolName: "properties.commercial_advice_suggest",
    toolVersion: "1.0.0",
  });

  let parsed: { advice?: unknown } | null = null;
  try {
    parsed = JSON.parse(result.content) as { advice?: unknown } | null;
  } catch {
    throw new Error("Réponse du modèle illisible.");
  }
  const advice = normalizeCommercialAdvice(parsed?.advice);
  const fitted = advice ? fitSuggestedAdvice(advice) : null;
  if (!fitted) throw new Error("Le modèle n'a rien proposé d'exploitable pour ce bien.");
  return fitted;
};
