import Link from "next/link";
import { notFound } from "next/navigation";
import { AdminShell } from "@/app/components/admin-shell";
import { requireAdminPagePermission, hasAdminPermission } from "@/lib/admin/auth";
import { listMatchesForProperty } from "@/services/buyers/buyer-matching.service";
import { getAdminPropertyDetail } from "@/services/properties/manual-property.service";
import { PropertyForm } from "../property-form";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { listClientsForProject } from "@/services/clients/client-project.service";
import { AttachPropertyToProjectModal } from "./attach-property-to-project-modal";
import { PropertyDocumentsAdminPanel } from "./property-documents-admin-panel";
import { PropertyVisitsAdminPanel } from "./property-visits-admin-panel";
import { PropertyStatusPanel } from "./property-status-panel";
import { PropertyCommercialPanel } from "./property-commercial-panel";
import { PropertyVitrinePanel } from "./property-vitrine-panel";
import { deriveVitrineQuartierFromTitle } from "@/lib/properties/vitrine-editorial";
import { listVitrineMediaOptions } from "@/services/properties/vitrine.service";
import { listCommercialSheets } from "@/services/fiche-commerciale/sheet-generation.service";
import { listVitrinePosters } from "@/services/vitrine/poster-generation.service";
import { resolveVitrinePosterModel } from "@/lib/vitrine/poster-status";
import { inferListingTransactionKind } from "@/lib/properties/listing-price";
import { PropertyLocationMap } from "@/app/components/property-location-map";

export const dynamic = "force-dynamic";

type AdminPropertyDetailPageProps = {
  params: Promise<{ id: string }>;
};

const toStringValue = (value: number | null) => (typeof value === "number" ? String(value) : "");

