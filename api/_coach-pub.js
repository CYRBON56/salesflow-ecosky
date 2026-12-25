// api/_coach-pub.js — 17/12/2026 : « Coach pub », l'expert Google Ads + Meta Ads de l'espace artisan.
// 1. rassemble les vrais chiffres (campagne Google, termes tapés, mots-clés, annonces Meta, demandes de devis) ;
// 2. interroge le planificateur de mots-clés Google (recherches/mois et prix du clic dans le département) ;
// 3. fait analyser le tout par l'IA, avec une méthode d'expert écrite ci-dessous et une recherche web ;
// 4. renvoie un plan clair : objectif réaliste pour 150 €, mots-clés rentables, mots à exclure, annonces, actions.
import { sb, affiche } from "./_artisan-lib.js";
import { googleAdsConfigure, compteAds, statsParJour, motsClesPerf, termesRecherche, prixMotsCles, annoncesActives } from "./_google-ads.js";
import { annoncesMeta } from "./_meta-ads.js";
import { classer } from "./_intentions.js";
import { affirmationRisquee } from "./_atelier.js";

const KEY = process.env.ANTHROPIC_API_KEY;
const COMPTE_PLANIFICATEUR = process.env.GOOGLE_ADS_CUSTOMER_ID || "7849903984"; // lecture seule

// Points de départ du planificateur, par métier : des recherches de gens prêts à acheter
const GRAINES = {
  maconnerie: ["maçon", "entreprise maçonnerie", "extension maison", "mur de clôture", "dalle béton", "ouverture mur porteur", "ravalement façade"],
  renovation: ["entreprise rénovation", "rénovation maison", "rénovation salle de bain", "rénovation appartement", "rénovation cuisine", "plaquiste"],
  terrassement: ["terrassement", "terrassier", "assainissement individuel", "fosse septique", "micro station", "raccordement tout à l'égout", "drainage maison"],
  assainissement: ["assainissement individuel", "fosse septique", "micro station épuration", "mise aux normes assainissement", "raccordement tout à l'égout"],
  paysage: ["paysagiste", "entretien jardin", "élagage", "aménagement jardin", "taille de haie"],
  chauffage: ["chauffagiste", "pompe à chaleur", "remplacement chaudière", "entretien chaudière", "dépannage chauffage"],
  enr: ["panneaux solaires", "pompe à chaleur", "poêle à granulés", "installateur photovoltaïque", "chauffe eau thermodynamique"],
  isolation: ["isolation combles", "isolation extérieure", "isolation maison", "isolation thermique"],
  menuiserie: ["menuisier", "pose fenêtre", "changer fenêtres", "porte d'entrée", "volets roulants"],
};
function cleMetier(m) {
  m = String(m || "").toLowerCase();
  if (GRAINES[m]) return m;
  if (/terrass|vrd|drain/.test(m)) return "terrassement";
  if (/assain|égout|egout|anc/.test(m)) return "assainissement";
  if (/ma[cç]on/.test(m)) return "maconnerie";
  if (/paysag|jardin/.test(m)) return "paysage";
  if (/chauff/.test(m)) return "chauffage";
  if (/menuis/.test(m)) return "menuiserie";
  if (/isol/.test(m)) return "isolation";
  return "renovation";
}

