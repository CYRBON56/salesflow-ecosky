// api/_suivi-appels.js (29/12/2026)
// Suivi des appels de l'artisan : chaque appel lancé depuis l'appli, son résultat, une note et la date de rappel.
// Tout est gardé dans artisan_messages (types « appel_lance », « appel », « note », « statut »), à côté des SMS.
import { sb } from "./_artisan-lib.js";

export const RESULTATS = {
  rdv: "📅 Rendez-vous pris",
  interesse: "👍 Intéressé, à rappeler",
  plus_tard: "⏳ Intéressé, mais pas tout de suite",
  absent: "📵 Pas de réponse",
  non: "❌ Pas intéressé ou faux numéro",
};
export const TYPES_SUIVI = ["appel_lance", "appel", "note", "statut"];
const FENETRE = 3 * 3600000; // un résultat complète l'appel lancé dans les 3 dernières heures

export const jourParis = (d = new Date()) => new Intl.DateTimeFormat("fr-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);

// Le statut avance, mais un devis envoyé ou signé n'est jamais effacé par un appel.
export function statutApres(resultat, actuel) {
  if (actuel === "signé") return actuel;
  if (resultat === "non") return "perdu";
  if (actuel === "devis envoyé") return actuel;
  if (resultat === "rdv") return "rdv";
  if (resultat === "absent") return ["nouveau", "injoignable"].includes(actuel) ? "injoignable" : actuel;
  if (resultat === "interesse" || resultat === "plus_tard") return actuel === "rdv" ? "rdv" : "appelé";
  return actuel;
}

export function dateRappel(v, maintenant = new Date()) {
  const s = String(v || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s)) || new Date(s).toISOString().slice(0, 10) !== s) return null;
  return s >= jourParis(maintenant) && s <= jourParis(new Date(maintenant.getTime() + 730 * 86400000)) ? s : null;
}

export const journal = (artisan, contactId, type, texte) => sb("artisan_messages", { method: "POST", prefer: "return=minimal",
  body: JSON.stringify({ artisan_id: artisan.id, contact_id: contactId, type, texte: texte + (artisan._acces_maitre ? " (par Skyeco)" : ""), ok: true }) });

export async function suiviAppel(artisan, b) {
  const id = String(b.contact_id || "");
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { code: 400, corps: { ok: false, erreur: "Contact introuvable." } };
  const ou = `artisan_contacts?id=eq.${id}&artisan_id=eq.${artisan.id}`;
  const c = (await sb(`${ou}&select=id,statut`))?.[0];
  if (!c) return { code: 404, corps: { ok: false, erreur: "Contact introuvable." } };
  const recent = async () => (await sb(`artisan_messages?contact_id=eq.${id}&artisan_id=eq.${artisan.id}&type=eq.appel_lance&created_at=gte.${new Date(Date.now() - FENETRE).toISOString()}&order=created_at.desc&limit=1&select=id,created_at`))?.[0];

  if (b.action === "appel_lance") {
    const r = await recent();
    if (!r || Date.now() - new Date(r.created_at).getTime() > 2 * 60000) await journal(artisan, id, "appel_lance", "Appel lancé"); // double appui : une seule ligne
    return { code: 200, corps: { ok: true } };
  }
  if (b.action === "appel_annuler") {
    const r = await recent();
    if (r) await sb(`artisan_messages?id=eq.${r.id}`, { method: "DELETE", prefer: "return=minimal" });
    return { code: 200, corps: { ok: true } };
  }

  // appel_noter : résultat et / ou petite note
  const resultat = Object.hasOwn(RESULTATS, b.resultat || "") ? b.resultat : null;
  const note = String(b.note || "").trim().slice(0, 1000);
  if (!resultat && !note) return { code: 400, corps: { ok: false, erreur: "Choisissez une réponse ou écrivez une note." } };
  if (!resultat) {
    await journal(artisan, id, "note", note);
    return { code: 200, corps: { ok: true, maj: {} } };
  }
  const texte = RESULTATS[resultat] + (note ? `\n${note}` : "") + (artisan._acces_maitre ? " (par Skyeco)" : "");
  const r = await recent();
  if (r) await sb(`artisan_messages?id=eq.${r.id}`, { method: "PATCH", prefer: "return=minimal", body: JSON.stringify({ type: "appel", texte }) });
  else await journal({ id: artisan.id }, id, "appel", texte);
  const statut = statutApres(resultat, c.statut);
  const maj = { statut, dernier_appel: resultat, dernier_appel_le: r ? r.created_at : new Date().toISOString(),
    rappel_prevu_le: resultat === "non" || statut === "signé" ? null : dateRappel(b.rappel) };
  await sb(ou, { method: "PATCH", prefer: "return=minimal", body: JSON.stringify(maj) });
  return { code: 200, corps: { ok: true, maj } };
}
