import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getRequestLocale } from "@/lib/i18n/request";
import { PublicListingDetailPage, buildPublicListingMetadata } from "@/app/components/public-listing-detail-page";
import { ADVISOR_PARAM } from "@/lib/fiche-commerciale/advisor";
import { findSheetAdvisor } from "@/services/fiche-commerciale/advisor.service";
import { getPublicPropertyListingByExternalId } from "@/services/properties/property-listing.service";

// Incremental Static Regeneration alignee sur /biens/[slug].
export const revalidate = 600;

type ListingDetailByExternalIdPageProps = {
  params: Promise<{ postalCode: string; propertyId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({
  params,
}: ListingDetailByExternalIdPageProps): Promise<Metadata> {
  const locale = await getRequestLocale();
  const { postalCode, propertyId } = await params;
  const listing = await getPublicPropertyListingByExternalId({ postalCode, propertyId, locale });
  return buildPublicListingMetadata(listing, locale);
}

export default async function ListingDetailByExternalIdPage({
  params,
  searchParams,
}: ListingDetailByExternalIdPageProps) {
  const locale = await getRequestLocale();
  const { postalCode, propertyId } = await params;
  const [listing, advisor] = await Promise.all([
    getPublicPropertyListingByExternalId({ postalCode, propertyId, locale }),
    // QR d'une fiche commerciale : le conseiller qui l'a remise devient l'interlocuteur.
    findSheetAdvisor((await searchParams)[ADVISOR_PARAM], locale),
  ]);

  if (!listing) {
    notFound();
  }

  return <PublicListingDetailPage listing={listing} locale={locale} advisor={advisor} />;
}