// La méthode de l'expert (ce que font les meilleurs annonceurs locaux du bâtiment)
const METHODE = `Tu es le meilleur expert français de la publicité Google Ads et Meta Ads pour les artisans du bâtiment.
Ton seul objectif : obtenir le plus de DEMANDES DE DEVIS possible au coût le plus bas, avec un budget de 150 € par mois.

Ta méthode, issue des meilleures pratiques des annonceurs locaux qui réussissent :
GOOGLE
- Viser l'intention d'achat : « [métier] + [ville] », « devis [travaux] », « prix [travaux] », « entreprise [métier] », urgences. Bannir l'informatif (comment, tuto, norme, DTU, définition, pdf, formation, emploi, salaire, location, occasion, bricolage, magasins de bricolage).
- Correspondance EXPRESSION et EXACTE uniquement (jamais large avec un petit budget). 10 à 25 mots-clés très ciblés valent mieux que 100.
- Préférer les mots-clés à 1 €–4 € le clic avec un vrai volume ; éviter ceux > 6 € sauf intention très forte. Longue traîne = moins cher.
- Avec 150 €/mois (≈5 €/jour), concentrer : un seul groupe d'annonces par prestation phare, la zone où sont les clients, diffusion aux heures où les clients cherchent et où l'artisan peut rappeler.
- Annonce : 15 titres répartis en 4 familles, pour que Google en associe plusieurs (problème + solution + action) :
  · "probleme" (4) : le problème que le client veut régler, dans ses mots, en question. Ex. terrassier : « Terrain gorgé d'eau ? », « Fosse non conforme ? ».
  · "reassurance" (4) : une preuve VRAIE tirée des données : note Google exacte, nom de l'entreprise, artisan local avec la ville. S'il n'y a pas assez de preuves, mets-en moins et complète avec "solution".
  · "solution" (4) : le travail précis que fait l'artisan, avec les mots que les clients tapent ; la ville dans au moins un titre.
  · "action" (3) : ce que le client doit faire maintenant. Ex. « Demandez votre devis », « Décrivez vos travaux ».
  Chaque titre se comprend seul et dans n'importe quel ordre ; aucun doublon d'idée ; 30 caractères maximum, espaces compris ; pas de « ! ». N'épingle rien : Google teste les combinaisons.
  Si "google_annonces" contient 2 annonces ou plus, chacune vend un type de travaux différent : écris dans "annonces_google" des titres (mêmes 4 familles) et 2 à 4 descriptions PROPRES à chaque annonce, uniquement sur ses "travaux" ; reprends son numéro. Sinon laisse "annonces_google" vide.
  Extensions d'appel et de lieu en plus.
- Ciblage « présence » (personnes qui sont dans la zone), pas « intérêt ».
- RÈGLE STRICTE : chaque mot-clé proposé doit montrer que la personne veut un artisan, un devis ou un prix AVEC pose. Jamais un produit ou un métier seul trop vague (« pompe à chaleur », « fosse septique », « tranchée »). N'exclus jamais « gratuit » (il bloquerait « devis gratuit »).
- Ajouter chaque semaine les termes inutiles en mots exclus. Passer en « Maximiser les conversions » seulement après ~15 conversions suivies.
META (Facebook/Instagram)
- Une campagne Meta « Prospects » avec formulaire instantané n'envoie PAS de clic vers le site : clics_vers_site proche de 0 est NORMAL. Juge Meta sur prospects_formulaire_instantane (dans meta_annonces) et sur demandes_de_devis_30j.par_source.facebook_instagram_formulaire, jamais sur les clics.
- Pour les demandes de devis à bas coût : objectif « Prospects » avec formulaire instantané (pré-rempli, 3–4 questions dont une qui filtre : type de travaux, commune, délai) OU trafic vers une page avec formulaire court ; Meta est souvent 3 à 10 fois moins cher par contact que Google pour les travaux visibles (extérieur, rénovation, avant/après), mais les contacts sont moins « chauds » : il faut rappeler vite (dans l'heure).
- Visuel : photo réelle de chantier ou avant/après, l'artisan en photo, pas d'image de banque. Texte court, local (« à Plérin et alentours »), une offre claire.
- Rayon 15–40 km, 25–65 ans, propriétaires implicites (pas de ciblage trop étroit : laisser l'algorithme trouver), placements automatiques.
- Juger sur 7 jours minimum ; couper ce qui coûte > 2× la moyenne.
RÉPARTITION ET OBJECTIF
- Estime HONNÊTEMENT le nombre de demandes de devis pour 150 € selon le métier, la zone et les prix du clic fournis. Ne promets jamais un résultat garanti. Si 10 demandes pour 150 € n'est pas réaliste pour ce métier, dis-le et explique comment s'en approcher (Meta formulaire instantané, avis Google, rappel rapide, zone resserrée).
- Si les données réelles de la campagne sont fournies, fais un vrai audit : ce qui marche, ce qui gaspille, quoi couper, quoi renforcer, avec les chiffres.
- Tiens compte de l'ancienneté de la campagne (google_premier_jour_diffusion, aujourdhui) : avant 7 jours de diffusion, les chiffres sont trop faibles pour conclure, dis-le et ne déclare pas d'échec. Les chiffres Meta fournis couvrent toute la vie des annonces.
- N'invente AUCUN fait sur l'artisan (années d'expérience, adresse, engins, délais garantis, labels) : utilise seulement les données fournies ou ce que tu as trouvé sur le web à son sujet ; sinon écris des textes sans ces affirmations.
LIRE LES CHIFFRES SANS SE TROMPER
- Peu de données ne prouve rien : zéro demande après 5 ou 10 clics est normal ; n'accuse un mot-clé qu'à partir d'environ 30 clics, une annonce Facebook qu'après avoir dépensé environ 3 fois le coût visé par demande. Exception : un mot-clé hors sujet se coupe tout de suite.
- Google cache une partie des recherches tapées : la liste fournie est un échantillon, dis-le si tu t'appuies dessus.
- Regarde dans cet ordre : la dépense, les clics, les demandes, l'annonce qui s'use, la vitrine, puis le comptage. Une cause en haut explique souvent ce qui va mal en bas.
- Ne conseille pas d'augmenter le budget de plus de 20 % d'un coup. Ne coupe pas la seule annonce qui tourne sans remplaçante.
- Termine par UNE SEULE décision : "ATTENDRE" (trop tôt ou variation normale), "CORRIGER" (problème précis et connu), "TESTER" (une idée à essayer, avec le chiffre à regarder et la date du bilan) ou "VERIFIER" (chiffres incohérents ou absents ; elle passe avant les autres).
- Dans "manque", cite les informations absentes qui changeraient ton avis. N'estime jamais un chiffre absent.
Tu peux faire 2 ou 3 recherches web pour voir les annonces et les prix des concurrents du secteur.

Écris en français simple, vouvoiement, phrases courtes, aucun jargon sans explication.
Après tes éventuelles recherches web, n'écris AUCUN texte d'analyse : réponds UNIQUEMENT par le JSON entre <json> et </json> (tout ton audit va dans ses champs) :
{"score":72,"resume":"2-3 phrases","decision":{"type":"TESTER","pourquoi":"1-2 phrases"},"manque":["information absente"],"objectif":{"budget":150,"demandes":"6 à 10","cout_par_demande":"15 à 25 €","explication":""},
"repartition":{"google":40,"meta":60,"pourquoi":""},
"mots_cles":[{"texte":"terrassement plérin","type":"PHRASE","recherches":90,"cpc":2.1,"pourquoi":""}],
"exclure":["tuto","emploi"],
"titres":{"probleme":["4 titres ≤30 caractères"],"reassurance":["4 titres"],"solution":["4 titres"],"action":["3 titres"]},"descriptions":["≤90 caractères","…"],
"annonces_google":[{"numero":1,"titres":{"probleme":[],"reassurance":[],"solution":[],"action":[]},"descriptions":["≤90 caractères"]}],
"meta":{"texte":"","titre":"≤40 caractères","format":"Formulaire instantané","ciblage":""},
"actions":[{"titre":"","detail":"","priorite":1,"type":"exclure","params":{}}]}

CHAQUE ACTION a un "type" qui permet de l'appliquer automatiquement d'un clic. Types possibles et leurs "params" :
- "mots_cles" : ajouter des mots-clés → {"mots":[{"texte":"devis terrassement","type":"EXACT"}]}
- "exclure" : ajouter des mots exclus → {"mots":["emploi","tuto"]}
- "pause_mots_cles" : mettre en pause des mots-clés EXISTANTS (texte exact tiré de google_mots_cles) → {"mots":["tranchée"]}
- "rayon" : changer le rayon de diffusion → {"km":30} (entre 10 et 100)
- "horaires" : heures de diffusion Google → {"jours":[1,2,3,4,5,6],"debut":7,"fin":20} (1 = lundi … 7 = dimanche, heures entières 0–24)
- "annonce_google" : remplacer les textes de l'annonce Google par les "titres" et "descriptions" donnés plus haut, ou par "annonces_google" s'il y a plusieurs annonces (ne les recopie pas ; une seule action de ce type) → {}
- "pause_annonce_meta" : mettre en pause une annonce Facebook (id tiré de meta_annonces) → {"id":"123"}
- "texte_meta" : remplacer le texte d'une annonce Facebook (id tiré de meta_annonces) → {"id":"123","texte":"","titre":"≤40 car."}
- "info" : conseil que l'artisan doit faire lui-même (rappeler vite, avis Google, budget, formulaire instantané à créer…) → {}
N'utilise pas d'autre type. Pour une campagne pas encore en ligne, n'utilise que mots_cles, exclure, rayon, annonce_google, texte_meta (sans id) et info.`;

