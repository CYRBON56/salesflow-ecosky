// api/audit.js — 22/12/2026 : audit gratuit de la page d'inscription Skyeco.
//   ?action=listes                   → métiers et types de travaux (31/12/2026 : l'audit se fait sans SIRET)
//   ?action=infos&siret=…            → entreprise, ville, métier proposé (registre officiel)
//   ?action=calcul&siret=…&metier=…&ville=…&cp=…&rayon=… → recherches Google dans la zone + estimation de contacts pour 150 € HT
// Avec ?token=… (invitation SMS) à la place du SIRET, l'entreprise est déjà connue.
import { sb, telInter, ipDe, nbEssais, noterEssai, envoyerMail, esc, EMAIL_RMS } from "./_artisan-lib.js";
import { nomPropre, villePropre, registre } from "./campagne-auto.js";
import { metierAPE } from "./inscription.js";
import { METIERS_INTENTION, cleIntention, classer } from "./_intentions.js";
import { prixMotsCles, compteAds, googleAdsConfigure } from "./_google-ads.js";
import { chercherAvisGoogle } from "./_avis-google.js";
import { specialite, LISTE_SPECIALITES, SPECIALITES } from "./_specialites.js";
import { estimer, parDistance, distanceConseillee, cpcMoyen, niveauConcurrence, conseils, potentiel, plan } from "./_audit-calcul.js";

export const NOMS = { maconnerie: "maçon", renovation: "rénovation", terrassement: "terrassement", assainissement: "assainissement", chauffage: "chauffagiste", plomberie: "plombier",
  electricite: "électricien", menuiserie: "menuisier", isolation: "isolation", toiture: "couvreur", peinture: "peintre", carrelage: "carreleur", paysage: "paysagiste", portails: "portails et clôtures", enr: "panneaux solaires" };
const RAYONS = [10, 20, 30, 50, 70];
const jours = (n) => new Date(Date.now() - n * 86400000).toISOString();

async function geocoder(ville, cp) {
  const u = new URL("https://api-adresse.data.gouv.fr/search/");
  u.searchParams.set("q", ville || cp); u.searchParams.set("type", "municipality"); u.searchParams.set("limit", "1");
  if (/^\d{5}$/.test(cp || "")) u.searchParams.set("postcode", cp);
  const r = await fetch(u, { signal: AbortSignal.timeout(5000) });
  const f = (await r.json().catch(() => ({}))).features?.[0];
  if (!f && cp) return geocoder(ville, null);
  return f ? { ville: f.properties.city || f.properties.name, cp: f.properties.postcode, insee: f.properties.citycode || "", lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] } : null;
}

// Population de la zone et du département (toutes les communes de France, gardées en mémoire)
let communes = null;
async function populations(pt) {
  if (!communes) {
    const r = await fetch("https://geo.api.gouv.fr/communes?fields=code,population,centre,codeDepartement&format=json", { signal: AbortSignal.timeout(12000) });
    if (!r.ok) throw new Error("communes " + r.status);
    communes = (await r.json()).filter((c) => c.centre && c.population).map((c) => [c.codeDepartement, c.population, c.centre.coordinates[0], c.centre.coordinates[1]]);
  }
  const rad = Math.PI / 180, dep = pt.insee.slice(0, 2), kx = 111.32 * Math.cos(pt.lat * rad);
  let total = 0, france = 0; const parRayon = Object.fromEntries(RAYONS.map((k) => [k, 0]));
  for (const [d, p, lon, lat] of communes) {
    france += p; if (d === dep) total += p;
    const km = Math.hypot((lon - pt.lon) * kx, (lat - pt.lat) * 110.57);
    for (const k of RAYONS) if (km <= k) parRayon[k] += p;
  }
  return { parRayon, departement: total, france };
}

