import "server-only";
import { sendPrintDocumentEmail, type PrintDocumentEmailInput } from "./print-document";

export const sendVitrinePosterEmail = (input: PrintDocumentEmailInput) =>
  sendPrintDocumentEmail(
    {
      name: "Fiche vitrine",
      title: "Votre affiche A3 est prête",
      intro: "Votre fiche vitrine A3 est prête :",
      printing: "Impression : A3 paysage, bords perdus désactivés, échelle 100 %.",
    },
    input
  );
