import { NextResponse } from "next/server";

import { isInternalRequest } from "@/lib/admin/auth";
import { isReactivationSendSlot, parisHourOf } from "@/lib/reactivation/model";
import { isReviewContext } from "@/lib/reviews/model";
import { isReviewPaused, runReviewSendBatch } from "@/services/reviews/review-request-send.service";

export const runtime = "nodejs";
export const maxDuration = 120;

/**
 * Envoi quotidien des demandes d'avis Google : 9 h heure de Paris, jours
 * ouvrés (la tâche Vercel appelle à 7 h et 8 h UTC, la route n'agit qu'à
 * 9 h de Paris). Seuls les contextes de REVIEW_VALIDATED_CONTEXTS partent ;
 * REVIEW_PAUSED=1 suspend tout.
 *
 * Appel manuel authentifié : `?force=1` passe outre le créneau, `?limit=`
 * borne les J0, `?context=` restreint à un contexte, `?dryRunTo=adresse`
 * envoie à une adresse de test sans rien écrire (avec `?step=1|2|3` pour
 * voir un mail précis).
 */
export const GET = async (request: Request) => {
  if (!(await isInternalRequest(request))) {
    return NextResponse.json({ ok: false, message: "Unauthorized." }, { status: 401 });
  }
  const url = new URL(request.url);
  const force = url.searchParams.get("force") === "1";
  const dryRunTo = url.searchParams.get("dryRunTo")?.trim() || null;
  const now = new Date();
  if (!dryRunTo && isReviewPaused()) {
    return NextResponse.json({ ok: true, skipped: true, paused: true, parisHour: parisHourOf(now) });
  }
  if (!force && !dryRunTo && !isReactivationSendSlot(now)) {
    return NextResponse.json({ ok: true, skipped: true, parisHour: parisHourOf(now) });
  }
  const limitRaw = Number.parseInt(url.searchParams.get("limit") ?? "", 10);
  const contextRaw = url.searchParams.get("context");
  const stepRaw = Number.parseInt(url.searchParams.get("step") ?? "", 10);
  try {
    const summary = await runReviewSendBatch({
      now,
      limit: Number.isFinite(limitRaw) && limitRaw >= 0 ? limitRaw : undefined,
      dryRunTo,
      context: isReviewContext(contextRaw) ? contextRaw : null,
      dryRunStep: stepRaw === 1 || stepRaw === 2 || stepRaw === 3 ? stepRaw : null,
    });
    return NextResponse.json({ ok: true, skipped: false, dryRun: Boolean(dryRunTo), ...summary });
  } catch (error) {
    return NextResponse.json(
      { ok: false, message: error instanceof Error ? error.message : "Review send failed." },
      { status: 500 }
    );
  }
};
