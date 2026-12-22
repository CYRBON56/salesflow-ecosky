// api/_intentions.js — 21/12/2026 : « que les bonnes intentions » (demande de Cyrille).
// Un seul endroit pour décider, métier par métier :
//   1. les mots-clés achetés       → motsBonneIntention(metier, ville)
//   2. les mots toujours exclus    → negatifsPour(metier)
//   3. le tri des recherches tapées → classer(terme, metiers) : "bonne" | "moyenne" | "mauvaise"
// Bonne = la personne cherche un artisan, un devis, ou le prix de travaux posés.
// Moyenne = même sujet, mais encore en réflexion (« pompe à chaleur prix »).
// Mauvaise = s'informe, bricole, achète du matériel, cherche un emploi, une aide, ou un autre métier.
export const OBJECTIF_BONNES = 65; // % de clics à bonne intention visé

export const sansAccents = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/œ/g, "oe").replace(/[’'`-]/g, " ").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();

// pros = qui on cherche ; travaux = ce qu'on fait faire (toujours des travaux, jamais un produit seul)
// racines = débuts de mots qui prouvent que la recherche concerne bien ce métier ; moins = exclusions propres au métier
export const METIERS_INTENTION = {
  maconnerie: {
    pros: ["maçon", "artisan maçon", "entreprise de maçonnerie", "entreprise maçonnerie"],
    travaux: ["travaux de maçonnerie", "extension maison", "agrandissement maison", "construction garage", "construction mur de clôture", "construction muret", "mur de soutènement", "dalle béton", "coulage dalle béton", "terrasse béton", "ouverture mur porteur", "ravalement de façade", "enduit façade", "réparation fissure façade", "fondations maison"],
    racines: ["macon", "extension", "agrandi", "garage", "mur", "muret", "cloture", "dalle", "beton", "terrasse", "facade", "ravalement", "enduit", "fissure", "fondation", "parpaing", "chape", "soutenement", "crepi", "seuil"],
    moins: ["bétonnière", "toupie", "dosage", "prix parpaing", "prix d'un parpaing", "sac de ciment", "franc maçon", "franc-maçon", "franc maçonnerie", "abeille", "garage auto", "garage voiture", "mécanicien", "en bois", "en kit", "autoportant"],
  },
  renovation: {
    pros: ["entreprise de rénovation", "entreprise rénovation", "artisan rénovation", "entreprise générale du bâtiment", "artisan tous corps d'état"],
    travaux: ["rénovation maison", "rénovation complète maison", "rénovation appartement", "rénovation salle de bain", "rénovation cuisine", "réfection salle de bain", "travaux de rénovation", "travaux de rénovation intérieure", "remplacer baignoire par douche", "pose carrelage", "pose cloison", "pose placo", "peinture intérieure maison", "aménagement de combles"],
    racines: ["renov", "refection", "refaire", "salle de bain", "cuisine", "travaux", "carrel", "faience", "cloison", "placo", "peint", "comble", "douche", "baignoire", "parquet", "agrandi", "batiment", "corps d etat", "amenag"],
    moins: ["voiture", "carrosserie", "meuble", "location salle", "ikea", "ma prime rénov", "maprimerénov", "éco prêt", "avant après", "idée", "inspiration", "logiciel"],
  },
  terrassement: {
    pros: ["terrassier", "artisan terrassier", "entreprise de terrassement", "entreprise terrassement"],
    travaux: ["travaux de terrassement", "terrassement maison", "terrassement terrain", "terrassement piscine", "terrassement allée", "creuser tranchée", "tranchée raccordement", "raccordement tout à l'égout", "branchement tout à l'égout", "viabilisation terrain", "drainage maison", "pose drain périphérique", "drainage terrain", "installation fosse septique", "installation micro station", "mise aux normes assainissement", "création allée carrossable", "enrochement"],
    racines: ["terrass", "tranche", "egout", "viabilis", "drain", "fosse", "micro station", "assain", "allee", "enroche", "raccord", "terrain", "plateforme", "fouille", "empierrement", "filtre compact", "epandage"],
    moins: ["vidange", "vidanger", "vider", "vidangeur", "curage", "débouchage", "déboucheur", "déboucher", "pompage", "odeur", "mini pelle", "minipelle", "tractopelle", "pelle mécanique", "salpêtre", "canalisation bouchée", "bouchon", "caces", "drainage lymphatique", "lymphatique", "drain chirurgical"],
  },
  assainissement: {
    pros: ["entreprise assainissement", "artisan assainissement", "installateur fosse septique", "installateur micro station", "installateur assainissement individuel"],
    travaux: ["installation assainissement individuel", "installation assainissement non collectif", "installation fosse septique", "installation fosse toutes eaux", "remplacement fosse septique", "installation micro station", "installation filtre compact", "mise aux normes assainissement", "mise aux normes fosse septique", "réhabilitation assainissement", "raccordement tout à l'égout", "branchement tout à l'égout", "installation pompe de relevage"],
    racines: ["assain", "fosse", "micro station", "filtre compact", "egout", "relevage", "epandage", "spanc", "raccord", "toutes eaux"],
    moins: ["vidange", "vidanger", "vider", "vidangeur", "curage", "débouchage", "déboucheur", "déboucher", "pompage", "odeur", "canalisation bouchée", "bouchon", "camping car", "bateau", "station essence", "activateur", "eparcyl", "bactérie"],
  },
  chauffage: {
    pros: ["chauffagiste", "artisan chauffagiste", "plombier chauffagiste", "installateur pompe à chaleur", "installateur chaudière", "entreprise chauffage"],
    travaux: ["installation pompe à chaleur", "installation pompe à chaleur air eau", "pose pompe à chaleur", "remplacement chaudière", "remplacer chaudière fioul", "installation chaudière gaz", "installation chaudière granulés", "installation chauffage central", "installation plancher chauffant", "remplacement chauffe eau", "installation ballon thermodynamique", "entretien chaudière", "dépannage chaudière", "dépannage chauffage"],
    racines: ["chauff", "pompe a chaleur", "pac", "chaudiere", "ballon", "plancher chauffant", "radiateur", "climatis", "granule", "poele"],
    moins: ["piscine", "spa", "voiture", "sèche linge", "réversible split", "code erreur", "télécommande", "consommation", "bruit", "inconvénient", "fonctionnement", "électroménager", "convecteur", "bain d'huile", "soufflant", "pellet", "sac de granulés"],
  },
  menuiserie: {
    pros: ["menuisier", "artisan menuisier", "entreprise de menuiserie", "poseur de fenêtres", "installateur fenêtres"],
    travaux: ["pose fenêtre", "pose fenêtres", "remplacement fenêtre", "changer fenêtres", "installation baie vitrée", "pose porte d'entrée", "remplacement porte d'entrée", "pose volet roulant", "remplacement volets roulants", "placard sur mesure", "dressing sur mesure", "escalier sur mesure", "pose parquet", "pose terrasse bois", "pose porte de garage"],
    racines: ["menuis", "fenetre", "baie vitree", "porte", "volet", "placard", "dressing", "escalier", "parquet", "terrasse", "bois", "vitrage"],
    moins: ["windows", "portefeuille", "transport", "porte clé", "rideau", "store", "moustiquaire", "poignée", "serrure", "serrurier", "vitre cassée", "dimension standard", "dimensions", "escalier roulant", "fabricant"],
  },
  isolation: {
    pros: ["entreprise isolation", "artisan isolation", "entreprise d'isolation", "plaquiste", "artisan plaquiste", "plâtrier plaquiste"],
    travaux: ["isolation combles perdus", "isolation combles aménageables", "isolation maison", "isolation thermique par l'extérieur", "isolation mur intérieur", "isolation mur extérieur", "isolation plancher bas", "isolation toiture par l'extérieur", "isolation toiture", "pose placo", "pose faux plafond", "pose cloison placo"],
    racines: ["isol", "sarking", "comble", "placo", "plaquiste", "platr", "plafond", "cloison", "ite"],
    moins: ["phonique", "sonore", "studio", "laine de verre", "laine de roche", "rouleau", "polystyrène", "ouate de cellulose", "épaisseur", "coefficient", "résistance thermique", "fourgon", "van", "caravane", "1 euro", "électrique"],
  },
  paysage: {
    pros: ["paysagiste", "artisan paysagiste", "entreprise paysagiste", "entreprise espaces verts", "élagueur", "jardinier paysagiste"],
    travaux: ["aménagement jardin", "création jardin", "aménagement extérieur maison", "entretien jardin", "création allée jardin", "pose clôture", "pose gazon", "engazonnement jardin", "élagage arbre", "abattage arbre", "taille de haie", "débroussaillage terrain", "création terrasse jardin"],
    racines: ["paysag", "jardin", "espaces verts", "elag", "abatt", "haie", "cloture", "gazon", "pelouse", "engazon", "debrouss", "allee", "terrasse", "arbre", "exterieur"],
    moins: ["tondeuse", "taille haie thermique", "tronçonneuse", "débroussailleuse", "graine", "jardinerie", "truffaut", "gamm vert", "jardiland", "salon de jardin", "abri de jardin", "semis", "plante", "maladie", "calendrier", "jardin public", "cesu", "bac pro", "synthétique"],
  },
  toiture: {
    pros: ["couvreur", "artisan couvreur", "entreprise de couverture", "couvreur zingueur", "charpentier couvreur"],
    travaux: ["réfection toiture", "rénovation toiture", "refaire toiture", "réparation toiture", "réparation fuite toiture", "remplacement gouttière", "pose gouttière", "pose velux", "remplacement velux", "nettoyage toiture", "démoussage toiture", "recherche fuite toiture", "remplacement ardoises"],
    racines: ["toit", "couvreur", "couvert", "ardoise", "tuile", "gouttiere", "zingu", "velux", "charpent", "demouss", "faitage"],
    moins: ["voiture", "tente", "toit ouvrant", "feutre bitumé", "bâche", "couverture bébé", "couverture polaire", "couverture santé", "karcher", "produit", "lestée"],
  },
  electricite: {
    pros: ["électricien", "artisan électricien", "entreprise électricité", "entreprise d'électricité générale", "installateur borne de recharge"],
    travaux: ["mise aux normes électrique", "mise aux normes tableau électrique", "remplacement tableau électrique", "rénovation électrique maison", "refaire électricité maison", "installation électrique maison", "installation borne de recharge", "installation vmc", "dépannage électrique", "installation portail électrique", "installation alarme maison"],
    racines: ["electri", "tableau", "borne", "vmc", "alarme", "domotique", "consuel"],
    moins: ["voiture électrique", "vélo", "trottinette", "edf", "engie", "fournisseur d'électricité", "facture", "tarif réglementé", "kwh", "heures creuses", "voiture", "schéma unifilaire", "auto", "radiateur électrique", "coupure"],
  },
  plomberie: {
    pros: ["plombier", "artisan plombier", "entreprise de plomberie", "plombier chauffagiste"],
    travaux: ["installation salle de bain", "rénovation salle de bain", "installation douche italienne", "remplacer baignoire par douche", "remplacement chauffe eau", "installation chauffe eau", "installation adoucisseur", "réparation fuite d'eau", "recherche de fuite", "remplacement wc", "installation wc suspendu", "dépannage plomberie"],
    racines: ["plomb", "salle de bain", "douche", "baignoire", "chauffe eau", "adoucisseur", "fuite", "wc", "toilette", "cumulus", "sanitaire", "robinet"],
    moins: ["jeu", "mario", "joint", "mitigeur", "raccord", "ventouse", "vinaigre", "facture d'eau", "compteur", "fuite de gaz", "fuite huile", "moteur"],
  },
  peinture: {
    pros: ["peintre en bâtiment", "artisan peintre", "entreprise de peinture", "peintre intérieur", "peintre façade"],
    travaux: ["peinture intérieure maison", "peinture appartement", "peinture façade maison", "ravalement de façade", "peinture extérieure maison", "peinture cage d'escalier", "pose papier peint", "rénovation peinture appartement", "peinture plafond"],
    racines: ["peint", "facade", "ravalement", "papier peint", "plafond", "crepi"],
    moins: ["tableau", "célèbre", "artiste", "aquarelle", "acrylique", "voiture", "carrosserie", "bombe", "pot de peinture", "couleur", "nuancier", "ripolin", "dulux", "tollens", "musée", "peinture sur toile", "numéro", "rouleau"],
  },
  carrelage: {
    pros: ["carreleur", "artisan carreleur", "entreprise de carrelage", "poseur de carrelage"],
    travaux: ["pose carrelage", "pose carrelage salle de bain", "pose carrelage extérieur", "pose carrelage terrasse", "pose faïence", "remplacement carrelage", "pose carrelage grand format", "chape carrelage", "pose carrelage sur plot"],
    racines: ["carrel", "faience", "chape", "mosaique"],
    moins: ["porcelanosa", "colle", "joint", "croisillon", "coupe carreaux", "carrelage pas cher", "imitation", "échantillon", "déstockage", "peinture carrelage", "adhésif", "couleur"],
  },
  enr: {
    pros: ["installateur panneau solaire", "installateur photovoltaïque", "entreprise photovoltaïque", "installateur poêle à granulés", "installateur pompe à chaleur"],
    travaux: ["installation panneaux solaires", "installation panneau photovoltaïque", "installation photovoltaïque maison", "pose panneaux solaires", "installation poêle à granulés", "pose poêle à bois", "installation pompe à chaleur", "installation chauffe eau solaire", "installation chauffe eau thermodynamique"],
    racines: ["solaire", "photovolt", "poele", "pompe a chaleur", "granule", "thermodynamique", "pac"],
    moins: ["plug and play", "kit solaire", "camping car", "van", "bateau", "chargeur", "calculatrice", "lampe", "crème solaire", "système solaire", "arnaque", "démarchage", "pellet", "sac de granulés", "poêle à frire", "tefal", "autonomie", "batterie"],
  },
  portails: {
    pros: ["installateur portail", "poseur de portail", "entreprise pose portail", "installateur de portail motorisé"],
    travaux: ["pose portail", "pose portail coulissant", "installation portail motorisé", "installation portail électrique", "portail aluminium avec pose", "remplacement portail", "motorisation portail existant", "pose clôture et portail", "pose portail battant"],
    racines: ["portail", "portillon", "cloture", "motoris"],
    moins: ["télécommande", "bip", "oogarden", "gond", "roulette", "rail", "crémaillère", "famille", "captif", "portail orange", "orange connexion", "connexion", "somfy", "fabricant", "oneslide", "cadiou", "tryba", "faac", "bft"],
  },
};

// Du nom de métier libre de l'appli vers la clé ci-dessus
export function cleIntention(m) {
  const s = sansAccents(m);
  if (METIERS_INTENTION[s]) return s;
  if (/egout|assain|\banc\b|fosse/.test(s)) return "assainissement";
  if (/terrass|vrd|drain|enrob/.test(s)) return "terrassement";
  if (/macon|gros oeuvre|facade/.test(s)) return "maconnerie";
  if (/couv|toit|charpent|zing/.test(s)) return "toiture";
  if (/electric/.test(s)) return "electricite";
  if (/solaire|photovolt|\benr\b|poele/.test(s)) return "enr";
  if (/chauff|pompe a chaleur|clim/.test(s)) return "chauffage";
  if (/plomb|sanitaire/.test(s)) return "plomberie";
  if (/peint/.test(s)) return "peinture";
  if (/carrel/.test(s)) return "carrelage";
  if (/isol|platr|plaqu|placo/.test(s)) return "isolation";
  if (/menuis|fenetre/.test(s)) return "menuiserie";
  if (/paysag|jardin|elag|espaces verts/.test(s)) return "paysage";
  if (/portail|cloture/.test(s)) return "portails";
  return "renovation";
}
// « Tous corps d'état » : plusieurs métiers à la fois, pour ne pas bloquer une bonne demande
const TOUS = ["renovation", "maconnerie", "isolation", "peinture", "carrelage", "plomberie", "electricite", "menuiserie", "toiture"];
export const clesArtisan = (metiers) => [...new Set((Array.isArray(metiers) && metiers.length ? metiers : ["renovation"])
  .flatMap((m) => (/corps d etat|multi ?services?/.test(sansAccents(m)) ? TOUS : [cleIntention(m)])))];

// ---------- 1. Mots-clés achetés ----------
export function motsBonneIntention(metier, ville) {
  const M = METIERS_INTENTION[cleIntention(metier)], out = [];
  const v = String(ville || "").replace(/\d{5}/g, "").replace(/[^\p{L}' -]/gu, " ").replace(/\s+/g, " ").trim().toLowerCase();
  for (const p of M.pros) out.push(p, `devis ${p}`, `${p} près de chez moi`, ...(v ? [`${p} ${v}`] : []));
  for (const t of M.travaux) {
    // « extension maison », « isolation combles »… : seulement avec devis / prix / entreprise, sinon la recherche est trop vague
    out.push(`devis ${t}`, `entreprise ${t}`, /^(pose|installation|remplace|repar|réparation|dépannage|raccordement|branchement|mise aux normes)/.test(t) ? t : `prix ${t}`);
  }
  return [...new Set(out)].filter((x) => x.length <= 80 && x.split(" ").length <= 10); // limites Google
}

// ---------- 2. Mots toujours exclus ----------
export const NEGATIFS_COMMUNS = [
  // s'informe
  "comment", "pourquoi", "quand", "c'est quoi", "qu'est ce que", "définition", "signification", "différence entre", "avantage", "avantages", "inconvénient", "inconvénients", "durée de vie", "wikipedia", "forum", "blog", "avis", "avis client", "test", "comparatif", "classement", "meilleur", "meilleure", "marque", "marques", "que choisir", "60 millions", "photo", "photos", "image", "images", "idée", "idées", "exemple", "modèle", "modele",
  // fait lui-même
  "tuto", "tutoriel", "vidéo", "video", "youtube", "tiktok", "pinterest", "soi même", "soi meme", "faire soi même", "diy", "bricolage", "bricoleur", "étape", "étapes", "mode d'emploi", "notice", "manuel", "astuce", "astuces", "conseil", "fiche technique", "schéma", "schema", "croquis", "coupe technique", "dessin", "dwg", "autocad", "sketchup",
  // règles et papiers
  "dtu", "norme", "normes nf", "réglementation", "loi", "article", "pdf", "excel", "word", "modèle de devis", "exemple de devis", "exemple devis", "devis vierge", "facture", "attestation", "contrat type", "cerfa", "permis de construire", "déclaration préalable", "plu", "urbanisme", "litige", "malfaçon", "tribunal", "avocat", "assurance", "garantie décennale", "code ape", "convention collective", "créer entreprise", "ouvrir entreprise", "statut",
  // aides
  "aide", "aides", "prime", "primes", "maprimerenov", "ma prime renov", "subvention", "anah", "cee", "crédit d'impôt", "éco ptz", "eco ptz", "prêt à taux zéro", "revenu", "revenus", "plafond de ressources", "financement", "crédit",
  // emploi et formation
  "emploi", "emplois", "recrutement", "recrute", "offre d'emploi", "job", "intérim", "interim", "salaire", "smic", "fiche métier", "métier", "formation", "formations", "stage", "apprentissage", "apprenti", "alternance", "bep", "bac pro", "bts", "brevet", "cours", "école", "lycée", "afpa", "greta", "indeed", "pole emploi", "france travail", "leboncoin emploi", "sous traitant", "sous traitance", "autoentrepreneur",
  // achète du matériel
  "leroy merlin", "castorama", "brico dépôt", "brico depot", "bricomarché", "bricorama", "mr bricolage", "bricoman", "point p", "gedimat", "bigmat", "chausson", "cedeo", "manomano", "amazon", "cdiscount", "leboncoin", "le bon coin", "ebay", "aliexpress", "temu", "vinted", "lidl", "action", "ikea", "weldom", "screwfix", "grossiste", "fournisseur", "distributeur", "négoce", "usine", "magasin", "catalogue", "fiche produit", "référence", "kit", "en kit", "outil", "outils", "outillage", "matériel", "matériau", "matériaux", "pièce détachée", "pièces détachées", "accessoire", "accessoires", "sac", "palette", "big bag", "pas cher", "discount", "promo", "soldes", "déstockage", "destockage", "occasion", "d'occasion", "reconditionné", "à vendre",
  // location et immobilier
  "location", "louer", "loueur", "loxam", "kiloutou", "à louer", "maison à vendre", "terrain à vendre", "immobilier", "seloger", "airbnb", "bail", "locataire", "préavis",
  // calculs en ligne et divers
  "calcul", "calculer", "calculateur", "simulateur", "simulation", "logiciel", "application", "appli", "gratuitement", "jeu", "jeux", "minecraft", "sims", "lego", "film", "chanson", "traduction", "anglais", "synonyme", "horaires", "déchetterie", "mairie",
];
export function negatifsPour(metiers, motsAchetes) {
  const cles = clesArtisan(Array.isArray(metiers) ? metiers : [metiers]);
  const propres = cles.flatMap((k) => [...METIERS_INTENTION[k].moins, `cap ${METIERS_INTENTION[k].pros[0]}`]);
  const achetes = [...(motsAchetes || []), ...cles.flatMap((k) => motsBonneIntention(k))].map((x) => ` ${sansAccents(x)} `);
  const vus = new Set();
  // Un mot exclu ne doit jamais bloquer un mot-clé acheté
  return [...NEGATIFS_COMMUNS, ...propres].filter((n) => {
    const s = sansAccents(n);
    if (!s || vus.has(n.toLowerCase()) || achetes.some((a) => a.includes(` ${s} `))) return false;
    vus.add(n.toLowerCase()); return true;
  });
}

// ---------- 3. Tri des recherches réellement tapées ----------
const PRIX = /\b(prix|tarifs?|couts?|coute|combien|devis|estimation|chiffrage)\b/;
const PRO = /\b(artisans?|entreprises?|societes?|professionnels?|installateurs?|poseurs?|specialistes?|macons?|terrassiers?|couvreurs?|chauffagistes?|plombiers?|electriciens?|menuisiers?|plaquistes?|platriers?|peintres?|carreleurs?|paysagistes?|jardiniers?|elagueurs?|charpentiers?|facadiers?)\b/;
const ACTE = /\b(pose|poser|installation|installer|remplace\w*|changer|changement|refaire|refection|renov\w*|repar\w*|raccord\w*|branche\w*|mise aux normes|construction|construire|creation|creer|creuse\w*|amenag\w*|agrandi\w*|extension|ravalement|depannage|entretien|nettoyage|demoussage|rehabilitation|isolation|terrassement|drainage|elagage|abattage|taille|motoriser|motorisation|transformer|travaux|viabilis\w*|enroche\w*|engazonn\w*|debrouss\w*|coulage|recherche (de )?fuite)\b/;
// Ouvrages qui n'existent pas « en rayon » : en demander le prix, c'est vouloir faire faire les travaux
const OUVRAGE = /\b(dalle beton|mur de soutenement|mur porteur|mur de cloture|muret|terrasse beton|enduit|crepi|facades?|toitures?|toit|couverture|chape|fondations?|assainissement individuel|assainissement non collectif|peinture (interieure|exterieure|appartement|maison|facade|plafond|cage d escalier)|sur mesure|salle de bains? complete|allee carrossable)\b/;
const LOCAL = /\b(pres de chez moi|autour de moi|a proximite|pres de moi)\b/;
export function classer(terme, metiers) {
  const s = ` ${sansAccents(terme)} `, cles = clesArtisan(metiers);
  const contient = (n) => s.includes(` ${sansAccents(n)} `);
  const lien = cles.some((k) => METIERS_INTENTION[k].racines.some((r) => s.includes(` ${r}`)));
  const exclu = negatifsPour(cles).find(contient);
  if (exclu) return { note: "mauvaise", raison: `contient « ${exclu} »` };
  if (!lien && !PRO.test(s)) return { note: "mauvaise", raison: "autre sujet que le métier" };
  if (!lien) return { note: "moyenne", raison: "artisan, mais métier à vérifier" };
  if (/\bdevis\b/.test(s) || PRO.test(s) || LOCAL.test(s)) return { note: "bonne", raison: "cherche un artisan ou un devis" };
  if (ACTE.test(s)) return { note: "bonne", raison: PRIX.test(s) ? "cherche le prix de travaux" : "veut faire faire des travaux" };
  if (PRIX.test(s) && OUVRAGE.test(s)) return { note: "bonne", raison: "cherche le prix de travaux" };
  return { note: "moyenne", raison: PRIX.test(s) ? "prix d'un produit, sans la pose" : "sujet du métier, projet pas clair" };
}
// Résume une liste [{ terme, clics, cout }] ; taux calculé sur les clics
export function bilanIntentions(termes, metiers) {
  const b = { clics: 0, bonne: 0, moyenne: 0, mauvaise: 0, cout_mauvaise: 0, aExclure: [] };
  for (const t of termes) {
    const c = classer(t.terme, metiers), n = Number(t.clics) || 0;
    b.clics += n; b[c.note] += n;
    if (c.note === "mauvaise") { b.cout_mauvaise += Number(t.cout) || 0; b.aExclure.push({ terme: t.terme, clics: n, raison: c.raison }); }
  }
  b.cout_mauvaise = Math.round(b.cout_mauvaise * 100) / 100;
  b.taux = b.clics ? Math.round((b.bonne / b.clics) * 100) : null;
  return b;
}
