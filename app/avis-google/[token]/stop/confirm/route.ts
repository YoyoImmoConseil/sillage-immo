import { NextResponse } from "next/server";

import { recordReviewUnsubscribe, verifyReviewToken } from "@/services/reviews/review-request-followup.service";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ token: string }> };

/** Désinscription confirmée par le bouton de la page /avis-google/<jeton>/stop. */
export async function POST(request: Request, context: RouteContext) {
  const { token } = await context.params;
  const back = new URL(`/avis-google/${encodeURIComponent(token)}/stop`, request.url);
  const requestId = verifyReviewToken(token);
  if (!requestId) return NextResponse.redirect(back, 303);
  const form = await request.formData().catch(() => null);
  const preview = form?.get("apercu") === "1";
  if (!preview) {
    try {
      await recordReviewUnsubscribe(requestId);
    } catch (error) {
      console.error("[avis-google/stop] unsubscribe failed:", error instanceof Error ? error.message : error);
      return NextResponse.redirect(back, 303);
    }
  }
  back.searchParams.set("done", "1");
  if (preview) back.searchParams.set("apercu", "1");
  return NextResponse.redirect(back, 303);
}
