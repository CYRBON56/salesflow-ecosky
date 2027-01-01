// api/projet-reponse.js (18/12/2026)
// Page « Précisez votre projet » (public/projet.html, lien court skyeco.fr/p/<jeton>)
// envoyée par SMS aux prospects d'un artisan, Facebook et Google (voir _qualification.js).
// GET  ?t=<jeton>  → entreprise, prénom et choix proposés
// POST {t, choix[], autre, delai, commune} → enregistre sur la fiche du contact et prévient l'artisan.
import { sb, mailValide, envoyerMail, esc, telInter, EMAIL_RMS } from "./_artisan-lib.js";
import { sendSms } from "./_sms.js";
import { DELAIS, choixDe } from "./_qualification.js";
import { qualification } from "./_note-contact.js";

async function charger(t) {
  if (!/^[A-Za-z0-9_-]{6,20}$/.test(t)) return null;
  const c = (await sb(`artisan_contacts?jeton=eq.${t}&select=id,artisan_id,nom,telephone,email,statut,relance_reponse,commune,travaux,message,qualif_repondu_at,qualif_choix,qualif_delai`))?.[0];
  if (!c) return null;
  const a = (await sb(`artisans_clients?id=eq.${c.artisan_id}&select=id,entreprise,telephone,email,slug,qualif_choix,metiers`))?.[0];
  return a ? { c, a } : null;
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  try {
    if (req.method === "GET") {
      const d = await charger(String(req.query.t || ""));
      if (!d) return res.status(404).json({ ok: false });
      const prenom = /prospect/i.test(d.c.nom || "") ? "" : String(d.c.nom || "").trim().split(/\s+/)[0];
      return res.json({
        ok: true, entreprise: d.a.entreprise, prenom, choix: choixDe(d.a), delais: DELAIS,
        commune_connue: !!d.c.commune, email_connu: !!d.c.email,
        reponse: d.c.qualif_repondu_at ? { choix: d.c.qualif_choix || [], delai: d.c.qualif_delai } : null,
      });
    }
    if (req.method !== "POST") return res.status(405).end();

    const b = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    const d = await charger(String(b.t || ""));
    if (!d) return res.status(404).json({ ok: false, erreur: "Lien invalide ou expiré." });
    const { c, a } = d;

    const permis = [...choixDe(a), "Autre"];
    const choix = (Array.isArray(b.choix) ? b.choix : []).map(String).filter((x) => permis.includes(x)).slice(0, 10);
    if (!choix.length) return res.status(400).json({ ok: false, erreur: "Cochez au moins un choix." });
    const autre = String(b.autre || "").trim().slice(0, 200);
    const delai = DELAIS.includes(b.delai) ? b.delai : null;
    if (!delai) return res.status(400).json({ ok: false, erreur: "Dites-nous si ce projet est prévu." });
    const commune = !c.commune ? String(b.commune || "").trim().slice(0, 80) || null : null;

    // 29/12/2026 : mail facultatif (les formulaires Facebook ne le demandent pas toujours) ; un mail déjà connu n'est jamais remplacé ici
    const saisi = c.email ? "" : String(b.email || "").trim();
    const email = mailValide(saisi);
    if (saisi && !email) return res.status(400).json({ ok: false, erreur: "Vérifiez votre adresse mail, ou laissez la case vide." });

    const libelles = choix.map((x) => (x === "Autre" && autre ? `Autre : ${autre}` : x));
    const texte = libelles.join(", ");
    const ligne = `Précisé par SMS : ${texte}${delai ? ` (${delai})` : ""}`;
    const message = [String(c.message || "").split("\n").filter((l) => !l.startsWith("Précisé par SMS")).join("\n"), ligne].filter(Boolean).join("\n");

    await sb(`artisan_contacts?id=eq.${c.id}`, {
      method: "PATCH", prefer: "return=minimal",
      body: JSON.stringify({
        travaux: texte, qualif_choix: libelles, qualif_delai: delai, message,
        qualif_repondu_at: new Date().toISOString(),
        ...(commune ? { commune } : {}), ...(email ? { email } : {}),
      }),
    });

    // L'artisan est prévenu à la première réponse, puis seulement si un simple renseignement devient un vrai projet.
    const reel = delai.startsWith("Oui");
    if (!c.qualif_repondu_at || (reel && qualification(c) !== "oui")) {
      const lieu = commune || c.commune;
      const qui = `${c.nom}${c.telephone ? " (" + c.telephone + ")" : ""}`;
      const sms = reel
        ? `Contact qualifié : ${qui} confirme un vrai projet, ${delai.replace(/^Oui, /, "")}. ${texte}${lieu ? ", " + lieu : ""}.${email ? " Mail : " + email : ""} Rappelez-le vite !`
        : `${qui} se renseigne seulement, pas de projet prévu. ${texte}${lieu ? ", " + lieu : ""}.${email ? " Mail : " + email : ""}`;
      if (a.telephone) await sendSms(telInter(a.telephone), sms);
      await envoyerMail({
        to: EMAIL_RMS,
        subject: `[${a.entreprise}] ${reel ? "✅ Contact qualifié" : "Se renseigne seulement"} : ${c.nom}, ${texte}`,
        html: `<p>${esc(sms)}</p>`,
      });
    }
    return res.json({ ok: true, reel });
  } catch (e) {
    console.error("projet-reponse:", e.message);
    return res.status(500).json({ ok: false, erreur: "Erreur, réessayez dans un instant." });
  }
}
