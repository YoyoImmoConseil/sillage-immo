import Link from "next/link";

import { AdminShell } from "@/app/components/admin-shell";
import { requireAdminPagePermission } from "@/lib/admin/auth";
import { renderReviewRequestEmail } from "@/lib/email/review-request";
import { isSenderKey, resolveSender } from "@/lib/reactivation/model";
import { REVIEW_CONTEXTS, isReviewContext, type ReviewContext } from "@/lib/reviews/model";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { DEFAULT_REVIEW_DAILY_LIMIT, isReviewPaused, validatedReviewContexts } from "@/services/reviews/review-request-send.service";

export const dynamic = "force-dynamic";

const CONTEXT_LABELS: Record<ReviewContext, string> = {
  bail: "Bail signé · locataire",
  "bail-proprietaire": "Bail signé · propriétaire",
  estimation: "Avis de valeur",
  visite: "Visite avec compte rendu",
  "promesse-vendeur": "Promesse · vendeur",
  "promesse-acquereur": "Promesse · acquéreur",
  "acte-vendeur": "Acte · vendeur",
  "acte-acquereur": "Acte · acquéreur",
};

const STATUS_LABELS: Record<string, string> = {
  to_validate: "À valider",
  pending: "Prêt pour le premier mail",
  sent: "Séquence en cours",
  clicked: "A cliqué vers Google",
  completed: "3 mails sans clic",
  excluded: "Exclu",
  unsubscribed: "Désinscrit",
  bounced: "Adresse en erreur",
};

const EXCLUDE_LABELS: Record<string, string> = {
  liste_exclusions: "liste d'exclusions",
  confrere_ou_agence: "confrère ou agence",
  sequence_deja_recue_12_mois: "déjà sollicité dans l'année",
  desinscrit: "désinscrit",
  adresse_en_erreur: "adresse en erreur",
  ecarte_a_la_validation: "écarté à la validation",
  ligne_de_test: "ligne de test",
};

const formatDate = (iso: string | null) =>
  iso ? new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", dateStyle: "short" }).format(new Date(iso)) : "—";

type PageProps = { searchParams?: Promise<Record<string, string | string[] | undefined>> };
const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

