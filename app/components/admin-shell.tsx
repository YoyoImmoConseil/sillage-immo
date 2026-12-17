import Link from "next/link";
import { AdminSignOutButton } from "./admin-sign-out-button";
import { AdminCopilotLauncher } from "./admin-copilot-launcher";
import { AdminNav } from "./admin-nav";
import { getVisibleAdminNavGroups } from "@/lib/admin/nav";
import type { AdminRole } from "@/types/domain/admin";
import { ADMIN_ROLE_LABELS, ADMIN_ROLE_PERMISSIONS } from "@/types/domain/admin";

type AdminShellProps = {
  title: string;
  description?: string;
  role: AdminRole;
  profileName?: string | null;
  children: React.ReactNode;
};

export function AdminShell({ title, description, role, profileName, children }: AdminShellProps) {
  const permissions = ADMIN_ROLE_PERMISSIONS[role];
  const groups = getVisibleAdminNavGroups(role);
  const canUseCopilot =
    permissions.includes("admin.dashboard.pilot.view") &&
    (role === "manager" || role === "administrateur");

  return (
    <div className="min-h-screen bg-sand lg:flex" data-surface="admin">
      <aside className="bg-navy text-sand lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-60 lg:shrink-0 lg:flex-col">
        <div className="flex items-center justify-between px-4 pt-4 lg:px-5 lg:pt-6">
          <Link href="/admin" className="text-sm font-semibold uppercase tracking-[0.18em] text-sand">
            Sillage Immo
          </Link>
          <Link href="/" className="text-xs text-sand/60 underline-offset-2 hover:text-sand hover:underline">
            Voir le site
          </Link>
        </div>
        <div className="overflow-x-auto px-2 py-3 lg:flex-1 lg:overflow-y-auto lg:overflow-x-visible lg:px-3 lg:py-6">
          <AdminNav groups={groups} />
        </div>
      </aside>

      <div className="min-w-0 flex-1">
        <header className="border-b border-[rgba(20,20,70,0.1)] bg-white/70 px-6 py-5 md:px-8 xl:px-10">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0 space-y-1">
              <h1 className="text-2xl font-semibold text-navy">{title}</h1>
              {description ? <p className="max-w-3xl text-sm text-navy/70">{description}</p> : null}
            </div>
            <div className="flex items-center gap-3 text-navy">
              <p className="text-right text-sm">
                <span className="block font-semibold">{profileName ?? "Accès admin"}</span>
                <span className="block text-xs text-navy/60">{ADMIN_ROLE_LABELS[role]}</span>
              </p>
              <AdminSignOutButton />
            </div>
          </div>
        </header>

        <main className="px-6 py-8 md:px-8 xl:px-10">{children}</main>
      </div>

      {canUseCopilot ? <AdminCopilotLauncher /> : null}
    </div>
  );
}
