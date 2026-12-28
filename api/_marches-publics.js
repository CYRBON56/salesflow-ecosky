// api/_marches-publics.js
// 26/12/2026 : marchés publics ouverts (BOAMP, API gratuite de la DILA) dans l'espace artisan.
// 28/12/2026 : ouvert à tous les artisans, selon leur métier et le département de leur adresse (option gratuite).
import { clesArtisan } from "./_intentions.js";

// Mots cherchés dans l'objet et les mots-clés officiels de l'avis (sans accents, en début de mot)
const MOTS_TP = ["terrassement", "voirie", "reseaux divers", "vrd", "drainage", "canalisation", "assainissement", "eaux pluviales", "soutenement"];
export const MOTS_METIER = {
  terrassement: MOTS_TP, assainissement: MOTS_TP,
  maconnerie: ["maconnerie", "gros oeuvre", "ravalement", "facade", "beton arme", "demolition"],
  toiture: ["couverture", "toiture", "charpente", "zinguerie", "etancheite"],
  plomberie: ["plomberie", "sanitaire"],
  chauffage: ["chauffage", "chaufferie", "pompe a chaleur", "pompes a chaleur", "climatisation", "ventilation", "genie climatique", "cvc"],
  electricite: ["electricite", "courants forts", "courants faibles", "eclairage public", "infrastructures? de recharge", "bornes? de recharge"],
  enr: ["photovolta", "panneaux? solaire", "centrale solaire", "solaire thermique"],
  peinture: ["peinture", "revetements muraux", "ravalement"],
  carrelage: ["carrelage", "faience", "revetements? de sols?"],
  isolation: ["isolation", "platrerie", "cloison", "faux.plafond", "plaquiste"],
  menuiserie: ["menuiserie", "fenetre", "agencement"],
  paysage: ["espaces verts", "paysag", "plantation", "elagage"],
  portails: ["portail", "cloture", "serrurerie", "metallerie"],
};
MOTS_METIER.renovation = [...new Set(["(renovation|rehabilitation|restructuration)\\b.{0,30}\\b(batiment|ecole|logement|maison|patrimoine immobilier|salle|mairie|gymnase|sanitaire|groupe scolaire)", "tous corps d.etat", ...["maconnerie", "isolation", "peinture", "carrelage", "menuiserie"].flatMap((m) => MOTS_METIER[m])])];

// Réglages particuliers
const PARTICULIERS = { "les-cigales-tp": { sans: /non collectif|assainissement individuel/i } };

const DEPARTEMENTS = "01 Ain|02 Aisne|03 Allier|04 Alpes-de-Haute-Provence|05 Hautes-Alpes|06 Alpes-Maritimes|07 Ardèche|08 Ardennes|09 Ariège|10 Aube|11 Aude|12 Aveyron|13 Bouches-du-Rhône|14 Calvados|15 Cantal|16 Charente|17 Charente-Maritime|18 Cher|19 Corrèze|2A Corse-du-Sud|2B Haute-Corse|21 Côte-d'Or|22 Côtes-d'Armor|23 Creuse|24 Dordogne|25 Doubs|26 Drôme|27 Eure|28 Eure-et-Loir|29 Finistère|30 Gard|31 Haute-Garonne|32 Gers|33 Gironde|34 Hérault|35 Ille-et-Vilaine|36 Indre|37 Indre-et-Loire|38 Isère|39 Jura|40 Landes|41 Loir-et-Cher|42 Loire|43 Haute-Loire|44 Loire-Atlantique|45 Loiret|46 Lot|47 Lot-et-Garonne|48 Lozère|49 Maine-et-Loire|50 Manche|51 Marne|52 Haute-Marne|53 Mayenne|54 Meurthe-et-Moselle|55 Meuse|56 Morbihan|57 Moselle|58 Nièvre|59 Nord|60 Oise|61 Orne|62 Pas-de-Calais|63 Puy-de-Dôme|64 Pyrénées-Atlantiques|65 Hautes-Pyrénées|66 Pyrénées-Orientales|67 Bas-Rhin|68 Haut-Rhin|69 Rhône|70 Haute-Saône|71 Saône-et-Loire|72 Sarthe|73 Savoie|74 Haute-Savoie|75 Paris|76 Seine-Maritime|77 Seine-et-Marne|78 Yvelines|79 Deux-Sèvres|80 Somme|81 Tarn|82 Tarn-et-Garonne|83 Var|84 Vaucluse|85 Vendée|86 Vienne|87 Haute-Vienne|88 Vosges|89 Yonne|90 Territoire de Belfort|91 Essonne|92 Hauts-de-Seine|93 Seine-Saint-Denis|94 Val-de-Marne|95 Val-d'Oise|971 Guadeloupe|972 Martinique|973 Guyane|974 La Réunion|976 Mayotte";
const NOMS = Object.fromEntries(DEPARTEMENTS.split("|").map((l) => [l.slice(0, l.indexOf(" ")), l.slice(l.indexOf(" ") + 1)]));

