/** Identité publique de l'agence — une seule source de vérité. */

export const SILLAGE_PHONE_RAW = "+33423450485";
/** Ligne dédiée gestion locative (propriétaires et locataires). */
export const SILLAGE_GESTION_PHONE_RAW = "+33423450501";
export const SILLAGE_GESTION_PHONE_DISPLAY = "+33 4 23 45 05 01";
export const SILLAGE_PHONE_DISPLAY = "+33 4 23 45 04 85";

export const SILLAGE_ADDRESS_STREET = "35 rue Arson";
export const SILLAGE_ADDRESS_POSTAL_CODE = "06300";
export const SILLAGE_ADDRESS_CITY = "Nice";
export const SILLAGE_ADDRESS_DISPLAY = "35 rue Arson, 06300 Nice";
export const SILLAGE_MAPS_URL =
  "https://www.google.com/maps/search/?api=1&query=35+rue+Arson%2C+06300+Nice";

/**
 * Section « équipe » de l'accueil. Masquée tant que les portraits de toute
 * l'équipe ne sont pas disponibles (deux cartes « Portrait à venir » en prod).
 * Repasser à true une fois les photos ajoutées dans l'admin.
 */
export const SHOW_HOME_TEAM_SECTION = false;

/** Réseaux et liens publics de l'agence (carte de visite, JSON-LD, pied de page). */
export const SILLAGE_INSTAGRAM_URL = "https://www.instagram.com/sillage.immo/";
/**
 * Lien « Laisser un avis » de la fiche Google Business Profile
 * (format https://g.page/r/<id>/review), relevé le 15/12/2026 dans
 * « Demander des avis » de la fiche. Vide : le bouton « Avis Google » est masqué.
 */
export const SILLAGE_GOOGLE_REVIEWS_URL = "https://g.page/r/CV3dqihZBJFvECE/review";

/** Email de contact public (RGPD, réclamations). */
export const SILLAGE_CONTACT_EMAIL = "yu@sillage-immo.com";

/**
 * Identité légale — source : fiche « SARL IMMO CONSEIL » (agent immobilier,
 * personne morale) dans MyNotary, relevée le 04/09/2026. À mettre à jour
 * ici uniquement ; les pages légales lisent ces constantes.
 */
export const SILLAGE_LEGAL = {
  legalName: "IMMO CONSEIL",
  tradeName: "Sillage Immo",
  legalForm: "Société à responsabilité limitée (SARL)",
  shareCapital: "8 003,57 €",
  siren: "344 290 705",
  rcs: "RCS Nice 344 290 705",
  vatNumber: "FR25 344 290 705",
  legalRepresentative: "Jacques Cassan, gérant",
  publicationDirector: "Yoann Uzzan, directeur",
  professionalCard: "CPI 0605 2018 000 036 059 — Transaction sur immeubles et fonds de commerce, Gestion immobilière",
  professionalCardIssuedAt: "25 septembre 2024",
  professionalCardIssuer: "CCI Nice Côte d'Azur",
  fundsHandlingTransaction: "Transaction : sans détention de fonds",
  fundsHandlingManagement: "Gestion : avec détention de fonds",
  financialGuarantee:
    "QBE Insurance (Europe), 110 Esplanade du Général de Gaulle, 92400 Courbevoie — montant garanti : 110 000 € (activité gestion)",
  liabilityInsurance:
    "AXA France IARD, 313 Terrasses de l'Arche, 92000 Nanterre — police n° 0000010283464104",
  mediator:
    "MCP – Médiation de la Consommation & Patrimoine, 12 square Desnouettes, 75015 Paris — www.mcpmediation.org",
  host: "Vercel Inc., 440 N Barranca Ave #4133, Covina, CA 91723, États-Unis — vercel.com",
} as const;

/** Barème d'honoraires (arrêté du 10 janvier 2017) — affiché sur /honoraires. Vente : texte communiqué par Yoann le 23/12/2026. */
export const SILLAGE_FEES = {
  saleTiers: [
    { range: "Jusqu'à 50 000 €", fee: "5 000 € (forfait)" },
    { range: "De 50 001 € à 100 000 €", fee: "8 %" },
    { range: "De 100 001 € à 200 000 €", fee: "7 %" },
    { range: "De 200 001 € à 500 000 €", fee: "6 %" },
    { range: "Au-delà de 500 000 €", fee: "5 %" },
  ],
  saleNote:
    "Honoraires à la charge du vendeur, calculés sur le prix de vente honoraires inclus. Le taux de la tranche s'applique à la totalité du prix.",
  saleExample:
    "Exemple : pour un bien vendu 210 000 €, les honoraires sont de 6 %, soit 12 600 € TTC, et le vendeur perçoit 197 400 €.",
  rentalTenant:
    "Honoraires à la charge du locataire (visite, constitution du dossier, rédaction du bail) : 10 € TTC / m² de surface habitable (zone tendue, plafond légal), auxquels s'ajoutent 3 € TTC / m² pour l'état des lieux d'entrée.",
  rentalLandlord:
    "Honoraires à la charge du bailleur : mise en location sur devis avant toute signature de mandat ; gestion locative 7,5 % HT du loyer encaissé (charges comprises) ; garantie loyers impayés en option, 2,8 % du loyer.",
  updatedAt: "23 décembre 2026",
} as const;
