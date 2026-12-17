// Classification des données pour les appels aux modèles (lot 0B, chantier G).
//
// Quatre classes, de la plus stricte à la plus ouverte :
//   - "interdite"   : secrets, mots de passe, clés. Aucun modèle, même local.
//   - "locale"      : pièces d'identité, coordonnées bancaires, justificatifs
//                     financiers, dossiers de candidature, données médicales,
//                     contenu brut des mails. Modèle local uniquement.
//   - "personnelle" : données personnelles courantes (nom, mail, téléphone,
//                     notes). Cloud possible après pseudonymisation.
//   - "metier"      : caractéristiques d'un bien, chiffres agrégés. Cloud possible.
//
// La classe se transmet aux informations dérivées : un résumé, un index, un
// historique ou un document généré hérite de la classe la plus stricte de ses
// sources (voir `strictestClass`).

export const DATA_CLASSES = ["interdite", "locale", "personnelle", "metier"] as const;
export type DataClass = (typeof DATA_CLASSES)[number];

export type ModelLocation = "cloud" | "local";

const STRICTNESS: Record<DataClass, number> = {
  interdite: 3,
  locale: 2,
  personnelle: 1,
  metier: 0,
};

/** Classe d'une information dérivée de plusieurs sources : la plus stricte l'emporte. */
export const strictestClass = (classes: readonly DataClass[]): DataClass => {
  // Sans source connue, on ne suppose pas que la donnée est anodine.
  if (classes.length === 0) return "personnelle";
  return classes.reduce((worst, current) =>
    STRICTNESS[current] > STRICTNESS[worst] ? current : worst
  );
};

export type SendDecision =
  | { allowed: true; pseudonymize: boolean }
  | { allowed: false; reason: "classe_interdite" | "reserve_au_local" };

/**
 * Une donnée de cette classe peut-elle partir vers un modèle situé à cet endroit ?
 * Une donnée réservée au local ne part jamais au cloud, même si le modèle local
 * est indisponible : l'appelant met la mission en attente.
 */
export const decideSend = (dataClass: DataClass, location: ModelLocation): SendDecision => {
  if (dataClass === "interdite") return { allowed: false, reason: "classe_interdite" };
  if (dataClass === "locale") {
    return location === "local"
      ? { allowed: true, pseudonymize: false }
      : { allowed: false, reason: "reserve_au_local" };
  }
  if (dataClass === "personnelle") {
    return { allowed: true, pseudonymize: location === "cloud" };
  }
  return { allowed: true, pseudonymize: false };
};
