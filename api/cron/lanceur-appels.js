// api/cron/lanceur-appels.js (03/12/2026)
// Filet de sécurité du lanceur d'appels : toutes les 2 minutes en semaine, relance les
// campagnes actives (reprise le matin, appels perdus). Le gros du travail se fait à la fin
// de chaque appel (api/voix-campagne.js?etape=statut), qui lance aussitôt le suivant.
import { avancerToutes } from "../_appels-lib.js";
import { rattrapageSmsVideo } from "../_rattrapage-sms-video.js";
import { smsSkyecoMeta } from "../_sms-skyeco-meta.js";

export default async function handler(req, res) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.authorization !== `Bearer ${secret}`) return res.status(401).json({ erreur: "non autorisé" });
  try {
    const host = process.env.LANCEUR_BASE_URL || "https://salesflow-ecosky.vercel.app";
    const resultats = await avancerToutes(host);
    let smsVideo = null;
    try { smsVideo = await rattrapageSmsVideo(); } catch (e) { console.error("rattrapage sms video:", e.message); }
    let skyecoMeta = null;
    try { skyecoMeta = await smsSkyecoMeta(); } catch (e) { console.error("sms skyeco meta:", e.message); }
    return res.status(200).json({ resultats, smsVideo, skyecoMeta });
  } catch (e) {
    console.error("lanceur-appels:", e.message);
    return res.status(500).json({ erreur: e.message });
  }
}
