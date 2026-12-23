// api/campagnes-data.js — onglet « Mes campagnes » (02/12/2026)
// Chiffres Meta Ads + Google Ads par campagne (via Windsor.ai, même clé que
// l'agent pub du lundi) + vrais prospects reçus dans SalesFlow sur la période.
// Protégé par le mot de passe du dashboard (middleware.js).
// GET /api/campagnes-data?periode=aujourdhui|7j|30j

import { refuserSansSession } from "./_garde.js";
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_KEY;
const WINDSOR_API_KEY = process.env.WINDSOR_API_KEY;

const SOURCES = {
  meta: {
    connector: "facebook",
    fields: ["date", "campaign", "campaign_effective_status", "spend", "impressions", "reach", "link_clicks", "actions_lead", "video_p50_watched_actions_video_view"],
  },
  google: {
    connector: "google_ads",
    fields: ["date", "campaign", "campaign_status", "spend", "impressions", "clicks", "conversions"],
  },
};

const num = (v) => (v == null || v === "" ? 0 : Number(v) || 0);
const jour = (d) => d.toISOString().slice(0, 10);

async function windsor(connector, fields, from, to) {
  const url = `https://connectors.windsor.ai/${connector}?api_key=${encodeURIComponent(WINDSOR_API_KEY)}&date_from=${from}&date_to=${to}&fields=${fields.join(",")}`;
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Windsor ${connector} ${r.status}`);
  const j = await r.json();
  return Array.isArray(j) ? j : j.data || [];
}

async function sb(path) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { headers: { apikey: SUPABASE_SERVICE_KEY, Authorization: `Bearer ${SUPABASE_SERVICE_KEY}` } });
  if (!r.ok) throw new Error(`Supabase ${r.status}`);
  return r.json();
}

export default async function handler(req, res) {
  if (refuserSansSession(req, res)) return;
  if (req.method !== "GET") return res.status(405).send("Méthode non autorisée");
  if (!WINDSOR_API_KEY) return res.status(500).json({ erreur: "WINDSOR_API_KEY manquante sur Vercel" });
  const periode = ["aujourdhui", "7j", "30j"].includes(req.query.periode) ? req.query.periode : "7j";
  const nbJours = periode === "aujourdhui" ? 0 : periode === "7j" ? 6 : 29;
  const fin = new Date();
  const debut = new Date(Date.now() - nbJours * 86400000);
  const from = jour(debut), to = jour(fin);

  const campagnes = {};
  const erreurs = [];
  for (const [plateforme, src] of Object.entries(SOURCES)) {
    try {
      const lignes = await windsor(src.connector, src.fields, from, to);
      for (const l of lignes) {
        const nom = l.campaign || "(sans nom)";
        const cle = `${plateforme}|${nom}`;
        const c = (campagnes[cle] ??= { plateforme, nom, statut: null, depense: 0, impressions: 0, portee: 0, clics: 0, leads_plateforme: 0, vues_50: 0, prospects_salesflow: 0 });
        c.statut = l.campaign_effective_status || l.campaign_status || c.statut;
        c.depense += num(l.spend);
        c.impressions += num(l.impressions);
        c.portee += num(l.reach);
        c.clics += num(plateforme === "meta" ? l.link_clicks : l.clicks);
        c.leads_plateforme += num(plateforme === "meta" ? l.actions_lead : l.conversions);
        c.vues_50 += num(l.video_p50_watched_actions_video_view);
      }
    } catch (e) {
      erreurs.push(`${plateforme === "meta" ? "Meta" : "Google Ads"} : ${e.message}`);
    }
  }

  // Vrais prospects reçus dans SalesFlow sur la période, rattachés par nom de campagne
  let prospects = [];
  try {
    prospects = await sb(`leads?created_at=gte.${from}T00:00:00&select=id,canal,source,utm_campaign,created_at&order=created_at.desc&limit=2000`);
  } catch (e) {
    erreurs.push(`SalesFlow : ${e.message}`);
  }
  const sansCampagne = {};
  for (const p of prospects) {
    const camp = p.utm_campaign && Object.values(campagnes).find((c) => c.nom === p.utm_campaign);
    if (camp) camp.prospects_salesflow++;
    else {
      const k = p.canal || p.source || "Autre";
      sansCampagne[k] = (sansCampagne[k] || 0) + 1;
    }
  }

  const liste = Object.values(campagnes)
    .filter((c) => c.depense > 0 || c.impressions > 0 || c.prospects_salesflow > 0)
    .map((c) => {
      const contacts = Math.max(c.prospects_salesflow, c.leads_plateforme);
      return {
        ...c,
        depense: Math.round(c.depense * 100) / 100,
        cpc: c.clics ? Math.round((c.depense / c.clics) * 100) / 100 : null,
        cout_par_prospect: contacts ? Math.round((c.depense / contacts) * 100) / 100 : null,
      };
    })
    .sort((a, b) => b.depense - a.depense);

  const total = liste.reduce((t, c) => ({ depense: t.depense + c.depense, clics: t.clics + c.clics, prospects: t.prospects + Math.max(c.prospects_salesflow, c.leads_plateforme) }), { depense: 0, clics: 0, prospects: 0 });
  res.setHeader("Cache-Control", "no-store");
  return res.status(200).json({ periode, du: from, au: to, maj: new Date().toISOString(), total, campagnes: liste, prospects_hors_campagne: sansCampagne, erreurs });
}