// Recherches Google du métier — ou du seul type de travaux choisi — dans le département (30 jours de cache)
async function marche(metier, cp, sp) {
  const cle = `${metier}${sp ? ":" + sp.cle : ""}|${cp.slice(0, 2)}|v4`;
  const [c] = await sb(`audit_cache?cle=eq.${encodeURIComponent(cle)}&maj=gte.${jours(30)}&select=donnees`) || [];
  if (c) return c.donnees;
  if (!googleAdsConfigure()) throw new Error("Google Ads non configuré");
  const [cpt] = await sb("artisans_clients?google_compte_partage=eq.true&google_customer_id=not.is.null&select=google_customer_id,google_login_customer_id,google_campaign,google_compte_partage&limit=1") || [];
  if (!cpt) throw new Error("compte Google Ads introuvable");
  const M = METIERS_INTENTION[metier], graines = sp ? sp.graines : [...M.pros.slice(0, 5), ...M.travaux.slice(0, 15)].slice(0, 20), compte = compteAds(cpt);
  const [local, france] = await Promise.all([prixMotsCles(compte, graines, cp, 300), prixMotsCles(compte, graines, "", 300)]);
  const trier = (l) => l.idees.filter((i) => i.recherches > 0).map((i) => ({ ...i, note: classer(i.texte, [metier]).note })).filter((i) => i.note !== "mauvaise" && (!sp || sp.ok(i.texte)));
  const L = trier(local), F = trier(france);
  const bonnes = L.filter((i) => i.note === "bonne");
  // Même liste de mots-clés des deux côtés, et sans les petits volumes (Google arrondit à 10 : cela gonfle les petits départements)
  const nat = new Map(F.map((i) => [i.texte, i.recherches])), commun = L.filter((i) => i.recherches >= 30 && nat.has(i.texte));
  // Prix du clic : le plus prudent entre local et national, jamais sous 2 € (constaté en Bretagne : 2,37 € quand Google annonçait 0,71 €)
  const cpc = Math.max(2, cpcMoyen(bonnes) || 0, cpcMoyen(F.filter((i) => i.note === "bonne")) || 0);
  // Sans choix précis : quels travaux sont les plus recherchés dans le département
  const parTravaux = sp ? [] : (SPECIALITES[metier] || []).map(([c, nom]) => { const s = specialite(metier, c); return { cle: c, nom, recherches: L.filter((i) => s.ok(i.texte)).reduce((t, i) => t + i.recherches, 0) }; }).filter((x) => x.recherches >= 50).sort((a, b) => b.recherches - a.recherches).slice(0, 3);
  const d = { parTravaux, lieu: local.lieu, bonnes: bonnes.reduce((s, i) => s + i.recherches, 0), toutes: L.reduce((s, i) => s + i.recherches, 0), communLocal: commun.reduce((s, i) => s + i.recherches, 0), communFrance: commun.reduce((s, i) => s + nat.get(i.texte), 0), communNb: commun.length,
    cpc, concurrence: niveauConcurrence(bonnes.length ? bonnes : L),
    mots: [...bonnes, ...L.filter((i) => i.note !== "bonne")].slice(0, 8).map((i) => ({ texte: i.texte, recherches: i.recherches })) };
  await sb("audit_cache?on_conflict=cle", { method: "POST", prefer: "resolution=merge-duplicates,return=minimal", body: JSON.stringify({ cle, donnees: d, maj: new Date().toISOString() }) }).catch(() => {});
  return d;
}

async function entrepriseDe(p) {
  if (p.token) {
    const [a] = await sb(`artisans_clients?invitation_token=eq.${encodeURIComponent(String(p.token).slice(0, 80))}&select=id,entreprise,zone,adresse,metiers,rayon_km,source_siren,siret,avis_google`) || [];
    if (!a) return { erreur: "Lien non reconnu. Indiquez votre SIRET." };
    return { id: a.id, siren: a.source_siren || String(a.siret || "").slice(0, 9), entreprise: a.entreprise, ville: String(a.zone || "").replace(/\d{5}/, "").trim(), cp: String(a.adresse || "").match(/\b\d{5}\b/)?.[0] || "", metier: cleIntention((a.metiers || [])[0]), rayon: a.rayon_km || 30, avis: a.avis_google };
  }
  // 31/12/2026 (demande de Cyrille) : sans SIRET, le métier et la ville suffisent au calcul
  if (!String(p.siret || "").trim()) return { siren: "", entreprise: "", ville: "", cp: "", metier: "", rayon: 30 };
  const siren = String(p.siret || "").replace(/\D/g, "").slice(0, 9);
  if (!/^\d{9}$/.test(siren)) return { erreur: "Numéro SIRET non valide (14 chiffres)." };
  const e = await registre(siren);
  if (!e) return { erreur: "Entreprise introuvable dans le registre officiel. Vérifiez le numéro SIRET." };
  if (e.etat_administratif !== "A") return { erreur: "Cette entreprise est indiquée comme fermée dans le registre officiel." };
  const brut = e.nom_complet || e.nom_raison_sociale || "Mon entreprise";
  return { siren, entreprise: nomPropre(brut), ville: villePropre(e.siege?.libelle_commune || ""), cp: e.siege?.code_postal || "", metier: metierAPE(e.activite_principale || e.siege?.activite_principale, brut), rayon: 30 };
}

