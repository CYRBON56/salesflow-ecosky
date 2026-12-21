// api/cron/sync-google-ads.js
// Toutes les heures : récupère les dépenses Google Ads de chaque artisan (aujourd'hui compris),
// les débite de son solde, réduit le budget/jour quand il reste moins d'une journée,
// et met ses campagnes Google ET Meta en pause dès qu'il ne reste que 10 % du budget pub (21/12/2026).
// Relance automatique dès qu'il a réapprovisionné. SMS « solde bas » et mail récapitulatif : 1 fois par jour (8 h).
import { sb, soldeDepuis, envoyerMail, esc, EMAIL_RMS, telInter, affiche } from "../_artisan-lib.js";
import { googleAdsConfigure, statsParJour, statutCampagnes, compteAds, budgetJourCampagne } from "../_google-ads.js";
import { statutCampagneMeta, campagneMetaActive } from "../_meta-ads.js";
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

// 21/12/2026 : arrêt anticipé. Les dépenses (surtout Meta) remontent parfois avec un jour de retard :
// on coupe dès qu'il reste 10 % du dernier approvisionnement (budget pub), sans attendre zéro.
const SEUIL_ARRET = 0.10;
function seuilArret(mouvements) {
  const appro = (mouvements || []).filter((m) => m.type === "approvisionnement")
    .sort((x, y) => String(y.created_at).localeCompare(String(x.created_at)))[0];
  return Math.max(0.5, +((Number(appro?.part_pub) || 0) * SEUIL_ARRET).toFixed(2));
}

// On ne relance que les campagnes que NOUS avons mises en pause faute de budget
// (pause_budget = Google, pause_budget_meta = Meta : une campagne arrêtée à la main reste arrêtée)
async function relancerSiPauseBudget(a, google) {
  const fait = [];
  if (a.pause_budget && google) {
    await statutCampagnes(compteAds(a), "ENABLED");
    await sb(`artisans_clients?id=eq.${a.id}`, { method: "PATCH", body: JSON.stringify({ pause_budget: false, alerte_bas_le: null }), prefer: "return=minimal" });
    fait.push("Google");
  }
  if (a.pause_budget_meta && a.meta_campaign_id) {
    await statutCampagneMeta(a.meta_campaign_id, true);
    await sb(`artisans_clients?id=eq.${a.id}`, { method: "PATCH", body: JSON.stringify({ pause_budget_meta: false, alerte_bas_le: null }), prefer: "return=minimal" });
    fait.push("Meta");
  }
  return fait;
}

export default async function handler(req, res) {
  if (process.env.CRON_SECRET && req.headers["authorization"] !== `Bearer ${process.env.CRON_SECRET}`) {
    return res.status(401).json({ ok: false });
  }
  const googleOk = googleAdsConfigure();

  const fin = new Date(); // aujourd'hui compris (dépense en cours)
  const matin = heureParis() === 8;
  const debut = new Date(Date.now() - 7 * 86400000); // on reprend 7 jours (Google corrige parfois les chiffres)
  // 21/12/2026 : aussi les artisans qui n'ont qu'une campagne Meta
  const artisans = await sb("artisans_clients?actif=eq.true&or=(google_customer_id.not.is.null,meta_campaign_id.not.is.null)&select=*");
  const rapport = [];

  for (const a of artisans || []) {
    // Compte RMS partagé : rien à faire côté Google tant que la campagne de l'artisan n'existe pas
    const google = googleOk && !!a.google_customer_id && !(a.google_compte_partage && !a.google_campaign);
    if (!google && !a.meta_campaign_id) continue;
    const ligne = { entreprise: a.entreprise };
    try {
      if (google) {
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
      }
      if (a.meta_campaign_id) {
        try { ligne.meta_7j = await enregistrerMeta(a, jourISO(debut), jourISO(fin)); }
        catch (e) { ligne.erreur_meta = String(e.message || e).slice(0, 200); }
      }
      const mouvements = await sb(`artisan_mouvements?artisan_id=eq.${a.id}&select=*`);
      const solde = soldeDepuis(mouvements);
      const seuil = seuilArret(mouvements);
      ligne.solde = solde.solde;
      ligne.seuil_arret = seuil;

      const budgetJour = Number(a.budget_jour || 10);
      const majArtisan = (champs) => sb(`artisans_clients?id=eq.${a.id}`, { method: "PATCH", body: JSON.stringify(champs), prefer: "return=minimal" });

      // 21/12/2026 : arrêt automatique suspendu pour cet artisan (ex. RMS avance la pub en attendant
      // son réapprovisionnement) : on enregistre les dépenses mais on ne coupe rien.
      if (a.arret_auto_suspendu && solde.solde <= seuil) {
        ligne.action = `⚠️ solde ${solde.solde} € sous le seuil (${seuil} €) mais arrêt automatique SUSPENDU : pubs non coupées`;
      } else if (solde.solde <= seuil) {
        // Budget pub (presque) épuisé : on coupe tout de suite, Google ET Meta
        const coupe = [];
        if (google) {
          const n = await statutCampagnes(compteAds(a), "PAUSED");
          if (n) { await majArtisan({ pause_budget: true }); coupe.push(`${n} campagne(s) Google`); }
        }
        if (a.meta_campaign_id) {
          try {
            if (await campagneMetaActive(a.meta_campaign_id)) {
              await statutCampagneMeta(a.meta_campaign_id, false);
              await majArtisan({ pause_budget_meta: true });
              coupe.push("campagne Meta");
            }
          } catch (e) {
            ligne.erreur_meta = `PAUSE META IMPOSSIBLE, à faire à la main (campagne ${a.meta_campaign_id}) : ${String(e.message || e).slice(0, 150)}`;
          }
        }
        ligne.action = coupe.length ? `${coupe.join(" + ")} en pause (reste ${solde.solde} €, seuil ${seuil} €)` : "déjà en pause";
        if (coupe.length && a.telephone) {
          await sendSms(telInter(a.telephone), `Votre budget publicité est presque épuisé : vos annonces sont en pause. Réapprovisionnez depuis votre espace pour recevoir de nouveaux contacts.`);
        }
      } else {
        const relance = await relancerSiPauseBudget(a, google);
        if (relance.length) ligne.action = `${relance.join(" + ")} relancé (solde réapprovisionné)`;
        // Moins d'une journée de budget : on limite le budget/jour Google à ce qui reste, pour ne pas dépasser
        if (google && solde.solde - seuil < budgetJour) {
          const reste = Math.max(1, Math.floor(solde.solde - seuil));
          if (Number(a.budget_reduit) !== reste && await budgetJourCampagne(compteAds(a), reste)) {
            await majArtisan({ budget_reduit: reste });
            ligne.action = (ligne.action ? ligne.action + " ; " : "") + `budget/jour limité à ${reste} € (reste ${solde.solde} €)`;
          }
        } else if (google && a.budget_reduit != null) {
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
    subject: `Synchro pubs artisans (Google + Meta) : ${rapport.length} artisan(s)`,
    html: `<pre style="font-size:13px">${esc(JSON.stringify(rapport, null, 2))}</pre>`,
  });
  return res.json({ ok: true, rapport });
}
