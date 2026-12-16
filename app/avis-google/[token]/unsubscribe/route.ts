import { NextResponse } from "next/server";

import { recordReviewUnsubscribe, verifyReviewToken } from "@/services/reviews/review-request-followup.service";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ token: string }> };

/**
 * Désinscription en un clic depuis la messagerie (en-têtes List-Unsubscribe
 * et List-Unsubscribe-Post, RFC 8058) : Gmail ou Outlook envoient un POST
 * ici quand la personne clique sur « Se désabonner ». Un GET mène à la page
 * de confirmation.
 */
export async function POST(_request: Request, context: RouteContext) {
  const { token } = await context.params;
  const requestId = verifyReviewToken(token);
  if (!requestId) return NextResponse.json({ ok: false }, { status: 400 });
  try {
    await recordReviewUnsubscribe(requestId);
  } catch (error) {
    console.error("[avis-google/unsubscribe] failed:", error instanceof Error ? error.message : error);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
  return NextResponse.json({ ok: true });
}

export async function GET(request: Request, context: RouteContext) {
  const { token } = await context.params;
  return NextResponse.redirect(new URL(`/avis-google/${encodeURIComponent(token)}/stop`, request.url), 303);
}
