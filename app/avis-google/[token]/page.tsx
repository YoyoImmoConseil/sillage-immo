import type { Metadata } from "next";

import { FollowupScreenView } from "@/app/suivi/[token]/followup-screen";
import { getReviewRequest, verifyReviewToken } from "@/services/reviews/review-request-followup.service";
import { AutoSubmitForm } from "./auto-submit";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Votre avis | Sillage Immo",
  robots: { index: false, follow: false },
};

type PageProps = {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ apercu?: string | string[] }>;
};

const EYEBROW = "Sillage Immo · Votre avis";

/**
 * Atterrissage du bouton « Donner mon avis sur Google ». Rien n'est
 * enregistré au chargement : le clic est compté par le formulaire (POST
 * /avis-google/<jeton>/go), qui redirige ensuite vers la page d'avis Google.
 */
export default async function ReviewLandingPage({ params, searchParams }: PageProps) {
  const { token } = await params;
  const query = await searchParams;
  const preview = (Array.isArray(query.apercu) ? query.apercu[0] : query.apercu) === "1";
  const requestId = verifyReviewToken(token);
  const request = requestId ? await getReviewRequest(requestId) : null;
  if (!request) {
    return (
      <FollowupScreenView
        screen={{ eyebrow: EYEBROW, title: "", body: "", primary: { label: "Retour au site", href: "/", track: "review_invalid_home" } }}
        title="Ce lien n'est plus valable."
        body="Vous pouvez nous écrire ou nous appeler : nous serons heureux de vous lire."
      />
    );
  }
  return (
    <FollowupScreenView
      screen={{ eyebrow: EYEBROW, title: "", body: "" }}
      title="Merci, la page d'avis Google s'ouvre."
      body={
        preview
          ? "Aperçu : le parcours fonctionne comme pour un client, mais rien n'est enregistré."
          : "Si rien ne se passe, le bouton ci-dessous vous y conduit."
      }
    >
      <AutoSubmitForm action={`/avis-google/${encodeURIComponent(token)}/go`} preview={preview} label="Ouvrir la page d'avis Google" />
    </FollowupScreenView>
  );
}