export default async function AdminPropertyDetailPage({ params }: AdminPropertyDetailPageProps) {
  const context = await requireAdminPagePermission("properties.view");
  const { id } = await params;
  const detail = await getAdminPropertyDetail(id);
  if (!detail) notFound();

  const [matches, vitrineMedia, vitrineHistory, commercialSheets] = await Promise.all([
    listMatchesForProperty(id),
    listVitrineMediaOptions(id),
    listVitrinePosters(id).catch(() => []),
    listCommercialSheets(id).catch(() => []),
  ]);

  const { data: projectProps } = await supabaseAdmin
    .from("project_properties")
    .select("id, client_project_id")
    .eq("property_id", id)
    .is("unlinked_at", null);

  type ProjectPropRow = { id: string; client_project_id: string };
  const projectIds = ((projectProps ?? []) as ProjectPropRow[]).map((p) => p.client_project_id);
  type ProjectRow = { id: string; client_profile_id: string };
  type ProfileRow = { id: string; full_name: string | null; email: string };
  type ProjectDetailEntry = {
    client_project_id: string;
    primary_client_profile_id: string;
    owners: Array<{
      clientProfileId: string;
      role: "primary" | "co_owner";
      isLegacyPrimary: boolean;
      fullName: string | null;
      email: string;
    }>;
  };
  let projectDetails: ProjectDetailEntry[] = [];
  if (projectIds.length > 0) {
    const { data: projects } = await supabaseAdmin
      .from("client_projects")
      .select("id, client_profile_id")
      .in("id", projectIds);
    const projectsTyped = (projects ?? []) as ProjectRow[];

    const ownersByProject = await Promise.all(
      projectsTyped.map(async (project) => {
        const owners = await listClientsForProject(project.id);
        return { projectId: project.id, owners };
      })
    );

    const allProfileIds = new Set<string>();
    for (const project of projectsTyped) allProfileIds.add(project.client_profile_id);
    for (const { owners } of ownersByProject) {
      for (const owner of owners) allProfileIds.add(owner.clientProfileId);
    }

    let profileMap: Record<string, { full_name: string | null; email: string }> = {};
    if (allProfileIds.size > 0) {
      const { data: profiles } = await supabaseAdmin
        .from("client_profiles")
        .select("id, full_name, email")
        .in("id", Array.from(allProfileIds));
      const profilesTyped = (profiles ?? []) as ProfileRow[];
      profileMap = profilesTyped.reduce(
        (acc, p) => {
          acc[p.id] = { full_name: p.full_name, email: p.email };
          return acc;
        },
        {} as Record<string, { full_name: string | null; email: string }>
      );
    }

    const ownersByProjectMap = new Map(
      ownersByProject.map((entry) => [entry.projectId, entry.owners])
    );

    projectDetails = projectsTyped.map((project) => {
      const owners = ownersByProjectMap.get(project.id) ?? [];
      return {
        client_project_id: project.id,
        primary_client_profile_id: project.client_profile_id,
        owners: owners.map((owner) => ({
          clientProfileId: owner.clientProfileId,
          role: owner.role,
          isLegacyPrimary: owner.isLegacyPrimary,
          fullName: profileMap[owner.clientProfileId]?.full_name ?? null,
          email: profileMap[owner.clientProfileId]?.email ?? "",
        })),
      };
    });
  }

  const canEditClients = hasAdminPermission(context, "clients.edit");
  const fullAddress =
    detail.property.formatted_address ??
    [
      detail.property.street_number,
      detail.property.street,
      detail.property.postal_code,
      detail.property.city,
      detail.property.country,
    ]
      .filter((value): value is string => typeof value === "string" && value.trim().length > 0)
      .join(" ");
  const hasLocationMap =
    typeof detail.property.latitude === "number" && typeof detail.property.longitude === "number";

  return (
    <AdminShell
      title={detail.property.title ?? "Bien"}
      description="Gestion du bien et vue inverse des rapprochements acquéreurs."
      role={context.role}
      profileName={context.profile?.fullName ?? context.profile?.email ?? "Mode admin"}
    >
      <div className="mb-4 flex gap-3">
        <Link href="/admin/properties" className="text-sm underline text-navy">
          Retour aux biens
        </Link>
        {detail.listing?.canonical_path ? (
          <Link href={detail.listing.canonical_path} className="text-sm underline text-navy">
            Voir la fiche publique
          </Link>
        ) : null}
      </div>

      <div className="space-y-6">
        <PropertyStatusPanel
          propertyId={detail.property.id}
          source={detail.property.source}
          initialAvailabilityStatus={detail.property.availability_status}
          initialIsPublished={detail.listing?.is_published ?? false}
        />

        <PropertyForm
          mode="edit"
          propertyId={detail.property.id}
          source={detail.property.source}
          initial={{
            title: detail.property.title ?? "",
            description: detail.property.description ?? "",
            propertyType: detail.property.property_type ?? "",
            city: detail.property.city ?? "",
            postalCode: detail.property.postal_code ?? "",
            businessType: (detail.listing?.business_type ?? "sale") as "sale" | "rental",
            priceAmount: toStringValue(detail.listing?.price_amount ?? null),
            livingArea: toStringValue(detail.property.living_area ?? null),
            rooms: toStringValue(detail.property.rooms ?? null),
            bedrooms: toStringValue(detail.property.bedrooms ?? null),
            floor: toStringValue(detail.property.floor ?? null),
            hasTerrace:
              detail.property.has_terrace === null ? "" : detail.property.has_terrace ? "true" : "false",
            hasElevator:
              detail.property.has_elevator === null ? "" : detail.property.has_elevator ? "true" : "false",
            coverImageUrl: detail.listing?.cover_image_url ?? "",
          }}
        />

        <PropertyVitrinePanel
          propertyId={detail.property.id}
          canEdit={hasAdminPermission(context, "properties.manage")}
          initialHighlights={detail.property.vitrine_highlights ?? []}
          initialQuartier={detail.property.vitrine_quartier ?? null}
          suggestedQuartier={deriveVitrineQuartierFromTitle(detail.property.title)}
          media={vitrineMedia}
          history={vitrineHistory}
          posterModel={resolveVitrinePosterModel({
            availabilityStatus: detail.property.availability_status,
            transaction: inferListingTransactionKind(detail.property.negotiation),
          })}
          initialMainMediaRef={detail.property.vitrine_main_media_ref ?? null}
          initialCardMediaRef={detail.property.vitrine_card_media_ref ?? null}
          initialUpdatedAt={detail.property.vitrine_updated_at ?? null}
          initialUpdatedBy={detail.property.vitrine_updated_by ?? null}
        />

        <PropertyCommercialPanel
          propertyId={detail.property.id}
          canEdit={hasAdminPermission(context, "properties.manage")}
          initialAdvice={detail.property.commercial_advice ?? null}
          initialUpdatedAt={detail.property.commercial_advice_updated_at ?? null}
          initialUpdatedBy={detail.property.commercial_advice_updated_by ?? null}
          initialHistory={commercialSheets}
        />

        {hasLocationMap ? (
          <section className="rounded-3xl border border-[rgba(20,20,70,0.16)] bg-white/70 p-6">
            <h2 className="text-xl font-semibold text-navy">Emplacement</h2>
            <div className="mt-4">
              <PropertyLocationMap
                latitude={detail.property.latitude}
                longitude={detail.property.longitude}
                address={fullAddress || null}
                title={detail.property.title ?? "Bien"}
                size="compact"
              />
            </div>
          </section>
        ) : null}

        {(canEditClients || projectDetails.length > 0) && (
          <section className="rounded-3xl border border-[rgba(20,20,70,0.16)] bg-white/70 p-6">
            <h2 className="text-xl font-semibold text-navy">Projets clients</h2>
            <div className="mt-4 space-y-3">
              {projectDetails.length === 0 ? (
                <p className="text-sm text-navy/70">Aucun projet client rattaché.</p>
              ) : (
                projectDetails.map((p) => (
                  <div key={p.client_project_id} className="rounded-2xl border border-[rgba(20,20,70,0.12)] p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <p className="text-xs uppercase tracking-wide text-navy/60">
                          {p.owners.length > 1 ? "Indivision" : "Propriétaire"}
                        </p>
                        <ul className="space-y-1">
                          {p.owners.map((owner) => (
                            <li key={owner.clientProfileId} className="text-sm text-navy">
                              <span className="font-medium">
                                {owner.fullName ?? owner.email ?? "Client"}
                              </span>
                              <span className="ml-2 text-xs text-navy/60">
                                {owner.role === "primary" ? "Porteur" : "Co-propriétaire"}
                                {owner.email ? ` · ${owner.email}` : ""}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                      <Link
                        href={`/admin/clients/${p.primary_client_profile_id}/projects/${p.client_project_id}`}
                        className="text-sm underline"
                      >
                        Ouvrir le projet
                      </Link>
                    </div>
                  </div>
                ))
              )}
              {canEditClients && (
                <div className="mt-4">
                  <AttachPropertyToProjectModal propertyId={id} />
                </div>
              )}
            </div>
          </section>
        )}

        <PropertyDocumentsAdminPanel propertyId={id} />

        <PropertyVisitsAdminPanel propertyId={id} />

        <section className="rounded-3xl border border-[rgba(20,20,70,0.16)] bg-white/70 p-6">
          <h2 className="text-xl font-semibold text-navy">Acquéreurs compatibles</h2>
          <div className="mt-4 space-y-3">
            {matches.length === 0 ? (
              <p className="text-sm opacity-70">
                Aucun rapprochement calculé pour ce bien.
              </p>
            ) : (
              matches.map((match) => (
                <article key={match.id} className="rounded-2xl border border-[rgba(20,20,70,0.12)] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="font-semibold text-navy">{match.fullName}</h3>
                      <p className="text-sm text-navy/70">
                        {match.email} · {match.statusLabel} · Score {match.score}/100
                      </p>
                    </div>
                    <Link href={`/admin/buyer-leads/${match.buyerLeadId}`} className="text-sm underline">
                      Ouvrir la fiche acquéreur
                    </Link>
                  </div>
                </article>
              ))
            )}
          </div>
        </section>
      </div>
    </AdminShell>
  );
}
