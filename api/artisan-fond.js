// api/artisan-fond.js — image de fond personnalisée de l'espace artisan (publique, mise en cache)
//   GET ?a=slug  → l'image (JPEG/PNG) ou 404
import { sb } from "./_artisan-lib.js";

export default async function handler(req, res) {
  const slug = String(req.query?.a || "").toLowerCase();
  if (!/^[a-z0-9-]{2,40}$/.test(slug)) return res.status(404).end();
  const rows = await sb(`artisans_clients?slug=eq.${slug}&actif=eq.true&select=fond`);
  const m = String(rows?.[0]?.fond || "").match(/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/);
  if (!m) return res.status(404).end();
  res.setHeader("Content-Type", m[1]);
  res.setHeader("Cache-Control", "public, max-age=300, s-maxage=86400, stale-while-revalidate=604800");
  return res.send(Buffer.from(m[2], "base64"));
}
