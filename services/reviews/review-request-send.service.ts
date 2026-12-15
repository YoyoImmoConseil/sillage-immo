import "server-only";

import { renderReviewRequestEmail } from "@/lib/email/review-request";
import { sendTransactionalEmail } from "@/lib/email/smtp";
import { cleanFirstName, resolveSender, senderKeyForNegotiator, isSenderKey, type SenderKey } from "@/lib/reactivation/model";
import {
  decideNextReviewSend,
  isReviewContext,
  nextReviewSendAtAfter,
  personExclusionReason,
  statusAfterReviewSend,
  REVIEW_CONTEXTS,
  type ReviewContext,
} from "@/lib/reviews/model";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { loadReviewExclusions } from "@/services/reviews/review-request-capture.service";
import { buildReviewLinks, googleReviewUrl, type ReviewRequestRow } from "@/services/reviews/review-request-followup.service";

/**
 * File d'envoi des demandes d'avis Google : J0, J+3, J+7.
 *
 * Garde-fous :
 * - un contexte n'envoie pour de vrai que si son gabarit a été validé par
 *   Yoann : REVIEW_VALIDATED_CONTEXTS liste les contextes ouverts (vide par
 *   défaut : rien ne part) ;
 * - REVIEW_PAUSED=1 suspend tout ;
 * - les J0 sont plafonnés par jour (REVIEW_DAILY_LIMIT, 10 par défaut) pour
 *   que les avis arrivent au fil des jours, pas d'un bloc ; les relances des
 *   séquences déjà commencées ne sont pas plafonnées ;
 * - les exclusions sont revérifiées à l'envoi (la liste peut avoir grandi) ;
 * - `dryRunTo` envoie tout à une adresse de test, liens en aperçu, sans rien
 *   écrire en base, quel que soit l'état de validation des gabarits.
 */

export const DEFAULT_REVIEW_DAILY_LIMIT = 10;

export const isReviewPaused = (env: Record<string, string | undefined> = process.env): boolean => {
  const value = (env.REVIEW_PAUSED ?? "").trim().toLowerCase();
  return value === "1" || value === "true";
};

export const validatedReviewContexts = (env: Record<string, string | undefined> = process.env): ReadonlySet<ReviewContext> => {
  const raw = (env.REVIEW_VALIDATED_CONTEXTS ?? "").trim().toLowerCase();
  if (raw === "all") return new Set(REVIEW_CONTEXTS);
  return new Set(raw.split(",").map((value) => value.trim()).filter(isReviewContext));
};

