import { SILLAGE_ADDRESS_DISPLAY, SILLAGE_PHONE_DISPLAY } from "@/lib/brand/company";
import type { ReviewContext } from "@/lib/reviews/model";
import { SITE_URL } from "@/lib/seo/site";
import { escapeHtml } from "./layout";

/**
 * Mails de demande d'avis Google (aperçu validé par Yoann le 15/12/2026).
 *
 * Huit contextes, trois mails chacun : J0 (le mail complet), J+3 (« Pas eu le temps ? ») et J+7 (le dernier). Le mail est écrit à
 * la première personne par le conseiller du dossier : c'est son travail que
 * le client note. Le bouton est placé haut, une seule action par mail.
 *
 * Règles de fond : on ne demande jamais une bonne note, on demande un avis ;
 * on ne promet rien en échange ; la porte « quelque chose ne vous a pas plu »
 * mène à une réponse directe au conseiller, sans jamais détourner de Google.
 *
 * Rendu pur (testable sans envoi), HTML en tableaux et styles en ligne,
 * texte brut joint.
 */

export type ReviewEmailAdvisor = {
  firstName: string;
  /** Nom affiché dans la signature (Jordan signe « Jordan S. »). */
  displayName: string;
  /** Ligne sous le nom, par exemple « Conseiller · Sillage Immo ». */
  role: string;
};

export type ReviewEmailInput = {
  context: ReviewContext;
  step: 1 | 2 | 3;
  firstName: string | null;
  advisor: ReviewEmailAdvisor;
  /** Lien suivi vers la page d'avis Google. */
  reviewUrl: string;
  /** Lien de désinscription. */
  stopUrl: string;
  /** Première photo du bien (absente : le mail part sans photo). */
  photoUrl?: string | null;
  /** Adresse ou désignation courte du bien, sous la photo. */
  propertyLabel?: string | null;
};

export type RenderedReviewEmail = { subject: string; preheader: string; html: string; text: string };

const NAVY = "#141446";
const SAND = "#f4ece4";
const MUTED = "#5b5b78";
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif";

type ContextCopy = {
  /** Objet du J0 ; `{p}` = « Prénom, » (ou rien), `{a}` = prénom du conseiller. */
  subject: string;
  eyebrow: string;
  title: string;
  /** Légende de la photo, suivie de l'adresse du bien. */
  caption: string | null;
  hook: string;
  /** Ce que le conseiller a fait, juste après « C'est moi, … ». */
  advisorLine: string;
  /** Pourquoi la personne reçoit ce mail (pied de page). */
  reason: string;
  /** Phrase ajoutée au dernier mail, après le remerciement. */
  closing: string | null;
};

