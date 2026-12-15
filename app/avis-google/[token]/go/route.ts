import { NextResponse } from "next/server";

import { googleReviewUrl, recordReviewClick, verifyReviewToken } from "@/services/reviews/review-request-followup.service";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ token: string }> };

/**
 * Clic vers la page d'avis Google : enregistré ici (POST uniquement), puis
 * redirection. Si l'enregistrement échoue, la personne part quand même sur
 * Google : son avis compte plus que notre statistique.
 */
export async function POST(request: Request, context: RouteContext) {
  const { token } = await context.params;
  const requestId = verifyReviewToken(token);
  const target = googleReviewUrl();
  if (!requestId || !target) {
    return NextResponse.redirect(new URL(`/avis-google/${encodeURIComponent(token)}`, request.url), 303);
  }
  const form = await request.formData().catch(() => null);
  if (form?.get("apercu") !== "1") {
    try {
      await recordReviewClick(requestId);
    } catch (error) {
      console.error("[avis-google/go] click record failed:", error instanceof Error ? error.message : error);
    }
  }
  return NextResponse.redirect(target, 303);
}
