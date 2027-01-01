// 01/01/2027 : bouton « stop » de l'espace artisan (onglet Solde).
// Coupe les pubs Google ET Facebook de l'artisan. L'argent restant reste sur son compte.
// Tant que arret_demande_le est rempli, rien ne se relance tout seul (voir cron/sync-google-ads.js).
import { sb, soldeDepuis, soldeAffiche, envoyerMail, esc, EMAIL_RMS } from "./_artisan-lib.js";
import { googleAdsConfigure, compteAds, campagnesActives, statutCampagnesListe } from "./_google-ads.js";
import { statutCampagneMeta, campagneMetaActive } from "./_meta-ads.js";

// Arrêt automatique : on coupe dès qu'il reste 10 % du dernier approvisionnement (budget pub)
const SEUIL_ARRET = 0.10;
export function seuilArret(mouvements) {
  const appro = (mouvements || []).filter((m) => m.type === "approvisionnement")
    .sort((x, y) => String(y.created_at).localeCompare(String(x.created_at)))[0];
  return Math.max(0.5, +((Number(appro?.part_pub) || 0) * SEUIL_ARRET).toFixed(2));
}

// Compte RMS partagé sans campagne déclarée : on ne touche jamais à Google
export const aGoogle = (a) => !!a.google_customer_id && !(a.google_compte_partage && !a.google_campaign);

const OUTILS = { sb, mail: envoyerMail, googlePret: googleAdsConfigure, campagnesActives, statutCampagnesListe, statutCampagneMeta, campagneMetaActive };
const modifier = (o, a, champs) => o.sb(`artisans_clients?id=eq.${a.id}`, { method: "PATCH", prefer: "return=minimal", body: JSON.stringify(champs) });
const court = (e) => String(e?.message || e).slice(0, 200);

// Coupe tout ce qui tourne encore et note ce que NOUS avons coupé (seul relancé ensuite). Rejouable sans risque.
export async function couperPubs(a, o = OUTILS) {
  const note = { google: [...(a.arret_campagnes?.google || [])], meta: !!a.arret_campagnes?.meta };
  const coupe = [], erreurs = [];
  if (aGoogle(a)) {
    try {
      if (!o.googlePret()) throw new Error("connexion Google Ads absente");
      const compte = compteAds(a), actives = await o.campagnesActives(compte);
      if (actives.length) {
        await o.statutCampagnesListe(compte, actives, "PAUSED");
        note.google = [...new Set([...note.google, ...actives])];
        coupe.push("Google");
      }
    } catch (e) { erreurs.push({ reseau: "Google", detail: court(e) }); }
  }
  if (a.meta_campaign_id) {
    try {
      if (await o.campagneMetaActive(a.meta_campaign_id)) {
        await o.statutCampagneMeta(a.meta_campaign_id, false);
        note.meta = true;
        coupe.push("Facebook");
      }
    } catch (e) { erreurs.push({ reseau: "Facebook", detail: court(e) }); }
  }
  if (coupe.length) await modifier(o, a, { arret_campagnes: note });
  return { coupe, erreurs };
}

const listeErreurs = (erreurs) => erreurs.map((e) => `<li><b>${esc(e.reseau)}</b> : ${esc(e.detail)}</li>`).join("");

export async function arreterPubs(a, mouvements, o = OUTILS) {
  const deja = !!a.arret_demande_le, le = a.arret_demande_le || new Date().toISOString();
  // La demande est enregistrée d'abord : même si Google ou Facebook est en panne, l'appli réessaie toutes les heures
  if (!deja) await modifier(o, a, { arret_demande_le: le, arret_campagnes: null });
  const { coupe, erreurs } = await couperPubs(deja ? a : { ...a, arret_campagnes: null }, o);
  const reste = soldeDepuis(mouvements).solde;
  if (!deja || erreurs.length) {
    try {
      await o.mail({ to: EMAIL_RMS, subject: `${erreurs.length ? "⚠️ " : ""}🛑 ${a.entreprise} a appuyé sur le bouton stop`,
        html: `<p><b>${esc(a.entreprise)}</b> a arrêté ses publicités depuis son espace.</p>
<p>Coupé à l'instant : <b>${coupe.length ? coupe.join(" et ") : "rien (aucune publicité ne tournait)"}</b>.<br>
Budget pub restant, gardé sur son compte : <b>${reste.toFixed(2)} €</b>${a.telephone ? `<br>Téléphone : ${esc(a.telephone)}` : ""}</p>
${erreurs.length ? `<p>⚠️ <b>Pas encore coupé, à faire à la main si ça dure</b> (l'appli réessaie toutes les heures) :</p><ul>${listeErreurs(erreurs)}</ul>` : ""}
<p>Rien ne se relancera tout seul, même s'il réapprovisionne. Il peut relancer lui-même depuis l'onglet Solde.</p>` });
    } catch (e) { console.error("mail arret:", e.message); }
  }
  return { ok: true, arret_demande_le: le, coupe, incomplet: erreurs.map((e) => e.reseau) };
}

export async function relancerPubs(a, mouvements, o = OUTILS) {
  if (!a.arret_demande_le) return { ok: true, relance: [], incomplet: [] };
  const solde = soldeDepuis(mouvements).solde, seuil = seuilArret(mouvements);
  if (solde <= seuil && !a.arret_auto_suspendu) {
    return { ok: false, erreur: "Votre crédit est épuisé. Approvisionnez d'abord votre compte, puis relancez vos publicités." };
  }
  const n = a.arret_campagnes || {}, relance = [], erreurs = [];
  if (n.google?.length && aGoogle(a)) {
    try { await o.statutCampagnesListe(compteAds(a), n.google, "ENABLED"); relance.push("Google"); }
    catch (e) { erreurs.push({ reseau: "Google", detail: court(e) }); }
  }
  if (n.meta && a.meta_campaign_id) {
    try { await o.statutCampagneMeta(a.meta_campaign_id, true); relance.push("Facebook"); }
    catch (e) { erreurs.push({ reseau: "Facebook", detail: court(e) }); }
  }
  // Tout a échoué : on reste à l'arrêt, l'artisan pourra réessayer
  if (erreurs.length && !relance.length) return { ok: false, erreur: "Impossible de relancer pour le moment. Réessayez dans quelques minutes." };
  await modifier(o, a, { arret_demande_le: null, arret_campagnes: null });
  try {
    await o.mail({ to: EMAIL_RMS, subject: `${erreurs.length ? "⚠️ " : ""}▶️ ${a.entreprise} a relancé ses publicités`,
      html: `<p><b>${esc(a.entreprise)}</b> a relancé ses publicités depuis son espace : <b>${relance.length ? relance.join(" et ") : "aucune campagne à relancer"}</b>.</p>
<p>Budget pub restant : <b>${solde.toFixed(2)} €</b>.</p>${erreurs.length ? `<p>⚠️ <b>À relancer à la main</b> :</p><ul>${listeErreurs(erreurs)}</ul>` : ""}` });
  } catch (e) { console.error("mail relance:", e.message); }
  return { ok: true, relance, incomplet: erreurs.map((e) => e.reseau) };
}

// Ce que l'écran doit montrer (rien pour l'espace offert de RMS, qui gère ses pubs directement)
export function etatArret(a, mouvements) {
  if (a.offert) return null;
  return { le: a.arret_demande_le || null, possible: aGoogle(a) || !!a.meta_campaign_id || soldeDepuis(mouvements).verse > 0, reste: soldeAffiche(soldeDepuis(mouvements)).solde };
}
