import "server-only";
import { sendPrintDocumentEmail, type PrintDocumentEmailInput } from "./print-document";

export const sendCommercialSheetEmail = (input: PrintDocumentEmailInput) =>
  sendPrintDocumentEmail(
    {
      name: "Fiche commerciale",
      title: "Votre fiche commerciale est prête",
      intro: "Votre fiche commerciale A4, à vos coordonnées, est prête :",
      printing: "Impression : A4 portrait, échelle 100 %, recto verso si la fiche a deux pages.",
    },
    input
  );
