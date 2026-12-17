// api/avis-google-maj.js — 17/12/2026 : met à jour la note Google des artisans (jeton campagne_sms_token)
// ?slug=… pour un seul ; ?tous=1 pour tous ceux dont la note a plus de 30 jours (20 au maximum par appel).
import { sb } from "./_artisan-lib.js";
import { chercherAvisGoogle } from "./_avis-google.js";
import crypto from "node:crypto";

const egal = (a, b) => { const x = Buffer.from(String(a || "")), y = Buffer.from(String(b || "")); return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y); };

export default async function handler(req, res) {
  const p = { ...(req.query || {}), ...(typeof req.body === "object" && req.body ? req.body : {}) };
  const [secret] = await sb("app_secrets?cle=eq.campagne_sms_token&select=valeur") || [];
  const cron = req.headers.authorization === `Bearer ${process.env.CRON_SECRET}`;
  if (!cron && !egal(p.token, secret?.valeur)) return res.status(401).json({ ok: false });
  let rows;
  if (p.slug) rows = await sb(`artisans_clients?slug=eq.${encodeURIComponent(String(p.slug))}&select=id,slug,entreprise,zone`);
  else {
    const limite = new Date(Date.now() - 30 * 86400000).toISOString();
    rows = await sb(`artisans_clients?or=(avis_google.is.null,avis_google->>maj.lt.${limite})&select=id,slug,entreprise,zone&limit=20`);
  }
  const resultats = [];
  for (const a of rows || []) {
    try {
      const avis = await chercherAvisGoogle({ entreprise: a.entreprise, ville: a.zone });
      await sb(`artisans_clients?id=eq.${a.id}`, { method: "PATCH", prefer: "return=minimal", body: JSON.stringify({ avis_google: avis }) });
      resultats.push({ slug: a.slug, ...avis });
    } catch (e) { resultats.push({ slug: a.slug, erreur: e.message }); }
  }
  return res.json({ ok: true, n: resultats.length, resultats });
}
