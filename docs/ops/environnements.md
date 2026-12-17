# Environnements : production et préproduction

État au 17/12/2026.

| Environnement | Base Supabase | Variables Vercel | Effets extérieurs |
| --- | --- | --- | --- |
| Production | `immoconseilnice` | portée « Production » | réels |
| Préproduction (prévisualisations Vercel, toutes branches) | `Sillage Immo Staging` | portée « Preview », sans restriction de branche | retenus par `lib/env/runtime-environment.ts` |
| Développement local | Staging ou Supabase local | `.env.local` | retenus |

Règles :

- Aucune variable Supabase n'est en portée « All Environments » : une prévisualisation ne peut plus retomber sur la base de production.
- Les migrations (`db/migrations`) sont appliquées d'abord sur Staging, puis sur la production avec l'accord explicite de Yoann.
- Hors production, les mails sont retenus ou redirigés vers `EMAIL_SANDBOX_RECIPIENT`, MyNotary est en lecture seule, les webhooks de réactivation et de relance sont coupés. Un canal se rouvre par `ALLOW_EXTERNAL_EFFECTS`.
- Un script lancé à la main contre la production doit poser `SILLAGE_ENV=production`.

Reste à séparer dans Vercel : MyNotary, SweepBright, réactivation, mails, secrets de cron et de signature, clé OpenAI.