// 25/12/2026 : 15 titres en 4 familles (problème, réassurance, solution, action) ; accepte aussi l'ancienne liste simple
export const FAMILLES = ["probleme", "reassurance", "solution", "action"];
export function preparerTitres(brut, avis) {
  const liste = Array.isArray(brut) ? brut : FAMILLES.flatMap((f) => (Array.isArray(brut?.[f]) ? brut[f] : []));
  const note = avis?.trouve && Number(avis.note) ? String(avis.note).replace(".", ",") : null;
  const vus = new Set();
  return liste.map((x) => String(x || "").replace(/\s+/g, " ").trim()).filter((t) => {
    const cle = t.toLowerCase();
    if (!t || [...t].length > 30 || t.includes("!") || vus.has(cle) || affirmationRisquee(t)) return false;
    // une note, des étoiles ou un nombre d'avis ne passent que s'ils correspondent à la vraie fiche Google
    if (/\/\s*5\b|étoile|★|\bavis\b/i.test(t)) {
      if (!note) return false;
      const chiffres = t.replace(/\/\s*5\b/g, "").match(/\d+(?:[.,]\d+)?/g) || [];
      if (chiffres.some((n) => ![note, String(avis.nb)].includes(n.replace(".", ",")))) return false;
    }
    vus.add(cle);
    return true;
  }).slice(0, 15);
}

