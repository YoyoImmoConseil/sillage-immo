import "server-only";
import { serverEnv } from "@/lib/env/server";
import { SELOGER_SOURCE_SYSTEM, SELOGER_SOURCE_VERSION, type SelogerClassified } from "@/lib/portals/seloger/classified";

/**
 * Client de la Sandbox SeLoger (API Classifieds V4). Les adresses de
 * production ne figurent volontairement pas dans ce fichier : tant que
 * SweepBright diffuse sur SeLoger, Sillage ne fait que des tests (consigne de
 * Yoann, 17/12/2026). Passer en production demandera un autre changement de
 * code, relu et validé.
 */
export const SELOGER_SANDBOX_AUDIENCE = "https://api.seloger.com/sandbox/caas/v4";
const SANDBOX_BASE_URL = "https://api.seloger.com/sandbox/caas/v4";
const TOKEN_URL = "https://auth.api.seloger.com/oauth/token";

/** User-Agent exigé par l'API : <logiciel>/<version> sans espace ni « / » dans les parties. */
const USER_AGENT = `${SELOGER_SOURCE_SYSTEM}/${SELOGER_SOURCE_VERSION} node/${process.versions.node.split(".")[0]}`;

/** Valeurs collées dans Vercel : on retire espaces, retours à la ligne et guillemets parasites. */
const clean = (value: string) => value.trim().replace(/^["']|["']$/g, "").trim();

const credentials = () => ({
  clientId: clean(serverEnv.SELOGER_CLIENT_ID),
  clientSecret: clean(serverEnv.SELOGER_CLIENT_SECRET),
  intermediaryId: clean(serverEnv.SELOGER_INTERMEDIARY_ID),
});

export const isSelogerSandboxConfigured = () => {
  const { clientId, clientSecret, intermediaryId } = credentials();
  return Boolean(clientId && clientSecret && intermediaryId);
};

/**
 * Forme des identifiants, sans jamais en montrer la valeur : sert à repérer
 * une saisie inversée ou tronquée dans Vercel quand le jeton est refusé.
 */
export const describeSelogerCredentials = () => {
  const { clientId, clientSecret, intermediaryId } = credentials();
  return {
    clientIdLength: clientId.length,
    clientSecretLength: clientSecret.length,
    intermediaryId,
    rawHadExtraCharacters:
      clientId !== serverEnv.SELOGER_CLIENT_ID || clientSecret !== serverEnv.SELOGER_CLIENT_SECRET,
  };
};

/**
 * Le jeton dure 24 h et SeLoger vérifie, à la recette, qu'il est réutilisé et
 * non redemandé à chaque appel : on le garde en mémoire jusqu'à 5 min avant
 * son expiration.
 */
let cachedToken: { value: string; expiresAt: number } | null = null;

const getToken = async () => {
  if (cachedToken && cachedToken.expiresAt - 5 * 60_000 > Date.now()) return cachedToken.value;
  if (!isSelogerSandboxConfigured()) throw new Error("Accès Sandbox SeLoger non configurés (SELOGER_CLIENT_ID, SELOGER_CLIENT_SECRET).");
  const response = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", "User-Agent": USER_AGENT },
    body: JSON.stringify({
      client_id: credentials().clientId,
      client_secret: credentials().clientSecret,
      grant_type: "client_credentials",
      audience: SELOGER_SANDBOX_AUDIENCE,
      intermediary_id: credentials().intermediaryId,
    }),
    cache: "no-store",
  });
  const body = (await response.json().catch(() => null)) as {
    access_token?: string;
    expires_in?: number;
    error?: string;
    error_description?: string;
  } | null;
  if (!response.ok || !body?.access_token) {
    // Le message d'erreur du serveur d'authentification ne contient pas le secret.
    const detail = [body?.error, body?.error_description].filter(Boolean).join(" : ");
    throw new Error(`Jeton SeLoger refusé (HTTP ${response.status})${detail ? ` : ${detail}` : ""}.`);
  }
  cachedToken = { value: body.access_token, expiresAt: Date.now() + (body.expires_in ?? 86_400) * 1000 };
  return cachedToken.value;
};

export type SelogerResponse = { status: number; ok: boolean; body: unknown };

const call = async (method: string, path: string, body?: unknown): Promise<SelogerResponse> => {
  const token = await getToken();
  const response = await fetch(`${SANDBOX_BASE_URL}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Accept: "application/json",
      "User-Agent": USER_AGENT,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  });
  if (response.status === 401) cachedToken = null;
  const text = await response.text();
  let parsed: unknown = text;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    // corps texte
  }
  return { status: response.status, ok: response.ok, body: parsed };
};

export const selogerSandbox = {
  create: (classified: SelogerClassified) => call("POST", "/classifieds", classified),
  update: (classifiedId: string, classified: SelogerClassified) =>
    call("PUT", `/classifieds/${encodeURIComponent(classifiedId)}`, classified),
  remove: (classifiedId: string) => call("DELETE", `/classifieds/${encodeURIComponent(classifiedId)}`),
  get: (classifiedId: string) => call("GET", `/classifieds/${encodeURIComponent(classifiedId)}`),
  statuses: (classifiedId: string) => call("GET", `/classifieds/${encodeURIComponent(classifiedId)}/statuses`),
  findByEstateId: (offererEstateId: string) =>
    call("GET", `/classifieds?offererEstateId=${encodeURIComponent(offererEstateId)}`),
};
