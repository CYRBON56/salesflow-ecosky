// Diagnostic (17/12/2026) : le jeton Meta du serveur peut-il lire / modifier les annonces ?
import { diagMeta } from "./_meta-ads.js";
export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (!process.env.SYNC_SECRET || req.query.key !== process.env.SYNC_SECRET) return res.status(401).json({ ok: false });
  return res.json({ ok: true, ...(await diagMeta(String(req.query.campagne || ""))) });
}
