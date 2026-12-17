import "server-only";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { emitDomainEvent } from "@/lib/events/domain-events";
import type { Database } from "@/types/db/supabase";
import { callModelChat } from "@/lib/ai/model-gateway";
import { getSellerMetadataSections, mergeSellerMetadata } from "./seller-metadata";
import type { SellerAiInsight } from "@/types/domain/sellers";

const normalizeRisk = (value: unknown): SellerAiInsight["competitorRiskLevel"] => {
  if (value === "high" || value === "medium" || value === "low") return value;
  return "medium";
};

const parseAssistantJson = (raw: string): Omit<SellerAiInsight, "generatedAt" | "model"> => {
  const parsed = JSON.parse(raw) as Record<string, unknown>;
  const summary =
    typeof parsed.summary === "string" && parsed.summary.trim().length > 0
      ? parsed.summary.trim()
      : "Resume indisponible.";
  const recommendedPitch =
    typeof parsed.recommendedPitch === "string" && parsed.recommendedPitch.trim().length > 0
      ? parsed.recommendedPitch.trim()
      : "Argumentaire a completer.";
  const nextAction =
    typeof parsed.nextAction === "string" && parsed.nextAction.trim().length > 0
      ? parsed.nextAction.trim()
      : "Prevoir un appel de qualification rapide.";

  return {
    summary,
    competitorRiskLevel: normalizeRisk(parsed.competitorRiskLevel),
    recommendedPitch,
    nextAction,
  };
};

export const generateSellerAiInsight = async (
  sellerLeadId: string
): Promise<SellerAiInsight> => {
  const { data: lead, error: leadError } = await supabaseAdmin
    .from("seller_leads")
    .select("*")
    .eq("id", sellerLeadId)
    .maybeSingle();

  if (leadError || !lead) {
    throw new Error(leadError?.message ?? "Lead vendeur introuvable.");
  }
  const leadRow = lead as Database["public"]["Tables"]["seller_leads"]["Row"];

  const { raw: metadata, propertyDetails, scoring } = getSellerMetadataSections(leadRow.metadata);

  const prompt = {
    context: {
      fullName: leadRow.full_name,
      city: leadRow.city,
      postalCode: leadRow.postal_code,
      propertyType: leadRow.property_type,
      timeline: leadRow.timeline,
      message: leadRow.message,
      score: scoring?.score ?? null,
      segment: scoring?.segment ?? null,
      nextBestAction: scoring?.next_best_action ?? null,
      propertyDetails,
    },
    instructions: [
      "Tu es un assistant commercial immobilier premium a Nice.",
      "Analyse le lead et detecte le risque de concurrence (reseau national, autre agence).",
      "Donne une synthese actionnable pour un commercial Sillage Immo.",
      "Retourne uniquement du JSON valide avec les cles: summary, competitorRiskLevel, recommendedPitch, nextAction.",
      "competitorRiskLevel doit etre low, medium ou high.",
      "summary et recommendedPitch doivent etre en francais, concis et operationnels.",
    ],
  };

  const chatResult = await callModelChat(
    {
      purpose: "seller_leads.generate_ai_insight",
      dataClass: "personnelle",
      knownValues: [
        { kind: "personne", value: leadRow.full_name },
        { kind: "mail", value: leadRow.email },
        { kind: "telephone", value: leadRow.phone },
      ],
    },
    {
    model: "gpt-4o-mini",
    temperature: 0.2,
    responseFormat: { type: "json_object" },
    messages: [
      {
        role: "system",
        content:
          "Tu analyses des leads vendeurs immobiliers. Reponds strictement en JSON valide.",
      },
      {
        role: "user",
        content: JSON.stringify(prompt),
      },
    ],
    toolName: "seller_leads.generate_ai_insight",
    toolVersion: "1.0.0",
    }
  );

  const content = chatResult.content;
  if (content.trim().length === 0) {
    throw new Error("OpenAI: contenu IA invalide.");
  }

  const parsed = parseAssistantJson(content);
  const aiInsight: SellerAiInsight = {
    ...parsed,
    generatedAt: new Date().toISOString(),
    model: chatResult.model,
  };

  const nextMetadata = mergeSellerMetadata(metadata, {
    scoring: {
      ...(scoring ?? {}),
      ai_insight: aiInsight,
    },
  });

  const { error: updateError } = await supabaseAdmin
    .from("seller_leads")
    .update({ metadata: nextMetadata })
    .eq("id", sellerLeadId);

  if (updateError) {
    throw new Error(updateError.message);
  }

  try {
    await emitDomainEvent({
      aggregateType: "seller_lead",
      aggregateId: sellerLeadId,
      eventName: "seller_lead.ai_insight_generated",
      payload: {
        competitorRiskLevel: aiInsight.competitorRiskLevel,
        model: aiInsight.model,
      },
    });
  } catch {
    // non-blocking: AI insight should be persisted even if outbox insert fails
  }

  return aiInsight;
};