const COPY: Record<ReviewContext, ContextCopy> = {
  bail: {
    subject: "{p}alors, cette installation ?",
    eyebrow: "Votre bail est signé",
    title: "Bienvenue chez vous",
    caption: "Votre logement",
    hook: "Votre bail est signé, et j'espère que vous vous sentez bien dans votre logement.",
    advisorLine: "De la première visite à la signature, j'ai suivi votre dossier.",
    reason: "vous avez trouvé votre location avec nous",
    closing: null,
  },
  "bail-proprietaire": {
    subject: "{p}votre bien est loué",
    eyebrow: "Votre bien est loué",
    title: "Votre bien a trouvé son locataire",
    caption: "Votre bien",
    hook: "Le bail de votre bien est signé. C'est une étape importante, et c'est un plaisir de l'avoir menée avec vous.",
    advisorLine: "De la mise en location au choix du locataire, j'ai suivi votre dossier.",
    reason: "nous avons loué votre bien",
    closing: null,
  },
  estimation: {
    subject: "{p}l'estimation vous a-t-elle aidé ?",
    eyebrow: "Votre avis de valeur",
    title: "Notre estimation vous a-t-elle aidé ?",
    caption: null,
    hook: "Vous avez reçu l'avis de valeur de votre bien. J'espère qu'il vous aide à y voir clair.",
    advisorLine: "J'ai étudié votre bien et préparé cette estimation.",
    reason: "nous avons estimé votre bien",
    closing: "Et le jour où votre projet se précise, je reste à votre disposition, sans engagement.",
  },
  visite: {
    subject: "{p}notez votre visite avec {a}",
    eyebrow: "Votre visite",
    title: "Notez notre conseiller",
    caption: "Le bien que vous avez visité",
    hook: "Vous avez visité un bien avec moi. Qu'il vous ait plu ou non, j'aimerais savoir comment vous avez trouvé mon accompagnement.",
    advisorLine: "Votre avis porte sur moi et sur la visite, pas sur le bien.",
    reason: "vous avez visité un bien avec nous",
    closing: "Et si votre recherche continue, je reste là pour vous trouver le bon bien.",
  },
  "promesse-vendeur": {
    subject: "Félicitations{p2} !",
    eyebrow: "Promesse signée",
    title: "Félicitations, votre bien a trouvé preneur !",
    caption: "Votre bien",
    hook: "La promesse de vente de votre bien est signée. Votre bien a trouvé son acquéreur, et c'est un plaisir d'avoir franchi cette étape avec vous.",
    advisorLine: "J'ai suivi votre vente jusqu'à cette signature.",
    reason: "vous vendez votre bien avec nous",
    closing: "D'ici l'acte, je reste votre interlocuteur pour chaque question.",
  },
  "promesse-acquereur": {
    subject: "Félicitations{p2} !",
    eyebrow: "Promesse signée",
    title: "Félicitations, vous y êtes presque !",
    caption: "Votre futur chez-vous",
    hook: "La promesse de vente est signée. Vous êtes en route vers votre nouveau chez-vous, et c'est un plaisir d'avoir franchi cette étape avec vous.",
    advisorLine: "J'ai suivi votre projet jusqu'à cette signature.",
    reason: "vous achetez un bien avec nous",
    closing: "D'ici l'acte, je reste votre interlocuteur pour chaque question.",
  },
  "acte-vendeur": {
    subject: "{p}bienvenue dans la famille Sillage Immo",
    eyebrow: "Acte signé",
    title: "Bienvenue dans la famille Sillage Immo",
    caption: "Le bien que vous nous avez confié",
    hook: "Ça y est, la vente est signée chez le notaire. Félicitations !",
    advisorLine:
      "Vous faites maintenant partie de la famille Sillage Immo. Vous nous avez confié votre bien jusqu'au bout : votre avis est celui qui compte le plus.",
    reason: "vous avez vendu votre bien avec nous",
    closing: "Et pour votre prochain projet à Nice, vous savez où nous trouver.",
  },
  "acte-acquereur": {
    subject: "{p}bienvenue dans la famille Sillage Immo",
    eyebrow: "Acte signé",
    title: "Bienvenue chez vous, et dans la famille Sillage Immo",
    caption: "Votre nouveau chez-vous",
    hook: "Ça y est, les clés sont à vous. Félicitations pour votre nouveau chez-vous !",
    advisorLine:
      "Vous faites maintenant partie de la famille Sillage Immo. Vous avez fait tout le chemin avec nous : votre avis est celui qui compte le plus.",
    reason: "vous avez acheté un bien avec nous",
    closing: null,
  },
};

const capitalize = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);

const buildSubject = (template: string, firstName: string | null, advisorFirstName: string): string =>
  capitalize(
    template
      .replace("{p}", firstName ? `${firstName}, ` : "")
      .replace("{p2}", firstName ? ` ${firstName}` : "")
      .replace("{a}", advisorFirstName)
  );

const paragraph = (html: string) => `<p style="margin:0 0 14px;">${html}</p>`;

/**
 * Le bandeau, le bouton et la pastille du conseiller sont des images
 * (public/email/avis) : Gmail sur iPhone recolore les fonds et les textes en
 * mode sombre, pas les images. Le bleu Sillage reste donc bleu partout. Le
 * texte alternatif et la couleur de fond servent de repli si les images sont
 * bloquées.
 */
const ASSETS = `${SITE_URL}/email/avis`;

const BUTTON_IMAGES: Record<string, { file: string; width: number }> = {
  "Donner mon avis sur Google": { file: "bouton-donner-mon-avis.png", width: 280 },
  "Laisser un avis": { file: "bouton-laisser-un-avis.png", width: 180 },
};

const AVATAR_IMAGES = new Set(["yu", "js", "lz"]);

const button = (label: string, href: string) => {
  const image = BUTTON_IMAGES[label];
  if (image) {
    return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:8px auto 4px;"><tr><td><a href="${escapeHtml(href)}" style="text-decoration:none;color:${NAVY};font-family:${FONT};font-size:15px;font-weight:600;"><img src="${ASSETS}/${image.file}" width="${image.width}" height="46" alt="${escapeHtml(label)}" style="display:block;border:0;"></a></td></tr></table>`;
  }
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:8px auto 4px;"><tr><td bgcolor="${NAVY}" style="border-radius:999px;background-color:${NAVY};"><a href="${escapeHtml(href)}" style="display:inline-block;padding:14px 26px;font-family:${FONT};font-size:15px;font-weight:600;line-height:1;color:${SAND};text-decoration:none;border-radius:999px;">${escapeHtml(label)}</a></td></tr></table>`;
};

const stars = `<p style="text-align:center;margin:4px 0 2px;font-size:26px;letter-spacing:6px;color:${NAVY};">★★★★★</p>`;

const initialsOf = (displayName: string) =>
  displayName
    .split(/\s+/)
    .map((word) => word.replace(/[^\p{L}]/gu, "").charAt(0))
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();

