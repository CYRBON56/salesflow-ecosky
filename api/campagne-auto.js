// api/campagne-auto.js — 17/12/2026 : campagne SMS automatique Skyeco (≈100 par jour, sauf le dimanche)
// Lancé par les crons Vercel (10h et 18h, heure de Paris en hiver), 50 SMS par passage.
// 1. envoie d'abord les espaces déjà préparés et pas encore contactés ;
// 2. complète avec de nouvelles entreprises (vérifiées dans le registre officiel), crée leur espace,
//    leurs annonces en brouillon, leur note Google, puis envoie le SMS ;
// 3. envoie un seul mail récapitulatif à RMS.
// Accès : cron Vercel (CRON_SECRET) ou jeton app_secrets.campagne_sms_token (POST { token, quota, essai }).
import crypto from "node:crypto";
import { sb, telInter, envoyerMail, esc, EMAIL_RMS } from "./_artisan-lib.js";
import { sendSms } from "./_sms.js";
import { texteInvitation } from "./campagne-sms.js";
import { chercherAvisGoogle } from "./_avis-google.js";

const BASE = "https://www.skyeco.fr"; // 18/12/2026 : liens sur skyeco.fr (relayés vers SalesFlow) plutôt que vercel.app, jugé « spam »
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const egal = (a, b) => { const x = Buffer.from(String(a || "")), y = Buffer.from(String(b || "")); return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y); };

// ---------- Noms propres ----------
const FORMES = /\b(SARL|SAS|SASU|EURL|EI|SA|SNC|ENTR|ENTREPRISE INDIVIDUELLE)\b\.?/gi;
const PETITS = new Set(["de", "du", "des", "et", "la", "le", "les", "sur", "sous", "en", "aux", "d", "l"]);
function joli(mot, i) {
  if (/^[A-Z0-9&+.]{2,4}$/.test(mot) && !/^(LA|LE|LES|DE|DU|DES|ET|SUR|EN)$/.test(mot)) return mot.replace(/\./g, ""); // sigle
  const m = mot.toLowerCase();
  if (i > 0 && PETITS.has(m)) return m;
  return m.charAt(0).toUpperCase() + m.slice(1);
}
const ACCENTS = [[/\bMACONNERIE\b/gi, "Maçonnerie"], [/\bMACON\b/gi, "Maçon"], [/\bBATIMENTS?\b/gi, (s) => (s.length > 8 ? "Bâtiments" : "Bâtiment")],
  [/\bRENOVATIONS?\b/gi, (s) => (s.length > 10 ? "Rénovations" : "Rénovation")], [/\bRENOV\b/gi, "Rénov"], [/\bFACADES?\b/gi, "Façade"], [/\bGENERALE?\b/gi, (s) => (s.length > 7 ? "Générale" : "Général")]];
