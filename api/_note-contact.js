// api/_note-contact.js (22/12/2026)
// Note chaud / tiède / froid d'un contact, pour savoir qui rappeler en premier.
// Calculée à la volée à partir de ce que la personne a répondu (rien n'est inventé ni gardé en base) :
//   froid : a dit non, n'est pas propriétaire, ou chantier trop loin (rayon de l'artisan + 20 %)
//   chaud : projet proche dans le temps, ou confirmé par SMS
//   froid aussi : a répondu qu'elle se renseigne seulement (01/01/2027)
//   tiède : tout le reste (projet dans l'année, pas encore répondu…)
// Les contacts signés ou perdus n'ont plus de note.
const AVEC_NOTE = ["nouveau", "appelé", "injoignable", "rdv", "devis envoyé"];

const ligne = (message, re) => { const m = String(message || "").match(re); return m ? m[1].trim() : ""; };

export function delaiContact(c) {
  const brut = (c.qualif_delai || ligne(c.message, /^Délai : (.+)$/m)).toLowerCase().replace(/_/g, " ");
  if (!brut) return null;
  if (/renseigne|plus tard|pas press|r[ée]flexion/.test(brut)) return "loin";
  if (/urgent|d[èe]s que|imm[ée]diat|semaine|moins d.?(un|1) mois|ce mois/.test(brut)) return "vite";
  if (/\b1\b.{0,6}\b3\b.{0,3}mois|moins de 3 mois|dans les 3 mois/.test(brut)) return "proche";
  return "loin";
}

// 01/01/2027 : qualifié = la personne a confirmé elle-même un vrai projet, même pour plus tard.
// "oui", "non" (se renseigne seulement, ou préfère en rester là) ou null (pas encore de réponse claire).
// Les réponses d'avant cette date ne comptent pas : « Dès que possible » était coché d'avance sur la page.
export function qualification(c) {
  if (c.relance_reponse === "non") return "non";
  if (c.relance_reponse === "oui") return "oui";
  const d = c.qualif_repondu_at ? String(c.qualif_delai || "") : "";
  return /^oui/i.test(d) ? "oui" : /^non/i.test(d) ? "non" : null;
}

export function noteContact(c, artisan) {
  if (!AVEC_NOTE.includes(c.statut) || c.source === "ajout manuel") return null; // client trouvé par l'artisan : pas de note
  const rayon = Number(artisan?.rayon_km) || 30;
  const km = Number.isFinite(c.distance_km) && c.distance_km >= 0 ? c.distance_km : null;
  const proprio = ligne(c.message, /^Propriétaire : (.+)$/m).toLowerCase();
  const zone = ligne(c.message, /^Dans la zone : (.+)$/m).toLowerCase();
  const delai = delaiContact(c);

  const froid = [];
  if (c.relance_reponse === "non") froid.push("préfère en rester là");
  else if (qualification(c) === "non") froid.push("se renseigne seulement, pas de projet prévu");
  if (/^non/.test(proprio)) froid.push("pas propriétaire");
  if (km !== null ? km > rayon * 1.2 : /^non/.test(zone)) froid.push(km !== null ? `trop loin (${km} km)` : "hors de votre zone");
  if (froid.length) return { niveau: "froid", raisons: froid };

  const plus = [];
  if (c.relance_reponse === "oui") plus.push("projet confirmé par SMS");
  if (delai === "vite") plus.push("veut faire vite");
  if (delai === "proche") plus.push("projet d'ici 1 à 3 mois");
  const repondu = !!c.qualif_repondu_at;
  const annee = /ann[ée]e/i.test(c.qualif_delai || "");
  if (annee) plus.push("projet prévu dans l'année");
  if (repondu) plus.push("a répondu au SMS");
  if (/^oui/.test(proprio)) plus.push("propriétaire");
  if (km !== null && km <= rayon) plus.push(km ? `à ${km} km` : "dans votre commune");

  const chaud = c.relance_reponse === "oui" || delai === "vite" || (delai === "proche" && (repondu || /^oui/.test(proprio)));
  if (chaud) return { niveau: "chaud", raisons: plus };
  if (delai === "loin" && !annee) plus.unshift("pas pressé, se renseigne");
  if (km !== null && km > rayon) plus.push(`un peu loin (${km} km)`);
  if (!delai) plus.push("délai pas encore connu");
  return { niveau: "tiède", raisons: plus };
}
