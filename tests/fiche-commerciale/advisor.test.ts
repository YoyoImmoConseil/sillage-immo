import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const state = vi.hoisted(() => ({ signups: [] as Array<Record<string, unknown>>, teamFails: false }));

vi.mock("@/services/home/team.service", () => ({
  listPublicTeamMembers: async () => {
    if (state.teamFails) throw new Error("base indisponible");
    return [
      { id: "p-camille", fullName: "Camille Test", email: "camille@example.com", cardSlug: "camille", cardEnabled: true },
      { id: "p-dominique", fullName: "Dominique Test", email: "dominique@example.com", cardSlug: "dominique", cardEnabled: false },
    ];
  },
}));
vi.mock("@/services/buyers/buyer-signup.service", () => ({
  createBuyerSearchSignup: async (input: Record<string, unknown>) => {
    state.signups.push(input);
    return { clientProjectId: "project-1", buyerSearchProfileId: "search-1", invitationToken: "token" };
  },
}));
vi.mock("@/services/clients/client-portal-magic-link.service", () => ({
  sendClientPortalMagicLink: async () => ({ ok: true }),
}));
vi.mock("@/lib/client-space/direct-access", () => ({ isClientPortalDirectAccessEnabled: () => false }));
vi.mock("@/lib/rate-limit/in-memory", () => ({
  checkRateLimit: () => ({ ok: true }),
  extractClientIp: () => "127.0.0.1",
}));

import { POST } from "@/app/api/buyer-searches/route";
import { readAdvisorSlug } from "@/lib/fiche-commerciale/advisor";
import { findSheetAdvisor } from "@/services/fiche-commerciale/advisor.service";

const submit = (advisor?: string | null) =>
  POST(
    new Request("https://example.com/api/buyer-searches", {
      method: "POST",
      body: JSON.stringify({
        firstName: "Alex",
        lastName: "Acquéreur",
        email: "alex@example.com",
        rgpdAccepted: true,
        advisor,
        criteria: { businessType: "sale", cities: ["Nice"], propertyTypes: ["apartment"] },
      }),
    })
  );

beforeEach(() => {
  state.signups.length = 0;
  state.teamFails = false;
});

describe("conseiller du QR", () => {
  it("lit un seul slug et ignore le reste", () => {
    expect(readAdvisorSlug("Camille")).toBe("camille");
    expect(readAdvisorSlug(["camille", "dominique"])).toBeNull();
    expect(readAdvisorSlug("")).toBeNull();
    expect(readAdvisorSlug(undefined)).toBeNull();
  });

  it("retrouve le collaborateur, même carte désactivée, et tolère l'inconnu", async () => {
    expect((await findSheetAdvisor("camille"))?.id).toBe("p-camille");
    expect((await findSheetAdvisor("dominique"))?.id).toBe("p-dominique");
    expect(await findSheetAdvisor("personne")).toBeNull();
    state.teamFails = true;
    vi.spyOn(console, "error").mockImplementationOnce(() => undefined);
    expect(await findSheetAdvisor("camille")).toBeNull();
  });

  it("attribue la demande au conseiller", async () => {
    expect((await submit("dominique")).status).toBe(201);
    expect(state.signups[0]).toMatchObject({
      assignedAdminProfileId: "p-dominique",
      assignee: { source: "fiche_commerciale", email: "dominique@example.com" },
    });
  });

  it.each([undefined, null, "personne"])("enregistre la demande sans attribution (%s)", async (advisor) => {
    expect((await submit(advisor)).status).toBe(201);
    expect(state.signups[0]).toMatchObject({ assignedAdminProfileId: null, assignee: null });
  });
});