const avatar = (displayName: string) => {
  const initials = initialsOf(displayName);
  if (AVATAR_IMAGES.has(initials.toLowerCase())) {
    return `<img src="${ASSETS}/avatar-${initials.toLowerCase()}.png" width="52" height="52" alt="" style="display:block;border:0;">`;
  }
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td width="52" height="52" align="center" bgcolor="${NAVY}" style="width:52px;height:52px;border-radius:50%;background-color:${NAVY};color:${SAND};font-family:${FONT};font-size:18px;font-weight:700;line-height:52px;text-align:center;">${escapeHtml(initialsOf(displayName))}</td></tr></table>`;
};

const signature = (advisor: ReviewEmailAdvisor) =>
  `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin-top:8px;"><tr>
<td style="vertical-align:middle;padding-right:14px;">${avatar(advisor.displayName)}</td>
<td style="vertical-align:middle;font-family:${FONT};font-size:14px;line-height:1.5;color:${NAVY};"><strong>${escapeHtml(advisor.displayName)}</strong><br><span style="color:${MUTED};">${escapeHtml(advisor.role)}</span><br><span style="color:${MUTED};">${escapeHtml(SILLAGE_PHONE_DISPLAY)}</span></td></tr></table>`;

const shell = (input: {
  preheader: string;
  eyebrow: string;
  title: string;
  bodyHtml: string;
  ctaHtml: string;
  footerHtml: string;
  photoUrl: string | null;
  caption: string | null;
}) => {
  const hero = input.photoUrl
    ? `<tr><td style="padding:0;"><img src="${escapeHtml(input.photoUrl)}" width="600" alt="" style="display:block;width:100%;height:auto;border:0;"></td></tr>` +
      (input.caption
        ? `<tr><td bgcolor="#ffffff" style="background-color:#ffffff;padding:12px 32px 0;font-family:${FONT};font-size:13px;color:${MUTED};text-align:center;">${escapeHtml(input.caption)}</td></tr>`
        : "")
    : "";
  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(input.title)}</title>
</head>
<body bgcolor="${SAND}" style="margin:0;padding:0;background-color:${SAND};font-family:${FONT};color:${NAVY};">
<div style="display:none;max-height:0;overflow:hidden;font-size:1px;line-height:1px;color:${SAND};">${escapeHtml(input.preheader)}&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${SAND}" style="background-color:${SAND};"><tr><td align="center" bgcolor="${SAND}" style="padding:32px 16px;background-color:${SAND};">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="max-width:600px;width:100%;background-color:#ffffff;border-radius:18px;overflow:hidden;">
<tr><td align="center" bgcolor="${NAVY}" style="padding:0;background-color:${NAVY};font-family:${FONT};font-size:18px;font-weight:600;letter-spacing:5px;color:${SAND};"><img src="${ASSETS}/bandeau.png" width="600" alt="SILLAGE IMMO" style="display:block;width:100%;height:auto;border:0;"></td></tr>
${hero}
<tr><td bgcolor="#ffffff" style="padding:30px 32px 36px;font-family:${FONT};background-color:#ffffff;">
<p style="margin:0 0 10px;font-size:12px;font-weight:600;letter-spacing:0.16em;text-transform:uppercase;color:${MUTED};text-align:center;">${escapeHtml(input.eyebrow)}</p>
<h1 style="margin:0 0 22px;font-size:28px;line-height:1.2;font-weight:700;color:${NAVY};text-align:center;">${escapeHtml(input.title)}</h1>
<div style="font-size:15px;line-height:1.65;color:${NAVY};">${input.bodyHtml}</div>
<div style="margin-top:20px;">${input.ctaHtml}</div>
<hr style="border:none;border-top:1px solid #e3e3ea;margin:28px 0;">
<div style="font-size:13px;line-height:1.6;color:${MUTED};">${input.footerHtml}</div>
</td></tr></table>
<p style="margin:20px 0 0;font-family:${FONT};font-size:12px;line-height:1.5;color:${MUTED};">Sillage Immo · ${escapeHtml(SILLAGE_ADDRESS_DISPLAY)} · ${escapeHtml(SILLAGE_PHONE_DISPLAY)}</p>
</td></tr></table>
</body>
</html>`;
};

const SMALL = `margin:0 0 10px;font-size:14px;line-height:1.6;color:${MUTED};`;

const UNHAPPY_HTML = `<p style="${SMALL}"><strong style="color:${NAVY};">Quelque chose ne vous a pas plu ?</strong> Répondez simplement à ce mail : c'est moi qui le lirai, et je préfère arranger les choses.</p>`;
const UNHAPPY_TEXT = "Quelque chose ne vous a pas plu ? Répondez simplement à ce mail : c'est moi qui le lirai, et je préfère arranger les choses.";

