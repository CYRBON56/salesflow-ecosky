// api/_rappel-artisan.js (23/12/2026)
// Rappel automatique à l'ARTISAN : ses contacts restés « nouveau » (jamais marqués appelés).
// Un seul message groupé par jour et par artisan : SMS, ou mail s'il n'a pas de mobile / si le SMS échoue.
// Règles : contact reçu depuis 3 h à 14 jours, dans la zone, 3 rappels maximum par contact.
import { sb, telInter, envoyerMail, esc } from "./_artisan-lib.js";
import { sendSms } from "./_sms.js";
import { jourParis } from "./_suivi-appels.js";
import { BASE, prenomDe, telLisible } from "./_relance-artisan.js";

const HEURE = 3600000;
export const MAX_RAPPELS = 3;

// Alphabet SMS : é è à ù ì ò ä ö ü ñ restent, les autres accents sont retirés (sinon SMS 2 fois plus cher)
export const sansAccentRare = (s) => String(s || "").replace(/[’‘]/g, "'").replace(/[–—]/g, "-")
  .replace(/[^\x20-\x7Eéèàùìòäöüñ€]/g, (c) => c.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\x20-\x7E]/g, ""));

const urgent = (c) => (/possible|urgent/i.test(`${c.qualif_delai || ""} ${/Délai : .*/.exec(c.message || "")?.[0] || ""}`) ? 1 : 0);

export function rappelDu(c, maintenant = Date.now()) {
  if (!c.rappel_prevu_le || ["signé", "perdu"].includes(c.statut) || c.rappel_prevu_le > jourParis(new Date(maintenant))) return false;
  return !c.rappel_artisan_le || jourParis(new Date(c.rappel_artisan_le)) < c.rappel_prevu_le;
}

export function aRappeler(contacts, artisan, maintenant = Date.now()) {
  const rayon = Number(artisan.rayon_km) || 50;
  return contacts.filter((c) => {
    const age = maintenant - new Date(c.created_at).getTime();
    // 29/12/2026 : date de rappel choisie par l'artisan après un appel (un seul message par date)
    if (rappelDu(c, maintenant)) return String(c.telephone || "").replace(/\D/g, "").length >= 9;
    if (c.statut !== "nouveau" || c.relance_reponse === "non") return false;
    if (String(c.telephone || "").replace(/\D/g, "").length < 9) return false;
    if (age < 3 * HEURE || age > 14 * 24 * HEURE) return false;
    if (c.distance_km != null && Number(c.distance_km) > rayon) return false;
    if ((c.rappel_artisan_nb || 0) >= MAX_RAPPELS) return false;
    return !c.rappel_artisan_le || maintenant - new Date(c.rappel_artisan_le).getTime() > 20 * HEURE;
  }).sort((a, b) => urgent(b) - urgent(a) || new Date(b.created_at) - new Date(a.created_at));
}

const lien = (a) => `${BASE}/artisan.html?a=${encodeURIComponent(a.slug)}`;

export function texteRappel(artisan, liste) {
  const n = liste.length;
  const lignes = liste.slice(0, 4).map((c) => `- ${(prenomDe(c.nom) || "Contact").slice(0, 20)}${c.commune ? ", " + String(c.commune).slice(0, 25) : ""} : ${telLisible(c.telephone)}`);
  if (n > 4) lignes.push(`+ ${n - 4} dans votre appli`);
  // Le retour à la ligne est dans l'alphabet SMS : on nettoie ligne par ligne
  return [`Skyeco : ${n} contact${n > 1 ? "s attendent" : " attend"} votre appel.`, ...lignes, `Déjà appelé ? Indiquez-le ici : ${lien(artisan)}`].map(sansAccentRare).join("\n");
}

export function mailRappel(artisan, liste) {
  const n = liste.length;
  return {
    subject: `${n} contact${n > 1 ? "s attendent" : " attend"} votre appel`,
    html: `<div style="font-family:Arial,sans-serif;font-size:15px"><h2 style="margin:0 0 10px">${n} contact${n > 1 ? "s attendent" : " attend"} votre appel</h2>
<ul>${liste.map((c) => `<li style="margin-bottom:8px"><b>${esc(c.nom || "Contact")}</b>${c.commune ? ", " + esc(c.commune) : ""}${c.travaux ? " : " + esc(String(c.travaux).replace(/_/g, " ")) : ""}<br><a href="tel:${esc(telInter(c.telephone))}">${esc(telLisible(c.telephone))}</a></li>`).join("")}</ul>
<p>Déjà appelé ? Indiquez-le dans votre appli et vous n'aurez plus de rappel pour ce contact.</p>
<p><a href="${esc(lien(artisan))}">Ouvrir mon espace</a></p></div>`,
  };
}

export async function rappelerArtisan(artisan, liste) {
  const maj = (c, v) => sb(`artisan_contacts?id=eq.${c.id}`, { method: "PATCH", prefer: "return=minimal", body: JSON.stringify(v) });
  // Marqué avant l'envoi : jamais deux rappels le même jour
  const le = new Date().toISOString();
  for (const c of liste) await maj(c, { rappel_artisan_le: le, rappel_artisan_nb: (c.rappel_artisan_nb || 0) + 1 });

  const tel = telInter(artisan.telephone), texte = texteRappel(artisan, liste);
  let par = null;
  if (/^\+33[67]\d{8}$/.test(tel) && await sendSms(tel, texte)) par = "sms";
  if (!par && artisan.email && await envoyerMail({ to: artisan.email, nomExpediteur: "Skyeco", ...mailRappel(artisan, liste) })) par = "mail";
  if (!par) for (const c of liste) await maj(c, { rappel_artisan_le: c.rappel_artisan_le || null, rappel_artisan_nb: c.rappel_artisan_nb || 0 });

  await sb("artisan_messages", { method: "POST", prefer: "return=minimal",
    body: JSON.stringify({ artisan_id: artisan.id, contact_id: null, type: par === "mail" ? "rappel_mail" : "rappel_sms", texte, ok: !!par }) }).catch((e) => console.error("journal rappel:", e.message));
  return par;
}
