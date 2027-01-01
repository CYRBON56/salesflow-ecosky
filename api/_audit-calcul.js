// api/_audit-calcul.js — 22/12/2026 : calcul de l'audit gratuit (fonction pure, testée à part).
// Question : combien de contacts un artisan peut-il espérer pour 150 € HT, dans sa zone ?
// 1. recherches Google par mois dans la zone (planificateur Google, département ramené à la population de la zone)
// 2. ce que Google peut donner avec ces recherches-là
// 3. le reste du budget va sur Facebook, avec formulaire
// Le résultat est toujours une FOURCHETTE et une ESTIMATION, jamais une garantie.
import { PART_RMS } from "./_artisan-lib.js";

export const HYPOTHESES = {
  prixHT: 150,
  objectif: 5,             // l'offre : 150 € HT pour 5 contacts qualifiés, jamais plus annoncé
  partVisible: 0.6,        // part des recherches où l'annonce peut s'afficher
  tauxClic: 0.10,          // clics / affichages sur des recherches « devis, artisan »
  partGoogleMax: 0.4,      // jamais plus de 40 % du budget sur Google au départ
  contactGoogle: [0.06, 0.14], // demandes / clics
  coutFacebook: [25, 12],  // € de pub par contact DANS LA ZONE : prudent, favorable (1re campagne suivie : 12,40 €)
  cpcDefaut: 2.5,          // € par clic, si Google ne donne pas de prix (constaté : 2,37 €)
};
// Petite zone = moins de monde à toucher sur Facebook
// (01/01/2027 : progressif et non plus par paliers, pour comparer 10, 20, 30 km…)
const PALIERS = [[0, 0], [15000, 0.5], [40000, 0.75], [100000, 1]];
function facteurPopulation(p) {
  if (p == null) return 1;
  for (let i = 1; i < PALIERS.length; i++) {
    const [x0, y0] = PALIERS[i - 1], [x1, y1] = PALIERS[i];
    if (p < x1) return y0 + ((p - x0) / (x1 - x0)) * (y1 - y0);
  }
  return 1;
}
const borne = (x, a, b) => Math.min(b, Math.max(a, x));

// indice = recherches par habitant dans le département / moyenne nationale du même métier (1 = moyenne)
export function estimer({ recherches = null, cpc = null, population = null, indice = null }) {
  const H = HYPOTHESES, pub = H.prixHT * (1 - PART_RMS);
  const prixClic = borne(cpc || H.cpcDefaut, 0.8, 12), d = borne(indice || 1, 0.8, 1.15);
  const moy = ([a, b]) => (a + b) / 2;
  const facebookVaut = moy(H.coutFacebook) / d, googleVaut = prixClic / moy(H.contactGoogle);
  // Google seulement s'il ne coûte pas nettement plus cher par contact que Facebook
  const budgetGoogle = recherches && googleVaut <= facebookVaut * 1.3 ? Math.min(pub * H.partGoogleMax, recherches * H.partVisible * H.tauxClic * prixClic) : 0;
  const clics = budgetGoogle / prixClic, reste = pub - budgetGoogle, f = facteurPopulation(population) * d;
  const g = H.contactGoogle.map((x) => clics * x), m = H.coutFacebook.map((x) => (reste / x) * f);
  const mini = Math.max(1, Math.round(g[0] + m[0])), maxi = Math.max(mini + 1, Math.round(g[1] + m[1]));
  const contacts = Math.min(H.objectif, Math.round((g[0] + m[0] + g[1] + m[1]) / 2)); // milieu de la fourchette, plafonné à l'offre
  return { mini, maxi, contacts, partGoogle: Math.round((budgetGoogle / pub) * 20) * 5, clicsGoogle: Math.round(clics) };
}

// 01/01/2027 : contacts possibles pour 150 € à chaque distance. Aller plus loin ne fait jamais baisser le nombre.
// zones : [{ rayon, population, recherches }], de la plus petite à la plus grande
export function parDistance(zones, { cpc = null, indice = null } = {}) {
  let max = 0;
  return zones.map((z) => { const e = estimer({ ...z, cpc, indice }); max = Math.max(max, e.contacts); return { ...z, ...e, contacts: max }; });
}
// Distance conseillée : la plus courte qui donne le plus de contacts
export const distanceConseillee = (zones) => { const m = Math.max(...zones.map((z) => z.contacts)); return zones.find((z) => z.contacts === m)?.rayon ?? null; };

