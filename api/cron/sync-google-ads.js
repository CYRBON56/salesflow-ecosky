// api/cron/sync-google-ads.js
// Toutes les heures : récupère les dépenses Google Ads de chaque artisan (aujourd'hui compris),
// les débite de son solde, réduit le budget/jour quand il reste moins d'une journée,
// et met sa campagne en pause dès que son budget pub (70 %) est épuisé.
// Relance automatique dès qu'il a réapprovisionné. SMS « solde bas » et mail récapitulatif : 1 fois par jour (8 h).
import { sb, soldeDepuis, envoyerMail, esc, EMAIL_RMS, telInter, affiche } from "../_artisan-lib.js";
import { googleAdsConfigure, statsParJour, statutCampagnes, compteAds, budgetJourCampagne } from "../_google-ads.js";
import { sendSms } from "../_sms.js";

// Dates au fuseau du compte Google (Paris)
const jourISO = (d) => new Intl.DateTimeFormat("fr-CA", { timeZone: "Europe/Paris" }).format(d);
const heureParis = () => Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Paris", hour: "numeric", hourCycle: "h23" }).format(new Date()));

// 17/12/2026 : dépenses Meta Ads de la campagne de l'artisan (via Windsor), comptées dans son solde
async function statsMeta(campaignId, du, au) {
  const key = process.env.WINDSOR_API_KEY;
  if (!key || !campaignId) return [];
  const url = `https://connectors.windsor.ai/facebook?api_key=${encodeURIComponent(key)}&date_from=${du}&date_to=${au}` +
    `&fields=date,campaign_id,spend,impressions,link_clicks`;
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Windsor Meta ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const j = await r.json();
  const lignes = (Array.isArray(j) ? j : j.data || []).filter((l) => String(l.campaign_id) === String(campaignId));
  const parJour = {};
  for (const l of lignes) {
    const d = (parJour[l.date] ||= { jour: l.date, impressions: 0, clics: 0, cout: 0 });
    d.impressions += Number(l.impressions) || 0; d.clics += Number(l.link_clicks) || 0; d.cout += Number(l.spend) || 0;
  }
  return Object.values(parJour).map((d) => ({ ...d, cout: Math.round(d.cout * 100) / 100 }));
}

async function enregistrerMeta(a, du, au) {
  const stats = await statsMeta(a.meta_campaign_id, du, au);
  for (const s of stats) {
    await sb("artisan_stats_ads?on_conflict=artisan_id,jour,source", {
      method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({ artisan_id: a.id, source: "meta", jour: s.jour, impressions: s.impressions, clics: s.clics, cout: s.cout }),
    });
    const ref = `meta:${s.jour}`;
    await sb(`artisan_mouvements?artisan_id=eq.${a.id}&ref_externe=eq.${encodeURIComponent(ref)}`, { method: "DELETE", prefer: "return=minimal" });
    if (s.cout > 0) await sb("artisan_mouvements", { method: "POST", prefer: "return=minimal",
      body: JSON.stringify({ artisan_id: a.id, type: "depense_pub", montant: s.cout, libelle: `Meta Ads ${s.jour}`, ref_externe: ref }) });
  }
  return stats.reduce((t, s) => t + s.cout, 0);
}

// On ne relance que les campagnes que NOUS avons mises en pause faute de budget
async function relancerSiPauseBudget(a) {
  if (!a.pause_budget) return false;
  await statutCampagnes(compteAds(a), "ENABLED");
  await sb(`artisans_clients?id=eq.${a.id}`, { method: "PATCH", body: JSON.stringify({ pause_budget: false, alerte_bas_le: null }), prefer: "return=minimal" });
  return true;
}

export default async function handler(req, res) {
  if (process.env.CRON_SECRET && req.headers["authorization"] !== `Bearer ${process.env.CRON_SECRET}`) {
    return res.status(401).json({ ok: false });
  }
  if (!googleAdsConfigure()) return res.json({ ok: false, raison: "Identifiants Google Ads non configurés" });

  const fin = new Date(); // aujourd'hui compris (dépense en cours)
  const matin = heureParis() === 8;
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
      if (a.meta_campaign_id) {
        try { ligne.meta_7j = await enregistrerMeta(a, jourISO(debut), jourISO(fin)); }
        catch (e) { ligne.erreur_meta = String(e.message || e).slice(0, 200); }
      }
      const mouvements = await sb(`artisan_mouvements?artisan_id=eq.${a.id}&select=*`);
      const solde = soldeDepuis(mouvements);
      ligne.solde = solde.solde;

      const budgetJour = Number(a.budget_jour || 10);
      const majArtisan = (champs) => sb(`artisans_clients?id=eq.${a.id}`, { method: "PATCH", body: JSON.stringify(champs), prefer: "return=minimal" });

      if (solde.solde <= 0.5) {
        // Budget pub épuisé : on coupe tout de suite
        const n = await statutCampagnes(compteAds(a), "PAUSED");
        if (n) await majArtisan({ pause_budget: true });
        ligne.action = n ? `${n} campagne(s) en pause (budget épuisé)` : "déjà en pause";
        // Meta ne peut pas être mis en pause d'ici : alerte à RMS pour le faire à la main
        if (a.meta_campaign_id && !a.pause_budget) ligne.action += ` ; ⚠️ METTRE EN PAUSE la campagne Meta ${a.meta_campaign_id}`;
        if (n && a.telephone) {
          await sendSms(telInter(a.telephone), `Votre budget publicité est épuisé : vos annonces sont en pause. Réapprovisionnez depuis votre espace pour recevoir de nouveaux contacts.`);
        }
      } else {
        const relance = await relancerSiPauseBudget(a);
        if (relance) ligne.action = "campagne relancée (solde réapprovisionné)";
        // Moins d'une journée de budget : on limite le budget/jour à ce qui reste, pour ne pas dépasser
        if (solde.solde < budgetJour) {
          const reste = Math.max(1, Math.floor(solde.solde));
          if (Number(a.budget_reduit) !== reste && await budgetJourCampagne(compteAds(a), reste)) {
            await majArtisan({ budget_reduit: reste });
            ligne.action = `budget/jour limité à ${reste} € (reste ${solde.solde} €)`;
          }
        } else if (a.budget_reduit != null) {
          if (await budgetJourCampagne(compteAds(a), budgetJour)) await majArtisan({ budget_reduit: null });
          ligne.action = (ligne.action ? ligne.action + " ; " : "") + `budget/jour remis à ${budgetJour} €`;
        }
        // Solde bas : un seul SMS, le matin
        if (solde.solde < budgetJour * 3 && matin && !a.alerte_bas_le && a.telephone) {
          await sendSms(telInter(a.telephone), `Il vous reste ${affiche(solde.solde).toFixed(0)} € de budget publicité, soit environ 3 jours. Pensez à réapprovisionner.`);
          await majArtisan({ alerte_bas_le: jourISO(new Date()) });
          ligne.action = (ligne.action ? ligne.action + " ; " : "") + "SMS solde bas envoyé";
        }
      }
    } catch (e) {
      ligne.erreur = e.message.slice(0, 300);
    }
    rapport.push(ligne);
  }

  if (matin || rapport.some((l) => l.erreur || l.erreur_meta || /pause|limité/.test(l.action || ""))) await envoyerMail({
    to: EMAIL_RMS,
    subject: `Synchro Google Ads : ${rapport.length} artisan(s)`,
    html: `<pre style="font-size:13px">${esc(JSON.stringify(rapport, null, 2))}</pre>`,
  });
  return res.json({ ok: true, rapport });
}
