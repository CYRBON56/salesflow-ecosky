// api/_relance-artisan.js (21/12/2026)
// Relance automatique des prospects d'un artisan client de l'espace artisan (tous les artisans).
//  1. Au bout de 2 jours (3 avant le 01/01/2027), si le contact est toujours « nouveau » ou « injoignable » :
//     SMS « nous n'avons pas réussi à vous joindre, votre projet est-il toujours d'actualité ? »
//     avec un lien vers public/relance.html (skyeco.fr/r/<jeton>) : boutons Oui / Non.
//  2. Réponse « oui » : l'artisan est prévenu (SMS) pour rappeler.
//     Réponse « non » : contact passé en « perdu » + SMS au prospect avec la carte de visite
//     de l'artisan (public/carte.html, skyeco.fr/c/<jeton>).
// Pas de caractère hors alphabet SMS (ê, û, ’…) : le SMS reste en 1-2 parties.
import crypto from "node:crypto";
import { sb, telInter } from "./_artisan-lib.js";
import { sendSms } from "./_sms.js";

export const BASE = "https://www.skyeco.fr";
export const STATUTS_A_RELANCER = ["nouveau", "injoignable"];

export const prenomDe = (nom) => (/prospect/i.test(nom || "") ? "" : String(nom || "").trim().split(/\s+/)[0]);

// 06 12 34 56 78 (lisible dans un SMS)
export function telLisible(t) {
  const d = String(t || "").replace(/\D/g, "");
  const n = d.startsWith("33") && d.length === 11 ? "0" + d.slice(2) : d;
  return n.length === 10 ? n.replace(/(\d{2})(?=\d)/g, "$1 ").trim() : String(t || "");
}

// Vitrine de l'artisan (Pouliquen a sa page faite sur mesure)
export function lienVitrine(a) {
  if (a.slug === "pouliquen") return `${BASE}/pouliquen-tp.html`;
  return `${BASE}/vitrine.html?s=${encodeURIComponent(a.slug)}`;
}

async function bloque(tel) {
  const stop = await sb(`sms_stop?telephone=eq.${encodeURIComponent(tel)}&select=telephone`);
  return !!(stop && stop.length);
}

async function journal(artisanId, contactId, texte, ok) {
  await sb("artisan_messages", { method: "POST", prefer: "return=minimal",
    body: JSON.stringify({ artisan_id: artisanId, contact_id: contactId, type: "sms_auto", texte, ok: !!ok }) }).catch(() => {});
}

// SMS de relance à 2 jours. Retourne true si envoyé.
export async function smsRelance(artisan, contact) {
  const tel = telInter(contact.telephone);
  if (!tel) return false;
  let jeton = contact.jeton;
  if (!jeton) {
    jeton = crypto.randomBytes(6).toString("base64url");
    await sb(`artisan_contacts?id=eq.${contact.id}`, { method: "PATCH", prefer: "return=minimal", body: JSON.stringify({ jeton }) });
  }
  // Marqué avant l'envoi : jamais deux relances au même contact, même si l'envoi échoue.
  await sb(`artisan_contacts?id=eq.${contact.id}`, { method: "PATCH", prefer: "return=minimal",
    body: JSON.stringify({ relance_envoyee_at: new Date().toISOString() }) });
  if (await bloque(tel)) return false;

  const prenom = prenomDe(contact.nom);
  const telA = artisan.telephone ? ` au ${telLisible(artisan.telephone)}` : "";
  const texte = `Bonjour${prenom ? " " + prenom : ""}, ici ${artisan.entreprise}. Nous n'avons pas réussi à vous joindre au sujet de votre projet. Est-il toujours d'actualité ? Dites-le-nous en 1 clic : ${BASE}/r/${jeton} Nous restons disponibles pour vous répondre, n'hésitez pas à nous contacter${telA}.`;
  const ok = await sendSms(tel, texte);
  await journal(artisan.id, contact.id, texte, ok);
  return ok;
}

// SMS « carte de visite » envoyé quand le prospect répond « non ».
export async function smsCarte(artisan, contact) {
  const tel = telInter(contact.telephone);
  if (!tel || contact.carte_envoyee_at || await bloque(tel)) return false;
  await sb(`artisan_contacts?id=eq.${contact.id}`, { method: "PATCH", prefer: "return=minimal",
    body: JSON.stringify({ carte_envoyee_at: new Date().toISOString() }) });
  const coord = [artisan.entreprise, artisan.telephone ? telLisible(artisan.telephone) : null, artisan.email].filter(Boolean).join(" - ");
  const texte = `Merci pour votre réponse. Si vous avez besoin de nous un jour, voici notre carte de visite : ${coord}. A enregistrer dans vos contacts : ${BASE}/c/${contact.jeton}`;
  const ok = await sendSms(tel, texte);
  await journal(artisan.id, contact.id, texte, ok);
  return ok;
}
