import type { AdminPermission, AdminRole } from "@/types/domain/admin";
import { ADMIN_ROLE_PERMISSIONS } from "@/types/domain/admin";

export type AdminNavItem = { href: string; label: string };
export type AdminNavGroup = { label: string; items: AdminNavItem[] };

// Une entrée est active sur sa page et sur ses sous-pages ; "/admin" seulement sur elle-même.
export const isAdminNavItemActive = (pathname: string, href: string) =>
  href === "/admin" ? pathname === "/admin" : pathname === href || pathname.startsWith(`${href}/`);

type NavItem = { href: string; label: string; permission?: AdminPermission };

// Navigation regroupée par métier. Chaque nouvelle rubrique se range dans un groupe existant.
const NAV_GROUPS: { label: string; items: NavItem[] }[] = [
  { label: "Pilotage", items: [{ href: "/admin", label: "Tableau de bord" }] },
  {
    label: "Biens",
    items: [
      { href: "/admin/properties", label: "Biens", permission: "properties.view" },
      { href: "/admin/sweepbright-sync", label: "Sync SweepBright", permission: "operations.view" },
    ],
  },
  {
    label: "Contacts",
    items: [
      { href: "/admin/clients", label: "Clients vendeurs", permission: "clients.view" },
      { href: "/admin/seller-leads", label: "Leads vendeurs", permission: "leads.sellers.view" },
      { href: "/admin/buyer-leads", label: "Leads acquéreurs", permission: "leads.buyers.view" },
      { href: "/admin/leads", label: "Recherche leads", permission: "leads.sellers.view" },
      { href: "/admin/reactivation", label: "Réactivation", permission: "leads.sellers.view" },
    ],
  },
  {
    label: "Dossiers",
    items: [
      { href: "/admin/transactions", label: "Transactions", permission: "operations.view" },
      { href: "/admin/reconciliation", label: "Réconciliation", permission: "clients.view" },
      { href: "/admin/avis-google", label: "Avis Google", permission: "leads.sellers.view" },
    ],
  },
  {
    label: "Réglages",
    items: [
      { href: "/admin/users", label: "Utilisateurs & rôles", permission: "admin.users.view" },
      { href: "/admin/mcp-keys", label: "Clés MCP", permission: "admin.users.manage" },
    ],
  },
];

export const getVisibleAdminNavGroups = (role: AdminRole): AdminNavGroup[] => {
  const permissions = ADMIN_ROLE_PERMISSIONS[role];
  return NAV_GROUPS.map((group) => ({
    label: group.label,
    items: group.items
      .filter((item) => !item.permission || permissions.includes(item.permission))
      .map(({ href, label }) => ({ href, label })),
  })).filter((group) => group.items.length > 0);
};

