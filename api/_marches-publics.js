// api/_marches-publics.js
// 26/12/2026 : marchés publics ouverts (BOAMP, API gratuite de la DILA) dans l'espace artisan.
// Activé artisan par artisan : ajouter une ligne ici pour en ouvrir un autre.
const MOTS_TP = ["terrassement", "voirie", "reseaux divers", "vrd", "drainage", "canalisation", "assainissement", "eaux pluviales", "soutenement"];
export const MARCHES_ARTISANS = {
  "pouliquen": { dep: "22", nom: "Côtes-d'Armor", mots: MOTS_TP },
  "les-cigales-tp": { dep: "56", nom: "Morbihan", mots: MOTS_TP, sans: /non collectif|assainissement individuel/i },
};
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
  return new RegExp(`"(?:cp|codePostal|[\\w:]*PostalZone)"\\s*:\\s*(?:\\{[^}]*?"#text"\\s*:\\s*)?"${dep}\\d{3}"`).test(String(a.donnees || ""));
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

export async function marchesPublics(slug) {
  const conf = MARCHES_ARTISANS[slug];
  if (!conf) return null;
  const vu = cache.get(slug);
  if (vu && Date.now() - vu.le < 3600000) return vu.data;
  const auj = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Paris" });
  const bruts = await boamp({
    where: `code_departement="${conf.dep}" and type_marche="TRAVAUX" and nature="APPEL_OFFRE" and datelimitereponse >= date'${auj}'`,
    select: CHAMPS, order_by: "datelimitereponse asc", limit: "100",
  });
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
  cache.set(slug, { le: Date.now(), data });
  return data;
}
