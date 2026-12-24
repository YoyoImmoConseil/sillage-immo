import "server-only";
import { randomUUID } from "node:crypto";
import type { PrintDocumentEmailInput } from "@/lib/email/print-document";
import { supabaseAdmin } from "@/lib/supabase/admin";

/** Archivage et envoi communs aux supports imprimés (fiche vitrine, fiche commerciale). */

/** Lien de téléchargement du mail : 7 jours (décision validée). */
export const PRINT_EMAIL_LINK_TTL_SECONDS = 7 * 24 * 60 * 60;
/** Liens affichés dans l'admin : régénérés à chaque chargement, 1 heure. */
export const PRINT_ADMIN_LINK_TTL_SECONDS = 60 * 60;
/** Au-delà, le PDF n'est pas joint au mail (le lien reste). */
export const PRINT_ATTACHMENT_MAX_BYTES = 15 * 1024 * 1024;

export type PrintRequester = { email: string; firstName: string | null };

export type PrintEmailOutcome =
  | { sent: true; to: string; attached: boolean }
  | { sent: false; to: string; reason: string };

export const createPrintDownloadUrl = async (bucket: string, storagePath: string, ttlSeconds: number, fileName: string) => {
  const { data, error } = await supabaseAdmin.storage
    .from(bucket)
    .createSignedUrl(storagePath, ttlSeconds, { download: fileName });
  if (error || !data?.signedUrl) {
    throw new Error(error?.message ?? "Lien de téléchargement impossible à créer.");
  }
  return data.signedUrl;
};

/** Dépose le PDF dans le bucket privé et renvoie son chemin. */
export const storePrintPdf = async (input: { bucket: string; propertyId: string; pdf: Buffer; now: Date }) => {
  const stamp = input.now.toISOString().replace(/[:.]/g, "-");
  const storagePath = `properties/${input.propertyId}/${stamp}-${randomUUID().slice(0, 8)}.pdf`;
  const { error } = await supabaseAdmin.storage
    .from(input.bucket)
    .upload(storagePath, input.pdf, { contentType: "application/pdf", cacheControl: "3600", upsert: false });
  if (error) throw new Error(`Dépôt du PDF impossible : ${error.message}`);
  return storagePath;
};

/**
 * Envoie le PDF au collaborateur. Un échec est renvoyé, jamais levé : la fiche
 * est déjà archivée et son lien reste utilisable.
 */
export const emailPrintPdf = async (input: {
  send: (
    message: PrintDocumentEmailInput
  ) => Promise<{ sent: true; provider: string } | { sent: false; reason: string }>;
  requester: PrintRequester;
  pdf: Buffer;
  fileName: string;
  propertyLabel: string;
  priceLine: string;
  downloadUrl: string;
  expiresAt: Date;
  warnings: string[];
}): Promise<PrintEmailOutcome> => {
  const to = input.requester.email;
  const attached = input.pdf.length <= PRINT_ATTACHMENT_MAX_BYTES;
  try {
    const result = await input.send({
      to,
      firstName: input.requester.firstName,
      propertyLabel: input.propertyLabel,
      priceLine: input.priceLine,
      downloadUrl: input.downloadUrl,
      expiresAt: input.expiresAt,
      warnings: input.warnings,
      attachment: attached ? { filename: input.fileName, content: input.pdf, contentType: "application/pdf" } : null,
    });
    return result.sent ? { sent: true, to, attached } : { sent: false, to, reason: result.reason };
  } catch (error) {
    return { sent: false, to, reason: error instanceof Error ? error.message : "email_failed" };
  }
};
