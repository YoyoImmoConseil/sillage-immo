import { NextResponse } from "next/server";
import { getAdminRequestContext, hasAdminPermission } from "@/lib/admin/auth";
import {
  CommercialAdviceValidationError,
  saveCommercialAdvice,
} from "@/services/fiche-commerciale/advice.service";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const context = await getAdminRequestContext(request);
  if (!context || !hasAdminPermission(context, "properties.manage")) {
    return NextResponse.json({ ok: false, message: "Accès refusé." }, { status: 403 });
  }

  let body: { advice?: unknown } | null = null;
  try {
    body = (await request.json()) as { advice?: unknown } | null;
  } catch {
    return NextResponse.json({ ok: false, message: "Corps JSON invalide." }, { status: 400 });
  }
  // Un corps sans texte effacerait l'avis en silence ; « "" » l'efface exprès.
  if (typeof body?.advice !== "string") {
    return NextResponse.json({ ok: false, message: "Avis du conseiller manquant." }, { status: 400 });
  }

  const { id } = await params;
  try {
    const saved = await saveCommercialAdvice({
      propertyId: id,
      advice: body.advice,
      updatedBy: context.profile?.email ?? null,
    });
    return NextResponse.json({ ok: true, ...saved });
  } catch (error) {
    return NextResponse.json(
      { ok: false, message: error instanceof Error ? error.message : "Enregistrement impossible." },
      { status: error instanceof CommercialAdviceValidationError ? 422 : 500 }
    );
  }
}