// 31/12/2026 : « Voulez-vous que Cyrille vous rappelle ? » sous le résultat de l'audit (facultatif)
const TEXTE_RAPPEL = "Voulez-vous que Cyrille vous rappelle ? Votre numéro sert uniquement à ce rappel.";
async function demanderRappel(p, ip, ua) {
  const nom = String(p.nom || "").replace(/\s+/g, " ").trim().slice(0, 80), tel = telInter(String(p.telephone || "").replace(/^\s*00/, "+"));
  if (!nom) return "Indiquez votre prénom ou votre entreprise.";
  if (!/^\+33[1-9]\d{8}$/.test(tel)) return "Indiquez un numéro de téléphone français à 10 chiffres.";
  const metier = NOMS[p.metier] || "", sp = METIERS_INTENTION[p.metier] ? specialite(p.metier, String(p.specialite || "")) : null;
  const ville = String(p.ville || "").replace(/[^\p{L}' -]/gu, "").trim().slice(0, 60), rayon = RAYONS.includes(Number(p.rayon)) ? Number(p.rayon) : null;
  const n = (x) => (Number.isInteger(Number(x)) && Number(x) > 0 && Number(x) < 100 ? Number(x) : null), contacts = n(p.contacts);
  await sb("rappel_consentements", { method: "POST", prefer: "return=minimal", body: JSON.stringify({ nom, metier: [metier, sp?.nom, ville].filter(Boolean).join(" · ") || null, telephone: tel, consentement: true, texte_accepte: TEXTE_RAPPEL, version_texte: "audit-2026-12-31", page_url: "https://www.skyeco.fr/inscription", ip: String(ip || "").slice(0, 60), user_agent: String(ua || "").slice(0, 250) }) });
  await envoyerMail({ to: EMAIL_RMS, subject: `📞 À rappeler : ${nom}${metier ? ", " + metier : ""}${ville ? " (" + ville + ")" : ""}`,
    html: `<p><b>${esc(nom)}</b> a fait son audit gratuit et demande à être rappelé.</p><p>Téléphone : <a href="tel:${esc(tel)}"><b>${esc(tel.replace("+33", "0"))}</b></a><br>Métier : ${esc(metier || "non indiqué")}${sp ? " · veut développer : <b>" + esc(sp.nom) + "</b>" : ""}<br>Zone : ${esc(ville || "non indiquée")}${rayon ? ", " + rayon + " km" : ""}${contacts ? `<br>Résultat affiché : <b>${contacts} contact${contacts > 1 ? "s" : ""}</b> pour 150 € HT (estimation)` : ""}</p>` }).catch((x) => console.error("audit rappel mail:", x.message));
  return "";
}

// 01/01/2027 : « Oui, appelez-moi en janvier » pour un artisan arrivé par son lien personnel (numéro déjà connu, un seul geste)
const TEXTE_RAPPEL_LIEN = "Voulez-vous que Cyrille vous appelle en janvier ? Oui, appelez-moi en janvier.";
async function demanderRappelLien(token, ip, ua) {
  const [a] = await sb(`artisans_clients?invitation_token=eq.${encodeURIComponent(String(token).slice(0, 80))}&select=id,entreprise,telephone,metiers,zone`) || [];
  const tel = telInter(a?.telephone);
  if (!a || !/^\+33[1-9]\d{8}$/.test(tel)) return "Lien non reconnu. Appelez Cyrille au 06 45 68 83 94.";
  if (await nbEssais("rappel_lien", a.id, 43200)) return ""; // déjà demandé dans les 30 jours : une seule alerte
  const details = [NOMS[cleIntention((a.metiers || [])[0])], a.zone].filter(Boolean).join(" · ");
  await sb("rappel_consentements", { method: "POST", prefer: "return=minimal", body: JSON.stringify({ nom: a.entreprise, metier: details || null, telephone: tel, consentement: true, texte_accepte: TEXTE_RAPPEL_LIEN, version_texte: "lien-2027-01-01", page_url: "https://www.skyeco.fr/inscription", ip: String(ip || "").slice(0, 60), user_agent: String(ua || "").slice(0, 250) }) });
  await noterEssai("rappel_lien", a.id);
  await envoyerMail({ to: EMAIL_RMS, subject: `📞 À appeler en janvier : ${a.entreprise}`,
    html: `<p><b>${esc(a.entreprise)}</b> veut bien que vous l'appeliez en janvier.</p><p>Téléphone : <a href="tel:${esc(tel)}"><b>${esc(tel.replace("+33", "0"))}</b></a><br>${esc(details)}</p>` }).catch((x) => console.error("audit rappel lien mail:", x.message));
  return "";
}

// quoi : « visite » (page ouverte), « video » (vidéo lancée avec le son), « audit » (audit terminé) → onglet Marketing
async function noterVisiteMail(id, quoi = "visite") {
  const [pr] = await sb(`prospects_paysagiste?id=eq.${encodeURIComponent(id)}&select=email`) || [];
  if (!pr?.email) return;
  const [v] = await sb(`prospection_envois?email=eq.${encodeURIComponent(pr.email)}&campagne=eq.skyeco_pro_email&order=envoye_le.desc&limit=1&select=id,clic_le,nb_clics,video_le`) || [];
  const le = new Date().toISOString();
  const maj = quoi === "video" ? { video_le: v?.video_le || le } : quoi === "audit" ? { audit_le: le } : { clic_le: v?.clic_le || le, nb_clics: (v?.nb_clics || 0) + 1 };
  if (v) await sb(`prospection_envois?id=eq.${v.id}`, { method: "PATCH", prefer: "return=minimal", body: JSON.stringify(maj) });
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store"); res.setHeader("X-Robots-Tag", "noindex");
  const p = req.method === "POST" ? (typeof req.body === "object" && req.body ? req.body : {}) : req.query || {};
  try {
    if (p.action === "visite") { // clic depuis le mail de campagne
      if (req.method === "POST" && /^[0-9a-f-]{36}$/i.test(p.e || "")) await noterVisiteMail(p.e, p.quoi === "video" ? "video" : "visite").catch((x) => console.error("audit visite:", x.message));
      return res.json({ ok: true });
    }
    if (p.action === "listes") return res.json({ ok: true, entreprise: "", ville: "", cp: "", metier: "", rayon: 30, metiers: NOMS, specialites: LISTE_SPECIALITES });
    const ip = ipDe(req);
    if ((await nbEssais("audit", ip, 60)) >= 25) return res.status(429).json({ ok: false, erreur: "Trop d'essais, réessayez dans une heure." });
    await noterEssai("audit", ip);
    if (p.action === "rappel") {
      const err = p.token ? await demanderRappelLien(p.token, ip, req.headers?.["user-agent"]) : await demanderRappel(p, ip, req.headers?.["user-agent"]);
      return err ? res.status(400).json({ ok: false, erreur: err }) : res.json({ ok: true });
    }
    const e = await entrepriseDe(p);
    if (e.erreur) return res.status(400).json({ ok: false, erreur: e.erreur });
    const base = { entreprise: e.entreprise, ville: e.ville, cp: e.cp, metier: e.metier, rayon: e.rayon, metiers: NOMS, specialites: LISTE_SPECIALITES };
    if (p.action !== "calcul") return res.json({ ok: true, ...base });

    if (!METIERS_INTENTION[p.metier] && !e.metier) return res.status(400).json({ ok: false, erreur: "Choisissez votre métier." });
    if (!String(p.ville || e.ville).trim()) return res.status(400).json({ ok: false, erreur: "Indiquez votre ville." });
    const metier = METIERS_INTENTION[p.metier] ? p.metier : e.metier, choisi = RAYONS.includes(Number(p.rayon)) ? Number(p.rayon) : null;
    const ville = String(p.ville || e.ville).replace(/[^\p{L}' -]/gu, "").trim().slice(0, 60), cp = /^\d{5}$/.test(p.cp || "") ? p.cp : ville === e.ville ? e.cp : "";
    const sp = specialite(metier, String(p.specialite || "")); // null = « je ne sais pas encore » : tout le métier
    const pt = await geocoder(ville, cp).catch(() => null);
    if (!pt) return res.status(400).json({ ok: false, erreur: "Ville introuvable. Ajoutez le code postal." });
    const [m, pop, avis] = await Promise.all([
      marche(metier, pt.cp, sp).catch((x) => { console.error("audit marche:", x.message); return null; }),
      populations(pt).catch((x) => { console.error("audit population:", x.message); return null; }),
      e.avis?.trouve ? e.avis : !e.entreprise ? null : chercherAvisGoogle({ entreprise: e.entreprise, ville: e.ville }).catch((x) => { console.error("audit avis:", x.message); return null; }),
    ]);
    // Département → zone, au prorata de la population. Sans population : non calculé plutôt que faux.
    const k = pop?.departement && m && m.lieu !== "France" ? 1 / pop.departement : null;
    const rechercher = (habitants) => (k == null ? null : Math.round((m.bonnes + (m.toutes - m.bonnes) * 0.25) * k * habitants));
    // Demande locale comparée à la moyenne nationale, par habitant
    const indice = k != null && m.communNb >= 3 && m.communFrance > 0 ? (m.communLocal / pop.departement) / (m.communFrance / pop.france) : null;
    // 01/01/2027 (demande de Cyrille) : pas de distance à choisir, on calcule les contacts possibles à chaque distance
    const calculs = pop ? parDistance(RAYONS.map((r) => ({ rayon: r, population: pop.parRayon[r], recherches: rechercher(pop.parRayon[r]) })), { cpc: m?.cpc, indice }) : [];
    const rayon = choisi || distanceConseillee(calculs) || 30;
    const est = calculs.find((z) => z.rayon === rayon) || { ...estimer({ cpc: m?.cpc, indice }), population: null, recherches: null }, recherches = est.recherches;
    const resultat = { entreprise: e.entreprise, ville: pt.ville, cp: pt.cp, metier, metierNom: NOMS[metier], specialite: sp?.cle || null, specialiteNom: sp?.nom || null, plusDemandes: k == null ? [] : (m.parTravaux || []).map(({ cle, nom }) => ({ cle, nom })), departementNom: m?.lieu || null, rayon, prix: 150, mini: est.mini, maxi: est.maxi, contacts: est.contacts, population: est.population || null,
      recherches, demande: indice == null ? null : indice >= 1.2 ? "plus forte que la moyenne" : indice <= 0.8 ? "plus faible que la moyenne" : "dans la moyenne", concurrence: m?.concurrence || null, partGoogle: est.partGoogle, mots: k == null ? [] : m.mots.map((x) => x.texte).slice(0, 5),
      avis: avis?.trouve ? { trouve: true, note: avis.note, nb: avis.nb } : avis ? { trouve: false } : null };
    const detail = (z) => ({ potentiel: potentiel({ population: z.population, indice, rayon: z.rayon, parRayon: pop?.parRayon, concurrence: m?.concurrence, travaux: sp?.nom, recherches: z.recherches }), plan: plan({ ...resultat, rayon: z.rayon, partGoogle: z.partGoogle }) });
    Object.assign(resultat, detail({ ...est, rayon }));
    // Tout est envoyé d'un coup : changer de distance sur la page ne relance pas le calcul
    const zones = calculs.map(({ rayon: r, contacts, mini, maxi, population, recherches: n, partGoogle, clicsGoogle }) => ({ rayon: r, contacts, mini, maxi, population, recherches: n, partGoogle, clicsGoogle }));
    resultat.conseils = conseils(resultat);

    const deja = e.siren ? await sb(`audits_artisans?siren=eq.${e.siren}&created_at=gte.${jours(1)}&select=id&limit=1`) || [] : [];
    await sb("audits_artisans", { method: "POST", prefer: "return=minimal", body: JSON.stringify({ siren: e.siren, entreprise: e.entreprise, ville: pt.ville, code_postal: pt.cp, metier, rayon_km: rayon, mini: est.mini, maxi: est.maxi,
      resultat: { ...resultat, zones, cpc: m?.cpc ?? null, clicsGoogle: est.clicsGoogle, departement: m, indice }, source: String(p.source || "direct").slice(0, 30), artisan_id: e.id || null }) }).catch((x) => console.error("audit enregistrement:", x.message));
    if (/^[0-9a-f-]{36}$/i.test(p.e || "")) await noterVisiteMail(p.e, "audit").catch((x) => console.error("audit mail:", x.message));
    if (!deja.length && p.source !== "test") await envoyerMail({ to: EMAIL_RMS, subject: `📊 Audit gratuit : ${e.entreprise || NOMS[metier]} (${pt.ville})`,
      html: `<p><b>${esc(e.entreprise || "Un artisan (entreprise non indiquée)")}</b> vient de faire son audit gratuit.</p><p>${esc(NOMS[metier])}${sp ? " · veut développer : <b>" + esc(sp.nom) + "</b>" : ""} · ${esc(pt.ville)} (${esc(pt.cp)}) <br>Distance conseillée : <b>${rayon} km</b><br>Résultat affiché : <b>${est.contacts} contact${est.contacts > 1 ? "s" : ""}</b> pour 150 € HT (estimation).<br>${zones.length ? `Par distance : ${zones.map((z) => `${z.rayon} km = ${z.contacts}`).join(", ")}.<br>` : ""}Potentiel de la zone : <b>${esc(resultat.potentiel.niveau || "non mesuré")}</b>.<br>Recherches Google dans la zone : ${recherches ?? "non disponible"} par mois.</p>` }).catch(() => {});
    return res.json({ ok: true, ...resultat, zones: zones.map((z) => ({ ...z, ...detail(z) })) });
  } catch (x) {
    console.error("audit:", x.message);
    return res.status(500).json({ ok: false, erreur: "L'audit n'a pas pu se terminer, réessayez dans une minute." });
  }
}
