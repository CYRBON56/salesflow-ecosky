// api/_specialites.js — 22/12/2026 (demande de Cyrille) : un artisan a plusieurs cordes à son arc,
// l'audit porte sur LE type de travaux qu'il veut développer.
// [clé, nom affiché, mots de départ pour le planificateur Google, filtre sur le texte sans accents]
import { sansAccents } from "./_intentions.js";
export const SPECIALITES = {
  maconnerie: [
    ["extension", "Extension et agrandissement", ["extension maison", "agrandissement maison", "devis extension maison", "prix extension maison", "construction garage"], /extension|agrandi|garage|surelev/],
    ["murs", "Murs, murets et clôtures", ["construction mur de clôture", "construction muret", "mur de soutènement", "mur parpaing", "prix mur de clôture", "devis mur de clôture"], /\bmur|cloture|muret|soutenement/],
    ["dalle", "Dalle et terrasse béton", ["dalle béton", "coulage dalle béton", "terrasse béton", "prix dalle béton", "devis dalle béton", "chape béton"], /dalle|terrasse|beton|chape/],
    ["facade", "Façade et enduit", ["ravalement de façade", "enduit façade", "prix ravalement de façade", "réparation fissure façade", "façadier"], /facad|ravalement|enduit|crepi|fissure/],
    ["ouverture", "Ouverture de mur porteur", ["ouverture mur porteur", "prix ouverture mur porteur", "abattre mur porteur", "devis ouverture mur porteur"], /porteur|ouverture/],
  ],
  renovation: [
    ["complete", "Rénovation complète de maison", ["rénovation maison", "rénovation complète maison", "prix rénovation maison", "devis rénovation maison", "entreprise rénovation maison"], /maison|complet|batiment|corps d etat/],
    ["sdb", "Salle de bain", ["rénovation salle de bain", "prix rénovation salle de bain", "devis salle de bain", "remplacer baignoire par douche", "réfection salle de bain"], /salle de bain|douche|baignoire/],
    ["cuisine", "Cuisine", ["rénovation cuisine", "devis rénovation cuisine", "prix rénovation cuisine", "pose cuisine"], /cuisine/],
    ["appartement", "Appartement", ["rénovation appartement", "prix rénovation appartement", "devis rénovation appartement", "entreprise rénovation appartement"], /appart|studio/],
    ["combles", "Aménagement de combles", ["aménagement de combles", "prix aménagement combles", "devis aménagement combles", "aménager combles"], /comble|grenier/],
  ],
  terrassement: [
    ["terrassement", "Terrassement de terrain", ["terrassement maison", "terrassement terrain", "prix terrassement", "devis terrassement", "terrassement piscine", "terrassier"], /terrass|terrain|plateforme|fouille/],
    ["assainissement", "Assainissement individuel", ["installation fosse septique", "installation micro station", "mise aux normes assainissement", "devis assainissement individuel", "prix micro station"], /assain|fosse|station|filtre compact|epandage/],
    ["raccordement", "Tout-à-l'égout et tranchées", ["raccordement tout à l'égout", "branchement tout à l'égout", "prix raccordement tout à l'égout", "creuser tranchée", "viabilisation terrain"], /egout|raccord|tranche|viabilis/],
    ["drainage", "Drainage", ["drainage maison", "pose drain périphérique", "drainage terrain", "prix drainage maison", "devis drainage maison"], /drain/],
    ["allee", "Allées et cours", ["création allée carrossable", "prix allée carrossable", "devis allée gravier", "enrobé allée", "empierrement allée"], /allee|cour\b|enrob|empierr|gravier/],
  ],
  assainissement: [
    ["neuf", "Installation d'un assainissement individuel", ["installation assainissement individuel", "installation fosse septique", "devis assainissement individuel", "prix fosse septique", "installation fosse toutes eaux"], /assain|fosse|filtre|epandage/],
    ["station", "Micro-station", ["installation micro station", "prix micro station", "devis micro station", "micro station épuration"], /station/],
    ["normes", "Mise aux normes", ["mise aux normes assainissement", "mise aux normes fosse septique", "réhabilitation assainissement", "remplacement fosse septique"], /norme|rehabil|remplace/],
    ["egout", "Tout-à-l'égout", ["raccordement tout à l'égout", "branchement tout à l'égout", "prix raccordement tout à l'égout", "devis raccordement tout à l'égout"], /egout|raccord|branche/],
  ],
  chauffage: [
    ["pac", "Pompe à chaleur", ["installation pompe à chaleur", "installation pompe à chaleur air eau", "devis pompe à chaleur", "prix pose pompe à chaleur", "installateur pompe à chaleur"], /pompe a chaleur|\bpac\b/],
    ["chaudiere", "Chaudière", ["remplacement chaudière", "installation chaudière gaz", "installation chaudière granulés", "devis chaudière", "prix remplacement chaudière"], /chaudiere/],
    ["entretien", "Entretien et dépannage", ["entretien chaudière", "dépannage chaudière", "dépannage chauffage", "entretien pompe à chaleur", "chauffagiste"], /entretien|depann|chauffagiste/],
    ["eau", "Chauffe-eau et ballon", ["remplacement chauffe eau", "installation ballon thermodynamique", "devis chauffe eau", "prix pose chauffe eau"], /chauffe eau|ballon|thermodynamique/],
    ["clim", "Climatisation", ["installation climatisation", "devis climatisation", "prix pose climatisation", "installateur climatisation"], /clim/],
  ],
  plomberie: [
    ["sdb", "Salle de bain", ["rénovation salle de bain", "installation salle de bain", "devis salle de bain", "installation douche italienne", "remplacer baignoire par douche"], /salle de bain|douche|baignoire/],
    ["depannage", "Dépannage et fuites", ["dépannage plomberie", "plombier", "réparation fuite d'eau", "recherche de fuite", "plombier urgence"], /depann|fuite|urgen|plombier/],
    ["eau", "Chauffe-eau", ["remplacement chauffe eau", "installation chauffe eau", "devis chauffe eau", "prix pose chauffe eau"], /chauffe eau|cumulus|ballon/],
    ["wc", "WC et sanitaires", ["remplacement wc", "installation wc suspendu", "prix pose wc", "devis wc suspendu"], /\bwc\b|toilette|sanitaire/],
  ],
  electricite: [
    ["renovation", "Rénovation électrique", ["rénovation électrique maison", "refaire électricité maison", "prix rénovation électrique", "devis électricité maison", "installation électrique maison"], /renov|refaire|installation electrique|electricite/],
    ["normes", "Tableau et mise aux normes", ["mise aux normes électrique", "remplacement tableau électrique", "prix mise aux normes électrique", "devis tableau électrique"], /norme|tableau/],
    ["borne", "Borne de recharge", ["installation borne de recharge", "prix installation borne de recharge", "devis borne de recharge", "installateur borne de recharge"], /borne|recharge/],
    ["depannage", "Dépannage", ["dépannage électrique", "électricien", "dépannage électricien", "électricien urgence"], /depann|urgen|electricien/],
    ["vmc", "VMC", ["installation vmc", "prix installation vmc", "devis vmc", "remplacement vmc"], /vmc|ventil/],
  ],
  menuiserie: [
    ["fenetres", "Fenêtres et baies vitrées", ["pose fenêtre", "remplacement fenêtre", "devis fenêtre", "changer fenêtres", "installation baie vitrée"], /fenetre|baie|vitrage/],
    ["portes", "Portes d'entrée et de garage", ["pose porte d'entrée", "remplacement porte d'entrée", "devis porte d'entrée", "pose porte de garage"], /porte/],
    ["volets", "Volets", ["pose volet roulant", "remplacement volets roulants", "devis volets roulants", "prix pose volet roulant"], /volet/],
    ["mesure", "Placards, dressings, escaliers", ["placard sur mesure", "dressing sur mesure", "escalier sur mesure", "devis dressing sur mesure"], /placard|dressing|escalier|sur mesure/],
    ["bois", "Parquet et terrasse bois", ["pose parquet", "pose terrasse bois", "devis terrasse bois", "prix pose parquet"], /parquet|terrasse/],
  ],
  isolation: [
    ["combles", "Isolation des combles", ["isolation combles perdus", "isolation combles aménageables", "prix isolation combles", "devis isolation combles"], /comble|grenier/],
    ["exterieur", "Isolation par l'extérieur", ["isolation thermique par l'extérieur", "isolation mur extérieur", "prix isolation extérieure", "devis isolation extérieure"], /exterieur|\bite\b|facade/],
    ["interieur", "Isolation intérieure", ["isolation mur intérieur", "isolation maison", "prix isolation mur intérieur", "devis isolation maison"], /interieur|maison|\bmur/],
    ["placo", "Placo, cloisons, plafonds", ["pose placo", "pose cloison placo", "pose faux plafond", "plaquiste", "prix pose placo"], /placo|plaqu|plafond|cloison|platr/],
  ],
  toiture: [
    ["refection", "Réfection de toiture", ["réfection toiture", "rénovation toiture", "prix réfection toiture", "devis toiture", "refaire toiture"], /refection|renov|refaire|toiture|toit\b|couvreur/],
    ["fuite", "Réparation et fuites", ["réparation toiture", "réparation fuite toiture", "recherche fuite toiture", "couvreur urgence", "remplacement ardoises"], /repar|fuite|urgen|remplace/],
    ["nettoyage", "Nettoyage et démoussage", ["nettoyage toiture", "démoussage toiture", "prix démoussage toiture", "devis nettoyage toiture"], /nettoy|demouss/],
    ["gouttieres", "Gouttières et zinguerie", ["remplacement gouttière", "pose gouttière", "devis gouttière", "prix pose gouttière"], /goutti|zing/],
    ["velux", "Fenêtres de toit", ["pose velux", "remplacement velux", "prix pose velux", "devis velux"], /velux|fenetre/],
  ],
  peinture: [
    ["interieur", "Peinture intérieure", ["peinture intérieure maison", "peinture appartement", "devis peinture intérieure", "prix peinture appartement", "peintre intérieur"], /interieur|appart|plafond|escalier|maison/],
    ["facade", "Façade et ravalement", ["peinture façade maison", "ravalement de façade", "prix ravalement de façade", "devis peinture façade", "peinture extérieure maison"], /facade|ravalement|exterieur|crepi/],
    ["papier", "Papier peint et décoration", ["pose papier peint", "prix pose papier peint", "devis pose papier peint"], /papier/],
  ],
  carrelage: [
    ["sol", "Carrelage de sol", ["pose carrelage", "prix pose carrelage", "devis pose carrelage", "pose carrelage grand format", "remplacement carrelage"], /carrel/],
    ["sdb", "Salle de bain et faïence", ["pose carrelage salle de bain", "pose faïence", "prix pose faïence", "devis carrelage salle de bain"], /salle de bain|faience|douche/],
    ["exterieur", "Terrasse et extérieur", ["pose carrelage terrasse", "pose carrelage extérieur", "pose carrelage sur plot", "prix carrelage terrasse"], /terrasse|exterieur|plot/],
  ],
  paysage: [
    ["creation", "Création et aménagement de jardin", ["aménagement jardin", "création jardin", "aménagement extérieur maison", "devis paysagiste", "prix aménagement jardin"], /amenag|creation|paysag|exterieur/],
    ["entretien", "Entretien de jardin", ["entretien jardin", "taille de haie", "devis entretien jardin", "débroussaillage terrain", "tarif entretien jardin"], /entretien|haie|debrouss|tonte|tarif/],
    ["elagage", "Élagage et abattage", ["élagage arbre", "abattage arbre", "élagueur", "prix abattage arbre", "devis élagage"], /elag|abatt|arbre/],
    ["cloture", "Clôtures", ["pose clôture", "prix pose clôture", "devis clôture jardin"], /cloture/],
    ["terrasse", "Terrasses et allées", ["création terrasse jardin", "création allée jardin", "devis terrasse", "prix terrasse"], /terrasse|allee/],
  ],
  portails: [
    ["portail", "Pose de portail", ["pose portail", "pose portail coulissant", "prix pose portail", "devis portail", "portail aluminium avec pose"], /portail/],
    ["motorisation", "Portail motorisé", ["installation portail motorisé", "motorisation portail existant", "installation portail électrique", "prix motorisation portail"], /motoris|electri/],
    ["cloture", "Clôtures", ["pose clôture", "prix pose clôture", "devis clôture", "pose clôture et portail"], /cloture/],
  ],
  enr: [
    ["solaire", "Panneaux solaires", ["installation panneaux solaires", "installation photovoltaïque maison", "devis panneaux solaires", "prix installation panneaux solaires", "installateur photovoltaïque"], /solaire|photovolt/],
    ["poele", "Poêle à bois ou à granulés", ["installation poêle à granulés", "pose poêle à bois", "prix pose poêle à granulés", "devis poêle à granulés"], /poele/],
    ["pac", "Pompe à chaleur", ["installation pompe à chaleur", "devis pompe à chaleur", "prix pose pompe à chaleur", "installateur pompe à chaleur"], /pompe a chaleur|\bpac\b/],
  ],
};
export function specialite(metier, cle) {
  const s = (SPECIALITES[metier] || []).find((x) => x[0] === cle);
  return s ? { cle: s[0], nom: s[1], graines: s[2], ok: (t) => s[3].test(sansAccents(t)) } : null;
}
// Pour la page : { maconnerie: [["murs","Murs, murets et clôtures"], …] }
export const LISTE_SPECIALITES = Object.fromEntries(Object.entries(SPECIALITES).map(([m, l]) => [m, l.map((x) => [x[0], x[1]])]));