const preparerDescriptions = (x) => [...new Set((Array.isArray(x) ? x : []).map((d) => String(d || "").replace(/\s+/g, " ").trim()))].filter((d) => d && [...d].length <= 90).slice(0, 4);
// 25/12/2026 : plusieurs annonces en ligne → chacune garde des textes adaptés à ses travaux
export function preparerAnnonces(brut, actives, avis) {
  const vus = new Set();
  return (Array.isArray(brut) ? brut : []).map((x) => {
    const n = Number(x?.numero), ad = Number.isInteger(n) ? actives[n - 1] : null;
    if (!ad || vus.has(ad.id)) return null;
    vus.add(ad.id);
    return { id: ad.id, groupe: String(ad.groupe || "").slice(0, 80), titres: preparerTitres(x.titres, avis), descriptions: preparerDescriptions(x.descriptions) };
  }).filter((x) => x && x.titres.length >= 3 && x.descriptions.length >= 2);
}

// 22/12/2026 : garde-fou — on ne coupe pas d'un clic une annonce ou un bon mot-clé jugé sur trop peu de données
export const DECISIONS = ["ATTENDRE", "CORRIGER", "TESTER", "VERIFIER"];
export const CLICS_MIN = 30, DEPENSE_MIN_META = 30;
export function pauseJustifiee(action, donnees, metiers) {
  const p = action.params || {};
  if (action.type === "pause_annonce_meta") {
    const a = (donnees.meta_annonces || []).find((x) => String(x.id) === String(p.id));
    return !!a && Number(a.depense_euros) >= DEPENSE_MIN_META;
  }
  if (action.type === "pause_mots_cles") {
    p.mots = (Array.isArray(p.mots) ? p.mots : []).filter((m) => {
      const texte = String(m?.texte || m || "").toLowerCase();
      if (classer(texte, metiers).note !== "bonne") return true; // hors sujet ou trop vague : on peut couper tout de suite
      const k = (donnees.google_mots_cles || []).filter((x) => String(x.texte).toLowerCase() === texte);
      return k.reduce((n, x) => n + (Number(x.clics) || 0), 0) >= CLICS_MIN;
    });
    return p.mots.length > 0;
  }
  return true;
}
export const TYPES = ["mots_cles", "exclure", "pause_mots_cles", "rayon", "horaires", "annonce_google", "pause_annonce_meta", "texte_meta", "info"];
function nombre(x) { const n = Number(x); return Number.isFinite(n) ? n : null; }

