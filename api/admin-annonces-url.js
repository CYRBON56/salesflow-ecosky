// api/admin-annonces-url.js (17/12/2026)
// Fait pointer les annonces Google d'un artisan vers sa page vitrine au lieu de la page générique.
// GET ?key=SYNC_SECRET&artisan=pouliquen&page=pouliquen-tp.html[&go=1]  (sans go=1 : simple aperçu)
import { sb } from "./_artisan-lib.js";
import { compteAds, annoncesUrls, changerUrlFinale } from "./_google-ads.js";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (!process.env.SYNC_SECRET || req.query.key !== process.env.SYNC_SECRET) return res.status(401).json({ ok: false });
  const slug = String(req.query.artisan || ""), page = String(req.query.page || "");
  if (!/^[a-z0-9-]+$/.test(slug) || !/^[a-z0-9-]+\.html$/.test(page)) return res.status(400).json({ ok: false, erreur: "paramètres" });
  try {
    const [a] = await sb(`artisans_clients?slug=eq.${slug}&select=*`);
    if (!a || !a.google_customer_id) return res.status(404).json({ ok: false, erreur: "artisan ou compte Google absent" });
    const compte = compteAds(a);
    const annonces = await annoncesUrls(compte);
    const plan = annonces.map((x) => {
      let nouvelle = null;
      try {
        const u = new URL(x.url);
        if (/\/demande-devis\.html$/.test(u.pathname)) {
          u.pathname = "/" + page; u.searchParams.delete("a");
          if (!u.searchParams.get("utm_source")) u.searchParams.set("utm_source", "google");
          nouvelle = u.toString();
        }
      } catch (e) {}
      return { ...x, nouvelle };
    });
    const faits = [];
    if (req.query.go === "1") {
      for (const x of plan) if (x.nouvelle) { await changerUrlFinale(compte, x.ressource, x.nouvelle); faits.push(x.groupe); }
    }
    return res.json({ ok: true, plan, faits });
  } catch (e) {
    console.error("admin-annonces-url:", e);
    return res.status(500).json({ ok: false, erreur: String(e.message || e).slice(0, 500) });
  }
}
