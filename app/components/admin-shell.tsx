import Link from "next/link";
import { AdminSignOutButton } from "./admin-sign-out-button";
import { AdminCopilotLauncher } from "./admin-copilot-launcher";
import type { AdminPermission, AdminRole } from "@/types/domain/admin";
import { ADMIN_ROLE_LABELS, ADMIN_ROLE_PERMISSIONS } from "@/types/domain/admin";

type AdminShellProps = {
  title: string;
  description?: string;
  role: AdminRole;
  profileName?: string | null;
  children: React.ReactNode;
};

const NAV_ITEMS = [
  { href: "/admin", label: "Dashboard" },
  { href: "/admin/users", label: "Utilisateurs & rôles", permission: "admin.users.view" as AdminPermission },
  { href: "/admin/clients", label: "Clients vendeurs", permission: "clients.view" as AdminPermission },
  { href: "/admin/leads", label: "Recherche leads", permission: "leads.sellers.view" as AdminPermission },
  { href: "/admin/seller-leads", label: "Leads vendeurs", permission: "leads.sellers.view" as AdminPermission },
  { href: "/admin/buyer-leads", label: "Leads acquéreurs", permission: "leads.buyers.view" as AdminPermission },
  { href: "/admin/properties", label: "Biens", permission: "properties.view" as AdminPermission },
  { href: "/admin/transactions", label: "Transactions", permission: "operations.view" as AdminPermission },
  { href: "/admin/reconciliation", label: "Réconciliation", permission: "clients.view" as AdminPermission },
  { href: "/admin/sweepbright-sync", label: "Sync SweepBright", permission: "operations.view" as AdminPermission },
  { href: "/admin/reactivation", label: "Réactivation", permission: "leads.sellers.view" as AdminPermission },
  { href: "/admin/avis-google", label: "Avis Google", permission: "leads.sellers.view" as AdminPermission },
  { href: "/admin/mcp-keys", label: "Clés MCP", permission: "admin.users.manage" as AdminPermission },
];

export function AdminShell({ title, description, role, profileName, children }: AdminShellProps) {
  const permissions = ADMIN_ROLE_PERMISSIONS[role];
  const visibleItems = NAV_ITEMS.filter((item) => !item.permission || permissions.includes(item.permission));
  const canUseCopilot =
    permissions.includes("admin.dashboard.pilot.view") &&
    (role === "manager" || role === "administrateur");

  return (
    <main className="min-h-screen bg-sand" data-surface="admin">
      <section className="bg-navy text-sand">
        <div className="w-full space-y-4 px-6 py-8 md:px-10 xl:px-14 2xl:px-20">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-2">
              <p className="text-xs uppercase tracking-[0.18em] text-sand/70">Back-office Sillage Immo</p>
              <h1 className="text-3xl font-semibold">{title}</h1>
              {description ? <p className="max-w-3xl text-sm text-sand/78">{description}</p> : null}
            </div>
            <div className="space-y-2 text-right">
              <p className="text-sm text-sand/78">
                {profileName ?? "Accès admin"} · {ADMIN_ROLE_LABELS[role]}
              </p>
              <div className="flex justify-end">
                <AdminSignOutButton />
              </div>
            </div>
          </div>
          <nav className="flex flex-wrap gap-2">
            {visibleItems.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="rounded border border-sand/30 px-3 py-2 text-sm text-sand/88 transition hover:bg-sand/10"
              >
                {item.label}
              </Link>
            ))}
          </nav>
        </div>
      </section>

      <section className="px-6 py-8 md:px-10 xl:px-14 2xl:px-20">{children}</section>

      {canUseCopilot ? <AdminCopilotLauncher /> : null}
    </main>
  );
}
