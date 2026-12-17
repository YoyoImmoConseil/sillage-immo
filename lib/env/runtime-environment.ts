// Séparation des environnements (lot 0B) : hors production, aucun effet réel
// vers l'extérieur ne part par défaut. La règle vit dans le code pour que
// l'isolation ne dépende pas d'un réglage Vercel bien ou mal rempli.
//
//   - production      : tout est actif ;
//   - test (vitest)   : actif, les tests remplacent eux-mêmes les transports ;
//   - prévisualisation, développement : refusé, sauf ouverture explicite d'un
//     canal par ALLOW_EXTERNAL_EFFECTS (liste séparée par des virgules).
//
// Cas des mails : hors production, EMAIL_SANDBOX_RECIPIENT permet de recevoir
// tous les mails dans une boîte de test au lieu de les envoyer aux vrais
// destinataires.

export type RuntimeEnvironment = "production" | "preview" | "development" | "test";

export type ExternalChannel = "email" | "mynotary_write" | "reactivation_webhook" | "followup_webhook" | "portals";

type Env = Record<string, string | undefined>;

export const getRuntimeEnvironment = (env: Env = process.env): RuntimeEnvironment => {
  if (env.VITEST || env.NODE_ENV === "test") return "test";
  if (env.VERCEL_ENV === "production") return "production";
  if (env.VERCEL_ENV === "preview") return "preview";
  // Hors Vercel, seule une déclaration explicite vaut production.
  if (env.SILLAGE_ENV === "production") return "production";
  return "development";
};

export const isExternalEffectAllowed = (channel: ExternalChannel, env: Env = process.env): boolean => {
  const runtime = getRuntimeEnvironment(env);
  if (runtime === "production" || runtime === "test") return true;
  const opened = (env.ALLOW_EXTERNAL_EFFECTS ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  return opened.includes(channel);
};

export type EmailRouting =
  | { action: "send" }
  | { action: "redirect"; to: string; subjectPrefix: string }
  | { action: "block" };

/** Que faire d'un mail destiné à `originalTo` dans l'environnement courant ? */
export const routeOutgoingEmail = (originalTo: string, env: Env = process.env): EmailRouting => {
  if (isExternalEffectAllowed("email", env)) return { action: "send" };
  const sandbox = env.EMAIL_SANDBOX_RECIPIENT?.trim();
  if (sandbox) return { action: "redirect", to: sandbox, subjectPrefix: `[TEST pour ${originalTo}] ` };
  return { action: "block" };
};
