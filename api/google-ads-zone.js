// api/google-ads-zone.js — 17/12/2026 : lecture seule de la zone de diffusion Google Ads d'un artisan
// POST { token (app_secrets.campagne_sms_token), slug }
import { sb } from "./_artisan-lib.js";
import { zonesCampagne, compteAds, googleAdsConfigure, majRayon } from "./_google-ads.js";
import crypto from "node:crypto";
const egal = (a, b) => { const x = Buffer.from(String(a || "")), y = Buffer.from(String(b || "")); return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y); };

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ ok: false });
  const b = req.body || {};
  const [secret] = await sb("app_secrets?cle=eq.campagne_sms_token&select=valeur") || [];
  if (!egal(b.token, secret?.valeur)) return res.status(401).json({ ok: false });
  if (!googleAdsConfigure()) return res.status(500).json({ ok: false, erreur: "Google Ads non configuré" });
  const [a] = await sb(`artisans_clients?slug=eq.${encodeURIComponent(String(b.slug || ""))}&select=entreprise,rayon_km,google_customer_id,google_login_customer_id,google_compte_partage,google_campaign`) || [];
  if (!a?.google_customer_id) return res.status(404).json({ ok: false, erreur: "Pas de compte Google Ads" });
  if (b.rayon) {
    try {
      const r = await majRayon(compteAds(a), b.rayon, a.rayon_km);
      await sb(`artisans_clients?slug=eq.${encodeURIComponent(String(b.slug))}`, { method: "PATCH", prefer: "return=minimal", body: JSON.stringify({ rayon_km: Math.round(Number(b.rayon)) }) });
      return res.json({ ok: true, ...r, zonesApres: await zonesCampagne(compteAds(a)) });
    } catch (e) { return res.status(502).json({ ok: false, erreur: e.message.slice(0, 500) }); }
  }
  try { return res.json({ ok: true, entreprise: a.entreprise, rayon_appli: a.rayon_km, zones: await zonesCampagne(compteAds(a)) }); }
  catch (e) { return res.status(502).json({ ok: false, erreur: e.message.slice(0, 500) }); }
}