const reviewDailyLimit = (env: Record<string, string | undefined> = process.env): number => {
  const parsed = Number.parseInt(env.REVIEW_DAILY_LIMIT ?? "", 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : DEFAULT_REVIEW_DAILY_LIMIT;
};

/** Les vendeurs et les bailleurs d'abord (décision du 15/12), puis du plus récent au plus ancien. */
const ROLE_PRIORITY: Record<string, number> = { seller: 0, landlord: 0, owner: 1, buyer: 2, tenant: 2, visitor: 3 };

export type ReviewSendSummary = {
  considered: number;
  sent: number;
  failed: number;
  excluded: number;
  /** Demandes prêtes dont le gabarit n'est pas encore validé. */
  waitingValidation: number;
  sentByStep: Record<string, number>;
  sentByContext: Record<string, number>;
  errors: string[];
};

export type RunReviewSendBatchInput = {
  now?: Date;
  /** Plafond de J0 pour ce passage (défaut : REVIEW_DAILY_LIMIT moins les J0 déjà partis aujourd'hui). */
  limit?: number;
  dryRunTo?: string | null;
  /** Restreindre à un contexte (tests, validation d'un gabarit). */
  context?: ReviewContext | null;
  /** En test : forcer l'étape rendue (1, 2 ou 3) pour voir les trois mails. */
  dryRunStep?: 1 | 2 | 3 | null;
};

const senderKeyFor = (request: ReviewRequestRow): SenderKey =>
  isSenderKey(request.sender_key) ? request.sender_key : senderKeyForNegotiator(request.advisor_name ?? request.advisor_email);

const loadCoverImages = async (propertyIds: string[]): Promise<Map<string, string>> => {
  const covers = new Map<string, string>();
  if (propertyIds.length === 0) return covers;
  const { data, error } = await supabaseAdmin
    .from("property_listings")
    .select("property_id, cover_image_url, updated_at")
    .in("property_id", propertyIds)
    .not("cover_image_url", "is", null)
    .order("updated_at", { ascending: false });
  if (error) throw new Error(error.message);
  for (const row of data ?? []) {
    if (row.cover_image_url && !covers.has(row.property_id)) covers.set(row.property_id, row.cover_image_url);
  }
  return covers;
};

export const runReviewSendBatch = async (input: RunReviewSendBatchInput = {}): Promise<ReviewSendSummary> => {
  const now = input.now ?? new Date();
  const dryRun = Boolean(input.dryRunTo);
  const summary: ReviewSendSummary = {
    considered: 0,
    sent: 0,
    failed: 0,
    excluded: 0,
    waitingValidation: 0,
    sentByStep: {},
    sentByContext: {},
    errors: [],
  };
  if (!googleReviewUrl()) throw new Error("Lien d'avis Google non configuré.");

  const validated = validatedReviewContexts();
  const nowIso = now.toISOString();

  let dueQuery = supabaseAdmin.from("review_requests").select("*").eq("status", "sent").lte("next_send_at", nowIso).order("next_send_at").limit(200);
  let pendingQuery = supabaseAdmin.from("review_requests").select("*").eq("status", "pending").order("event_at", { ascending: false }).limit(200);
  if (input.context) {
    dueQuery = dueQuery.eq("context", input.context);
    pendingQuery = pendingQuery.eq("context", input.context);
  }
  const [dueResult, pendingResult, exclusions] = await Promise.all([dueQuery, pendingQuery, loadReviewExclusions()]);
  if (dueResult.error) throw new Error(dueResult.error.message);
  if (pendingResult.error) throw new Error(pendingResult.error.message);

  // Plafond des J0 du jour (les relances ne comptent pas).
  let j0Budget = input.limit ?? reviewDailyLimit();
  if (input.limit === undefined && !dryRun) {
    const dayStart = new Date(now);
    dayStart.setUTCHours(0, 0, 0, 0);
    const { count } = await supabaseAdmin
      .from("review_requests")
      .select("id", { count: "exact", head: true })
      .gte("first_sent_at", dayStart.toISOString());
    j0Budget = Math.max(0, j0Budget - (count ?? 0));
  }

  const pending = ((pendingResult.data ?? []) as ReviewRequestRow[]).sort(
    (a, b) => (ROLE_PRIORITY[a.role] ?? 9) - (ROLE_PRIORITY[b.role] ?? 9) || b.event_at.localeCompare(a.event_at)
  );
  const queue = [...((dueResult.data ?? []) as ReviewRequestRow[]), ...pending];
  const covers = await loadCoverImages(Array.from(new Set(queue.map((row) => row.property_id).filter((id): id is string => Boolean(id)))));

  for (const request of queue) {
    if (!isReviewContext(request.context)) continue;
    const decision = decideNextReviewSend(request, now);
    if (decision.kind === "skip") continue;
    if (!dryRun && !validated.has(request.context)) {
      summary.waitingValidation += 1;
      continue;
    }
    if (decision.step === 1) {
      if (j0Budget <= 0) continue;
    }

    const excludeReason = personExclusionReason({ normalizedEmail: request.normalized_email, fullName: request.full_name }, exclusions);
    if (excludeReason) {
      if (!dryRun) {
        await supabaseAdmin
          .from("review_requests")
          .update({ status: "excluded", exclude_reason: excludeReason, next_send_at: null })
          .eq("id", request.id);
      }
      summary.excluded += 1;
      continue;
    }

    summary.considered += 1;
    const step = dryRun && input.dryRunStep ? input.dryRunStep : decision.step;
    const sender = resolveSender(senderKeyFor(request));
    const links = buildReviewLinks({ requestId: request.id, preview: dryRun });
    const rendered = renderReviewRequestEmail({
      context: request.context,
      step,
      // Une société n'a pas de prénom : « Bonjour, ».
      firstName: request.is_company ? null : (cleanFirstName(request.first_name) ?? cleanFirstName(request.full_name?.split(/\s+/)[0])),
      advisor: { firstName: sender.firstName, displayName: sender.displayName, role: sender.role },
      reviewUrl: links.review,
      stopUrl: links.stop,
      photoUrl: request.property_id ? (covers.get(request.property_id) ?? null) : null,
      propertyLabel: request.property_label,
    });

    try {
      const result = await sendTransactionalEmail({
        to: input.dryRunTo ?? request.email,
        subject: dryRun ? `[TEST ${request.context} · mail ${step} · ${sender.displayName}] ${rendered.subject}` : rendered.subject,
        html: rendered.html,
        text: rendered.text,
        sender: { name: `${sender.displayName} – Sillage Immo`, email: sender.email },
        replyTo: sender.email,
        ...(dryRun
          ? {}
          : {
              headers: {
                "List-Unsubscribe": `<${links.oneClickUnsubscribe}>`,
                "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
              },
            }),
      });
      if (!result.sent) {
        summary.failed += 1;
        summary.errors.push(`${request.id}: ${"reason" in result ? result.reason : "not_sent"}`);
        continue;
      }
    } catch (error) {
      summary.failed += 1;
      summary.errors.push(`${request.id}: ${error instanceof Error ? error.message : "send failed"}`);
      continue;
    }

    summary.sent += 1;
    summary.sentByStep[String(step)] = (summary.sentByStep[String(step)] ?? 0) + 1;
    summary.sentByContext[request.context] = (summary.sentByContext[request.context] ?? 0) + 1;
    if (decision.step === 1) j0Budget -= 1;
    if (dryRun) continue;

    const { error: updateError } = await supabaseAdmin
      .from("review_requests")
      .update({
        status: statusAfterReviewSend(decision.step),
        sender_key: sender.key,
        sequence_step: decision.step,
        sent_count: request.sent_count + 1,
        first_sent_at: request.first_sent_at ?? nowIso,
        last_sent_at: nowIso,
        next_send_at: nextReviewSendAtAfter(decision.step, now)?.toISOString() ?? null,
      })
      .eq("id", request.id);
    if (updateError) summary.errors.push(`${request.id}: ${updateError.message}`);
  }

  return summary;
};
