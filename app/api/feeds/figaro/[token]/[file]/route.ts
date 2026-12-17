import { timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";
import { serverEnv } from "@/lib/env/server";
import { buildPolirisTestFeed, buildPolirisZip } from "@/services/portals/poliris-feed.service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const sameSecret = (value: string, expected: string) => {
  if (!value || !expected) return false;
  const a = Buffer.from(value, "utf8");
  const b = Buffer.from(expected, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
};

const notFound = () => new NextResponse("Not found", { status: 404 });

/**
 * Flux Poliris lu par Figaro Immobilier (mode Pull).
 *
 *   GET /api/feeds/figaro/<FIGARO_FEED_TOKEN>/<FIGARO_AGENCY_ID>.zip  → archive (Annonces.csv)
 *   GET /api/feeds/figaro/<FIGARO_FEED_TOKEN>/report.json             → contrôle interne
 *
 * Le jeton dans le chemin tient l'adresse hors de portée des robots. Toute
 * erreur d'accès répond 404, pour ne pas révéler l'existence du flux. Seul
 * le mode « test » (5 annonces au plus) existe pour l'instant.
 */
export const GET = async (_request: Request, context: { params: Promise<{ token: string; file: string }> }) => {
  const { token, file } = await context.params;
  const agencyId = serverEnv.FIGARO_AGENCY_ID.trim();
  if (serverEnv.FIGARO_FEED_MODE !== "test" || !agencyId) return notFound();
  if (!sameSecret(token, serverEnv.FIGARO_FEED_TOKEN)) return notFound();
  if (file !== `${agencyId}.zip` && file !== "report.json") return notFound();

  const siteUrl = (serverEnv.PUBLIC_SITE_URL || "https://www.sillage-immo.com").replace(/\/+$/, "");
  const feed = await buildPolirisTestFeed({
    context: { agencyId, siteUrl, feeScaleUrl: serverEnv.AGENCY_FEE_SCALE_URL.trim() || null },
    listingIds: serverEnv.FIGARO_FEED_TEST_LISTING_IDS.split(",").map((id) => id.trim()).filter(Boolean),
  });

  if (file === "report.json") {
    const summarize = (items: typeof feed.included) =>
      items.map(({ reference, listingId, title, errors, warnings }) => ({ reference, listingId, title, errors, warnings }));
    return NextResponse.json(
      {
        ok: true,
        mode: feed.mode,
        agencyId,
        generatedAt: feed.generatedAt,
        included: summarize(feed.included),
        excluded: summarize(feed.excluded),
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  const zip = buildPolirisZip(feed);
  return new NextResponse(new Uint8Array(zip), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${agencyId}.zip"`,
      "Cache-Control": "no-store",
    },
  });
};
