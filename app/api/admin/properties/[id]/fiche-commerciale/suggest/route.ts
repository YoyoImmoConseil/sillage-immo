import { NextResponse } from "next/server";
import { getAdminRequestContext, hasAdminPermission } from "@/lib/admin/auth";
import { suggestCommercialAdvice } from "@/services/fiche-commerciale/advice.service";

export const maxDuration = 60;

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const context = await getAdminRequestContext(request);
  if (!context || !hasAdminPermission(context, "properties.manage")) {
    return NextResponse.json({ ok: false, message: "Accès refusé." }, { status: 403 });
  }

  const { id } = await params;
  try {
    return NextResponse.json({ ok: true, advice: await suggestCommercialAdvice(id) });
  } catch (error) {
    return NextResponse.json(
      { ok: false, message: error instanceof Error ? error.message : "Suggestion impossible." },
      { status: 500 }
    );
  }
}
