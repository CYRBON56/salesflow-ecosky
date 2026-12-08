// api/_rattrapage-sms-video.js (07/12/2026)
// Rattrapage demandé par Cyrille : envoyer le SMS « vidéo de démo des devis » à tous les artisans
// sur le répondeur desquels Léa a déjà laissé un message AVANT la mise en place du SMS automatique.
// Appelé par le cron lanceur-appels (toutes les 2 min) : 20 SMS max par passage, portables seulement,
// une seule fois par numéro, jamais aux numéros en opposition, de 9 h à 19 h 30 (heure de Paris).
import { sb, envoyerSms, estMobile } from "./_appels-lib.js";

const CAMPAGNES = [
  "1309de24-7a27-470c-945d-0156b77c3e8d", // Léa – 100 artisans – 03/12
  "ca6d0e63-1fd7-43ee-8433-6be62790730a", // Léa – 1000 artisans – à partir du 04/12
];
const LIEN_VIDEO = "https://www.skyeco.fr/essai-devis/";
const PAR_PASSAGE = 20;
const TEXTE = `Bonjour, c'est Léa de Skyeco ! Je vous ai laissé un message récemment sur votre répondeur. En 30 secondes, voyez comment je fais vos devis sur mesure, prêts à signer par SMS : ${LIEN_VIDEO} Essayez-moi une semaine gratuitement ! STOP pour ne plus recevoir de SMS.`;

export function dansLaPlage() {
  const p = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(new Date());
  const v = Object.fromEntries(p.map((x) => [x.type, x.value]));
  const min = parseInt(v.hour, 10) * 60 + parseInt(v.minute, 10);
  return !/^dim/i.test(v.weekday) && min >= 9 * 60 && min <= 19 * 60 + 30;
}

export async function rattrapageSmsVideo() {
  if (!dansLaPlage()) return { envoyes: 0, raison: "hors horaires" };
  const ids = CAMPAGNES.join(",");
  const lignes = await sb(`appels_sortants?select=id,telephone,fiche&campagne_id=in.(${ids})&statut=eq.messagerie&fiche->>message_laisse=eq.true&fiche->>sms_video=is.null&order=dernier_appel_at.asc&limit=${PAR_PASSAGE * 3}`) || [];
  if (!lignes.length) return { envoyes: 0, raison: "terminé" };
  const opp = new Set(((await sb("appels_opposition?select=telephone")) || []).map((o) => o.telephone));
  const faits = new Set();
  let envoyes = 0;
  for (const l of lignes) {
    if (envoyes >= PAR_PASSAGE) break;
    const tel = l.telephone;
    const marque = { ...(l.fiche || {}), sms_video: new Date().toISOString() };
    if (!estMobile(tel) || opp.has(tel) || faits.has(tel)) {
      marque.sms_video = "non_envoye";
      await sb(`appels_sortants?id=eq.${l.id}`, { method: "PATCH", prefer: "return=minimal", body: JSON.stringify({ fiche: marque }) });
      continue;
    }
    faits.add(tel);
    // Le même numéro dans l'autre campagne : on le marque aussi, pour ne pas envoyer deux fois
    const memes = (await sb(`appels_sortants?select=id,fiche&campagne_id=in.(${ids})&telephone=eq.${encodeURIComponent(tel)}`)) || [];
    const ok = await envoyerSms(tel, TEXTE);
    for (const m of memes) {
      await sb(`appels_sortants?id=eq.${m.id}`, { method: "PATCH", prefer: "return=minimal", body: JSON.stringify({ fiche: { ...(m.fiche || {}), sms_video: ok ? new Date().toISOString() : "echec" } }) });
    }
    if (ok) envoyes++;
  }
  return { envoyes };
}
