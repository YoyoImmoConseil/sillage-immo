import { NextResponse } from "next/server";
import { getAdminRequestContext, hasAdminPermission } from "@/lib/admin/auth";
import { resolveSheetContact } from "@/services/fiche-commerciale/contact.service";
import { buildCommercialSheet } from "@/services/fiche-commerciale/sheet.service";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * Aperçu de la fiche commerciale A4, au nom du collaborateur connecté ; rien
 * n'est archivé ni envoyé.
 * `?force=1` rend malgré les manques bloquants, avec un filigrane.
 * `?diag=1` renvoie le diagnostic JSON sans produire le PDF.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const context = await getAdminRequestContext(request);
  if (!context || !hasAdminPermission(context, "properties.view")) {
    return NextResponse.json({ ok: false, message: "Accès refusé." }, { status: 403 });
  }
  const { id } = await params;
  const { searchParams } = new URL(request.url);
  const force = searchParams.get("force") === "1";
  const diagnosticsOnly = searchParams.get("diag") === "1";

  try {
    const contact = await resolveSheetContact(context.profile);
    const result = await buildCommercialSheet({ propertyId: id, contact, force, render: !diagnosticsOnly });
    const { errors, warnings } = result;
    if (diagnosticsOnly) {
      return NextResponse.json({ ok: errors.length === 0, errors, warnings });
    }
    if (!result.pdf) {
      return NextResponse.json(
        {
          ok: false,
          message: "Données incomplètes : la fiche commerciale ne peut pas être produite.",
          errors,
          warnings,
          hint: "Ajoutez ?force=1 pour un aperçu filigrané malgré les manques.",
        },
        { status: 422 }
      );
    }
    return new Response(new Uint8Array(result.pdf), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${result.fileName}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return NextResponse.json(
      { ok: false, message: error instanceof Error ? error.message : "Aperçu impossible." },
      { status: 500 }
    );
  }
}
