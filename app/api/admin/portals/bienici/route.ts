import { NextResponse } from "next/server";
import { getAdminRequestContext, hasAdminPermission } from "@/lib/admin/auth";
import { serverEnv } from "@/lib/env/server";
import { buildBieniciFeed } from "@/services/portals/bienici/feed.service";
import { isBieniciFtpConfigured, uploadBieniciZip } from "@/services/portals/bienici/ftp";

/**
 * Flux Bien'ici, recette seulement.
 * GET  : aperçu sans dépôt (annonces retenues et écartées, avec les motifs).
 * POST : { action: "upload" } dépose le zip sur le FTP, si BIENICI_FEED_MODE=recette.
 * Réservé aux administrateurs (operations.manage).
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const jsonError = (status: number, message: string) => NextResponse.json({ ok: false, message }, { status });

const isAuthorized = async (request: Request) => {
  const context = await getAdminRequestContext(request);
  return context !== null && hasAdminPermission(context, "operations.manage");
};

const summarize = (items: Awaited<ReturnType<typeof buildBieniciFeed>>["included"]) =>
  items.map(({ reference, listingId, title, errors, warnings }) => ({ reference, listingId, title, errors, warnings }));

export const GET = async (request: Request) => {
  if (!(await isAuthorized(request))) return jsonError(403, "Acces refuse.");
  try {
    const feed = await buildBieniciFeed();
    return NextResponse.json({
      ok: true,
      mode: serverEnv.BIENICI_FEED_MODE,
      ftpConfigured: isBieniciFtpConfigured(),
      generatedAt: feed.generatedAt,
      zipBytes: feed.zip.length,
      included: summarize(feed.included),
      excluded: summarize(feed.excluded),
    });
  } catch (error) {
    return jsonError(500, error instanceof Error ? error.message : "Aperçu Bien'ici impossible.");
  }
};

export const POST = async (request: Request) => {
  if (!(await isAuthorized(request))) return jsonError(403, "Acces refuse.");
  if (serverEnv.BIENICI_FEED_MODE !== "recette") return jsonError(409, "Dépôt désactivé (BIENICI_FEED_MODE).");
  if (!isBieniciFtpConfigured()) return jsonError(503, "Accès FTP Bien'ici non configurés.");
  let body: { action?: unknown } = {};
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return jsonError(400, "Corps JSON attendu.");
  }
  if (body.action !== "upload") return jsonError(400, "Action inconnue.");
  try {
    const feed = await buildBieniciFeed();
    const upload = await uploadBieniciZip(feed.zip);
    return NextResponse.json({
      ok: true,
      mode: "recette",
      upload,
      included: feed.included.length,
      excluded: summarize(feed.excluded),
    });
  } catch (error) {
    return jsonError(502, error instanceof Error ? error.message : "Dépôt FTP Bien'ici impossible.");
  }
};
