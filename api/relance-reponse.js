// api/relance-reponse.js (21/12/2026)
// Réponses au SMS de relance à 3 jours (voir _relance-artisan.js).
// GET  ?t=<jeton>            → page relance.html : entreprise, prénom, réponse déjà donnée
// GET  ?t=<jeton>&carte=1    → page carte.html : carte de visite de l'artisan
// POST {t, reponse: "oui"|"non"} → enregistre ; oui = l'artisan est prévenu, non = contact « perdu » + SMS carte de visite
import { sb, envoyerMail, esc, telInter, EMAIL_RMS } from "./_artisan-lib.js";
import { sendSms } from "./_sms.js";
import { smsCarte, prenomDe, lienVitrine, STATUTS_A_RELANCER } from "./_relance-artisan.js";

async function charger(t) {
  if (!/^[A-Za-z0-9_-]{6,20}$/.test(t)) return null;
  const c = (await sb(`artisan_contacts?jeton=eq.${t}&select=id,artisan_id,nom,telephone,commune,travaux,statut,jeton,relance_reponse,relance_creneau,carte_envoyee_at`))?.[0];
  if (!c) return null;
  const a = (await sb(`artisans_clients?id=eq.${c.artisan_id}&select=id,slug,entreprise,contact_nom,telephone,email,adresse,zone,metiers,logo`))?.[0];
  return a ? { c, a } : null;
}

// 26/12/2026 : moment choisi par le prospect pour être rappelé
export const CRENEAUX = { matin: "le matin (8h-12h)", midi: "le midi (12h-14h)", soir: "en fin de journée (17h-19h)", tous: "n'importe quand" };

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  try {
    if (req.method === "GET") {
      const d = await charger(String(req.query.t || ""));
      if (!d) return res.status(404).json({ ok: false });
      const { c, a } = d;
      if (req.query.carte) {
        return res.json({ ok: true, carte: {
          entreprise: a.entreprise, contact: a.contact_nom || "", telephone: a.telephone || "", email: a.email || "",
          adresse: a.adresse || "", zone: a.zone || "", metiers: a.metiers || [],
          logo: /^(https:\/\/|data:image\/(png|jpeg|webp|svg\+xml);base64,)/.test(a.logo || "") ? a.logo : "", vitrine: lienVitrine(a),
        } });
      }
      return res.json({ ok: true, entreprise: a.entreprise, prenom: prenomDe(c.nom), telephone: a.telephone || "", reponse: c.relance_reponse || null, creneau: c.relance_creneau || null });
    }
    if (req.method !== "POST") return res.status(405).end();

    const b = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    if (b.creneau !== undefined) {
      const creneau = Object.hasOwn(CRENEAUX, b.creneau) ? b.creneau : null;
      if (!creneau) return res.status(400).json({ ok: false, erreur: "Créneau invalide." });
      const d = await charger(String(b.t || ""));
      if (!d) return res.status(404).json({ ok: false, erreur: "Lien invalide ou expiré." });
      const { c, a } = d;
      if (c.relance_reponse !== "oui") return res.status(400).json({ ok: false, erreur: "Réponse manquante." });
      if (c.relance_creneau) return res.json({ ok: true }); // un seul choix : l'artisan n'est prévenu qu'une fois
      await sb(`artisan_contacts?id=eq.${c.id}`, { method: "PATCH", prefer: "return=minimal", body: JSON.stringify({ relance_creneau: creneau }) });
      if (a.telephone) await sendSms(telInter(a.telephone), `${c.nom}${c.telephone ? " (" + c.telephone + ")" : ""} préfère un appel ${CRENEAUX[creneau]}.`).catch(() => null);
      return res.json({ ok: true });
    }
    const reponse = b.reponse === "oui" ? "oui" : b.reponse === "non" ? "non" : null;
    if (!reponse) return res.status(400).json({ ok: false, erreur: "Réponse invalide." });
    const d = await charger(String(b.t || ""));
    if (!d) return res.status(404).json({ ok: false, erreur: "Lien invalide ou expiré." });
    const { c, a } = d;
    if (c.relance_reponse === reponse) return res.json({ ok: true }); // double clic : rien ne repart

    const maj = { relance_reponse: reponse, relance_repondu_at: new Date().toISOString() };
    // « Non » : le contact sort de la liste à rappeler (sauf s'il avait déjà avancé : rdv, devis…).
    // « Oui » après un « non » : il redevient « nouveau ».
    if (reponse === "non" && STATUTS_A_RELANCER.includes(c.statut)) maj.statut = "perdu";
    if (reponse === "oui" && c.relance_reponse === "non" && c.statut === "perdu") maj.statut = "nouveau";
    await sb(`artisan_contacts?id=eq.${c.id}`, { method: "PATCH", prefer: "return=minimal", body: JSON.stringify(maj) });

    const tel = c.telephone || "";
    if (reponse === "oui") {
      const sms = `${c.nom}${tel ? " (" + tel + ")" : ""} confirme que son projet est toujours d'actualité${c.travaux ? " : " + c.travaux : ""}${c.commune ? ", " + c.commune : ""}. Rappelez-le vite !`;
      if (a.telephone) await sendSms(telInter(a.telephone), sms).catch(() => null);
      await envoyerMail({ to: EMAIL_RMS, subject: `[${a.entreprise}] Relance : ${c.nom} est toujours intéressé`, html: `<p>${esc(sms)}</p>` }).catch(() => null);
    } else {
      await smsCarte(a, c).catch((e) => console.error("sms carte:", e.message));
      await envoyerMail({ to: EMAIL_RMS, subject: `[${a.entreprise}] Relance : ${c.nom} préfère en rester là`,
        html: `<p>${esc(c.nom)}${tel ? " (" + esc(tel) + ")" : ""} a répondu que son projet n'est plus d'actualité. Contact passé en « perdu », carte de visite envoyée par SMS.</p>` }).catch(() => null);
    }
    return res.json({ ok: true });
  } catch (e) {
    console.error("relance-reponse:", e.message);
    return res.status(500).json({ ok: false, erreur: "Erreur, réessayez dans un instant." });
  }
}