export default async function ReviewRequestsAdminPage({ searchParams }: PageProps) {
  const admin = await requireAdminPagePermission("leads.sellers.view");
  const params = (await searchParams) ?? {};
  const contextParam = first(params.contexte);
  const previewContext: ReviewContext = isReviewContext(contextParam) ? contextParam : "visite";
  const stepParam = Number.parseInt(first(params.mail) ?? "1", 10);
  const previewStep = stepParam === 2 || stepParam === 3 ? stepParam : 1;
  const senderParam = first(params.conseiller);
  const sender = resolveSender(isSenderKey(senderParam) ? senderParam : "yoann");

  const [{ data: rows, error }, { data: cover }] = await Promise.all([
    supabaseAdmin
      .from("review_requests")
      .select("id, context, status, exclude_reason, full_name, email, role, property_label, advisor_name, event_at, sequence_step, last_sent_at, first_clicked_at, is_backfill")
      .order("event_at", { ascending: false })
      .limit(500),
    supabaseAdmin
      .from("property_listings")
      .select("cover_image_url, title, city")
      .eq("is_published", true)
      .not("cover_image_url", "is", null)
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  const requests = rows ?? [];
  const byStatus = new Map<string, number>();
  for (const row of requests) byStatus.set(row.status, (byStatus.get(row.status) ?? 0) + 1);
  const sentTotal = requests.filter((row) => row.sequence_step > 0).length;
  const clicked = requests.filter((row) => row.first_clicked_at).length;
  const toValidate = requests.filter((row) => row.status === "to_validate");
  const backfillParam = first(params.rattrapage)?.split("-").map((value) => Number.parseInt(value, 10));
  const backfill =
    backfillParam && backfillParam.length === 6 && backfillParam.every((value) => Number.isFinite(value))
      ? { contracts: backfillParam[0], inserted: backfillParam[1], excluded: backfillParam[2], alreadyKnown: backfillParam[3], withoutContacts: backfillParam[4], failed: backfillParam[5] }
      : null;
  const validatedCount = first(params.valides);
  const excludedCount = first(params.ecartes);
  const actionError = first(params.erreur);
  const validated = validatedReviewContexts();
  const paused = isReviewPaused();

  const preview = renderReviewRequestEmail({
    context: previewContext,
    step: previewStep,
    firstName: "Camille",
    advisor: { firstName: sender.firstName, displayName: sender.displayName, role: sender.role },
    reviewUrl: "#",
    stopUrl: "#",
    photoUrl: cover?.cover_image_url ?? null,
    propertyLabel: [cover?.title, cover?.city].filter(Boolean).join(", ") || "3 pièces, Nice",
  });

  const border = "rounded-2xl border border-[rgba(20,20,70,0.18)] bg-white/70";
  const previewHref = (context: ReviewContext, step: number, senderKey = sender.key) =>
    `/admin/avis-google?contexte=${context}&mail=${step}&conseiller=${senderKey}#apercu`;
  const cards = [
    { label: "À valider", value: byStatus.get("to_validate") ?? 0 },
    { label: "Prêts pour le premier mail", value: byStatus.get("pending") ?? 0 },
    { label: "Personnes sollicitées", value: sentTotal },
    { label: "Ont cliqué vers Google", value: clicked, hint: sentTotal > 0 ? `${Math.round((clicked / sentTotal) * 100)} %` : undefined },
    { label: "Exclus", value: byStatus.get("excluded") ?? 0 },
    { label: "Désinscrits", value: byStatus.get("unsubscribed") ?? 0 },
  ];

  return (
    <AdminShell
      title="Avis Google"
      description="Demandes d'avis après un bail, une promesse, un acte, une visite ou un avis de valeur : trois mails (J0, J+3, J+7), arrêt au premier clic."
      role={admin.role}
      profileName={admin.profile?.fullName ?? admin.profile?.email ?? "Mode admin"}
    >
      <section className="space-y-8 text-navy">
        <p className="text-sm opacity-70">
          {paused ? <strong>Envoi en pause (REVIEW_PAUSED). </strong> : null}
          {validated.size === 0 ? (
            <strong>Aucun gabarit validé : aucun mail ne part.</strong>
          ) : (
            <>Gabarits ouverts à l&apos;envoi : {Array.from(validated).map((context) => CONTEXT_LABELS[context]).join(" ; ")}.</>
          )}{" "}
          Au plus {process.env.REVIEW_DAILY_LIMIT ?? DEFAULT_REVIEW_DAILY_LIMIT} premiers mails par jour ouvré, à 9 h.
          {error ? <span className="block text-red-700">Lecture impossible : {error.message}</span> : null}
        </p>

        <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-6">
          {cards.map((card) => (
            <div key={card.label} className={`${border} p-4`}>
              <p className="text-xs uppercase tracking-wide opacity-60">{card.label}</p>
              <p className="mt-1 text-2xl font-semibold">{card.value}</p>
              {card.hint ? <p className="text-xs opacity-60">{card.hint}</p> : null}
            </div>
          ))}
        </section>

        <section id="apercu" className={`${border} space-y-4 p-5`}>
          <h2 className="text-lg font-semibold">Aperçu des mails</h2>
          <div className="flex flex-wrap gap-2 text-sm">
            {REVIEW_CONTEXTS.map((context) => (
              <Link
                key={context}
                href={previewHref(context, previewStep)}
                className={`rounded-full border px-3 py-1 ${context === previewContext ? "border-navy bg-navy text-sand" : "border-[rgba(20,20,70,0.25)]"}`}
              >
                {CONTEXT_LABELS[context]}
              </Link>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            {[1, 2, 3].map((step) => (
              <Link
                key={step}
                href={previewHref(previewContext, step)}
                className={`rounded-full border px-3 py-1 ${step === previewStep ? "border-navy bg-navy text-sand" : "border-[rgba(20,20,70,0.25)]"}`}
              >
                {step === 1 ? "Mail 1 · J0" : step === 2 ? "Mail 2 · J+3" : "Mail 3 · J+7"}
              </Link>
            ))}
            <span className="mx-2 opacity-40">|</span>
            {(["yoann", "jordan", "laura"] as const).map((key) => (
              <Link
                key={key}
                href={previewHref(previewContext, previewStep, key)}
                className={`rounded-full border px-3 py-1 capitalize ${key === sender.key ? "border-navy bg-navy text-sand" : "border-[rgba(20,20,70,0.25)]"}`}
              >
                {key}
              </Link>
            ))}
          </div>
          <p className="text-sm">
            <span className="opacity-60">Objet :</span> <strong>{preview.subject}</strong>
            <span className="opacity-60"> · Expéditeur :</span> {sender.displayName} – Sillage Immo
          </p>
          <iframe title="Aperçu du mail" srcDoc={preview.html} sandbox="" className="h-[900px] w-full rounded-xl border border-[rgba(20,20,70,0.18)] bg-white" />
        </section>

        <section id="validation" className={`${border} overflow-x-auto p-5`}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-semibold">À valider ({toValidate.length})</h2>
            <form method="post" action="/api/admin/reviews/backfill">
              <button type="submit" className="rounded-full border border-[rgba(20,20,70,0.3)] px-4 py-2 text-sm font-semibold">
                Chercher les baux et promesses des 12 derniers mois
              </button>
            </form>
          </div>
          <p className="mb-3 text-sm opacity-70">
            Le rattrapage reprend les contrats signés dans MyNotary. Valider une ligne la place dans la file du matin ; l&apos;écarter
            l&apos;exclut définitivement. Aucun mail ne part d&apos;ici.
          </p>
          {backfill ? (
            <p className="mb-3 text-sm">
              <strong>Rattrapage terminé :</strong> {backfill.contracts} contrats lus, {backfill.inserted} personnes à valider,{" "}
              {backfill.excluded} exclues d&apos;office, {backfill.alreadyKnown} déjà connues, {backfill.withoutContacts} contrats sans
              coordonnées{backfill.failed > 0 ? `, ${backfill.failed} en erreur` : ""}.
            </p>
          ) : null}
          {validatedCount ? <p className="mb-3 text-sm"><strong>{validatedCount} demande(s) validée(s).</strong></p> : null}
          {excludedCount ? <p className="mb-3 text-sm"><strong>{excludedCount} demande(s) écartée(s).</strong></p> : null}
          {actionError ? <p className="mb-3 text-sm text-red-700">{actionError}</p> : null}
          {toValidate.length === 0 ? (
            <p className="text-sm opacity-70">Rien à valider.</p>
          ) : (
            <form method="post" action="/api/admin/reviews/decision">
              <table className="w-full min-w-[900px] text-left text-sm">
                <thead className="text-xs uppercase tracking-wide opacity-60">
                  <tr>
                    <th className="py-2 pr-3">Choix</th>
                    <th className="py-2 pr-3">Date</th>
                    <th className="py-2 pr-3">Personne</th>
                    <th className="py-2 pr-3">Contexte</th>
                    <th className="py-2 pr-3">Bien</th>
                    <th className="py-2 pr-3">Conseiller</th>
                  </tr>
                </thead>
                <tbody>
                  {toValidate.map((row) => (
                    <tr key={row.id} className="border-t border-[rgba(20,20,70,0.1)] align-top">
                      <td className="py-2 pr-3">
                        <input type="checkbox" name="id" value={row.id} defaultChecked aria-label={`Sélectionner ${row.full_name ?? row.email}`} />
                      </td>
                      <td className="py-2 pr-3 whitespace-nowrap">{formatDate(row.event_at)}</td>
                      <td className="py-2 pr-3">
                        {row.full_name ?? "—"}
                        <span className="block text-xs opacity-60">{row.email}</span>
                      </td>
                      <td className="py-2 pr-3">{isReviewContext(row.context) ? CONTEXT_LABELS[row.context] : row.context}</td>
                      <td className="py-2 pr-3">{row.property_label ?? "—"}</td>
                      <td className="py-2 pr-3">{row.advisor_name ?? "à défaut : Yoann"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="mt-4 flex flex-wrap gap-3">
                <button type="submit" name="decision" value="validate" className="rounded-full bg-[#141446] px-5 py-2 text-sm font-semibold text-[#f4ece4]">
                  Valider les lignes cochées
                </button>
                <button type="submit" name="decision" value="exclude" className="rounded-full border border-[rgba(20,20,70,0.3)] px-5 py-2 text-sm font-semibold">
                  Écarter les lignes cochées
                </button>
              </div>
            </form>
          )}
        </section>

        <section className={`${border} overflow-x-auto p-5`}>
          <h2 className="mb-3 text-lg font-semibold">Demandes enregistrées ({requests.length})</h2>
          {requests.length === 0 ? (
            <p className="text-sm opacity-70">Aucune demande pour l&apos;instant.</p>
          ) : (
            <table className="w-full min-w-[900px] text-left text-sm">
              <thead className="text-xs uppercase tracking-wide opacity-60">
                <tr>
                  <th className="py-2 pr-3">Date</th>
                  <th className="py-2 pr-3">Personne</th>
                  <th className="py-2 pr-3">Contexte</th>
                  <th className="py-2 pr-3">Bien</th>
                  <th className="py-2 pr-3">Conseiller</th>
                  <th className="py-2 pr-3">État</th>
                  <th className="py-2 pr-3">Mails</th>
                </tr>
              </thead>
              <tbody>
                {requests.map((row) => (
                  <tr key={row.id} className="border-t border-[rgba(20,20,70,0.1)] align-top">
                    <td className="py-2 pr-3 whitespace-nowrap">{formatDate(row.event_at)}</td>
                    <td className="py-2 pr-3">
                      {row.full_name ?? "—"}
                      <span className="block text-xs opacity-60">{row.email}</span>
                    </td>
                    <td className="py-2 pr-3">{isReviewContext(row.context) ? CONTEXT_LABELS[row.context] : row.context}</td>
                    <td className="py-2 pr-3">{row.property_label ?? "—"}</td>
                    <td className="py-2 pr-3">{row.advisor_name ?? "—"}</td>
                    <td className="py-2 pr-3">
                      {STATUS_LABELS[row.status] ?? row.status}
                      {row.exclude_reason ? (
                        <span className="block text-xs opacity-60">{EXCLUDE_LABELS[row.exclude_reason] ?? row.exclude_reason}</span>
                      ) : null}
                    </td>
                    <td className="py-2 pr-3 whitespace-nowrap">
                      {row.sequence_step} / 3{row.last_sent_at ? ` · ${formatDate(row.last_sent_at)}` : ""}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </section>
    </AdminShell>
  );
}
