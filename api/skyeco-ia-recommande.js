// api/skyeco-ia-recommande.js (17/12/2026)
// Envoie la lettre d'une commande Skyeco IA en Lettre Recommandée en Ligne (La Poste).
//
//   GET/POST /api/skyeco-ia-recommande?token=<admin_token>&commande=<id ou ref>
//       -> envoie la commande (refusé si elle n'est pas payée)
//   ...&test=1           -> recette uniquement : envoie même non payée, sans toucher au statut
//   ...&serie=10         -> recette uniquement : 10 commandes de test d'affilée + consultation
//                           (La Poste exige 75 requêtes de test avant la production)
//   ...&etat=1           -> consulte le statut La Poste de la commande déjà envoyée
//
// Le jeton admin est celui de skyeco_ia_config (clé admin_token).

import { adressePostale, commanderRecommande, etatRecommande } from "./_laposte.js";
import { lettreEnPdf } from "./_lettre-pdf.js";

const U = process.env.SUPABASE_URL;
const K = process.env.SUPABASE_SERVICE_KEY;
const RECETTE = (process.env.LAPOSTE_ENV || "recette").toLowerCase() !== "production";

async function sb(path, opts = {}) {
  const r = await fetch(`${U}/rest/v1/${path}`, {
    ...opts,
    headers: { apikey: K, Authorization: `Bearer ${K}`, "Content-Type": "application/json", ...(opts.headers || {}) },
  });
  if (!r.ok) throw new Error(`Supabase ${r.status} ${await r.text()}`);
  return r.status === 204 ? null : r.json();
}

async function jetonAdmin() {
  const l = await sb("skyeco_ia_config?k=eq.admin_token&select=v");
  const v = l?.[0]?.v;
  return typeof v === "string" ? v : v?.token || String(v ?? "");
}

function egal(a, b) {
  a = String(a || ""); b = String(b || "");
  if (!a || a.length !== b.length) return false;
  let x = 0;
  for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return x === 0;
}

async function chargerCommande(c) {
  const champ = /^[0-9a-f-]{36}$/i.test(c) ? "id" : "ref";
  const l = await sb(`skyeco_ia_commandes?${champ}=eq.${encodeURIComponent(c)}&select=*`);
  return l?.[0] || null;
}

async function envoyer(cmd, { test }) {
  const exp = adressePostale(cmd.expediteur?.nom, cmd.expediteur?.adresse);
  const dest = adressePostale(cmd.destinataire?.nom, cmd.destinataire?.adresse);
  const manque = [...exp.manque.map((m) => `expéditeur : ${m}`), ...dest.manque.map((m) => `destinataire : ${m}`)];
  if (manque.length) return { ok: false, erreur: `Adresse incomplète (${manque.join(", ")})` };

  const pdf = await lettreEnPdf({
    expediteur: cmd.expediteur, destinataire: cmd.destinataire, objet: cmd.objet, corps: cmd.lettre,
  });
  const res = await commanderRecommande({
    pdfBase64: pdf,
    nomDocument: cmd.objet || "Courrier",
    expediteur: exp.adresse,
    destinataire: dest.adresse,
    emailExpediteur: cmd.email || "contact@skyeco.fr",
    avecAR: true,
    reference: cmd.ref || "",
    commandeId: cmd.id,
  });

  const laposte = { ...res, envoye_le: new Date().toISOString(), test: Boolean(test) };
  const maj = test ? { laposte } : { laposte, suivi: res.numero_suivi, statut: "envoye", updated_at: new Date().toISOString() };
  // En test on n'écrase pas une vraie commande déjà envoyée
  if (!(test && cmd.laposte && !cmd.laposte.test)) {
    await sb(`skyeco_ia_commandes?id=eq.${cmd.id}`, { method: "PATCH", body: JSON.stringify(maj), headers: { Prefer: "return=minimal" } });
  }
  return { ok: true, ...res };
}

export default async function handler(req, res) {
  const q = { ...(req.query || {}), ...(typeof req.body === "object" && req.body ? req.body : {}) };
  try {
    if (!egal(q.token, await jetonAdmin())) return res.status(401).json({ ok: false, erreur: "non autorisé" });
    const test = q.test === "1" || q.test === true;
    const serie = Math.min(25, Math.max(0, Number(q.serie) || 0));
    if ((test || serie) && !RECETTE) return res.status(400).json({ ok: false, erreur: "test/serie réservés à la recette" });

    const cmd = await chargerCommande(String(q.commande || ""));
    if (!cmd) return res.status(404).json({ ok: false, erreur: "commande introuvable" });

    if (q.etat) {
      if (!cmd.laposte?.order_id) return res.status(400).json({ ok: false, erreur: "commande pas encore envoyée" });
      return res.status(200).json({ ok: true, ref: cmd.ref, ...(await etatRecommande(cmd.laposte.order_id, cmd.id)) });
    }

    if (serie) {
      const resultats = [];
      for (let i = 0; i < serie; i++) {
        try {
          const r = await envoyer(cmd, { test: true });
          if (r.ok) { try { r.etat = (await etatRecommande(r.order_id, cmd.id)).statut; } catch (e) { r.etat = String(e.message); } }
          resultats.push(r);
        } catch (e) { resultats.push({ ok: false, erreur: String(e.message || e) }); }
      }
      return res.status(200).json({ ok: true, envoyes: resultats.filter((r) => r.ok).length, resultats });
    }

    if (!test) {
      if (cmd.laposte?.order_id && !cmd.laposte.test) return res.status(409).json({ ok: false, erreur: "déjà envoyée", laposte: cmd.laposte });
      if (["attente_paiement", "annulee", "annule"].includes(cmd.statut)) {
        return res.status(402).json({ ok: false, erreur: `commande non payée (statut ${cmd.statut})` });
      }
    }
    const r = await envoyer(cmd, { test });
    return res.status(r.ok ? 200 : 400).json({ ref: cmd.ref, environnement: RECETTE ? "recette" : "production", ...r });
  } catch (e) {
    console.error("skyeco-ia-recommande", e);
    return res.status(500).json({ ok: false, erreur: String(e.message || e) });
  }
}
