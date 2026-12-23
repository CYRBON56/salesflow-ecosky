// api/dashboard-data.js
// Toutes les LECTURES du dashboard (leads, réglages, clics pub, conversations
// WhatsApp) passent désormais par ici, avec la clé service_role côté serveur.
// Avant, le navigateur lisait ces tables directement avec la clé publique
// Supabase, visible dans le code du site : n'importe qui pouvait donc lire
// les données clients. Cette route est protégée par le mot de passe du
// dashboard (voir middleware.js) et refuse de répondre si ce mot de passe
// n'est pas configuré.

import { refuserSansSession } from "./_garde.js";
import { autresDemandes } from "./_admin-sources.js";

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY;

async function sb(path) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    headers: {
      apikey: SUPABASE_SERVICE_KEY,
      Authorization: `Bearer ${SUPABASE_SERVICE_KEY}`,
    },
  });
  if (!res.ok) throw new Error(`Supabase error ${res.status}: ${await res.text()}`);
  return res.json();
}

const safe = (p) => p.catch(() => []);

export default async function handler(req, res) {
  if (refuserSansSession(req, res)) return;
  if (req.method !== "GET") return res.status(405).send("Method not allowed");
  if (!process.env.DASHBOARD_PASSWORD) {
    return res.status(503).json({ error: "DASHBOARD_PASSWORD non configuré sur Vercel." });
  }
  res.setHeader("Cache-Control", "no-store");
  const view = req.query.view || "main";

  try {
    if (view === "main") {
      const [leads, settings, clicks] = await Promise.all([
        sb("leads?select=*&order=created_at.desc"),
        safe(sb("settings?select=*&id=eq.1")),
        safe(sb("web_clicks?select=*&order=created_at.desc&limit=200")),
      ]);
      return res.status(200).json({ leads, settings: settings[0] || null, clicks });
    }

    if (view === "mobile") {
      const nowIso = encodeURIComponent(new Date().toISOString());
      const [clicks, devis, callbacks, rdv] = await Promise.all([
        sb("web_clicks?select=*&order=created_at.desc&limit=50"),
        sb("leads?select=*&estimation_pdf_url=not.is.null&order=created_at.desc&limit=30"),
        sb("leads?select=*&callback_demande=eq.true&order=callback_demande_le.desc"),
        sb(`leads?select=*&rdv_date=not.is.null&rdv_date=gte.${nowIso}&order=rdv_date.asc`),
      ]);
      return res.status(200).json({ clicks, devis, callbacks, rdv });
    }

    // Appli mobile "Demandes" : toutes les demandes de devis non archivées
    // + les devis rattachés (le téléphone fait la jointure).
    if (view === "demandes") {
      const [leads, devis, autres] = await Promise.all([
        sb("leads?select=*&archive=not.is.true&order=created_at.desc&limit=300"),
        safe(sb("devis?select=id,lead_id,numero,pdf_url,pdf_signe_url,montant_ttc,statut,type_document,created_at,envoye_email_at,envoye_sms_at,date_signature&archive=not.is.true&order=created_at.desc&limit=500")),
        // Toutes les autres applis (25/11/2026) : skyeco.fr, secrétaire, MAP, Contact Chantier…
        autresDemandes().catch(() => []),
      ]);
      // 15/12/2026 : on marque les prospects (Meta « assistant-pro »…) qui ont
      // démarré leur essai gratuit de 7 jours (jointure téléphone ou mail).
      const comptes = await safe(sb("map_comptes?select=siret,email,etat,cree_le,essai_fin,abonnement_statut,offert"));
      const n9 = (t) => String(t || "").replace(/\D/g, "").slice(-9);
      const parTel = {}, parMail = {};
      for (const c of comptes || []) {
        if (c.offert) continue;
        const co = (c.etat && c.etat.co) || {};
        const debut = (c.etat && c.etat.started) || c.cree_le;
        const info = {
          debut,
          fin: c.essai_fin || (debut ? new Date(new Date(debut).getTime() + 7 * 86400000).toISOString() : null),
          abonne: c.abonnement_statut === "active",
        };
        if (n9(co.tel).length === 9) parTel[n9(co.tel)] = info;
        for (const m of [co.mail, c.email]) if (m) parMail[String(m).toLowerCase().trim()] = info;
      }
      // 15/12/2026 : RDV pris par le prospect sur skyeco.fr/rdv (table skyeco_rdv)
      const rdvs = await safe(sb("skyeco_rdv?select=lead_id,telephone,debut,statut,message&order=debut.asc&limit=500"));
      const rdvParLead = {}, rdvParTel = {};
      for (const r of rdvs || []) {
        if (/annul/i.test(r.statut || "")) continue;
        if (r.lead_id) rdvParLead[r.lead_id] = r;
        if (n9(r.telephone).length === 9) rdvParTel[n9(r.telephone)] = r;
      }
      for (const l of leads) {
        const rv = rdvParLead[l.id] || (n9(l.telephone).length === 9 && rdvParTel[n9(l.telephone)]);
        if (rv) l.rdv_skyeco = { debut: rv.debut, statut: rv.statut, message: rv.message };
        const e = (n9(l.telephone).length === 9 && parTel[n9(l.telephone)]) || (l.email && parMail[String(l.email).toLowerCase().trim()]);
        if (e) l.essai = e;
      }
      return res.status(200).json({ leads, devis, autres });
    }

    if (view === "whatsapp") {
      const phone = encodeURIComponent(String(req.query.phone || ""));
      if (!phone) return res.status(400).json({ error: "phone requis" });
      const [conv, messages] = await Promise.all([
        sb(`wa_conversations?select=*&phone=eq.${phone}&limit=1`),
        sb(`wa_messages?select=*&phone=eq.${phone}&order=created_at.asc`),
      ]);
      return res.status(200).json({ conversation: conv[0] || null, messages });
    }

    return res.status(400).json({ error: "view inconnue" });
  } catch (e) {
    return res.status(500).json({ error: "Erreur de lecture" });
  }
}
