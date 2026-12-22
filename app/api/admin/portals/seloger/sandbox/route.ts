import { NextResponse } from "next/server";
import { getAdminRequestContext, hasAdminPermission } from "@/lib/admin/auth";
import { describeSelogerCredentials, isSelogerSandboxConfigured, selogerSandbox } from "@/services/portals/seloger/sandbox-client";
import {
  SELOGER_SANDBOX_MAX_LISTINGS,
  buildSelogerClassifieds,
  pickSelogerSample,
  sendToSelogerSandbox,
} from "@/services/portals/seloger/sandbox.service";

/**
 * Tests de diffusion vers la Sandbox SeLoger (jamais la production).
 * GET  : aperçu sans envoi (?listingIds=a,b pour cibler des annonces).
 * POST : { action: "send", listingIds } | { action: "status" | "get" | "delete", classifiedId }.
 * Réservé aux administrateurs (operations.manage).
 */
export const dynamic = "force-dynamic";

const jsonError = (status: number, message: string) => NextResponse.json({ ok: false, message }, { status });

const isAuthorized = async (request: Request) => {
  const context = await getAdminRequestContext(request);
  return context !== null && hasAdminPermission(context, "operations.manage");
};

const parseIds = (value: unknown) =>
  (Array.isArray(value) ? value : typeof value === "string" ? value.split(",") : [])
    .map((item) => String(item).trim())
    .filter((item) => /^[0-9a-f-]{36}$/i.test(item));

export const GET = async (request: Request) => {
  if (!(await isAuthorized(request))) return jsonError(403, "Acces refuse.");
  try {
    const listingIds = parseIds(new URL(request.url).searchParams.get("listingIds"));
    const results = await buildSelogerClassifieds(listingIds);
    const sample = pickSelogerSample(results);
    return NextResponse.json({
      ok: true,
      configured: isSelogerSandboxConfigured(),
      credentials: describeSelogerCredentials(),
      sample: sample.map((item) => item.listingId),
      listings: results.map((item) => ({
        listingId: item.listingId,
        reference: item.reference,
        title: item.title,
        businessType: item.businessType,
        errors: item.errors,
        warnings: item.warnings,
        payload: listingIds.length > 0 || sample.includes(item) ? item.payload : undefined,
      })),
    });
  } catch (error) {
    return jsonError(500, error instanceof Error ? error.message : "Aperçu SeLoger impossible.");
  }
};

export const POST = async (request: Request) => {
  if (!(await isAuthorized(request))) return jsonError(403, "Acces refuse.");
  if (!isSelogerSandboxConfigured()) return jsonError(503, "Accès Sandbox SeLoger non configurés.");
  let body: { action?: unknown; listingIds?: unknown; classifiedId?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return jsonError(400, "Corps JSON attendu.");
  }
  try {
    if (body.action === "send") {
      const listingIds = parseIds(body.listingIds);
      if (listingIds.length === 0 || listingIds.length > SELOGER_SANDBOX_MAX_LISTINGS) {
        return jsonError(400, `Indiquer de 1 à ${SELOGER_SANDBOX_MAX_LISTINGS} annonces.`);
      }
      return NextResponse.json({ ok: true, sandbox: true, outcomes: await sendToSelogerSandbox(listingIds) });
    }
    const classifiedId = typeof body.classifiedId === "string" ? body.classifiedId.trim() : "";
    if (!/^[0-9a-f-]{36}$/i.test(classifiedId)) return jsonError(400, "classifiedId attendu.");
    if (body.action === "status") return NextResponse.json({ ok: true, response: await selogerSandbox.statuses(classifiedId) });
    if (body.action === "get") return NextResponse.json({ ok: true, response: await selogerSandbox.get(classifiedId) });
    if (body.action === "delete") return NextResponse.json({ ok: true, response: await selogerSandbox.remove(classifiedId) });
    return jsonError(400, "Action inconnue.");
  } catch (error) {
    return jsonError(502, error instanceof Error ? error.message : "Appel SeLoger impossible.");
  }
};
