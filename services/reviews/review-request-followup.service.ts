import "server-only";

import { SILLAGE_GOOGLE_REVIEWS_URL } from "@/lib/brand/company";
import { buildFollowupToken } from "@/lib/buyers/followup-token";
import { isReviewCampaign } from "@/lib/reviews/model";
import { SITE_URL } from "@/lib/seo/site";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { getFollowupSecret, verifyFollowupToken } from "@/services/buyers/buyer-followup.service";
import type { Database } from "@/types/db/supabase";

/**
 * Demandes d'avis Google : liens des mails, clic vers Google, désinscription.
 *
 * Le bouton du mail mène à /avis-google/<jeton> : la page enregistre le clic
 * par un formulaire POST (un simple chargement n'enregistre rien, les
 * messageries ouvrent les liens pour les analyser), puis redirige vers la
 * page d'avis Google. Un clic arrête la séquence : on ne relance pas
 * quelqu'un qui est allé sur la page d'avis. On ne sait pas si l'avis a été
 * déposé, Google ne le dit pas.
 */

export type ReviewRequestRow = Database["public"]["Tables"]["review_requests"]["Row"];

export const REVIEW_CAMPAIGN = "avis-google";
/** Paramètre d'aperçu (mails de test) : le parcours fonctionne, rien n'est enregistré. */
export const REVIEW_PREVIEW_PARAM = "apercu";

export const googleReviewUrl = (): string => process.env.GOOGLE_REVIEW_URL?.trim() || SILLAGE_GOOGLE_REVIEWS_URL;

export type ReviewLinks = { token: string; review: string; stop: string; oneClickUnsubscribe: string };

export const buildReviewLinks = (input: { requestId: string; baseUrl?: string; preview?: boolean }): ReviewLinks => {
  const token = buildFollowupToken(
    { leadId: input.requestId, campaign: REVIEW_CAMPAIGN, issuedAt: Math.floor(Date.now() / 1000) },
    getFollowupSecret()
  );
  const base = `${(input.baseUrl ?? SITE_URL).replace(/\/+$/, "")}/avis-google/${token}`;
  const suffix = input.preview ? `?${REVIEW_PREVIEW_PARAM}=1` : "";
  return {
    token,
    review: `${base}${suffix}`,
    stop: `${base}/stop${suffix}`,
    oneClickUnsubscribe: `${base}/unsubscribe`,
  };
};

/** Identifiant de la demande porté par un jeton valide de la campagne d'avis, sinon null. */
export const verifyReviewToken = (token: string): string | null => {
  const payload = verifyFollowupToken(token);
  if (!payload || !isReviewCampaign(payload.campaign)) return null;
  return payload.leadId;
};

export const getReviewRequest = async (requestId: string): Promise<ReviewRequestRow | null> => {
  const { data, error } = await supabaseAdmin.from("review_requests").select("*").eq("id", requestId).maybeSingle();
  if (error) throw new Error(error.message);
  return (data as ReviewRequestRow | null) ?? null;
};

/** Clic vers la page d'avis : daté, compté, et la séquence s'arrête. */
export const recordReviewClick = async (requestId: string, now = new Date()): Promise<ReviewRequestRow | null> => {
  const request = await getReviewRequest(requestId);
  if (!request) return null;
  const nowIso = now.toISOString();
  const stopsSequence = request.status === "pending" || request.status === "sent" || request.status === "completed";
  const { error } = await supabaseAdmin
    .from("review_requests")
    .update({
      click_count: request.click_count + 1,
      first_clicked_at: request.first_clicked_at ?? nowIso,
      last_clicked_at: nowIso,
      ...(stopsSequence ? { status: "clicked", next_send_at: null } : {}),
    })
    .eq("id", requestId);
  if (error) throw new Error(error.message);
  return request;
};

/**
 * Désinscription : la demande passe en `unsubscribed`, et toutes les autres
 * demandes en cours pour la même adresse s'arrêtent aussi. La capture exclut
 * ensuite cette adresse pour toujours.
 */
export const recordReviewUnsubscribe = async (requestId: string, now = new Date()): Promise<ReviewRequestRow | null> => {
  const request = await getReviewRequest(requestId);
  if (!request) return null;
  const { error } = await supabaseAdmin
    .from("review_requests")
    .update({ status: "unsubscribed", unsubscribed_at: now.toISOString(), next_send_at: null })
    .eq("normalized_email", request.normalized_email)
    .in("status", ["to_validate", "pending", "sent", "completed", "clicked"]);
  if (error) throw new Error(error.message);
  return request;
};
