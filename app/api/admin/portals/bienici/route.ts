import { NextResponse } from "next/server";
import { getAdminRequestContext, hasAdminPermission } from "@/lib/admin/auth";
import { serverEnv } from "@/lib/env/server";
import { compareManifests } from "@/lib/portals/bienici/manifest";
import { buildBieniciFeed } from "@/services/portals/bienici/feed.service";
import { isBieniciFtpConfigured, uploadBieniciZip } from "@/services/portals/bienici/ftp";
import { bieniciDepositRefusal } from "@/services/portals/bienici/guards";

/**
 * Flux Bien'ici, recette seulement (annonces de BIENICI_RECETTE_LISTING_IDS).
 * GET  : aperçu sans dépôt, avec le manifeste (identifiants, empreintes) et les
 *        raisons qui bloqueraient le dépôt.
 * POST : { action: "upload", zipSha256, listingIds } dépose le zip, seulement si
 *        les deux verrous sont ouverts, si rien ne bloque et si le fichier est
 *        identique à l'aperçu validé (mêmes annonces, même empreinte).
 * Réservé aux administrateurs (operations.manage).
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const jsonError = (status: number, message: string, details?: Record<string, unknown>) =>
  NextResponse.json({ ok: false, message, ...details }, { status });

const isAuthorized = async (request: Request) => {
  const context = await getAdminRequestContext(request);
  return context !== null && hasAdminPermission(context, "operations.manage");
};

type Feed = Awaited<ReturnType<typeof buildBieniciFeed>>;
const summarize = (items: Feed["included"]) =>
  items.map(({ reference, listingId, title, errors, warnings }) => ({ reference, listingId, title, errors, warnings }));

export const GET = async (request: Request) => {
  if (!(await isAuthorized(request))) return jsonError(403, "Acces refuse.");
  try {
    const feed = await buildBieniciFeed();
    return NextResponse.json({
      ok: true,
      mode: serverEnv.BIENICI_FEED_MODE,
      depositRefusal: bieniciDepositRefusal(),
      ftpConfigured: isBieniciFtpConfigured(),
      generatedAt: feed.generatedAt,
      manifest: feed.manifest,
      blockingReasons: feed.blockingReasons,
      included: summarize(feed.included),
      excluded: summarize(feed.excluded),
      skipped: feed.skipped,
    });
  } catch (error) {
    return jsonError(500, error instanceof Error ? error.message : "Aperçu Bien'ici impossible.");
  }
};

export const POST = async (request: Request) => {
  if (!(await isAuthorized(request))) return jsonError(403, "Acces refuse.");
  const refusal = bieniciDepositRefusal();
  if (refusal) return jsonError(409, refusal);
  if (!isBieniciFtpConfigured()) return jsonError(503, "Accès FTP Bien'ici non configurés.");
  let body: { action?: unknown; zipSha256?: unknown; listingIds?: unknown } = {};
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return jsonError(400, "Corps JSON attendu.");
  }
  if (body.action !== "upload") return jsonError(400, "Action inconnue.");
  if (
    typeof body.zipSha256 !== "string" ||
    !/^[0-9a-f]{64}$/i.test(body.zipSha256) ||
    !Array.isArray(body.listingIds) ||
    !body.listingIds.every((id) => typeof id === "string")
  ) {
    return jsonError(400, "zipSha256 et listingIds de l'aperçu validé sont obligatoires.");
  }
  let feed: Feed;
  try {
    feed = await buildBieniciFeed();
  } catch (error) {
    return jsonError(500, error instanceof Error ? error.message : "Flux Bien'ici impossible.");
  }
  if (feed.blockingReasons.length > 0) {
    return jsonError(409, "Dépôt bloqué.", { blockingReasons: feed.blockingReasons, manifest: feed.manifest });
  }
  const differences = compareManifests(
    { zipSha256: body.zipSha256, listingIds: body.listingIds as string[] },
    feed.manifest
  );
  if (differences.length > 0) {
    return jsonError(409, "Le fichier ne correspond plus à l'aperçu validé.", { differences, manifest: feed.manifest });
  }
  try {
    const upload = await uploadBieniciZip(feed.zip);
    return NextResponse.json({ ok: true, mode: "recette", upload, manifest: feed.manifest });
  } catch (error) {
    return jsonError(502, error instanceof Error ? error.message : "Dépôt FTP Bien'ici impossible.");
  }
};
