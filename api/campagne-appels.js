// api/campagne-appels.js (03/12/2026)
// API de l'écran /appels.html (protégée par le mot de passe du tableau de bord, voir middleware.js).
//
// GET  ?vue=campagnes                     → campagnes + statistiques + numéros Twilio
// GET  ?vue=appels&campagne=ID[&statut=]  → numéros d'une campagne (300 max)
// GET  ?vue=detail&appel=ID               → conversation complète d'un appel
// POST { action: "creer", nom, agent, numero_depart, simultanes, plages, jours, max_par_jour, max_tentatives, delai_rappel_heures, arret_auto_apres }
// POST { action: "modifier", id, ...mêmes champs }
// POST { action: "statut", id, statut: "active" | "pause" }   (active → les appels partent tout de suite)
// POST { action: "importer", id, texte }                       (une ligne par numéro : tel;entreprise;métier;commune)
// POST { action: "importer_base", id, famille, departement, nombre, mobiles }  (depuis prospects_paysagiste)
// POST { action: "remettre", appel }                           (re-mettre un numéro dans la file)
// POST { action: "opposition", telephone }                     (ne plus jamais appeler)
// POST { action: "supprimer", id }                             (supprime une campagne et ses numéros)
// POST { action: "tick" }                                      (fait avancer les campagnes actives)

import { refuserSansSession } from "./_garde.js";
import { sb, toE164, stats, avancerCampagne, avancerToutes, baseUrl, NUMEROS_AGENTS } from "./_appels-lib.js";

const CHAMPS = ["nom", "agent", "numero_depart", "simultanes", "plages", "jours", "max_par_jour", "max_tentatives", "delai_rappel_heures", "arret_auto_apres"];

function nettoyer(body) {
  const o = {};
  for (const k of CHAMPS) if (body[k] !== undefined && body[k] !== "") o[k] = body[k];
  for (const k of ["simultanes", "max_par_jour", "max_tentatives", "delai_rappel_heures", "arret_auto_apres"]) {
    if (o[k] !== undefined) o[k] = Math.max(0, parseInt(o[k], 10) || 0);
  }
  if (o.simultanes !== undefined) o.simultanes = Math.min(Math.max(o.simultanes, 1), 5);
  if (o.agent && !["lea", "camille", "hugo", "simon"].includes(o.agent)) o.agent = "lea";
  if (o.numero_depart) o.numero_depart = toE164(o.numero_depart) || o.numero_depart;
  // Un numéro « Léa » ne peut servir qu'à une campagne de Léa (et pareil pour Camille)
  const n = o.numero_depart && NUMEROS_AGENTS[o.numero_depart];
  if (n) o.agent = n.agent;
  return o;
}

