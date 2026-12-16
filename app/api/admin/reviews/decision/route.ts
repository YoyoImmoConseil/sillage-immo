import { NextResponse } from "next/server";

import { getAdminRequestContext, hasAdminPermission } from "@/lib/admin/auth";
import { decideReviewRequests } from "@/services/reviews/review-request-backfill.service";

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Validation humaine des demandes « à valider » (formulaire de la page admin
 * « Avis Google ») : les cases cochées sont validées ou écartées selon le
 * bouton pressé. Valider n'envoie rien : la ligne rejoint la file du matin.
 */
export async function POST(request: Request) {
  const adminContext = await getAdminRequestContext(request);
  if (!adminContext || !hasAdminPermission(adminContext, "leads.sellers.manage")) {
    return NextResponse.json({ ok: false, code: "forbidden", message: "Acces refuse." }, { status: 403 });
  }
  const form = await request.formData();
  const decision = form.get("decision") === "exclude" ? "exclude" : form.get("decision") === "validate" ? "validate" : null;
  const ids = form
    .getAll("id")
    .filter((value): value is string => typeof value === "string" && UUID.test(value))
    .slice(0, 500);
  const target = new URL("/admin/avis-google", request.url);
  target.hash = "validation";
  if (!decision || ids.length === 0) {
    target.searchParams.set("erreur", "Cochez au moins une ligne.");
    return NextResponse.redirect(target, 303);
  }
  try {
    const changed = await decideReviewRequests({ ids, decision, adminProfileId: adminContext.profile?.id ?? null });
    target.searchParams.set(decision === "validate" ? "valides" : "ecartes", String(changed));
  } catch (error) {
    target.searchParams.set("erreur", error instanceof Error ? error.message.slice(0, 200) : "Décision impossible.");
  }
  return NextResponse.redirect(target, 303);
}
