// api/_qualification.js (01/01/2027, demande de Cyrille)
// Un contact est « qualifié » seulement s'il a confirmé lui-même un vrai projet, même pas pour tout de suite.
// SMS automatique à chaque demande (formulaire Facebook/Instagram, ou site de l'artisan après une annonce Google),
// avec le lien skyeco.fr/p/<jeton> : travaux souhaités + « ce projet est-il prévu ? » (public/projet.html).
import { sb, telInter } from "./_artisan-lib.js";
import { sendSms } from "./_sms.js";
import { clesArtisan } from "./_intentions.js";
import { SPECIALITES } from "./_specialites.js";

// « Oui… » = vrai projet ; « Non… » = simple renseignement. _note-contact.js lit ces textes.
export const DELAIS = ["Oui, dès que possible", "Oui, dans les 3 mois", "Oui, dans l'année", "Non, je me renseigne seulement"];

const EXTRA = { terrassement: ["Récupération d'eau de pluie"], assainissement: ["Drainage", "Récupération d'eau de pluie"] };
const majuscule = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// Liste saisie par l'artisan dans Réglages : une ligne par type de travaux
export function nettoyerChoix(v) {
  const l = (Array.isArray(v) ? v : String(v || "").split("\n")).map((x) => String(x).replace(/\s+/g, " ").trim().slice(0, 60)).filter((x) => x && !/^autre$/i.test(x));
  return [...new Set(l)].slice(0, 12);
}
// Sans liste saisie : ses métiers s'il en a plusieurs, sinon les travaux courants de son métier
export function choixParDefaut(a) {
  const metiers = nettoyerChoix(a.metiers || []).map(majuscule);
  if (metiers.length > 1) return metiers;
  const cles = clesArtisan(a.metiers);
  if (cles.length > 1) return cles.map((k) => SPECIALITES[k]?.[0]?.[1]).filter(Boolean);
  return [...(SPECIALITES[cles[0]] || []).map((x) => x[1]), ...(EXTRA[cles[0]] || [])];
}
export const choixDe = (a) => (a.qualif_choix?.length ? a.qualif_choix : choixParDefaut(a));

const estMobile = (tel) => /^\+33[67]\d{8}$/.test(tel) || (/^\+/.test(tel) && !tel.startsWith("+33"));

// Pas de caractère hors alphabet SMS (ê, û, ô, ’…) : le SMS reste en 2 parties au lieu de 4.
export const texteQualification = (entreprise, prenom, jeton) =>
  `Bonjour${prenom ? " " + prenom : ""}, ${entreprise} vous remercie de votre demande. Avant de vous rappeler : quels travaux souhaitez-vous, et est-ce un projet prévu, y compris pour plus tard ? Répondez en 2 clics : https://www.skyeco.fr/p/${jeton}`;

export async function smsQualification(artisan, contactId, jeton, nom, telephone) {
  const tel = telInter(telephone);
  if (!estMobile(tel)) return false;
  const stop = await sb(`sms_stop?telephone=eq.${encodeURIComponent(tel)}&select=telephone`);
  if (stop && stop.length) return false;
  const prenom = /prospect/i.test(nom) ? "" : String(nom).trim().split(/\s+/)[0].slice(0, 30);
  const texte = texteQualification(artisan.entreprise, prenom, jeton);
  const ok = await sendSms(tel, texte);
  if (ok) await sb(`artisan_contacts?id=eq.${contactId}`, { method: "PATCH", prefer: "return=minimal",
    body: JSON.stringify({ qualif_envoye_at: new Date().toISOString() }) });
  await sb("artisan_messages", { method: "POST", prefer: "return=minimal",
    body: JSON.stringify({ artisan_id: artisan.id, contact_id: contactId, type: "sms_auto", texte, ok: !!ok }) });
  return ok;
}
