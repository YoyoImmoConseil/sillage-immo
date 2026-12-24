import "server-only";
import { Readable } from "node:stream";
import { Client } from "basic-ftp";
import { serverEnv } from "@/lib/env/server";
import { bieniciDepositRefusal } from "@/services/portals/bienici/guards";

/** Nom du zip sur le FTP (nommage libre d'après la spécification). */
export const BIENICI_ZIP_NAME = "sillage.zip";

const clean = (value: string) => value.trim().replace(/^["']|["']$/g, "").trim();

export const isBieniciFtpConfigured = () =>
  Boolean(clean(serverEnv.BIENICI_FTP_HOST) && clean(serverEnv.BIENICI_FTP_USER) && clean(serverEnv.BIENICI_FTP_PASSWORD));

/**
 * Dépose le zip sur le FTP simple de Bien'ici (ni FTPS ni SFTP, d'après leur
 * spécification). Bien'ici relève le FTP toutes les 5 minutes : on écrit sous
 * un nom temporaire puis on renomme, pour qu'il ne lise jamais un zip à moitié
 * envoyé.
 */
export const uploadBieniciZip = async (zip: Buffer) => {
  const refusal = bieniciDepositRefusal();
  if (refusal) throw new Error(refusal);
  const client = new Client(30_000);
  try {
    await client.access({
      host: clean(serverEnv.BIENICI_FTP_HOST),
      user: clean(serverEnv.BIENICI_FTP_USER),
      password: clean(serverEnv.BIENICI_FTP_PASSWORD),
      secure: false,
    });
    const temporary = `${BIENICI_ZIP_NAME}.part`;
    await client.uploadFrom(Readable.from(zip), temporary);
    await client.rename(temporary, BIENICI_ZIP_NAME);
    const listing = await client.list();
    const uploaded = listing.find((entry) => entry.name === BIENICI_ZIP_NAME);
    return { name: BIENICI_ZIP_NAME, bytes: zip.length, remoteSize: uploaded?.size ?? null };
  } finally {
    client.close();
  }
};
