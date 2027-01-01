// api/artisan-manifest.js — rend l'espace de chaque artisan installable comme une appli (PWA)
import { sb } from "./_artisan-lib.js";

export default async function handler(req, res) {
  const slug = String(req.query?.a || "").toLowerCase();
  let nom = "Mon espace contacts";
  if (/^[a-z0-9-]{2,40}$/.test(slug)) {
    try {
      const rows = await sb(`artisans_clients?slug=eq.${slug}&actif=eq.true&select=entreprise`);
      if (rows?.[0]?.entreprise) nom = rows[0].entreprise;
    } catch (e) { /* nom par défaut */ }
  }
  const start = slug ? `/artisan.html?a=${encodeURIComponent(slug)}` : "/artisan.html";
  res.setHeader("Content-Type", "application/manifest+json; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=3600");
  return res.send(JSON.stringify({
    name: `${nom} – mes contacts`,
    short_name: nom.length > 14 ? "Mes contacts" : nom,
    description: "Contacts, devis, SMS et résultats de pub",
    lang: "fr", id: start, start_url: start, scope: "/", display: "standalone",
    background_color: "#f4f2ed", theme_color: "#16181b",
    icons: [
      { src: "https://salesflow-ecosky.vercel.app/contacts-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "https://salesflow-ecosky.vercel.app/contacts-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "https://salesflow-ecosky.vercel.app/contacts-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  }));
}
