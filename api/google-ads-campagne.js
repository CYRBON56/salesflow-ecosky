// api/google-ads-campagne.js  (protégé : connexion au tableau de bord SalesFlow)
// GET  ?slug=pouliquen            → aperçu de la campagne prévue (rien n'est créé)
// POST { slug }                   → crée la campagne EN PAUSE dans le compte Google Ads de l'artisan
import { refuserSansSession } from "./_garde.js";
import { sb } from "./_artisan-lib.js";
import { creerCampagneRecherche, googleAdsConfigure, compteAds } from "./_google-ads.js";
import pouliquen from "./_campagnes/pouliquen.js";

const SPECS = { pouliquen };

export default async function handler(req, res) {
  if (refuserSansSession(req, res)) return;
  res.setHeader("Cache-Control", "no-store");
  const slug = String((req.method === "POST" ? req.body?.slug : req.query?.slug) || "");
  const spec = SPECS[slug];
  if (!spec) return res.status(404).json({ ok: false, erreur: "Aucune campagne prévue pour cet artisan." });
  const rows = await sb(`artisans_clients?slug=eq.${encodeURIComponent(slug)}&select=id,entreprise,google_customer_id,google_login_customer_id,google_compte_partage,google_campaign`);
  const a = rows?.[0];
  if (!a?.google_customer_id) return res.status(400).json({ ok: false, erreur: "Compte Google Ads de l'artisan non renseigné." });

  if (req.method === "GET") return res.json({ ok: true, artisan: a.entreprise, dejaCreee: a.google_campaign || null, spec });
  if (req.method !== "POST") return res.status(405).json({ ok: false });
  if (!googleAdsConfigure()) return res.status(500).json({ ok: false, erreur: "Google Ads non configuré dans Vercel." });
  if (a.google_campaign) return res.status(409).json({ ok: false, erreur: "La campagne existe déjà.", campagne: a.google_campaign });
  try {
    const r = await creerCampagneRecherche(compteAds(a), spec);
    await sb(`artisans_clients?id=eq.${a.id}`, { method: "PATCH", prefer: "return=minimal",
      body: JSON.stringify({ google_campaign: r.campagne || "créée",
        mots_cles_plus: [...new Set(spec.groupes.flatMap((g) => g.motsCles))].join(", "),
        mots_cles_moins: spec.negatifs.join(", "),
        annonce: { titres: spec.groupes[0].titres, descriptions: spec.groupes[0].descriptions, lien: spec.groupes[0].url, statut: "PAUSED" } }) });
    return res.json({ ok: true, ...r, statut: "EN PAUSE" });
  } catch (e) {
    console.error("google-ads-campagne:", e.message);
    return res.status(502).json({ ok: false, erreur: e.message });
  }
}
