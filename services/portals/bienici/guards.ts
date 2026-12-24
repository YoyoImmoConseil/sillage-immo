import "server-only";
import { serverEnv } from "@/lib/env/server";

/**
 * Les deux verrous du dépôt, vérifiés par la route ET par le transport FTP.
 * - BIENICI_FEED_MODE doit valoir exactement "recette" (aucun mode production n'existe) ;
 * - BIENICI_ACCOUNT_CONFIRMED doit valoir exactement "true", à poser seulement
 *   après la confirmation écrite de Bien'ici que le compte est isolé de la production.
 */
export const bieniciDepositRefusal = (): string | null => {
  if (serverEnv.BIENICI_FEED_MODE !== "recette") return "Dépôt désactivé : BIENICI_FEED_MODE n'est pas « recette ».";
  if (serverEnv.BIENICI_ACCOUNT_CONFIRMED !== "true") {
    return "Dépôt verrouillé : isolement du compte Bien'ici non confirmé (BIENICI_ACCOUNT_CONFIRMED).";
  }
  return null;
};