export default async function handler(req, res) {
  if (refuserSansSession(req, res)) return;
  try {
    if (req.method === "GET") {
      const q = req.query || {};
      if (q.vue === "appels") {
        const filtre = q.statut ? `&statut=eq.${encodeURIComponent(q.statut)}` : "";
        const rows = await sb(`appels_sortants?campagne_id=eq.${encodeURIComponent(q.campagne)}${filtre}&select=id,telephone,entreprise,metier,commune,statut,tentatives,dernier_appel_at,prochain_appel_at,duree,resume,fiche&order=dernier_appel_at.desc.nullslast,created_at.asc&limit=300`);
        return res.status(200).json({ appels: rows });
      }
      if (q.vue === "detail") {
        const rows = await sb(`appels_sortants?id=eq.${encodeURIComponent(q.appel)}&select=*`);
        return res.status(200).json({ appel: rows[0] || null });
      }
      const campagnes = await sb("campagnes_appels?select=*&order=created_at.desc");
      for (const c of campagnes) c.stats = await stats(c.id);
      const numeros = Object.entries(NUMEROS_AGENTS).map(([numero, v]) => ({ numero, nom: v.nom, agent: v.agent }));
      return res.status(200).json({ campagnes, numeros });
    }

    if (req.method !== "POST") return res.status(405).json({ erreur: "GET ou POST" });
    const b = req.body || {};
    const base = baseUrl(req);

    switch (b.action) {
      case "creer": {
        const o = nettoyer(b);
        if (!o.nom) return res.status(400).json({ erreur: "Nom de campagne requis" });
        if (!o.numero_depart || !NUMEROS_AGENTS[o.numero_depart]) return res.status(400).json({ erreur: "Choisissez le numéro qui appelle (Léa 1 à 5 ou Camille 1 à 5)" });
        o.statut = "pause";
        const r = await sb("campagnes_appels", { method: "POST", body: JSON.stringify(o) });
        return res.status(200).json({ campagne: r[0] });
      }
      case "modifier": {
        const o = nettoyer(b);
        await sb(`campagnes_appels?id=eq.${b.id}`, { method: "PATCH", prefer: "return=minimal", body: JSON.stringify(o) });
        return res.status(200).json({ ok: true });
      }
      case "statut": {
        const statut = b.statut === "active" ? "active" : "pause";
        const r = await sb(`campagnes_appels?id=eq.${b.id}`, { method: "PATCH", body: JSON.stringify({ statut }) });
        let resultat = null;
        if (statut === "active" && r[0]) resultat = await avancerCampagne(r[0], base);
        return res.status(200).json({ ok: true, resultat });
      }
      case "importer": {
        const lignes = String(b.texte || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        const vus = new Set();
        const rows = [];
        let rejetes = 0;
        for (const l of lignes) {
          const sep = /[;\t]/.test(l) ? /[;\t]/ : ",";
          const [tel, entreprise, metier, commune] = l.split(sep).map((x) => (x || "").trim());
          const e164 = toE164(tel);
          if (!e164 || vus.has(e164)) { rejetes++; continue; }
          vus.add(e164);
          rows.push({ campagne_id: b.id, telephone: e164, entreprise: entreprise || null, metier: metier || null, commune: commune || null });
        }
        let ajoutes = 0;
        for (let i = 0; i < rows.length; i += 500) {
          const r = await sb("appels_sortants?on_conflict=campagne_id,telephone", {
            method: "POST", prefer: "resolution=ignore-duplicates,return=representation",
            body: JSON.stringify(rows.slice(i, i + 500)),
          });
          ajoutes += (r || []).length;
        }
        return res.status(200).json({ ajoutes, rejetes, deja_presents: rows.length - ajoutes });
      }
      case "importer_base": {
        const r = await sb("rpc/campagne_importer_base", {
          method: "POST",
          body: JSON.stringify({ p_campagne: b.id, p_famille: b.famille || null, p_departement: b.departement || null, p_nombre: parseInt(b.nombre, 10) || 50, p_mobiles: !!b.mobiles }),
        });
        return res.status(200).json({ ajoutes: r });
      }
      case "remettre": {
        await sb(`appels_sortants?id=eq.${b.appel}`, { method: "PATCH", prefer: "return=minimal", body: JSON.stringify({ statut: "a_appeler", tentatives: 0, prochain_appel_at: null, notifie: false }) });
        return res.status(200).json({ ok: true });
      }
      case "opposition": {
        const tel = toE164(b.telephone);
        if (!tel) return res.status(400).json({ erreur: "Numéro invalide" });
        await sb("appels_opposition?on_conflict=telephone", { method: "POST", prefer: "resolution=ignore-duplicates,return=minimal", body: JSON.stringify({ telephone: tel, raison: b.raison || "Ajouté à la main" }) });
        await sb(`appels_sortants?telephone=eq.${encodeURIComponent(tel)}&statut=in.(a_appeler,pas_de_reponse,occupe,messagerie)`, { method: "PATCH", prefer: "return=minimal", body: JSON.stringify({ statut: "stop" }) });
        return res.status(200).json({ ok: true });
      }
      case "supprimer": {
        await sb(`campagnes_appels?id=eq.${b.id}`, { method: "DELETE", prefer: "return=minimal" });
        return res.status(200).json({ ok: true });
      }
      case "tick": {
        return res.status(200).json({ resultats: await avancerToutes(base) });
      }
      default:
        return res.status(400).json({ erreur: "action inconnue" });
    }
  } catch (e) {
    console.error("campagne-appels:", e.message);
    return res.status(500).json({ erreur: e.message });
  }
}
