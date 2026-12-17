// api/admin-import-video.js — TEMPORAIRE (17/12/2026) : copie une vidéo HeyGen dans Supabase Storage (bucket public « videos »)
export default async function handler(req, res) {
  if (req.query.k !== process.env.SYNC_SECRET) return res.status(401).json({ ok: false });
  const url = String(req.query.url || ""), nom = String(req.query.nom || "").replace(/[^a-z0-9._-]/gi, "");
  if (!/^https:\/\/files2\.heygen\.ai\//.test(url) || !nom) return res.status(400).json({ ok: false });
  const r = await fetch(url);
  if (!r.ok) return res.status(502).json({ ok: false, status: r.status });
  const buf = Buffer.from(await r.arrayBuffer());
  const up = await fetch(`${process.env.SUPABASE_URL}/storage/v1/object/videos/${nom}`, {
    method: "POST",
    headers: { apikey: process.env.SUPABASE_SERVICE_KEY, Authorization: `Bearer ${process.env.SUPABASE_SERVICE_KEY}`, "Content-Type": "video/mp4", "x-upsert": "true", "Cache-Control": "max-age=86400" },
    body: buf,
  });
  return res.status(up.ok ? 200 : 500).json({ ok: up.ok, octets: buf.length, reponse: (await up.text()).slice(0, 300) });
}
