import { NextResponse } from "next/server";

import { getAdminRequestContext, hasAdminPermission } from "@/lib/admin/auth";
import { backfillReviewRequestsFromMyNotary } from "@/services/reviews/review-request-backfill.service";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * Rattrapage des baux et promesses MyNotary des 12 derniers mois (bouton de
 * la page admin « Avis Google »). Crée des lignes « à valider » : aucun envoi.
 */
export async function POST(request: Request) {
  const adminContext = await getAdminRequestContext(request);
  if (!adminContext || !hasAdminPermission(adminContext, "leads.sellers.manage")) {
    return NextResponse.json({ ok: false, code: "forbidden", message: "Acces refuse." }, { status: 403 });
  }
  const target = new URL("/admin/avis-google", request.url);
  try {
    const summary = await backfillReviewRequestsFromMyNotary();
    target.searchParams.set(
      "rattrapage",
      [summary.contracts, summary.inserted, summary.excluded, summary.alreadyKnown, summary.contractsWithoutContacts, summary.failed].join("-")
    );
  } catch (error) {
    target.searchParams.set("erreur", error instanceof Error ? error.message.slice(0, 200) : "Rattrapage impossible.");
  }
  target.hash = "validation";
  return NextResponse.redirect(target, 303);
}
