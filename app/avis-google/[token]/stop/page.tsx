import type { Metadata } from "next";

import { FollowupScreenView } from "@/app/suivi/[token]/followup-screen";
import { getReviewRequest, verifyReviewToken } from "@/services/reviews/review-request-followup.service";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Ne plus recevoir ces messages | Sillage Immo",
  robots: { index: false, follow: false },
};

type PageProps = {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ done?: string | string[]; apercu?: string | string[] }>;
};

const EYEBROW = "Sillage Immo · Vos préférences";
const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

/** Désinscription des demandes d'avis : confirmation par un bouton (POST), jamais au simple chargement. */
export default async function ReviewStopPage({ params, searchParams }: PageProps) {
  const { token } = await params;
  const query = await searchParams;
  const done = first(query.done) === "1";
  const preview = first(query.apercu) === "1";
  const requestId = verifyReviewToken(token);
  const request = requestId ? await getReviewRequest(requestId) : null;
  if (!request) {
    return (
      <FollowupScreenView
        screen={{ eyebrow: EYEBROW, title: "", body: "", primary: { label: "Retour au site", href: "/", track: "review_stop_invalid_home" } }}
        title="Ce lien n'est plus valable."
        body="Écrivez-nous si vous ne souhaitez plus recevoir nos messages : nous ferons le nécessaire."
      />
    );
  }
  if (done) {
    return (
      <FollowupScreenView
        screen={{ eyebrow: EYEBROW, title: "", body: "", primary: { label: "Retour au site", href: "/", track: "review_stop_done_home" } }}
        title="C'est noté."
        body={
          preview
            ? "Aperçu : rien n'a été enregistré."
            : "Vous ne recevrez plus de demande d'avis de notre part. Merci pour votre confiance."
        }
      />
    );
  }
  return (
    <FollowupScreenView
      screen={{ eyebrow: EYEBROW, title: "", body: "" }}
      title="Ne plus recevoir nos demandes d'avis ?"
      body="Un clic suffit, et nous ne vous écrirons plus à ce sujet."
    >
      <form method="post" action={`/avis-google/${encodeURIComponent(token)}/stop/confirm`}>
        {preview ? <input type="hidden" name="apercu" value="1" /> : null}
        <button
          type="submit"
          className="inline-flex min-h-11 items-center justify-center rounded-full bg-sand px-5 text-sm font-semibold text-navy transition hover:bg-sand/90"
          data-track-cta="review_stop_confirm"
          data-track-location="avis-google"
        >
          Oui, ne plus m&apos;écrire
        </button>
      </form>
    </FollowupScreenView>
  );
}
