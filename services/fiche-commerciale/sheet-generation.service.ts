import "server-only";
import { sendCommercialSheetEmail } from "@/lib/email/commercial-sheet";
import type { CommercialSheetContent, SheetContact } from "@/lib/fiche-commerciale/content";
import { supabaseAdmin } from "@/lib/supabase/admin";
import {
  PRINT_ADMIN_LINK_TTL_SECONDS,
  PRINT_EMAIL_LINK_TTL_SECONDS,
  createPrintDownloadUrl,
  emailPrintPdf,
  storePrintPdf,
  type PrintEmailOutcome,
  type PrintRequester,
} from "@/services/print/archive.service";
import type { Database } from "@/types/db/supabase";
import { buildCommercialSheet } from "./sheet.service";

export const COMMERCIAL_SHEETS_BUCKET = "commercial-sheets";

type SheetRow = Database["public"]["Tables"]["commercial_sheets"]["Row"];

export type CommercialSheetHistoryItem = {
  id: string;
  createdAt: string;
  fileName: string;
  fileSize: number;
  generatedBy: string | null;
  /** Nom imprimé sur la fiche. */
  contactName: string | null;
  price: string | null;
  emailError: string | null;
  downloadUrl: string | null;
};

export type CommercialSheetGenerationResult =
  | { ok: false; errors: string[]; warnings: string[] }
  | {
      ok: true;
      sheet: CommercialSheetHistoryItem;
      warnings: string[];
      email: PrintEmailOutcome;
    };

const toHistoryItem = (row: SheetRow, downloadUrl: string | null): CommercialSheetHistoryItem => {
  const content = row.content as Partial<CommercialSheetContent> | null;
  return {
    id: row.id,
    createdAt: row.created_at,
    fileName: row.file_name,
    fileSize: row.file_size,
    generatedBy: row.generated_by,
    contactName: content?.contact?.name ?? null,
    price: content?.price || null,
    emailError: row.email_error,
    downloadUrl,
  };
};

/**
 * « Générer la fiche commerciale » : contrôles, rendu, dépôt dans le bucket
 * privé, trace en base, mail au collaborateur connecté. Un manque bloquant
 * arrête tout avant le moindre dépôt ; un mail en échec n'annule rien.
 */
export const generateCommercialSheet = async (input: {
  propertyId: string;
  contact: SheetContact;
  requester: PrintRequester;
}): Promise<CommercialSheetGenerationResult> => {
  const built = await buildCommercialSheet({ propertyId: input.propertyId, contact: input.contact });
  if (!built.pdf) return { ok: false, errors: built.errors, warnings: built.warnings };

  const now = new Date();
  const storagePath = await storePrintPdf({
    bucket: COMMERCIAL_SHEETS_BUCKET,
    propertyId: input.propertyId,
    pdf: built.pdf,
    now,
  });
  const { data, error } = await supabaseAdmin
    .from("commercial_sheets")
    .insert({
      property_id: input.propertyId,
      storage_bucket: COMMERCIAL_SHEETS_BUCKET,
      storage_path: storagePath,
      file_name: built.fileName,
      file_size: built.pdf.length,
      content: built.content as unknown as Record<string, unknown>,
      warnings: built.warnings,
      availability_status: built.availabilityStatus,
      generated_by: input.requester.email,
    })
    .select("*")
    .single();
  if (error || !data) throw new Error(error?.message ?? "Enregistrement de la fiche impossible.");
  const row = data as SheetRow;

  const downloadUrl = await createPrintDownloadUrl(
    COMMERCIAL_SHEETS_BUCKET,
    storagePath,
    PRINT_EMAIL_LINK_TTL_SECONDS,
    built.fileName
  );
  const email = await emailPrintPdf({
    send: sendCommercialSheetEmail,
    requester: input.requester,
    pdf: built.pdf,
    fileName: built.fileName,
    propertyLabel: built.content.galleryTitle,
    priceLine: built.content.price,
    downloadUrl,
    expiresAt: new Date(now.getTime() + PRINT_EMAIL_LINK_TTL_SECONDS * 1000),
    warnings: built.warnings,
  });
  const trace = email.sent ? { email_sent_to: email.to } : { email_error: email.reason };
  await supabaseAdmin.from("commercial_sheets").update(trace).eq("id", row.id);

  return { ok: true, sheet: toHistoryItem({ ...row, ...trace }, downloadUrl), warnings: built.warnings, email };
};

/** Dernières fiches générées pour un bien, avec un lien valable 1 heure. */
export const listCommercialSheets = async (propertyId: string, limit = 5): Promise<CommercialSheetHistoryItem[]> => {
  const { data, error } = await supabaseAdmin
    .from("commercial_sheets")
    .select("*")
    .eq("property_id", propertyId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(error.message);
  return Promise.all(
    ((data ?? []) as SheetRow[]).map(async (row) =>
      toHistoryItem(
        row,
        await createPrintDownloadUrl(
          COMMERCIAL_SHEETS_BUCKET,
          row.storage_path,
          PRINT_ADMIN_LINK_TTL_SECONDS,
          row.file_name
        ).catch(() => null)
      )
    )
  );
};
