// api/_audit-calcul.js — 22/12/2026 : calcul de l'audit gratuit (fonction pure, testée à part).
// Question : combien de contacts un artisan peut-il espérer pour 150 € HT, dans sa zone ?
// 1. recherches Google par mois dans la zone (planificateur Google, département ramené à la population de la zone)
// 2. ce que Google peut donner avec ces recherches-là
// 3. le reste du budget va sur Facebook, avec formulaire
// Le résultat est toujours une FOURCHETTE et une ESTIMATION, jamais une garantie.
import { PART_RMS } from "./_artisan-lib.js";

export const HYPOTHESES = {
  prixHT: 150,
  partVisible: 0.6,        // part des recherches où l'annonce peut s'afficher
  tauxClic: 0.10,          // clics / affichages sur des recherches « devis, artisan »
  partGoogleMax: 0.4,      // jamais plus de 40 % du budget sur Google au départ
  contactGoogle: [0.06, 0.14], // demandes / clics
  coutFacebook: [25, 12],  // € de pub par contact DANS LA ZONE : prudent, favorable (1re campagne suivie : 12,40 €)
  cpcDefaut: 2.5,          // € par clic, si Google ne donne pas de prix (constaté : 2,37 €)
};
// Petite zone = moins de monde à toucher sur Facebook
const facteurPopulation = (p) => (p == null ? 1 : p < 15000 ? 0.5 : p < 40000 ? 0.75 : 1);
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
  return { mini, maxi, partGoogle: Math.round((budgetGoogle / pub) * 20) * 5, clicsGoogle: Math.round(clics) };
}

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
export function conseils({ metierNom, recherches, concurrence, avis, rayon, partGoogle, population }) {
  const c = [];
  if (partGoogle >= 15) c.push(`Des gens cherchent déjà « ${metierNom} » sur Google près de chez vous : une partie du budget doit être là.`);
  else if ((recherches || 0) >= 100) c.push("Les clics Google sont chers pour votre métier. Avec 150 €, commencez par Facebook et Instagram avec un formulaire simple, puis ajoutez Google quand vous augmentez le budget.");
  else c.push("Peu de recherches Google dans votre zone : mieux vaut aller chercher les clients sur Facebook et Instagram, avec un formulaire simple.");
  if (!avis) ; // Google n'a pas répondu : on n'affirme rien
  else if (!avis.trouve) c.push("Je n'ai pas retrouvé votre fiche Google avec le nom de votre entreprise. Si vous n'en avez pas, créez-la : c'est gratuit, et c'est ce que les clients regardent en premier.");
  else if ((avis.nb || 0) < 10) c.push(`Votre fiche Google a ${avis.nb || 0} avis. Demandez-en à vos derniers clients : au-delà de 10, on vous rappelle plus facilement.`);
  else if ((avis.note || 0) >= 4.5) c.push(`${String(avis.note).replace(".", ",")}/5 avec ${avis.nb} avis : c'est votre meilleur argument, il faut le mettre dans l'annonce.`);
  else c.push(`Votre note est de ${String(avis.note).replace(".", ",")}/5. Répondez à tous les avis, surtout aux moins bons : les clients les lisent.`);
  if (rayon <= 20 && (population || 0) < 60000) c.push("Votre zone est petite. En l'élargissant de 10 à 20 km, vous toucheriez nettement plus de monde.");
  else if (concurrence === "forte") c.push("Il y a beaucoup de concurrence : visez un seul type de travaux au départ, celui que vous préférez faire.");
  c.push("Rappelez chaque demande dans l'heure : c'est ce qui fait la différence entre un contact et un chantier.");
  return c;
}
