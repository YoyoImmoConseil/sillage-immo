import { NextResponse } from "next/server";
import { getAdminRequestContext, hasAdminPermission } from "@/lib/admin/auth";
import { resolveSheetContact } from "@/services/fiche-commerciale/contact.service";
import { generateCommercialSheet } from "@/services/fiche-commerciale/sheet-generation.service";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * « Générer la fiche commerciale » : PDF A4 au nom du collaborateur connecté,
 * archivé puis envoyé à sa propre adresse. 422 avec la liste des manques si
 * une donnée obligatoire est absente.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const context = await getAdminRequestContext(request);
  if (!context || !hasAdminPermission(context, "properties.manage")) {
    return NextResponse.json({ ok: false, message: "Accès refusé." }, { status: 403 });
  }
  const { profile } = context;
  if (!profile) {
    return NextResponse.json(
      { ok: false, message: "La fiche porte vos coordonnées : connectez-vous avec votre compte Sillage." },
      { status: 400 }
    );
  }
  const { id } = await params;
  try {
    const result = await generateCommercialSheet({
      propertyId: id,
      contact: await resolveSheetContact(profile),
      requester: { email: profile.email.trim().toLowerCase(), firstName: profile.firstName },
    });
    if (!result.ok) {
      return NextResponse.json(
        { ...result, message: "Données incomplètes : la fiche commerciale ne peut pas être produite." },
        { status: 422 }
      );
    }
    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json(
      { ok: false, message: error instanceof Error ? error.message : "Génération impossible." },
      { status: 500 }
    );
  }
}
