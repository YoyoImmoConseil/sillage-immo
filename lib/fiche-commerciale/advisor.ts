import { normalizeCardSlug } from "@/lib/team/card";

/** Paramètre du QR des fiches commerciales : slug de carte du collaborateur émetteur. */
export const ADVISOR_PARAM = "conseiller";

/** Lit le paramètre d'une URL ; un paramètre répété ou illisible est ignoré. */
export const readAdvisorSlug = (value: string | string[] | null | undefined): string | null =>
  typeof value === "string" ? normalizeCardSlug(value) : null;
