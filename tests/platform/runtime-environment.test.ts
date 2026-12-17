import { describe, expect, it } from "vitest";
import {
  getRuntimeEnvironment,
  isExternalEffectAllowed,
  routeOutgoingEmail,
} from "@/lib/env/runtime-environment";

describe("séparation des environnements", () => {
  it("reconnaît production, prévisualisation, développement et test", () => {
    expect(getRuntimeEnvironment({ VERCEL_ENV: "production" })).toBe("production");
    expect(getRuntimeEnvironment({ VERCEL_ENV: "preview", NODE_ENV: "production" })).toBe("preview");
    expect(getRuntimeEnvironment({ NODE_ENV: "production" })).toBe("development");
    expect(getRuntimeEnvironment({ SILLAGE_ENV: "production" })).toBe("production");
    expect(getRuntimeEnvironment({ NODE_ENV: "test" })).toBe("test");
  });

  it("refuse par défaut tout effet extérieur hors production", () => {
    const preview = { VERCEL_ENV: "preview", NODE_ENV: "production" };
    for (const channel of ["email", "mynotary_write", "reactivation_webhook", "followup_webhook", "portals"] as const) {
      expect(isExternalEffectAllowed(channel, preview)).toBe(false);
      expect(isExternalEffectAllowed(channel, {})).toBe(false);
      expect(isExternalEffectAllowed(channel, { VERCEL_ENV: "production" })).toBe(true);
    }
  });

  it("n'ouvre qu'un canal nommé explicitement", () => {
    const env = { VERCEL_ENV: "preview", ALLOW_EXTERNAL_EFFECTS: "email, portals" };
    expect(isExternalEffectAllowed("email", env)).toBe(true);
    expect(isExternalEffectAllowed("mynotary_write", env)).toBe(false);
  });

  it("retient ou redirige les mails hors production", () => {
    expect(routeOutgoingEmail("client@example.com", { VERCEL_ENV: "production" })).toEqual({ action: "send" });
    expect(routeOutgoingEmail("client@example.com", { VERCEL_ENV: "preview" })).toEqual({ action: "block" });
    expect(
      routeOutgoingEmail("client@example.com", { VERCEL_ENV: "preview", EMAIL_SANDBOX_RECIPIENT: "test@example.com" })
    ).toEqual({ action: "redirect", to: "test@example.com", subjectPrefix: "[TEST pour client@example.com] " });
  });
});
