// api/laposte-test-token.js (16/12/2026)
// Vérifie que les clés La Poste (recette) fonctionnent : demande un jeton, puis
// le redemande pour montrer qu'il vient bien du cache. N'affiche jamais le jeton.
// Protégé par CRON_SECRET, comme les autres routes d'admin :
// GET /api/laposte-test-token   avec   Authorization: Bearer <CRON_SECRET>

import { jetonLaPoste, etatJeton, LAPOSTE_URLS } from "./_laposte.js";

export default async function handler(req, res) {
  if (req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) {
    return res.status(401).json({ error: "Non autorisé" });
  }
  try {
    const t1 = await jetonLaPoste();
    const avant = etatJeton();
    const t2 = await jetonLaPoste();
    return res.status(200).json({
      ok: true,
      environnement: process.env.LAPOSTE_ENV || "recette",
      tokenUrl: LAPOSTE_URLS.token,
      jetonObtenu: Boolean(t1),
      longueurJeton: t1.length,
      cacheUtilise: t1 === t2,
      ...avant,
    });
  } catch (e) {
    return res.status(500).json({ ok: false, error: String(e.message || e) });
  }
}
