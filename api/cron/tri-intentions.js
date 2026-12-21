// api/cron/tri-intentions.js — 21/12/2026 : « que les bonnes intentions » (objectif : 65 % des clics)
// Chaque nuit, pour chaque artisan dont une campagne Google est EN LIGNE :
// 1. pose les exclusions communes et du métier (sans doublon) ;
// 2. relit les recherches tapées sur 30 jours et bloque les mauvaises (recherche exacte) ;
// 3. sous 65 % avec au moins 20 clics : met en pause les mots-clés trop vagues, après avoir ajouté les bons.
// Mail à RMS seulement si quelque chose a changé ou si l'objectif n'est pas atteint. Aucun budget n'est modifié.
import { sb, envoyerMail, esc, EMAIL_RMS } from "../_artisan-lib.js";
import { googleAdsConfigure, compteAds, recherchesPourTri, completerNegatifs, motsClesPerf, ajouterMotsCles, pauserMotsCles } from "../_google-ads.js";
import { negatifsPour, bilanIntentions, classer, motsBonneIntention, clesArtisan, OBJECTIF_BONNES } from "../_intentions.js";

const MIN_CLICS = 20, MIN_BONS = 10;

export default async function handler(req, res) {
  if (!process.env.CRON_SECRET || req.headers["authorization"] !== `Bearer ${process.env.CRON_SECRET}`) return res.status(401).json({ ok: false });
  if (!googleAdsConfigure()) return res.json({ ok: true, rien: "Google Ads non configuré" });
  const artisans = await sb("artisans_clients?actif=eq.true&google_customer_id=not.is.null&select=*") || [];
  const rapport = [];
  for (const a of artisans) {
    if (a.google_compte_partage && !a.google_campaign) continue;
    if (!(a.metiers || []).length) continue; // métier inconnu : on ne trie pas à l'aveugle
    const l = { entreprise: a.entreprise };
    try {
      const compte = compteAds(a);
      const achetes = String(a.mots_cles_plus || "").split(/[,\n]/).map((x) => x.trim()).filter(Boolean);
      l.exclusions_ajoutees = await completerNegatifs(compte, negatifsPour(a.metiers, achetes), false);
      const termes = await recherchesPourTri(compte);
      if (!termes.length) continue; // aucune campagne en ligne, ou pas encore de recherche
      const b = bilanIntentions(termes, a.metiers);
      // On ne bloque que des recherches ENTIÈRES, pour ne jamais fermer la porte à une bonne demande proche
      l.recherches_bloquees = await completerNegatifs(compte, b.aExclure.map((t) => t.terme), true);
      Object.assign(l, { clics: b.clics, taux_bonnes: b.taux, cout_inutile: b.cout_mauvaise });
      if (b.taux != null && b.clics >= MIN_CLICS && b.taux < OBJECTIF_BONNES) {
        const mots = (await motsClesPerf(compte)).filter((k) => k.statut === "ENABLED" && k.texte);
        const bons = mots.filter((k) => classer(k.texte, a.metiers).note === "bonne"), vagues = mots.filter((k) => classer(k.texte, a.metiers).note !== "bonne");
        if (vagues.length && bons.length < MIN_BONS) {
          const existe = new Set(mots.map((k) => k.texte.toLowerCase()));
          const ajout = clesArtisan(a.metiers).flatMap((m) => motsBonneIntention(m, a.zone)).filter((m) => !existe.has(m.toLowerCase())).slice(0, 80);
          l.bons_mots_ajoutes = await ajouterMotsCles(compte, ajout);
        }
        if (vagues.length) l.mots_vagues_en_pause = await pauserMotsCles(compte, vagues.map((k) => k.texte));
      }
      const { aExclure, ...resume } = b;
      await sb(`artisans_clients?id=eq.${a.id}`, { method: "PATCH", prefer: "return=minimal",
        body: JSON.stringify({ intentions: { ...resume, exclues: aExclure.length, objectif: OBJECTIF_BONNES, maj: new Date().toISOString() } }) });
    } catch (e) { l.erreur = String(e.message || e).slice(0, 300); }
    rapport.push(l);
  }
  const utile = rapport.filter((l) => l.erreur || l.exclusions_ajoutees || l.recherches_bloquees || l.mots_vagues_en_pause || (l.clics >= MIN_CLICS && l.taux_bonnes < OBJECTIF_BONNES));
  if (utile.length) await envoyerMail({ to: EMAIL_RMS, subject: `🎯 Bonnes intentions : ${utile.length} artisan(s)`,
    html: `<p>Objectif : ${OBJECTIF_BONNES} % des clics viennent de personnes qui veulent faire faire des travaux.</p><pre style="font-size:13px">${esc(JSON.stringify(utile, null, 2))}</pre>` });
  return res.json({ ok: true, rapport });
}
