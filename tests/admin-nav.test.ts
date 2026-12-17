import { describe, expect, it } from "vitest";
import { getVisibleAdminNavGroups, isAdminNavItemActive } from "@/lib/admin/nav";

describe("navigation du back-office", () => {
  it("marque le tableau de bord actif seulement sur /admin", () => {
    expect(isAdminNavItemActive("/admin", "/admin")).toBe(true);
    expect(isAdminNavItemActive("/admin/properties", "/admin")).toBe(false);
  });

  it("marque une rubrique active sur ses sous-pages, sans confondre les préfixes", () => {
    expect(isAdminNavItemActive("/admin/properties/123", "/admin/properties")).toBe(true);
    expect(isAdminNavItemActive("/admin/leads", "/admin/leads")).toBe(true);
    expect(isAdminNavItemActive("/admin/leads-archive", "/admin/leads")).toBe(false);
  });

  it("cache les réglages au collaborateur et les montre à l'administrateur", () => {
    const labels = (role: Parameters<typeof getVisibleAdminNavGroups>[0]) =>
      getVisibleAdminNavGroups(role).map((group) => group.label);
    expect(labels("collaborateur")).not.toContain("Réglages");
    expect(labels("administrateur")).toContain("Réglages");
    expect(getVisibleAdminNavGroups("collaborateur").every((group) => group.items.length > 0)).toBe(true);
  });
});
