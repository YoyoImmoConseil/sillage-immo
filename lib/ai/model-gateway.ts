// Porte unique des appels aux modèles (lot 0B, chantier G).
//
// Tout nouvel appel à un modèle passe par ici, jamais directement par
// lib/ai/openai.ts (voir tests/security/model-calls.test.ts). La porte :
//   - refuse les classes de données qui ne doivent pas partir ("interdite"
//     toujours, "locale" tant qu'aucun modèle local n'est branché) ;
//   - pseudonymise les données personnelles avant un envoi au cloud et
//     rétablit les valeurs connues dans la réponse ;
//   - rend la classe de la réponse, qui hérite de celle des données envoyées.
//
// Le comptage des coûts, le budget et l'interrupteur général se brancheront ici
// (chantiers F et H) sans toucher aux appelants.

import {
  callOpenAiChat,
  callOpenAiEmbedding,
  type CallOpenAiChatInput,
  type CallOpenAiChatResult,
  type CallOpenAiEmbeddingResult,
} from "./openai";
import { decideSend, type DataClass, type ModelLocation } from "./data-classification";
import { createPseudonymizer, type KnownValue } from "./pseudonymize";

export class ModelGatewayRefusal extends Error {
  readonly reason: "classe_interdite" | "reserve_au_local";
  readonly purpose: string;

  constructor(reason: "classe_interdite" | "reserve_au_local", purpose: string) {
    super(
      reason === "classe_interdite"
        ? `Appel refusé (${purpose}) : cette donnée ne doit être envoyée à aucun modèle.`
        : `Appel refusé (${purpose}) : cette donnée est réservée au traitement local.`
    );
    this.name = "ModelGatewayRefusal";
    this.reason = reason;
    this.purpose = purpose;
  }
}

// Seul OpenAI (cloud) est branché aujourd'hui. Le routage local/cloud viendra
// avec le Mac Studio ; une donnée "locale" attend, elle ne bascule pas.
const CURRENT_LOCATION: ModelLocation = "cloud";

export type ModelCallContext = {
  /** À quoi sert l'appel, pour les journaux et le suivi des coûts. */
  purpose: string;
  /** Classe la plus stricte des données contenues dans la requête. */
  dataClass: DataClass;
  /** Valeurs personnelles connues de la fiche, à remplacer par des jetons. */
  knownValues?: readonly KnownValue[];
};

export type GatewayChatResult = CallOpenAiChatResult & {
  /** Classe de la réponse : elle hérite de celle des données envoyées. */
  dataClass: DataClass;
  pseudonymized: boolean;
};

export const callModelChat = async (
  context: ModelCallContext,
  input: CallOpenAiChatInput
): Promise<GatewayChatResult> => {
  const decision = decideSend(context.dataClass, CURRENT_LOCATION);
  if (!decision.allowed) throw new ModelGatewayRefusal(decision.reason, context.purpose);

  if (!decision.pseudonymize) {
    const result = await callOpenAiChat(input);
    return { ...result, dataClass: context.dataClass, pseudonymized: false };
  }

  const pseudonymizer = createPseudonymizer(context.knownValues);
  const result = await callOpenAiChat({
    ...input,
    // Les consignes système sont écrites par nous : seules les données passent au masquage.
    messages: input.messages.map((message) =>
      message.role === "system" ? message : { ...message, content: pseudonymizer.apply(message.content) }
    ),
  });

  return {
    ...result,
    content: pseudonymizer.restore(result.content),
    dataClass: context.dataClass,
    pseudonymized: true,
  };
};

export type GatewayEmbeddingResult = CallOpenAiEmbeddingResult & {
  dataClass: DataClass;
  /** Texte réellement envoyé : c'est lui qu'on peut conserver comme extrait. */
  sentTexts: string[];
};

export const callModelEmbedding = async (
  context: ModelCallContext,
  input: { input: string | string[]; model?: string }
): Promise<GatewayEmbeddingResult> => {
  const decision = decideSend(context.dataClass, CURRENT_LOCATION);
  if (!decision.allowed) throw new ModelGatewayRefusal(decision.reason, context.purpose);

  const texts = Array.isArray(input.input) ? input.input : [input.input];
  const pseudonymizer = decision.pseudonymize ? createPseudonymizer(context.knownValues) : null;
  const sentTexts = pseudonymizer ? texts.map((text) => pseudonymizer.apply(text)) : texts;

  const result = await callOpenAiEmbedding({
    input: Array.isArray(input.input) ? sentTexts : sentTexts[0],
    model: input.model,
  });
  return { ...result, dataClass: context.dataClass, sentTexts };
};
