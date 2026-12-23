// api/pac-admin.js (04/12/2026) — écran /pac.html (protégé par mot de passe, middleware.js)
// Chauffage Morbihan : liste des demandes, installateurs les plus proches, et bouton
// « Proposer » qui envoie la demande (sans les coordonnées du client) à 3 installateurs.
// Rien ne part sans un clic de Cyrille sur ce bouton.
import { refuserSansSession } from "./_garde.js";
import {
  sb, suggestions, smsProposition, mailProposition, envoyerMail, envoyerSms,
  toE164, estMobile, nouveauJeton, PRIX_CLIENT_HT,
} from "./_pac-lib.js";

const STATUTS = ["verifie", "qualifie", "curieux", "propose", "attribue", "perdu", "annule", "hors_zone"];

export default async function handler(req, res) {
  if (refuserSansSession(req, res)) return;
  const action = (req.query && req.query.action) || (req.body && req.body.action);
  const b = req.body || {};
  try {
    if (action === "liste") {
      const demandes = await sb("pac_demandes?order=created_at.desc&limit=200&select=id,created_at,prenom,nom,telephone,email,commune,code_postal,logement,proprietaire,chauffage_actuel,surface,profil_revenus,aide_mpr,delai_projet,statut,temperature,fiche,source,installateur_id,notes");
      const props = await sb("pac_propositions?order=created_at.desc&limit=1000&select=id,demande_id,installateur_id,canal,envoye_at,envoi_ok,reponse,reponse_at,attribue,offert,prix,paye,installateur:pac_installateurs(nom,commune,telephone)");
      const nbInst = await sb("pac_installateurs?stop=eq.false&select=id");
      return res.status(200).json({ demandes, propositions: props, nb_installateurs: nbInst.length, prix: PRIX_CLIENT_HT });
    }

    if (action === "suggestions") {
      const d = (await sb(`pac_demandes?id=eq.${encodeURIComponent(req.query.id)}&select=*`))[0];
      if (!d) return res.status(404).json({ erreur: "Demande introuvable" });
      return res.status(200).json({ suggestions: await suggestions(d, 10) });
    }

    if (action === "installateurs") {
      return res.status(200).json({ installateurs: await sb("pac_installateurs?order=nb_acceptes.desc,nom.asc&select=id,nom,telephone,email,commune,code_postal,formule,stop,nb_proposes,nb_acceptes,notes") });
    }

    if (req.method !== "POST") return res.status(405).json({ erreur: "POST" });

    if (action === "proposer") {
      const ids = Array.isArray(b.installateurs) ? b.installateurs.slice(0, 3) : [];
      if (!b.demande_id || !ids.length) return res.status(400).json({ erreur: "Choisissez 1 à 3 installateurs" });
      const d = (await sb(`pac_demandes?id=eq.${encodeURIComponent(b.demande_id)}&select=*`))[0];
      if (!d) return res.status(404).json({ erreur: "Demande introuvable" });
      if (d.installateur_id) return res.status(400).json({ erreur: "Ce client est déjà attribué" });
      if (["annule", "perdu", "hors_zone"].includes(d.statut)) return res.status(400).json({ erreur: "Demande annulée ou hors zone" });
      const insts = await sb(`pac_installateurs?id=in.(${ids.join(",")})&stop=eq.false&select=*`);
      const resultats = [];
      for (const inst of insts) {
        const p = {
          demande_id: d.id, installateur_id: inst.id, jeton: nouveauJeton(),
          offert: (inst.nb_acceptes || 0) === 0, prix: (inst.nb_acceptes || 0) === 0 ? 0 : PRIX_CLIENT_HT,
        };
        const tel = toE164(inst.telephone);
        let canal = null, ok = false;
        if (estMobile(tel)) { canal = "sms"; ok = await envoyerSms(tel, smsProposition(d, p)); }
        if (!ok && inst.email) { canal = "email"; const m = mailProposition(d, p, inst); ok = await envoyerMail(inst.email, m.sujet, m.html); }
        await sb("pac_propositions?on_conflict=demande_id,installateur_id", {
          method: "POST", prefer: "resolution=merge-duplicates,return=minimal",
          body: JSON.stringify({ ...p, canal, envoye_at: new Date().toISOString(), envoi_ok: ok }),
        });
        await sb(`pac_installateurs?id=eq.${inst.id}`, { method: "PATCH", prefer: "return=minimal", body: JSON.stringify({ nb_proposes: (inst.nb_proposes || 0) + 1 }) });
        resultats.push({ nom: inst.nom, canal, ok });
      }
      await sb(`pac_demandes?id=eq.${d.id}`, { method: "PATCH", prefer: "return=minimal", body: JSON.stringify({ statut: "propose", updated_at: new Date().toISOString() }) });
      return res.status(200).json({ ok: true, resultats });
    }

    if (action === "maj_demande") {
      const champs = {};
      if (b.statut && STATUTS.includes(b.statut)) champs.statut = b.statut;
      if (typeof b.notes === "string") champs.notes = b.notes.slice(0, 2000);
      champs.updated_at = new Date().toISOString();
      await sb(`pac_demandes?id=eq.${encodeURIComponent(b.id)}`, { method: "PATCH", prefer: "return=minimal", body: JSON.stringify(champs) });
      return res.status(200).json({ ok: true });
    }

    if (action === "maj_installateur") {
      const champs = {};
      if (typeof b.stop === "boolean") champs.stop = b.stop;
      if (["", "unite", "abonnement"].includes(b.formule)) champs.formule = b.formule || null;
      if (typeof b.telephone === "string") champs.telephone = b.telephone.slice(0, 30);
      if (typeof b.notes === "string") champs.notes = b.notes.slice(0, 2000);
      await sb(`pac_installateurs?id=eq.${encodeURIComponent(b.id)}`, { method: "PATCH", prefer: "return=minimal", body: JSON.stringify(champs) });
      return res.status(200).json({ ok: true });
    }

    if (action === "paye") {
      await sb(`pac_propositions?id=eq.${encodeURIComponent(b.id)}`, { method: "PATCH", prefer: "return=minimal", body: JSON.stringify({ paye: !!b.paye }) });
      return res.status(200).json({ ok: true });
    }

    return res.status(400).json({ erreur: "Action inconnue" });
  } catch (e) {
    console.error("pac-admin:", e.message);
    return res.status(500).json({ erreur: e.message });
  }
}