// Prix du clic moyen, pondéré par le nombre de recherches
export function cpcMoyen(idees) {
  let s = 0, n = 0;
  for (const i of idees) {
    const v = [i.cpcBas, i.cpcHaut].filter((x) => x > 0);
    if (!v.length || !i.recherches) continue;
    s += (v.reduce((a, b) => a + b, 0) / v.length) * i.recherches; n += i.recherches;
  }
  return n ? Math.round((s / n) * 100) / 100 : null;
}
export function niveauConcurrence(idees) {
  const P = { LOW: 0, MEDIUM: 1, HIGH: 2 }; let s = 0, n = 0;
  for (const i of idees) if (i.concurrence in P) { const w = i.recherches || 1; s += P[i.concurrence] * w; n += w; }
  if (!n) return null;
  const x = s / n; return x < 0.67 ? "faible" : x < 1.34 ? "moyenne" : "forte";
}
// Le potentiel dit franchement : fort / correct / limité, et ce qu'on ferait à sa place.
// parRayon : { 10: habitants, 20: …, 30: …, 50: …, 70: … }
export function niveauZone(population, indice) {
  if (!population) return null;
  if (population < 15000 || (population < 40000 && indice != null && indice <= 0.8)) return "limité";
  if (population >= 100000 && indice != null && indice >= 0.95) return "fort";
  return "correct";
}
const hab = (n) => (n >= 10000 ? Math.round(n / 1000) * 1000 : Math.round(n / 100) * 100).toLocaleString("fr-FR").replace(/[\u202f\u00a0]/g, " ");
export function potentiel({ population, indice = null, rayon, parRayon = {}, concurrence = null, travaux = null, recherches = null }) {
  const quoi = travaux ? "ce type de travaux" : "votre métier";
  const niveau = niveauZone(population, indice);
  if (!niveau) return { niveau: null, titre: "Zone à vérifier ensemble", texte: "Nous n'avons pas pu mesurer votre zone cette fois. Nous préférons vous le dire plutôt que d'inventer un chiffre : appelez Cyrille, il regarde avec vous.", elargir: null };
  const monde = `Environ ${hab(population)} habitants dans vos ${rayon} km`;
  const demande = indice == null ? "" : indice >= 1.2 ? `, et ${quoi} y est plus recherché que la moyenne en France` : indice <= 0.8 ? `, mais ${quoi} y est moins recherché que la moyenne en France` : `, et ${quoi} y est recherché comme ailleurs en France`;
  // Élargir : seulement si le rayon supérieur change vraiment quelque chose
  let elargir = null;
  if (population < 40000) {
    const plus = Object.keys(parRayon).map(Number).filter((k) => k > rayon).sort((a, b) => a - b);
    const k = plus.find((x) => parRayon[x] >= 40000) || plus.reverse().find((x) => parRayon[x] >= population * 1.5);
    if (k) elargir = { rayon: k, population: parRayon[k], texte: `En allant jusqu'à ${k} km, vous passez à environ ${hab(parRayon[k])} habitants. C'est ce qui vous apporterait le plus de demandes, si vous acceptez de faire la route.` };
  }
  let titre, texte;
  if (niveau === "fort") {
    titre = "Bonne zone : il y a un vrai potentiel";
    texte = `${monde}${demande}. Chez vous, le plus important n'est pas de trouver du monde, c'est de toucher les bonnes personnes.` + (concurrence === "forte" ? " Il y a aussi beaucoup de concurrence : l'annonce devra montrer ce que vous faites de mieux." : "");
  } else if (niveau === "correct") {
    titre = "Potentiel correct";
    texte = `${monde}${demande}. Il y a de quoi travailler` + (elargir ? ", mais la zone est un peu juste." : ", à condition de bien cibler l'annonce.");
  } else {
    titre = "Potentiel limité : nous préférons vous le dire";
    texte = `${monde}${demande}. C'est peu pour une publicité.` + (elargir ? "" : " Même en élargissant, vous risquez de recevoir peu de demandes. Appelez Cyrille avant de dépenser quoi que ce soit.");
  }
  if (niveau !== "limité" && recherches != null && recherches < 50) texte += " Peu de gens le cherchent sur Google : nous irons surtout les trouver sur Facebook et Instagram.";
  return { niveau, titre, texte, elargir };
}

// Ce qu'on met en place, étape par étape
export function plan({ metierNom, specialiteNom, ville, rayon, partGoogle = 0 }) {
  // Google seulement quand le calcul montre que ça vaut le coup avec 150 € ; sinon on le dit
  const ou = partGoogle >= 15 ? "Sur Google, Facebook et Instagram" : "Sur Facebook et Instagram pour commencer";
  const google = partGoogle >= 15 ? "" : " Google viendra ensuite, si votre budget augmente : pour ces travaux, il serait moins rentable avec 150 €.";
  return [
    ["Une annonce près de chez vous", `${ou}, autour de ${ville}, dans un rayon de ${rayon} km. ${specialiteNom ? `Elle parle uniquement de ce que vous voulez développer : ${specialiteNom.charAt(0).toLowerCase() + specialiteNom.slice(1)}.` : `Elle parle de votre métier (${metierNom}). Le mieux est de choisir un seul type de travaux au départ.`}${google}`],
    ["Des questions pour trier", "Quels travaux, quel délai, propriétaire ou non, dans votre zone ou non. Vous voyez tout de suite qui est sérieux."],
    ["Les demandes dans votre application", "Vous êtes prévenu par SMS. Chaque contact est noté chaud, tiède ou froid, pour savoir qui rappeler en premier."],
    ["Vous gardez la main", "Vous choisissez votre budget, et la publicité se coupe quand il est presque épuisé. Rien ne démarre sans vous."],
  ];
}

// Ce que l'artisan peut faire de son côté
export function conseils({ avis }) {
  const c = [];
  if (!avis) ; // Google n'a pas répondu : on n'affirme rien
  else if (!avis.trouve) c.push("Nous n'avons pas retrouvé votre fiche Google avec le nom de votre entreprise. Si vous n'en avez pas, créez-la : c'est gratuit, et beaucoup de clients la regardent avant d'appeler.");
  else if ((avis.nb || 0) < 10) c.push(`Votre fiche Google a ${avis.nb || 0} avis. Demandez-en à vos derniers clients : cela rassure ceux qui ne vous connaissent pas.`);
  else if ((avis.note || 0) >= 4.5) c.push(`${String(avis.note).replace(".", ",")}/5 avec ${avis.nb} avis : c'est un très bon argument, nous le mettrons en avant.`);
  else c.push(`Votre note est de ${String(avis.note).replace(".", ",")}/5. Répondez à tous les avis, surtout aux moins bons : les clients les lisent.`);
  c.push("Rappelez chaque demande dans l'heure si vous le pouvez : c'est souvent ce qui décide du chantier.");
  return c;
}
