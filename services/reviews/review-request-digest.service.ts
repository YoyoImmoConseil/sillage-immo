import "server-only";

import { renderReviewDigestEmail, type ReviewDigestLine } from "@/lib/email/review-digest";
import { sendTransactionalEmail } from "@/lib/email/smtp";
import { resolveSender } from "@/lib/reactivation/model";
import { REVIEW_CONTEXT_LABELS, isReviewContext } from "@/lib/reviews/model";
import { SITE_URL } from "@/lib/seo/site";
import { supabaseAdmin } from "@/lib/supabase/admin";

/**
 * Récapitulatif quotidien des demandes d'avis parties : un mail interne à
 * l'agence avec le nom et le téléphone de chaque client sollicité, pour que
 * les conseillers les rappellent (demande de Yoann, 16/12/2026).
 *
 * Destinataires : REVIEW_DIGEST_TO (adresses séparées par des virgules), par
 * défaut Yoann et Jordan. Un mail par destinataire, pas de copie.
 */

export const reviewDigestRecipients = (env: Record<string, string | undefined> = process.env): string[] => {
  const configured = (env.REVIEW_DIGEST_TO ?? "")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter((value) => value.includes("@"));
  if (configured.length > 0) return Array.from(new Set(configured));
  return [resolveSender("yoann", env).email, resolveSender("jordan", env).email];
};

const parisDateLabel = (date: Date): string =>
  new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", weekday: "long", day: "numeric", month: "long" }).format(date);

export const sendReviewDailyDigest = async (input: { since: Date; now?: Date }) => {
  const now = input.now ?? new Date();
  const { data, error } = await supabaseAdmin
    .from("review_requests")
    .select("full_name, first_name, last_name, phone, email, context, sequence_step, property_label, advisor_name, click_count, last_sent_at")
    .gte("last_sent_at", input.since.toISOString())
    .order("sequence_step", { ascending: true })
    .order("full_name", { ascending: true });
  if (error) throw new Error(error.message);

  const lines: ReviewDigestLine[] = (data ?? []).map((row) => ({
    fullName: row.full_name?.trim() || [row.first_name, row.last_name].filter(Boolean).join(" ") || row.email,
    phone: row.phone?.trim() || null,
    email: row.email,
    contextLabel: isReviewContext(row.context) ? REVIEW_CONTEXT_LABELS[row.context] : row.context,
    step: row.sequence_step,
    propertyLabel: row.property_label,
    advisorName: row.advisor_name,
    clicked: row.click_count > 0,
  }));
  if (lines.length === 0) return { sent: 0, lines: 0, recipients: [] as string[] };

  const rendered = renderReviewDigestEmail({ lines, dateLabel: parisDateLabel(now), adminUrl: `${SITE_URL}/admin/avis-google` });
  const recipients = reviewDigestRecipients();
  let sent = 0;
  for (const to of recipients) {
    const result = await sendTransactionalEmail({ to, subject: rendered.subject, html: rendered.html, text: rendered.text });
    if (result.sent) sent += 1;
  }
  return { sent, lines: lines.length, recipients };
};
