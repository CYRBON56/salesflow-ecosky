// api/laposte-test-token.js (16/12/2026)
// Vérifie que les clés La Poste (recette) fonctionnent : demande un jeton, puis
// le redemande pour montrer qu'il vient bien du cache. N'affiche jamais le jeton.
// Protégé par la connexion du tableau de bord (middleware.js) : il suffit
// d'ouvrir /api/laposte-test-token dans un navigateur déjà connecté au dashboard.

import { refuserSansSession } from "./_garde.js";
import { jetonLaPoste, etatJeton, LAPOSTE_URLS } from "./_laposte.js";

export default async function handler(req, res) {
  if (refuserSansSession(req, res)) return;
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