export async function auditPub(artisan) {
  const metier = cleMetier((artisan.metiers || [])[0]);
  const enLigne = !!(artisan.google_campaign || artisan.meta_campaign_id);
  const donnees = { entreprise: artisan.entreprise, metiers: artisan.metiers, zone: artisan.zone, adresse: artisan.adresse, rayon_km: artisan.rayon_km || 30,
    budget_mensuel: 150, campagne_en_ligne: enLigne, mots_cles_actuels: artisan.mots_cles_plus || "", exclus_actuels: artisan.mots_cles_moins || "",
    avis_google: artisan.avis_google?.trouve ? { note: artisan.avis_google.note, nb: artisan.avis_google.nb } : null };

  let actives = []; // annonces Google en ligne
  const t = [];
  // Planificateur de mots-clés Google (volumes et prix du clic dans le département)
  const graines = [...new Set([...GRAINES[metier], ...String(artisan.mots_cles_plus || "").split(/[,\n]/).map((x) => x.trim()).filter(Boolean)])].slice(0, 20);
  if (googleAdsConfigure()) {
    const compte = artisan.google_customer_id ? compteAds(artisan) : { id: COMPTE_PLANIFICATEUR, login: null, campagne: null, partage: false };
    t.push(prixMotsCles(compte, graines, artisan.adresse || artisan.zone).then((p) => {
      donnees.planificateur = { lieu: p.lieu, idees: p.idees.filter((i) => i.recherches >= 10).slice(0, 35) };
    }).catch((e) => console.error("coach-pub planificateur:", e.message)));
  }
  // Chiffres réels de la campagne Google
  if (artisan.google_campaign && googleAdsConfigure()) {
    const c = compteAds(artisan);
    const au = new Date().toISOString().slice(0, 10), du = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
    t.push(statsParJour(c, du, au).then((s) => { const jours = s.filter((j) => j.impressions > 0).map((j) => j.jour).sort(); donnees.google_premier_jour_diffusion = jours[0] || null; donnees.aujourdhui = au; donnees.google_30j = s.reduce((a, j) => ({ impressions: a.impressions + j.impressions, clics: a.clics + j.clics, cout: Math.round((a.cout + affiche(j.cout)) * 100) / 100, appels: a.appels + j.appels, conversions: a.conversions + j.conversions }), { impressions: 0, clics: 0, cout: 0, appels: 0, conversions: 0 }); }).catch((e) => console.error("coach-pub stats:", e.message)));
    t.push(annoncesActives(c).then((l) => {
      actives = l.filter((x) => x.statut === "ENABLED").slice(0, 8);
      donnees.google_annonces = actives.map((x, i) => ({ numero: i + 1, travaux: x.groupe, titres: x.titres, descriptions: x.descriptions, impressions: x.impressions, clics: x.clics }));
    }).catch((e) => console.error("coach-pub annonces:", e.message)));
    t.push(motsClesPerf(c).then((k) => { donnees.google_mots_cles = k.map(({ texte, type, impressions, clics, cout }) => ({ texte, type, impressions, clics, cout: affiche(cout) })); }).catch((e) => console.error("coach-pub mots:", e.message)));
    t.push(termesRecherche(c).then((k) => { donnees.google_termes_tapes = k.map((x) => ({ ...x, cout: affiche(x.cout) })); }).catch((e) => console.error("coach-pub termes:", e.message)));
  }
  // Chiffres réels Meta
  if (artisan.meta_campaign_id) {
    t.push(annoncesMeta(artisan.meta_campaign_id, "maximum").then((a) => { donnees.meta_annonces = a.map((x) => ({ id: x.id, titre: x.titre, texte: x.texte.slice(0, 200), impressions: x.impressions, clics_vers_site: x.clics, prospects_formulaire_instantane: x.prospects || 0, depense_euros: affiche(x.depense), statut: x.diffusion })); }).catch((e) => console.error("coach-pub meta:", e.message)));
  }
  // Demandes de devis reçues (30 jours)
  t.push(sb(`artisan_contacts?artisan_id=eq.${artisan.id}&created_at=gte.${new Date(Date.now() - 30 * 86400000).toISOString()}&select=source`).then((r) => {
    const parSource = {}; (r || []).forEach((x) => {
      // 18/12/2026 : « meta:<id> » = prospect d'un formulaire instantané Facebook/Instagram
      const k = /^meta:/.test(x.source || "") ? "facebook_instagram_formulaire" : (x.source || "autre");
      parSource[k] = (parSource[k] || 0) + 1; });
    donnees.demandes_de_devis_30j = { total: (r || []).length, par_source: parSource };
  }).catch(() => {}));
  // Compteur de la vitrine (visites → formulaire commencé → demande)
  t.push(sb(`vitrine_evenements?artisan_id=eq.${artisan.id}&le=gte.${new Date(Date.now() - 30 * 86400000).toISOString()}&select=type,source`).then((r) => {
    const v = { visites: 0, formulaires_commences: 0, demandes: 0, clics_appeler: 0, compteur_depuis: "17/12/2026" };
    (r || []).forEach((x) => { if (x.type === "visite") v.visites++; else if (x.type === "formulaire") v.formulaires_commences++; else if (x.type === "demande") v.demandes++; else if (x.type === "appel") v.clics_appeler++; });
    donnees.vitrine_30j = v;
  }).catch(() => {}));
  await Promise.all(t);

  if (!KEY) throw new Error("IA non configurée");
  const messages = [{ role: "user", content: "Voici les données de l'artisan. Fais ton audit et ton plan.\n" + JSON.stringify(donnees) }];
  let texte = "";
  for (let tour = 0; tour < 4; tour++) {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: "claude-sonnet-5-5", max_tokens: 16000, system: METHODE, messages,
        tools: [{ type: "web_search_20250305", name: "web_search", max_uses: 3 }] }),
    });
    if (!r.ok) throw new Error("IA : " + (await r.text()).slice(0, 300));
    const j = await r.json();
    texte += (j.content || []).filter((b) => b.type === "text").map((b) => b.text).join("");
    if (j.stop_reason !== "pause_turn") break;
    messages.push({ role: "assistant", content: j.content });
  }
  const m = texte.match(/<json>([\s\S]*?)<\/json>/) || texte.match(/(\{[\s\S]*"mots_cles"[\s\S]*\})/);
  if (!m) { console.error("coach-pub sans JSON:", texte.slice(-600)); throw new Error("Réponse de l'IA incomplète"); }
  const o = JSON.parse(m[1]);
  const court = (x, n) => String(x || "").slice(0, n);
  const titres = preparerTitres(o.titres, artisan.avis_google);
  const descriptions = preparerDescriptions(o.descriptions);
  const annonces = actives.length > 1 ? preparerAnnonces(o.annonces_google, actives, artisan.avis_google) : [];
  const annoncePrete = actives.length > 1 ? annonces.length > 0 : titres.length >= 3 && descriptions.length >= 2;
  return {
    date: new Date().toISOString(), en_ligne: enLigne,
    score: Math.max(0, Math.min(100, Math.round(nombre(o.score) ?? 50))),
    resume: court(o.resume, 1000),
    decision: DECISIONS.includes(o.decision?.type) ? { type: o.decision.type, pourquoi: court(o.decision.pourquoi, 400) } : null,
    manque: (Array.isArray(o.manque) ? o.manque : []).slice(0, 5).map((x) => court(x, 200)).filter(Boolean),
    objectif: { budget: 150, demandes: court(o.objectif?.demandes, 80), cout_par_demande: court(o.objectif?.cout_par_demande, 60), explication: court(o.objectif?.explication, 1500) },
    repartition: { google: Math.max(0, Math.min(100, Math.round(nombre(o.repartition?.google) ?? 50))), meta: Math.max(0, Math.min(100, Math.round(nombre(o.repartition?.meta) ?? 50))), pourquoi: court(o.repartition?.pourquoi, 1000) },
    mots_cles: (o.mots_cles || []).slice(0, 25).map((k) => ({ texte: court(k.texte, 80).toLowerCase(), type: k.type === "EXACT" ? "EXACT" : "PHRASE", recherches: nombre(k.recherches), cpc: nombre(k.cpc), pourquoi: court(k.pourquoi, 300) })).filter((k) => k.texte && classer(k.texte, artisan.metiers).note === "bonne"),
    exclure: (o.exclure || []).slice(0, 40).map((x) => court(x, 50).toLowerCase()).filter(Boolean),
    titres, descriptions, annonces_google: annonces,
    meta: { texte: court(o.meta?.texte, 800), titre: court(o.meta?.titre, 40), format: court(o.meta?.format, 60), ciblage: court(o.meta?.ciblage, 900) },
    actions: (o.actions || []).slice(0, 10).map((a) => ({ titre: court(a.titre, 120), detail: court(a.detail, 900), priorite: [1, 2, 3].includes(a.priorite) ? a.priorite : 2,
      type: TYPES.includes(a.type) ? a.type : "info", params: a.type === "annonce_google" ? (actives.length > 1 ? { annonces } : { titres, descriptions }) : a.params && typeof a.params === "object" ? a.params : {} }))
      .filter((a) => a.type !== "annonce_google" || annoncePrete).filter((a) => pauseJustifiee(a, donnees, artisan.metiers)),
  };
}
