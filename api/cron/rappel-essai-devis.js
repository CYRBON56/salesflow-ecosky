// api/cron/rappel-essai-devis.js — chaque matin : rappels de l'essai gratuit du module devis
//  - au 20e jour d'essai : SMS + mail « il vous reste 10 jours, abonnez-vous »
//  - à la fin de l'essai (30 jours) sans abonnement : SMS + mail « essai terminé »
import { sb, envoyerMail, esc, telInter, EMAIL_RMS } from "../_artisan-lib.js";
import { sendSms } from "../_sms.js";

const JOUR = 86400000;

export default async function handler(req, res) {
  if (process.env.CRON_SECRET && req.headers["authorization"] !== `Bearer ${process.env.CRON_SECRET}`) {
    return res.status(401).json({ ok: false });
  }
  const lienRows = await sb("app_secrets?cle=eq.lien_abonnement_devis&select=valeur");
  const lienPaiement = lienRows?.[0]?.valeur || "";
  const host = req.headers.host || "salesflow-ecosky-marketing-rms-ecosky.vercel.app";
  const artisans = await sb("artisans_clients?actif=eq.true&essai_debut=not.is.null&select=id,slug,entreprise,contact_nom,email,telephone,essai_debut,abonnement_jusquau,rappel_essai_le,fin_essai_signalee");
  const faits = [];
  for (const a of artisans || []) {
    const abonne = a.abonnement_jusquau && new Date(a.abonnement_jusquau + "T23:59:59").getTime() > Date.now();
    if (abonne) continue;
    const age = (Date.now() - new Date(a.essai_debut).getTime()) / JOUR;
    const espace = `https://${host}/artisan.html?a=${encodeURIComponent(a.slug)}`;
    let sms = null, sujet = null, html = null, maj = null;
    if (age >= 20 && age < 30 && !a.rappel_essai_le) {
      sms = `Votre essai gratuit des devis se termine dans ${Math.ceil(30 - age)} jours. Pour continuer (20 devis/mois) : 19,90 € HT/mois. Onglet Devis > S'abonner : ${espace}`;
      sujet = "Votre essai gratuit des devis se termine bientôt";
      html = `<p>Bonjour ${esc(a.contact_nom || "")},</p><p>Votre essai gratuit du module devis se termine dans <b>${Math.ceil(30 - age)} jours</b>.</p>
<p>Pour continuer à faire vos devis dictés, chiffrés et signés en ligne : <b>19,90 € HT/mois</b> (23,88 € TTC) pour 20 devis par mois.</p>
${lienPaiement ? `<p><a href="${lienPaiement}" style="display:inline-block;background:#f2b705;color:#16181b;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:700">M'abonner</a></p>` : ""}
<p><a href="${espace}">Ouvrir mon espace</a></p>`;
      maj = { rappel_essai_le: new Date().toISOString().slice(0, 10) };
    } else if (age >= 30 && !a.fin_essai_signalee) {
      sms = `Votre essai gratuit des devis est terminé. Pour continuer : 19,90 € HT/mois (20 devis). Onglet Devis > S'abonner : ${espace}`;
      sujet = "Votre essai gratuit des devis est terminé";
      html = `<p>Bonjour ${esc(a.contact_nom || "")},</p><p>Votre essai gratuit du module devis est terminé. Vos devis déjà envoyés restent consultables et signables.</p>
<p>Pour en faire de nouveaux : <b>19,90 € HT/mois</b> (23,88 € TTC) pour 20 devis par mois.</p>
${lienPaiement ? `<p><a href="${lienPaiement}" style="display:inline-block;background:#f2b705;color:#16181b;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:700">M'abonner</a></p>` : ""}`;
      maj = { fin_essai_signalee: true };
    }
    if (!maj) continue;
    if (a.telephone) await sendSms(telInter(a.telephone), sms).catch(() => null);
    if (a.email) await envoyerMail({ to: a.email, subject: sujet, html, nomExpediteur: "Mes devis" }).catch(() => null);
    await sb(`artisans_clients?id=eq.${a.id}`, { method: "PATCH", prefer: "return=minimal", body: JSON.stringify(maj) });
    faits.push(`${a.entreprise} : ${sujet}`);
  }
  if (faits.length) await envoyerMail({ to: EMAIL_RMS, subject: `Rappels essai devis : ${faits.length}`, html: `<p>${faits.map(esc).join("<br>")}</p>` });
  return res.json({ ok: true, faits });
}