export const renderReviewRequestEmail = (input: ReviewEmailInput): RenderedReviewEmail => {
  const copy = COPY[input.context];
  const { advisor } = input;
  const greeting = input.firstName ? `Bonjour ${input.firstName},` : "Bonjour,";
  const footerHtml = `Vous recevez ce message parce que ${escapeHtml(copy.reason)}. <a href="${escapeHtml(input.stopUrl)}" style="color:${MUTED};">Ne plus recevoir ces messages</a>`;
  const textFooter = [
    "",
    advisor.displayName,
    advisor.role,
    SILLAGE_PHONE_DISPLAY,
    "",
    `Vous recevez ce message parce que ${copy.reason}. Ne plus recevoir ces messages : ${input.stopUrl}`,
  ];
  const photoUrl = input.photoUrl?.trim() || null;
  const label = input.propertyLabel?.trim() || null;

  if (input.step === 1) {
    const preheader = "Deux minutes pour aider la prochaine personne qui nous découvre.";
    const intro = `C'est moi, ${advisor.firstName}, qui étais à vos côtés chez Sillage Immo. ${copy.advisorLine}`;
    const how =
      "Deux minutes suffisent. Une phrase sincère vaut mieux qu'un long texte, et vous pouvez me citer par mon prénom : c'est mon travail que vous notez.";
    const caption = copy.caption ? (label ? `${copy.caption} · ${label}` : copy.caption) : label;
    return {
      subject: buildSubject(copy.subject, input.firstName, advisor.firstName),
      preheader,
      html: shell({
        preheader,
        eyebrow: copy.eyebrow,
        title: copy.title,
        bodyHtml: paragraph(escapeHtml(greeting)) + paragraph(escapeHtml(copy.hook)) + paragraph(escapeHtml(intro)) + stars,
        ctaHtml:
          button("Donner mon avis sur Google", input.reviewUrl) +
          `<p style="margin:22px 0 14px;font-size:15px;line-height:1.65;color:${NAVY};">${escapeHtml(how)}</p>` +
          UNHAPPY_HTML +
          signature(advisor),
        footerHtml,
        photoUrl,
        caption,
      }),
      text: [greeting, "", copy.hook, "", intro, "", `Donner mon avis sur Google : ${input.reviewUrl}`, "", how, "", UNHAPPY_TEXT, ...textFooter].join("\n"),
    };
  }

  if (input.step === 2) {
    const preheader = "Le lien ouvre directement la page de notation.";
    const why =
      "Je reviens vers vous en deux lignes. Pour une jeune agence comme la nôtre, chaque avis compte vraiment : c'est ce qui permet à un voisin, un ami ou un futur client de nous faire confiance.";
    const me = `Et pour moi, ${advisor.firstName}, c'est la meilleure façon de savoir si j'ai bien fait mon travail.`;
    const how =
      "Le lien ouvre directement la fenêtre de notation. Il suffit d'un compte Google (celui de votre téléphone Android ou de Gmail). Si vous n'en avez pas, ne vous inquiétez pas et ignorez ce message.";
    return {
      subject: "Pas eu le temps ?",
      preheader,
      html: shell({
        preheader,
        eyebrow: "Petit rappel",
        title: "Pas eu le temps ?",
        bodyHtml: paragraph(escapeHtml(greeting)) + paragraph(escapeHtml(why)) + paragraph(escapeHtml(me)),
        ctaHtml: button("Donner mon avis sur Google", input.reviewUrl) + `<p style="${SMALL}margin-top:18px;">${escapeHtml(how)}</p>` + signature(advisor),
        footerHtml,
        photoUrl,
        caption: null,
      }),
      text: [greeting, "", why, "", me, "", `Donner mon avis sur Google : ${input.reviewUrl}`, "", how, ...textFooter].join("\n"),
    };
  }

  const preheader = "Promis, c'est le dernier.";
  const last = "C'est mon dernier message à ce sujet, promis. Si vous avez une minute, votre avis m'aiderait beaucoup.";
  const thanks = `Sinon, merci encore pour votre confiance.${copy.closing ? ` ${copy.closing}` : ""}`;
  return {
    subject: "Dernier petit mot de ma part",
    preheader,
    html: shell({
      preheader,
      eyebrow: "Dernier message",
      title: "Un dernier petit mot",
      bodyHtml: paragraph(escapeHtml(greeting)) + paragraph(escapeHtml(last)) + paragraph(escapeHtml(thanks)),
      ctaHtml: button("Laisser un avis", input.reviewUrl) + signature(advisor),
      footerHtml,
      photoUrl,
      caption: null,
    }),
    text: [greeting, "", last, "", thanks, "", `Laisser un avis : ${input.reviewUrl}`, ...textFooter].join("\n"),
  };
};
