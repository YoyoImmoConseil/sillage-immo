
/**
 * Récapitulatif quotidien des demandes d'avis Google parties dans la journée,
 * envoyé à l'agence pour que les conseillers rappellent les clients.
 * Mail interne : pas de lien de désinscription, pas d'image.
 */

export type ReviewDigestLine = {
  fullName: string;
  phone: string | null;
  email: string;
  contextLabel: string;
  step: number;
  propertyLabel: string | null;
  advisorName: string | null;
  clicked: boolean;
};

/** Échappement local : `layout.ts` est réservé au serveur et ce rendu doit rester testable. */
const escapeHtml = (input: string): string =>
  input.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

const NAVY = "#141446";
const SAND = "#f4ece4";

const stepLabel = (step: number): string => (step <= 1 ? "1er mail" : `relance ${step - 1}`);

export const reviewDigestSubject = (lines: readonly ReviewDigestLine[], dateLabel: string): string =>
  `Avis Google : ${lines.length} ${lines.length > 1 ? "mails partis" : "mail parti"} le ${dateLabel}, clients à rappeler`;

export const renderReviewDigestEmail = (input: { lines: readonly ReviewDigestLine[]; dateLabel: string; adminUrl: string }) => {
  const { lines, dateLabel, adminUrl } = input;
  const subject = reviewDigestSubject(lines, dateLabel);
  const cell = `padding:8px 10px;border-bottom:1px solid #e3d9cf;font-size:14px;color:${NAVY};vertical-align:top;`;
  const head = `padding:8px 10px;font-size:12px;text-align:left;color:#ffffff;background:${NAVY};`;

  const rowsHtml = lines
    .map((line) => {
      const phone = line.phone
        ? `<a href="tel:${escapeHtml(line.phone.replace(/[^+\d]/g, ""))}" style="color:${NAVY};font-weight:bold;">${escapeHtml(line.phone)}</a>`
        : "<em>pas de numéro</em>";
      return `<tr>
<td style="${cell}"><strong>${escapeHtml(line.fullName)}</strong><br><span style="font-size:12px;">${escapeHtml(line.email)}</span></td>
<td style="${cell}">${phone}</td>
<td style="${cell}">${escapeHtml(line.contextLabel)}<br><span style="font-size:12px;">${escapeHtml(stepLabel(line.step))}</span></td>
<td style="${cell}">${escapeHtml(line.propertyLabel ?? "-")}</td>
<td style="${cell}">${escapeHtml(line.advisorName ?? "-")}</td>
<td style="${cell}">${line.clicked ? "a déjà cliqué" : "pas encore"}</td>
</tr>`;
    })
    .join("\n");

  const html = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${SAND}" style="background:${SAND};">
<tr><td style="padding:24px 16px;font-family:Arial,Helvetica,sans-serif;color:${NAVY};">
<p style="margin:0 0 6px;font-size:18px;font-weight:bold;">Demandes d'avis Google du ${escapeHtml(dateLabel)}</p>
<p style="margin:0 0 16px;font-size:14px;">${lines.length} ${lines.length > 1 ? "mails sont partis" : "mail est parti"} ce matin. Un appel dans la journée multiplie les chances d'obtenir l'avis.</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#ffffff" style="background:#ffffff;border-collapse:collapse;">
<tr><th style="${head}">Client</th><th style="${head}">Téléphone</th><th style="${head}">Mail envoyé</th><th style="${head}">Bien</th><th style="${head}">Conseiller</th><th style="${head}">Clic</th></tr>
${rowsHtml}
</table>
<p style="margin:16px 0 0;font-size:13px;"><a href="${escapeHtml(adminUrl)}" style="color:${NAVY};">Voir le suivi dans l'admin</a></p>
</td></tr></table>`;

  const text = [
    `Demandes d'avis Google du ${dateLabel} : ${lines.length} mail(s) parti(s).`,
    "",
    ...lines.map(
      (line) =>
        `- ${line.fullName} | ${line.phone ?? "pas de numéro"} | ${line.email} | ${line.contextLabel}, ${stepLabel(line.step)} | ${line.propertyLabel ?? "-"} | ${line.advisorName ?? "-"} | ${line.clicked ? "a déjà cliqué" : "pas encore cliqué"}`
    ),
    "",
    `Suivi : ${adminUrl}`,
  ].join("\n");

  return { subject, html, text };
};
