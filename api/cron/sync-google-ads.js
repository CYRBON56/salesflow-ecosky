// api/cron/sync-google-ads.js
// Chaque matin : récupère les dépenses Google Ads de chaque artisan, les débite
// de son solde, et met ses campagnes en pause si le budget pub est épuisé
// (relance automatique dès qu'il a réapprovisionné).
import { sb, soldeDepuis, envoyerMail, esc, EMAIL_RMS, telInter, affiche } from "../_artisan-lib.js";
import { googleAdsConfigure, statsParJour, statutCampagnes, compteAds } from "../_google-ads.js";
import { sendSms } from "../_sms.js";

const jourISO = (d) => d.toISOString().slice(0, 10);

// On ne relance que les campagnes que NOUS avons mises en pause faute de budget
async function relancerSiPauseBudget(a) {
  if (!a.pause_budget) return false;
  await statutCampagnes(compteAds(a), "ENABLED");
  await sb(`artisans_clients?id=eq.${a.id}`, { method: "PATCH", body: JSON.stringify({ pause_budget: false }), prefer: "return=minimal" });
  return true;
}

export default async function handler(req, res) {
  if (process.env.CRON_SECRET && req.headers["authorization"] !== `Bearer ${process.env.CRON_SECRET}`) {
    return res.status(401).json({ ok: false });
  }
  if (!googleAdsConfigure()) return res.json({ ok: false, raison: "Identifiants Google Ads non configurés" });

  const fin = new Date(Date.now() - 86400000); // hier
  const debut = new Date(Date.now() - 7 * 86400000); // on reprend 7 jours (Google corrige parfois les chiffres)
  const artisans = await sb("artisans_clients?actif=eq.true&google_customer_id=not.is.null&select=*");
  const rapport = [];

  for (const a of artisans || []) {
    // Compte RMS partagé : rien à faire tant que la campagne de l'artisan n'existe pas
    if (a.google_compte_partage && !a.google_campaign) continue;
    const ligne = { entreprise: a.entreprise };
    try {
      const stats = await statsParJour(compteAds(a), jourISO(debut), jourISO(fin));
      for (const s of stats) {
        await sb("artisan_stats_ads?on_conflict=artisan_id,jour,source", {
          method: "POST",
          headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
          body: JSON.stringify({ artisan_id: a.id, source: "google", ...s }),
        });
        // Une seule ligne de dépense par jour : on la remplace si Google a corrigé le montant
        const ref = `google:${s.jour}`;
        await sb(`artisan_mouvements?artisan_id=eq.${a.id}&ref_externe=eq.${encodeURIComponent(ref)}`, { method: "DELETE", prefer: "return=minimal" });
        if (s.cout > 0) {
          await sb("artisan_mouvements", {
            method: "POST", prefer: "return=minimal",
            body: JSON.stringify({ artisan_id: a.id, type: "depense_pub", montant: s.cout, libelle: `Google Ads ${s.jour}`, ref_externe: ref }),
          });
        }
      }
      const mouvements = await sb(`artisan_mouvements?artisan_id=eq.${a.id}&select=*`);
      const solde = soldeDepuis(mouvements);
      ligne.solde = solde.solde;

      if (solde.solde <= 0) {
        const n = await statutCampagnes(compteAds(a), "PAUSED");
        if (n) await sb(`artisans_clients?id=eq.${a.id}`, { method: "PATCH", body: JSON.stringify({ pause_budget: true }), prefer: "return=minimal" });
        ligne.action = n ? `${n} campagne(s) en pause` : "déjà en pause";
        if (n && a.telephone) {
          await sendSms(telInter(a.telephone), `Votre budget publicité est épuisé : vos annonces sont en pause. Réapprovisionnez depuis votre espace pour recevoir de nouveaux contacts.`);
        }
      } else if (solde.solde < Number(a.budget_jour || 10) * 3) {
        await relancerSiPauseBudget(a);
        ligne.action = "solde bas (moins de 3 jours)";
        if (a.telephone) await sendSms(telInter(a.telephone), `Il vous reste ${affiche(solde.solde).toFixed(0)} € de budget publicité, soit environ 3 jours. Pensez à réapprovisionner.`);
      } else {
        if (await relancerSiPauseBudget(a)) ligne.action = "campagnes relancées (solde réapprovisionné)";
      }
    } catch (e) {
      ligne.erreur = e.message.slice(0, 300);
    }
    rapport.push(ligne);
  }

  await envoyerMail({
    to: EMAIL_RMS,
    subject: `Synchro Google Ads : ${rapport.length} artisan(s)`,
    html: `<pre style="font-size:13px">${esc(JSON.stringify(rapport, null, 2))}</pre>`,
  });
  return res.json({ ok: true, rapport });
}