export function nomPropre(brut) {
  let n = String(brut || "").replace(/\s+/g, " ").trim();
  const par = n.match(/^(.*?)\s*\((.*)\)\s*$/);
  if (par) n = par[1].trim() || par[2].trim();
  n = n.replace(FORMES, " ").replace(/\s+/g, " ").trim();
  n = n.split(" ").map(joli).join(" ");
  for (const [re, r] of ACCENTS) n = n.replace(re, r);
  return n.slice(0, 60) || String(brut).slice(0, 60);
}
export function villePropre(c) {
  return String(c || "").toLowerCase().split(/([- ])/).map((p, i) => (/^[- ]$/.test(p) ? p : (i > 0 && PETITS.has(p) ? p : p.charAt(0).toUpperCase() + p.slice(1))))
    .join("").replace(/\bD'(\w)/g, (m, l) => "d'" + l.toUpperCase()).replace(/^Saint /, "Saint-");
}
const metierDe = (nom) => (/RENOV/i.test(nom) && !/MA[CÇ]ON|GROS|CONSTRU/i.test(nom) ? "renovation" : "maconnerie");
const aVille = (v) => (/^Les /.test(v) ? "aux " + v.slice(4) : /^Le /.test(v) ? "au " + v.slice(3) : "à " + v);

// 19/12/2026 : un jeu de textes par métier (avant : seulement maçonnerie et rénovation,
// un terrassier recevait des annonces « salle de bain, cuisine »).
// t = titres Google (30 car. max), d1/d2 = descriptions (90 car. max), intro/liste = texte Facebook.
const METIERS = {
  maconnerie: { groupe: "Maçonnerie", pro: "Maçon", devis: "Devis Maçonnerie Gratuit", local: "Artisan Maçon Local",
    t: ["Extension et Agrandissement", "Murs, Clôtures et Murets", "Dalle et Terrasse Béton", "Rénovation de Façade", "Petite Maçonnerie", "Ouverture de Mur Porteur"],
    d1: (a) => `Maçonnerie, extensions, murs, dalles et façades ${a}.`, d2: "Votre maçon local étudie votre projet et vous fait un devis détaillé et gratuit.",
    intro: (a) => `Un projet de maçonnerie ${a} ou aux alentours ? 🧱`, liste: "Extension, mur de clôture, dalle, terrasse, ouverture, façade…",
    mt: "Devis maçonnerie gratuit", md: "Artisan maçon " },
  renovation: { groupe: "Rénovation", pro: "Rénovation", devis: "Devis Rénovation Gratuit", local: "Artisan Rénovation Local",
    t: ["Rénovation Salle de Bain", "Rénovation de Cuisine", "Peinture et Revêtements", "Carrelage et Faïence", "Cloisons et Plafonds", "Rénovation Appartement"],
    d1: (a) => `Rénovation intérieure : salle de bain, cuisine, peinture, sols ${a}.`, d2: "Un artisan local étudie votre projet et vous fait un devis détaillé et gratuit.",
    intro: (a) => `Un projet de rénovation ${a} ou aux alentours ? 🏠`, liste: "Salle de bain, cuisine, peinture, sols, cloisons…",
    mt: "Devis rénovation gratuit", md: "Artisan rénovation " },
  terrassement: { groupe: "Terrassement", pro: "Terrassier", devis: "Devis Terrassement Gratuit", local: "Terrassier Local",
    t: ["Terrassement et Tranchées", "Assainissement Individuel", "Raccordement Tout-à-l'Égout", "Drainage de Maison", "Préparation de Terrain", "Accès et Plateformes"],
    d1: (a) => `Terrassement, tranchées, assainissement et drainage ${a}.`, d2: "Votre terrassier local, avec ses propres engins, vous fait un devis gratuit.",
    intro: (a) => `Un projet de terrassement ${a} ou aux alentours ? 🚜`, liste: "Terrassement, tranchée, assainissement, tout-à-l'égout, drainage, accès…",
    mt: "Devis terrassement gratuit", md: "Terrassier " },
  chauffage: { groupe: "Chauffage", pro: "Chauffagiste", devis: "Devis Chauffage Gratuit", local: "Chauffagiste Local",
    t: ["Pompe à Chaleur", "Remplacement de Chaudière", "Entretien Chaudière", "Plomberie et Sanitaire", "Chauffe-Eau et Ballon", "Dépannage Chauffage"],
    d1: (a) => `Chauffage, pompe à chaleur, chaudière et plomberie ${a}.`, d2: "Votre chauffagiste local étudie votre installation et vous fait un devis gratuit.",
    intro: (a) => `Un projet de chauffage ${a} ou aux alentours ? 🔥`, liste: "Pompe à chaleur, chaudière, chauffe-eau, plomberie, entretien…",
    mt: "Devis chauffage gratuit", md: "Chauffagiste " },
  menuiserie: { groupe: "Menuiserie", pro: "Menuisier", devis: "Devis Menuiserie Gratuit", local: "Menuisier Local",
    t: ["Fenêtres et Baies Vitrées", "Portes et Portes d'Entrée", "Volets et Volets Roulants", "Placards et Dressings", "Escaliers sur Mesure", "Parquet et Terrasse Bois"],
    d1: (a) => `Menuiserie : fenêtres, portes, volets, placards, escaliers ${a}.`, d2: "Votre menuisier local prend les mesures et vous fait un devis gratuit.",
    intro: (a) => `Un projet de menuiserie ${a} ou aux alentours ? 🪚`, liste: "Fenêtres, portes, volets, placards, escaliers, parquet…",
    mt: "Devis menuiserie gratuit", md: "Menuisier " },
  isolation: { groupe: "Isolation", pro: "Isolation", devis: "Devis Isolation Gratuit", local: "Artisan Isolation Local",
    t: ["Isolation des Combles", "Isolation des Murs", "Isolation Extérieure", "Isolation des Sols", "Plâtrerie et Placo", "Économies d'Énergie"],
    d1: (a) => `Isolation des combles, murs et sols, plâtrerie ${a}.`, d2: "Un artisan local étudie votre logement et vous fait un devis détaillé et gratuit.",
    intro: (a) => `Un projet d'isolation ${a} ou aux alentours ? 🏡`, liste: "Combles, murs, isolation extérieure, sols, placo…",
    mt: "Devis isolation gratuit", md: "Artisan isolation " },
  paysage: { groupe: "Paysage", pro: "Paysagiste", devis: "Devis Paysagiste Gratuit", local: "Paysagiste Local",
    t: ["Création de Jardin", "Entretien de Jardin", "Terrasse et Allées", "Clôtures et Portails", "Taille et Élagage", "Gazon et Plantations"],
    d1: (a) => `Création et entretien de jardins, terrasses, allées ${a}.`, d2: "Votre paysagiste local vient voir votre terrain et vous fait un devis gratuit.",
    intro: (a) => `Un projet de jardin ${a} ou aux alentours ? 🌳`, liste: "Création de jardin, terrasse, allées, clôtures, taille, gazon…",
    mt: "Devis paysagiste gratuit", md: "Paysagiste " },
};
export const METIERS_ANNONCE = Object.keys(METIERS);

export function annonce(slug, ent, ville, metier) {
  const m = METIERS[metier] ? metier : "renovation", M = METIERS[m];
  const a = aVille(ville), p = "près de " + ville;
  const cand = [ent, M.pro + " " + a, M.pro + " " + p, M.devis, M.local, ...M.t, "Devis Gratuit Sans Engagement", "Rappel Rapide par l'Artisan", "Intervention à 30 km", "Artisan " + p];
  const titres = [...new Set(cand.filter((t) => [...t].length <= 30))].slice(0, 15);
  const d4 = `Devis gratuit et sans engagement, ${a} et dans un rayon de 30 km.`;
  const descriptions = [
    M.d1(a).slice(0, 90),
    M.d2.slice(0, 90),
    "Décrivez vos travaux en 2 minutes : l'artisan vous rappelle rapidement.",
    [...d4].length <= 90 ? d4 : `Devis gratuit et sans engagement, ${a} et 30 km autour.`.slice(0, 90),
  ];
  const texte = `${M.intro(a)}\n\n${M.liste} ${ent} s'occupe de votre chantier de A à Z.`
    + "\n\n✅ Artisan local\n✅ Devis gratuit et détaillé\n✅ Réponse rapide\n\nDécrivez votre projet en 2 minutes, l'artisan vous rappelle.";
  return {
    statut: "BROUILLON", groupe: M.groupe, lien: `${BASE}/vitrine.html?s=${slug}&utm_source=google`, titres, descriptions,
    meta: { texte, titre: M.mt, description: M.md + a, bouton: "GET_QUOTE", image: `${BASE}/vitrine/${m}.jpg` },
  };
}
export const MOTS = {
  maconnerie: "maçon, maçonnerie, entreprise de maçonnerie, artisan maçon, devis maçonnerie, extension maison, agrandissement maison, construction garage, mur de clôture, muret, dalle béton, terrasse béton, chape béton, fondations, ouverture mur porteur, rénovation façade, ravalement façade, enduit façade, petite maçonnerie",
  renovation: "rénovation maison, rénovation appartement, entreprise rénovation, artisan rénovation, rénovation salle de bain, rénovation cuisine, travaux de rénovation, peinture intérieure, pose carrelage, faïence, cloison placo, faux plafond, devis rénovation",
  terrassement: "terrassement, terrassier, entreprise de terrassement, devis terrassement, tranchée, assainissement individuel, fosse septique, micro station, raccordement tout à l'égout, tout à l'égout, drainage maison, drain périphérique, préparation terrain, viabilisation terrain, accès maison, plateforme",
  chauffage: "chauffagiste, chauffage, pompe à chaleur, installation pompe à chaleur, pac air eau, remplacement chaudière, chaudière gaz, chaudière fioul, entretien chaudière, plombier chauffagiste, chauffe eau, ballon thermodynamique, plancher chauffant, dépannage chauffage, devis chauffage",
  menuiserie: "menuisier, menuiserie, entreprise de menuiserie, fenêtres, pose fenêtre, baie vitrée, porte d'entrée, volets roulants, volets, placard sur mesure, dressing sur mesure, escalier bois, parquet, terrasse bois, devis menuiserie",
  isolation: "isolation, isolation combles, isolation maison, isolation murs, isolation extérieure, isolation thermique, isolation sol, plaquiste, plâtrerie, placo, isolation toiture, artisan isolation, devis isolation",
  paysage: "paysagiste, création jardin, aménagement jardin, entretien jardin, jardinier, terrasse jardin, allée jardin, clôture jardin, taille de haie, élagage, pose gazon, engazonnement, plantation, aménagement extérieur, devis paysagiste",
};
export const MOINS = "emploi, recrutement, offre d'emploi, formation, salaire, stage, apprentissage, location, occasion, pdf, définition, cours, bricolage, tuto, leroy merlin, castorama, brico dépôt, point p";

export async function registre(siren) {
  for (let essai = 0; essai < 3; essai++) {
    const r = await fetch(`https://recherche-entreprises.api.gouv.fr/search?q=${siren}&per_page=1`);
    if (r.status === 429) { await pause(1500); continue; }
    if (!r.ok) return null;
    const j = await r.json();
    return (j.results || []).find((x) => x.siren === siren) || null;
  }
  return null;
}

async function preparer(c, video) {
  const e = await registre(c.siren);
  if (!e || e.etat_administratif !== "A" || !["NN", "00", "01", "02", null].includes(e.tranche_effectif_salarie ?? null)) {
    await sb("campagne_ecartes", { method: "POST", prefer: "resolution=ignore-duplicates,return=minimal", body: JSON.stringify({ siren: c.siren, raison: !e ? "introuvable" : e.etat_administratif !== "A" ? "fermée" : "trop grande" }) });
    return null;
  }
  const ent = nomPropre(c.nom);
  const ville = villePropre(e.siege?.libelle_commune || "");
  const m = metierDe(c.nom);
  const base = ent.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "artisan";
  const slug = `${base}-${100 + Math.floor(Math.random() * 900)}`;
  const fiche = {
    slug, entreprise: ent, telephone: telInter(c.portable), code_acces: crypto.randomBytes(16).toString("hex"), metiers: [m], zone: ville,
    adresse: e.siege?.adresse || ville, siret: e.siege?.siret || null, actif: false, prospect: true,
    invitation_token: crypto.randomBytes(18).toString("base64url"), source_siren: c.siren, invitation_video: video, rayon_km: 30,
    annonce: annonce(slug, ent, ville, m), mots_cles_plus: MOTS[m], mots_cles_moins: MOINS,
  };
  try { fiche.avis_google = await chercherAvisGoogle({ entreprise: ent, ville }); } catch { /* note Google facultative */ }
  const r = await sb("artisans_clients", { method: "POST", prefer: "return=representation", body: JSON.stringify(fiche) });
  return r?.[0] || null;
}

async function envoyer(a) {
  const tel = telInter(a.telephone), fin = tel.replace(/\D/g, "").slice(-9);
  const stop = await sb(`sms_stop?telephone=eq.${encodeURIComponent("+33" + fin)}&select=telephone`) || [];
  if (stop.length) return "stop";
  // On réserve la ligne avant d'envoyer, pour ne jamais envoyer deux fois
  const pris = await sb(`artisans_clients?id=eq.${a.id}&sms_invitation_le=is.null`, { method: "PATCH", prefer: "return=representation", body: JSON.stringify({ sms_invitation_le: new Date().toISOString() }) });
  if (!pris?.length) return "deja";
  const ok = await sendSms(tel, texteInvitation(a.entreprise, a.invitation_token));
  if (!ok) { await sb(`artisans_clients?id=eq.${a.id}`, { method: "PATCH", prefer: "return=minimal", body: JSON.stringify({ sms_invitation_le: null }) }); return "erreur"; }
  return "ok";
}

export default async function handler(req, res) {
  const cron = req.headers.authorization === `Bearer ${process.env.CRON_SECRET}` && !!process.env.CRON_SECRET;
  const b = typeof req.body === "object" && req.body ? req.body : {};
  if (!cron) {
    const [s] = await sb("app_secrets?cle=eq.campagne_sms_token&select=valeur") || [];
    if (req.method !== "POST" || !egal(b.token, s?.valeur)) return res.status(401).json({ ok: false });
  }
  const jour = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", weekday: "long" }).format(new Date());
  if (jour === "dimanche" && !b.forcer) return res.json({ ok: true, rien: "dimanche" });
  // Jours fériés fixes : pas de SMS de prospection
  const jm = new Intl.DateTimeFormat("fr-FR", { timeZone: "Europe/Paris", day: "2-digit", month: "2-digit" }).format(new Date());
  if (["01/01", "01/05", "08/05", "14/07", "15/08", "01/11", "11/11", "25/12"].includes(jm) && !b.forcer) return res.json({ ok: true, rien: "jour férié" });
  const [pause_] = await sb("app_secrets?cle=eq.campagne_auto_pause&select=valeur") || [];
  if (pause_?.valeur === "1" && !b.forcer) return res.json({ ok: true, rien: "campagne en pause" });

  const quota = Math.min(Math.max(parseInt(b.quota || "50", 10) || 50, 1), 60);
  const essai = !!b.essai; // essai : prépare sans envoyer
  const bilan = { envoyes: [], prepares: 0, ecartes: 0, stop: 0, erreurs: 0 };

  // 1. espaces déjà prêts, pas encore contactés
  const prets = await sb(`artisans_clients?prospect=eq.true&actif=eq.false&source_siren=not.is.null&sms_invitation_le=is.null&invitation_token=not.is.null&telephone=not.is.null&slug=not.like.*test*&select=id,entreprise,telephone,invitation_token,invitation_video,zone&order=created_at.asc&limit=${quota}`) || [];
  const aEnvoyer = essai && b.nouveaux ? [] : [...prets];

  // 2. compléter avec de nouvelles entreprises
  if (aEnvoyer.length < quota) {
    const cands = await sb("rpc/campagne_candidats", { method: "POST", body: JSON.stringify({ n: (quota - aEnvoyer.length) * 2 }) }) || [];
    let i = 0;
    for (const c of cands) {
      if (aEnvoyer.length >= quota) break;
      let a = null;
      try { a = await preparer(c, i++ % 2 === 0 ? "a" : "b"); } catch (e) { console.error("campagne-auto preparer", c.siren, e?.message); }
      if (a) { aEnvoyer.push(a); bilan.prepares++; } else bilan.ecartes++;
      await pause(250);
    }
  }

  if (!essai) {
    for (const a of aEnvoyer) {
      const r = await envoyer(a);
      if (r === "ok") bilan.envoyes.push(a); else if (r === "stop") bilan.stop++; else if (r === "erreur") bilan.erreurs++;
    }
  }

  const restants = (await sb("rpc/campagne_candidats", { method: "POST", body: JSON.stringify({ n: 1000 }) }) || []).length;
  if (bilan.envoyes.length || bilan.erreurs || restants < 200) {
    const lignes = bilan.envoyes.map((a) => `<li>${esc(a.entreprise)} – ${esc(a.zone || "")} (vidéo ${a.invitation_video === "b" ? "B" : "A"})</li>`).join("");
    await envoyerMail({ to: EMAIL_RMS, subject: `📲 Campagne Skyeco : ${bilan.envoyes.length} SMS envoyés`,
      html: `<p>${bilan.envoyes.length} SMS envoyés (${bilan.prepares} nouveaux espaces créés, ${bilan.ecartes} entreprises écartées, ${bilan.stop} en liste STOP, ${bilan.erreurs} erreurs).</p><ul>${lignes}</ul><p>Entreprises encore disponibles : <b>${restants}</b>${restants < 200 ? " – il faudra bientôt une nouvelle source de contacts." : ""}</p>` });
  }
  return res.json({ ok: true, essai, envoyes: bilan.envoyes.length, prepares: bilan.prepares, ecartes: bilan.ecartes, stop: bilan.stop, erreurs: bilan.erreurs, restants, prets: essai ? aEnvoyer.length : undefined });
}