// Département d'après le code postal (le dernier nombre à 5 chiffres de l'adresse, sinon de la zone)
export function departementDe(artisan) {
  const cp = [artisan.adresse, artisan.zone].map((t) => (String(t || "").match(/\b\d{5}\b/g) || []).pop()).find(Boolean);
  if (!cp) return null;
  const dep = cp.startsWith("97") ? cp.slice(0, 3) : cp.startsWith("20") ? (Number(cp) >= 20200 ? "2B" : "2A") : cp.slice(0, 2);
  return NOMS[dep] ? dep : null;
}
// Le BOAMP écrit les départements 01 à 09 sans le zéro (vérifié le 28/12/2026 : « 6 », pas « 06 »), et la Corse 20A / 20B
export const codeBoamp = (dep) => dep.replace(/^0/, "").replace(/^2([AB])$/, "20$1");
export function reglagesMarches(artisan) {
  const dep = departementDe(artisan), cles = clesArtisan(artisan.metiers);
  return { dep, nom: dep ? NOMS[dep] : null, cles, mots: [...new Set(cles.flatMap((c) => MOTS_METIER[c] || MOTS_METIER.renovation))], ...PARTICULIERS[artisan.slug] };
}
const API = "https://boamp-datadila.opendatasoft.com/api/explore/v2.1/catalog/datasets/boamp/records";
const CHAMPS = "idweb,objet,nomacheteur,dateparution,datelimitereponse,code_departement,descripteur_libelle,url_avis,donnees";
const cache = new Map(); // évite de réinterroger l'État à chaque ouverture (1 h)

async function boamp(params) {
  const r = await fetch(API + "?" + new URLSearchParams(params), { signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw new Error("BOAMP " + r.status + " " + (await r.text()).slice(0, 200));
  return (await r.json()).results || [];
}
const propre = (t) => String(t || "").replace(/&#0?39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();

// Un avis diffusé dans plusieurs départements n'est gardé que si l'acheteur ou le chantier est bien dans celui de l'artisan
export function dansLeDepartement(a, dep) {
  const deps = [].concat(a.code_departement || []);
  if (deps.length <= 1) return true;
  const debut = dep === "2A" || dep === "2B" ? "20" : dep; // code postal : 20xxx en Corse
  return new RegExp(`"(?:cp|codePostal|[\\w:]*PostalZone)"\\s*:\\s*(?:\\{[^}]*?"#text"\\s*:\\s*)?"${debut}\\d{${5 - debut.length}}"`).test(String(a.donnees || ""));
}
const plat = (t) => propre(t).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export function adapte(a, conf) {
  const objet = propre(a.objet), tout = plat(objet + " " + [].concat(a.descripteur_libelle || []).join(" "));
  if (!conf.mots.some((m) => new RegExp("\\b" + m).test(tout))) return false;
  if (conf.sans && conf.sans.test(objet)) return false;
  // Station d'épuration elle-même : hors de portée d'un terrassier (les réseaux qui y mènent restent affichés)
  if (/station d.epuration|\bstep\b|lagun/.test(tout) && !/terrassement|voirie|canalisation|reseaux divers/.test(tout)) return false;
  return true;
}

// « MAIRIE » tout court : on ajoute la commune
function nomAcheteur(a) {
  const nom = propre(a.nomacheteur);
  const ville = (String(a.donnees || "").match(/"(?:ville|cbc:CityName)"\s*:\s*"([^"]+)"/) || [])[1];
  return /^(mairie|commune|ville)$/i.test(nom) && ville ? `${nom} de ${propre(ville)}` : nom;
}

export async function marchesPublics(artisan) {
  const conf = reglagesMarches(artisan);
  if (!conf.dep) return null;
  const cle = [artisan.slug, conf.dep, ...conf.cles].join("|"), vu = cache.get(cle);
  if (vu && Date.now() - vu.le < 3600000) return vu.data;
  const auj = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Paris" });
  const bruts = [];
  for (let page = 0; page < 3; page++) { // 100 avis par page ; 300 suffisent pour les gros départements
    const lot = await boamp({
      where: `code_departement="${codeBoamp(conf.dep)}" and type_marche="TRAVAUX" and nature="APPEL_OFFRE" and datelimitereponse >= date'${auj}'`,
      select: CHAMPS, order_by: "datelimitereponse asc, idweb asc", limit: "100", offset: String(page * 100),
    });
    bruts.push(...lot);
    if (lot.length < 100) break;
  }
  let gardes = bruts.filter((a) => dansLeDepartement(a, conf.dep) && adapte(a, conf));
  // Avis annulés : retirés. Avis rectifiés : signalés (la date limite a pu changer).
  const rectifies = new Set();
  if (gardes.length) {
    const suites = await boamp({
      where: `nature in ("ANNULATION","RECTIFICATIF") and (${gardes.map((a) => `annonce_lie="${String(a.idweb).replace(/[^\w-]/g, "")}"`).join(" or ")})`,
      select: "idweb,nature,annonce_lie", limit: "100",
    });
    const annules = new Set();
    for (const x of suites) for (const id of [].concat(x.annonce_lie || [])) (x.nature === "ANNULATION" ? annules : rectifies).add(id);
    gardes = gardes.filter((a) => !annules.has(a.idweb));
  }
  const marches = gardes.map((a) => ({
    id: a.idweb, objet: propre(a.objet), acheteur: nomAcheteur(a), publie: a.dateparution,
    limite: String(a.datelimitereponse || "").slice(0, 10), rectifie: rectifies.has(a.idweb),
    url: /^https:\/\/www\.boamp\.fr\//.test(a.url_avis || "") ? a.url_avis : `https://www.boamp.fr/pages/avis/?q=idweb:${encodeURIComponent(a.idweb)}`,
  }));
  const data = { departement: conf.nom, marches };
  cache.set(cle, { le: Date.now(), data });
  return data;
}
