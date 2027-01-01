// api/_google-ads.js
import { negatifsPour } from "./_intentions.js";
// Client minimal de l'API Google Ads (REST) pour les campagnes gérées par RMS.
// Variables Vercel attendues :
//   GOOGLE_ADS_CLIENT_ID, GOOGLE_ADS_CLIENT_SECRET (le jeton durable est enregistré par /api/google-ads-oauth)
//   GOOGLE_ADS_LOGIN_CUSTOMER_ID  (compte gestionnaire Skyeco, sans tirets : 9300891056)
//   GOOGLE_ADS_DEVELOPER_TOKEN    (facultatif : l'accès est désormais géré par le projet Google Cloud)
//   GOOGLE_ADS_API_VERSION        (facultatif, ex. v26)

const V = process.env.GOOGLE_ADS_API_VERSION || "v26";
let jeton = null, expire = 0;

export function googleAdsConfigure() {
  return !!(process.env.GOOGLE_ADS_CLIENT_ID && process.env.GOOGLE_ADS_CLIENT_SECRET);
}

// Jeton durable : variable Vercel, sinon celui enregistré par /api/google-ads-oauth
let refreshCache = null;
async function refreshToken() {
  if (process.env.GOOGLE_ADS_REFRESH_TOKEN) return process.env.GOOGLE_ADS_REFRESH_TOKEN;
  if (refreshCache) return refreshCache;
  const r = await fetch(`${process.env.SUPABASE_URL}/rest/v1/app_secrets?cle=eq.google_ads_refresh_token&select=valeur`, {
    headers: { apikey: process.env.SUPABASE_SERVICE_KEY, Authorization: `Bearer ${process.env.SUPABASE_SERVICE_KEY}` },
  });
  const rows = r.ok ? await r.json() : [];
  if (!rows[0]) throw new Error("SalesFlow n'est pas encore connecté à Google Ads (ouvrir /api/google-ads-oauth).");
  return (refreshCache = rows[0].valeur);
}

async function accessToken() {
  if (jeton && Date.now() < expire - 60000) return jeton;
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_ADS_CLIENT_ID,
      client_secret: process.env.GOOGLE_ADS_CLIENT_SECRET,
      refresh_token: await refreshToken(),
      grant_type: "refresh_token",
    }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error("OAuth Google : " + JSON.stringify(j));
  jeton = j.access_token;
  expire = Date.now() + (j.expires_in || 3600) * 1000;
  return jeton;
}

const idPropre = (id) => String(id || "").replace(/\D/g, "");

// Un « compte » est soit un numéro de client, soit { id, login, campagne } :
//   login    = compte par lequel on se connecte (par défaut le compte gestionnaire Skyeco)
//   campagne = n° de la campagne de l'artisan quand il partage le compte RMS : tout est alors limité à elle
export function compteAds(artisan) {
  // 18/12/2026 : google_campaign peut lister plusieurs campagnes (séparées par une virgule ou un espace).
  // La 1re reste la campagne « principale » (budget, horaires) ; les lectures couvrent toutes les campagnes.
  const campagnes = [...String(artisan.google_campaign || "").matchAll(/campaigns\/(\d+)/g)].map((m) => m[1]);
  return { id: idPropre(artisan.google_customer_id), login: artisan.google_login_customer_id || null,
    campagne: campagnes[0] || null, campagnes, partage: !!artisan.google_compte_partage };
}
function norm(compte) {
  return typeof compte === "object" && compte ? compte : { id: idPropre(compte), login: null, campagne: null, partage: false };
}
// Filtre GAQL sur la campagne de l'artisan (vide si le compte lui appartient en entier)
function filtre(compte) {
  const c = norm(compte);
  if (c.partage && !c.campagne) throw new Error("Compte partagé sans campagne : opération refusée par sécurité.");
  const ids = (c.campagnes && c.campagnes.length ? c.campagnes : (c.campagne ? [c.campagne] : [])).filter((x) => /^\d+$/.test(String(x)));
  if (!ids.length) return "";
  return ids.length === 1 ? ` AND campaign.id = ${ids[0]}` : ` AND campaign.id IN (${ids.join(",")})`;
}

async function appel(compte, chemin, corps) {
  const c = norm(compte);
  const customerId = c.id;
  const headers = {
    Authorization: `Bearer ${await accessToken()}`,
    "Content-Type": "application/json",
  };
  const login = c.login || process.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID;
  if (login) headers["login-customer-id"] = idPropre(login);
  if (process.env.GOOGLE_ADS_DEVELOPER_TOKEN) headers["developer-token"] = process.env.GOOGLE_ADS_DEVELOPER_TOKEN;
  const r = await fetch(`https://googleads.googleapis.com/${V}/customers/${idPropre(customerId)}/${chemin}`, {
    method: "POST", headers, body: JSON.stringify(corps),
  });
  const t = await r.text();
  if (!r.ok) throw new Error(`Google Ads ${r.status} : ${t.slice(0, 800)}`);
  return t ? JSON.parse(t) : {};
}

// Requête GAQL ; renvoie toutes les lignes
export async function gaql(customerId, query) {
  const lignes = [];
  let pageToken;
  do {
    const j = await appel(customerId, "googleAds:search", { query, pageToken });
    lignes.push(...(j.results || []));
    pageToken = j.nextPageToken;
  } while (pageToken);
  return lignes;
}

// Statistiques par jour sur une période (dates au format AAAA-MM-JJ)
export async function statsParJour(customerId, du, au) {
  const f = filtre(customerId);
  const rows = await gaql(customerId, `
    SELECT segments.date, metrics.impressions, metrics.clicks, metrics.cost_micros,
           metrics.conversions, metrics.phone_calls
    FROM ${f ? "campaign" : "customer"}
    WHERE segments.date BETWEEN '${du}' AND '${au}'${f}`);
  const parJour = new Map();
  for (const r of rows) {
    const j = parJour.get(r.segments.date) || { jour: r.segments.date, impressions: 0, clics: 0, cout: 0, conversions: 0, appels: 0 };
    j.impressions += Number(r.metrics.impressions || 0);
    j.clics += Number(r.metrics.clicks || 0);
    j.cout += Number(r.metrics.costMicros || 0) / 1e6;
    j.conversions += Number(r.metrics.conversions || 0);
    j.appels += Number(r.metrics.phoneCalls || 0);
    parJour.set(r.segments.date, j);
  }
  return [...parJour.values()].map((j) => ({ ...j, cout: Math.round(j.cout * 100) / 100 }));
}

// Mots-clés (tous, même sans clic) avec leurs résultats sur 30 jours
export async function motsClesPerf(customerId) {
  const f = filtre(customerId);
  const [liste, stats] = await Promise.all([
    gaql(customerId, `
      SELECT ad_group_criterion.criterion_id, ad_group_criterion.keyword.text,
             ad_group_criterion.keyword.match_type, ad_group_criterion.status, ad_group.id
      FROM keyword_view
      WHERE ad_group_criterion.status != 'REMOVED' AND ad_group_criterion.negative = FALSE${f}`),
    gaql(customerId, `
      SELECT ad_group_criterion.criterion_id, ad_group.id,
             metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions
      FROM keyword_view
      WHERE segments.date DURING LAST_30_DAYS AND ad_group_criterion.status != 'REMOVED'${f}`),
  ]);
  const m = new Map(stats.map((r) => [`${r.adGroup.id}~${r.adGroupCriterion.criterionId}`, r.metrics || {}]));
  return liste.map((r) => {
    const x = m.get(`${r.adGroup.id}~${r.adGroupCriterion.criterionId}`) || {};
    return {
      adGroupId: r.adGroup.id,
      criterionId: r.adGroupCriterion.criterionId,
      texte: r.adGroupCriterion.keyword?.text,
      type: r.adGroupCriterion.keyword?.matchType,
      statut: r.adGroupCriterion.status,
      impressions: Number(x.impressions || 0),
      clics: Number(x.clicks || 0),
      cout: Math.round(Number(x.costMicros || 0) / 10000) / 100,
      conversions: Number(x.conversions || 0),
    };
  });
}

// Annonces (toutes, même sans affichage) avec leurs résultats sur 30 jours
export async function annoncesActives(customerId) {
  const f = filtre(customerId);
  const [liste, stats] = await Promise.all([
    gaql(customerId, `
      SELECT campaign.name, campaign.status, ad_group.name, ad_group_ad.status, ad_group_ad.policy_summary.approval_status,
             ad_group_ad.ad.resource_name, ad_group_ad.ad.final_urls,
             ad_group_ad.ad.responsive_search_ad.headlines, ad_group_ad.ad.responsive_search_ad.descriptions
      FROM ad_group_ad
      WHERE ad_group_ad.status != 'REMOVED' AND ad_group_ad.ad.type = 'RESPONSIVE_SEARCH_AD'${f}`),
    gaql(customerId, `
      SELECT ad_group_ad.ad.resource_name, metrics.impressions, metrics.clicks
      FROM ad_group_ad
      WHERE segments.date DURING LAST_30_DAYS AND ad_group_ad.status != 'REMOVED'${f}`),
  ]);
  const m = new Map();
  for (const r of stats) {
    const k = r.adGroupAd?.ad?.resourceName, x = m.get(k) || { impressions: 0, clics: 0 };
    x.impressions += Number(r.metrics?.impressions || 0); x.clics += Number(r.metrics?.clicks || 0); m.set(k, x);
  }
  return liste.map((r) => {
    const ad = r.adGroupAd?.ad || {}, rsa = ad.responsiveSearchAd || {};
    const x = m.get(ad.resourceName) || { impressions: 0, clics: 0 };
    return {
      id: ad.resourceName, groupe: r.adGroup?.name, campagne: r.campaign?.name,
      statut: r.campaign?.status === "PAUSED" ? "PAUSED" : r.adGroupAd?.status,
      validation: r.adGroupAd?.policySummary?.approvalStatus || null,
      titres: (rsa.headlines || []).map((h) => h.text), descriptions: (rsa.descriptions || []).map((d) => d.text),
      lien: (ad.finalUrls || [])[0] || "", impressions: x.impressions, clics: x.clics,
    };
  });
}

// Vérifie et nettoie les textes d'une annonce (règles Google)
export function verifierTextesAnnonce(titres, descriptions) {
  const T = (titres || []).map((t) => String(t).replace(/\s+/g, " ").trim()).filter(Boolean);
  const D = (descriptions || []).map((t) => String(t).replace(/\s+/g, " ").trim()).filter(Boolean);
  const err = [];
  if (T.length < 3 || T.length > 15) err.push("Il faut entre 3 et 15 titres.");
  if (D.length < 2 || D.length > 4) err.push("Il faut entre 2 et 4 textes.");
  T.forEach((t) => { if ([...t].length > 30) err.push(`Titre trop long (30 caractères max) : « ${t} »`); if (t.includes("!")) err.push(`Pas de « ! » dans un titre : « ${t} »`); });
  D.forEach((d) => { if ([...d].length > 90) err.push(`Texte trop long (90 caractères max) : « ${d} »`); });
  if (new Set(T.map((t) => t.toLowerCase())).size !== T.length) err.push("Deux titres sont identiques.");
  return { titres: T, descriptions: D, erreurs: err };
}

// Modifie les titres et textes d'une annonce (Google la revérifie ensuite)
export async function modifierAnnonce(customerId, adResourceName, titres, descriptions) {
  await appel(customerId, "ads:mutate", { operations: [{
    update: { resourceName: adResourceName, responsiveSearchAd: {
      headlines: titres.map((text) => ({ text })), descriptions: descriptions.map((text) => ({ text })) } },
    updateMask: "responsive_search_ad.headlines,responsive_search_ad.descriptions",
  }] });
}

// Met en pause (ou relance) toutes les campagnes actives d'un compte
export async function statutCampagnes(customerId, statut /* 'PAUSED' | 'ENABLED' */) {
  const rows = await gaql(customerId, `
    SELECT campaign.resource_name, campaign.status FROM campaign
    WHERE campaign.status ${statut === "PAUSED" ? "= 'ENABLED'" : "= 'PAUSED'"}${filtre(customerId)}`);
  if (!rows.length) return 0;
  await appel(customerId, "campaigns:mutate", {
    operations: rows.map((r) => ({ update: { resourceName: r.campaign.resourceName, status: statut }, updateMask: "status" })),
  });
  return rows.length;
}

// 01/01/2027 : bouton stop. Campagnes actives de l'artisan, puis pause / relance d'une liste précise
export async function campagnesActives(compte) {
  const rows = await gaql(compte, `SELECT campaign.resource_name FROM campaign WHERE campaign.status = 'ENABLED'${filtre(compte)}`);
  return rows.map((r) => r.campaign.resourceName);
}
export async function statutCampagnesListe(compte, noms, statut) {
  if (!noms.length) return 0;
  await appel(compte, "campaigns:mutate", {
    operations: noms.map((resourceName) => ({ update: { resourceName, status: statut }, updateMask: "status" })),
  });
  return noms.length;
}

// Ajoute des mots-clés négatifs au niveau des campagnes actives
export async function ajouterNegatifs(customerId, mots) {
  const liste = mots.map((m) => m.trim()).filter(Boolean);
  if (!liste.length) return 0;
  const camps = await gaql(customerId, `SELECT campaign.resource_name FROM campaign WHERE campaign.status != 'REMOVED'${filtre(customerId)}`);
  const operations = [];
  for (const c of camps)
    for (const m of liste)
      operations.push({ create: { campaign: c.campaign.resourceName, negative: true, keyword: { text: m, matchType: "PHRASE" } } });
  if (!operations.length) return 0;
  await appel(customerId, "campaignCriteria:mutate", { operations, partialFailure: true });
  return operations.length;
}

// Crée en une fois une campagne Réseau de recherche complète (atomique : tout ou rien).
// spec = { nom, budgetJour, cpcMax, lat, lng, rayonKm, negatifs[], groupes: [{ nom, motsCles[], titres[], descriptions[], url, path1, path2 }] }
// La campagne est créée EN PAUSE : on l'active ensuite volontairement.
export async function creerCampagneRecherche(customerId, spec) {
  const c = norm(customerId).id;
  const ops = [];
  const B = `customers/${c}/campaignBudgets/-1`, C = `customers/${c}/campaigns/-2`;
  ops.push({ campaignBudgetOperation: { create: {
    resourceName: B, name: `${spec.nom} – budget ${Date.now()}`, amountMicros: String(Math.round(spec.budgetJour * 1e6)),
    deliveryMethod: "STANDARD", explicitlyShared: false } } });
  ops.push({ campaignOperation: { create: {
    resourceName: C, name: spec.nom, status: "PAUSED", advertisingChannelType: "SEARCH", campaignBudget: B,
    targetSpend: { cpcBidCeilingMicros: String(Math.round((spec.cpcMax || 3) * 1e6)) },
    networkSettings: { targetGoogleSearch: true, targetSearchNetwork: false, targetContentNetwork: false, targetPartnerSearchNetwork: false },
    geoTargetTypeSetting: { positiveGeoTargetType: "PRESENCE", negativeGeoTargetType: "PRESENCE" },
    containsEuPoliticalAdvertising: "DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING",
  } } });
  ops.push({ campaignCriterionOperation: { create: { campaign: C, proximity: {
    geoPoint: { latitudeInMicroDegrees: Math.round(spec.lat * 1e6), longitudeInMicroDegrees: Math.round(spec.lng * 1e6) },
    radius: spec.rayonKm, radiusUnits: "KILOMETERS" } } } });
  ops.push({ campaignCriterionOperation: { create: { campaign: C, language: { languageConstant: "languageConstants/1002" } } } });
  // 21/12/2026 : bonnes intentions seulement → exclusions communes + propres au métier, en plus de celles de la campagne
  const achetes = spec.groupes.flatMap((g) => g.motsCles);
  const negatifs = [...new Set([...(spec.negatifs || []), ...(spec.metiers ? negatifsPour(spec.metiers, achetes) : [])])];
  for (const n of negatifs) {
    ops.push({ campaignCriterionOperation: { create: { campaign: C, negative: true, keyword: { text: n, matchType: "PHRASE" } } } });
  }
  spec.groupes.forEach((g, i) => {
    const G = `customers/${c}/adGroups/-${10 + i}`;
    ops.push({ adGroupOperation: { create: { resourceName: G, campaign: C, name: g.nom, status: "ENABLED", type: "SEARCH_STANDARD",
      cpcBidMicros: String(Math.round((spec.cpcMax || 3) * 1e6)) } } });
    for (const k of g.motsCles) {
      ops.push({ adGroupCriterionOperation: { create: { adGroup: G, status: "ENABLED", keyword: { text: k, matchType: "PHRASE" } } } });
    }
    ops.push({ adGroupAdOperation: { create: { adGroup: G, status: "ENABLED", ad: {
      finalUrls: [g.url],
      responsiveSearchAd: {
        headlines: g.titres.map((text) => ({ text })), descriptions: g.descriptions.map((text) => ({ text })),
        path1: g.path1 || undefined, path2: g.path2 || undefined,
      } } } } });
  });
  const r = await appel(customerId, "googleAds:mutate", { mutateOperations: ops });
  const campagne = (r.mutateOperationResponses || []).map((x) => x.campaignResult?.resourceName).find(Boolean);
  return { campagne, operations: ops.length };
}

// Recherches par mois et prix du clic (enchères haut de page) pour une liste de mots-clés,
// dans le département de l'artisan (planificateur de mots-clés Google).
const DEPTS = { "01": "Ain", "02": "Aisne", "03": "Allier", "04": "Alpes-de-Haute-Provence", "05": "Hautes-Alpes", "06": "Alpes-Maritimes", "07": "Ardèche", "08": "Ardennes", "09": "Ariège", "10": "Aube", "11": "Aude", "12": "Aveyron", "13": "Bouches-du-Rhône", "14": "Calvados", "15": "Cantal", "16": "Charente", "17": "Charente-Maritime", "18": "Cher", "19": "Corrèze", "21": "Côte-d'Or", "22": "Côtes-d'Armor", "23": "Creuse", "24": "Dordogne", "25": "Doubs", "26": "Drôme", "27": "Eure", "28": "Eure-et-Loir", "29": "Finistère", "30": "Gard", "31": "Haute-Garonne", "32": "Gers", "33": "Gironde", "34": "Hérault", "35": "Ille-et-Vilaine", "36": "Indre", "37": "Indre-et-Loire", "38": "Isère", "39": "Jura", "40": "Landes", "41": "Loir-et-Cher", "42": "Loire", "43": "Haute-Loire", "44": "Loire-Atlantique", "45": "Loiret", "46": "Lot", "47": "Lot-et-Garonne", "48": "Lozère", "49": "Maine-et-Loire", "50": "Manche", "51": "Marne", "52": "Haute-Marne", "53": "Mayenne", "54": "Meurthe-et-Moselle", "55": "Meuse", "56": "Morbihan", "57": "Moselle", "58": "Nièvre", "59": "Nord", "60": "Oise", "61": "Orne", "62": "Pas-de-Calais", "63": "Puy-de-Dôme", "64": "Pyrénées-Atlantiques", "65": "Hautes-Pyrénées", "66": "Pyrénées-Orientales", "67": "Bas-Rhin", "68": "Haut-Rhin", "69": "Rhône", "70": "Haute-Saône", "71": "Saône-et-Loire", "72": "Sarthe", "73": "Savoie", "74": "Haute-Savoie", "75": "Paris", "76": "Seine-Maritime", "77": "Seine-et-Marne", "78": "Yvelines", "79": "Deux-Sèvres", "80": "Somme", "81": "Tarn", "82": "Tarn-et-Garonne", "83": "Var", "84": "Vaucluse", "85": "Vendée", "86": "Vienne", "87": "Haute-Vienne", "88": "Vosges", "89": "Yonne", "90": "Territoire de Belfort", "91": "Essonne", "92": "Hauts-de-Seine", "93": "Seine-Saint-Denis", "94": "Val-de-Marne", "95": "Val-d'Oise" };
export async function prixMotsCles(compte, motsCles, zone, taille = 40) {
  const c = norm(compte);
  const dep = String(zone || "").match(/\b(\d{2})\d{3}\b/)?.[1];
  let geo = "geoTargetConstants/2250", lieu = "France"; // France par défaut
  if (dep && DEPTS[dep]) {
    try {
      const headers = { Authorization: `Bearer ${await accessToken()}`, "Content-Type": "application/json" };
      const r = await fetch(`https://googleads.googleapis.com/${V}/geoTargetConstants:suggest`, {
        method: "POST", headers, body: JSON.stringify({ locale: "fr", countryCode: "FR", locationNames: { names: [DEPTS[dep]] } }) });
      const j = await r.json();
      const g = (j.geoTargetConstantSuggestions || []).map((s) => s.geoTargetConstant)
        .find((g) => g?.countryCode === "FR" && /department|county|region/i.test(g?.targetType || ""));
      if (g?.resourceName) { geo = g.resourceName; lieu = DEPTS[dep]; }
    } catch (e) { /* France */ }
  }
  const headers = { Authorization: `Bearer ${await accessToken()}`, "Content-Type": "application/json" };
  const login = c.login || process.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID;
  if (login) headers["login-customer-id"] = idPropre(login);
  if (process.env.GOOGLE_ADS_DEVELOPER_TOKEN) headers["developer-token"] = process.env.GOOGLE_ADS_DEVELOPER_TOKEN;
  const rep = await fetch(`https://googleads.googleapis.com/${V}/customers/${c.id}:generateKeywordIdeas`, {
    method: "POST", headers, body: JSON.stringify({
      language: "languageConstants/1002", geoTargetConstants: [geo], keywordPlanNetwork: "GOOGLE_SEARCH",
      keywordSeed: { keywords: motsCles.slice(0, 20) }, pageSize: taille }) });
  const t = await rep.text();
  if (!rep.ok) throw new Error(`Planificateur Google ${rep.status} : ${t.slice(0, 300)}`);
  const j = JSON.parse(t || "{}");
  const eur = (m) => (m ? Math.round(Number(m) / 10000) / 100 : null);
  return { lieu, idees: (j.results || []).map((x) => ({
    texte: x.text,
    recherches: Number(x.keywordIdeaMetrics?.avgMonthlySearches || 0),
    concurrence: x.keywordIdeaMetrics?.competition || null,
    cpcBas: eur(x.keywordIdeaMetrics?.lowTopOfPageBidMicros),
    cpcHaut: eur(x.keywordIdeaMetrics?.highTopOfPageBidMicros),
  })).sort((a, b) => b.recherches - a.recherches) };
}

// Fixe le budget/jour (en €) de la campagne de l'artisan (seulement si sa campagne est connue)
export async function budgetJourCampagne(compte, euros) {
  const c = norm(compte);
  if (!c.campagne) return false;
  const rows = await gaql(c, `SELECT campaign.campaign_budget FROM campaign WHERE campaign.id = ${c.campagne}`);
  const budget = rows[0]?.campaign?.campaignBudget;
  if (!budget) return false;
  await appel(c, "campaignBudgets:mutate", { operations: [{
    update: { resourceName: budget, amountMicros: String(Math.max(1, Math.floor(euros)) * 1e6) }, updateMask: "amount_micros" }] });
  return true;
}

// 17/12/2026 : liste les annonces (RSA) de la campagne de l'artisan avec leur URL finale
export async function annoncesUrls(compte) {
  const lignes = await gaql(compte, `
    SELECT ad_group.name, ad_group_ad.ad.resource_name, ad_group_ad.ad.final_urls, ad_group_ad.status
    FROM ad_group_ad WHERE ad_group_ad.status != 'REMOVED'${filtre(compte)}`);
  return lignes.map((x) => ({ groupe: x.adGroup?.name, ressource: x.adGroupAd?.ad?.resourceName,
    url: (x.adGroupAd?.ad?.finalUrls || [])[0] || "", statut: x.adGroupAd?.status }));
}
// Change l'URL finale d'une annonce (garde son id et ses statistiques)
export async function changerUrlFinale(compte, adResourceName, url) {
  await appel(compte, "ads:mutate", { operations: [{
    update: { resourceName: adResourceName, finalUrls: [url] }, updateMask: "final_urls" }] });
}

// 17/12/2026 : zones de diffusion de la campagne (rayon autour d'une adresse, ou communes/départements ciblés)
export async function zonesCampagne(compte) {
  const lignes = await gaql(compte, `SELECT campaign.name, campaign.status, campaign_criterion.type, campaign_criterion.negative,
    campaign_criterion.proximity.radius, campaign_criterion.proximity.radius_units, campaign_criterion.proximity.address.city_name,
    campaign_criterion.proximity.address.postal_code, campaign_criterion.location.geo_target_constant
    FROM campaign_criterion WHERE campaign_criterion.type IN ('PROXIMITY', 'LOCATION') AND campaign.status != 'REMOVED'${filtre(compte)}`);
  return lignes.map((l) => ({ campagne: l.campaign?.name, statut: l.campaign?.status, type: l.campaignCriterion?.type,
    exclue: !!l.campaignCriterion?.negative, rayon: l.campaignCriterion?.proximity?.radius, unite: l.campaignCriterion?.proximity?.radiusUnits,
    ville: l.campaignCriterion?.proximity?.address?.cityName, cp: l.campaignCriterion?.proximity?.address?.postalCode,
    lieu: l.campaignCriterion?.location?.geoTargetConstant }));
}

// 17/12/2026 : change le rayon (km) de la zone de diffusion, et le « XX km » écrit dans les annonces
export async function majRayon(compte, km, ancienKm) {
  km = Math.round(Number(km));
  if (!(km >= 5 && km <= 200)) throw new Error("Rayon hors limites (5 à 200 km)");
  // Le rayon ne se modifie pas : on retire l'ancienne zone et on recrée la même au nouveau rayon (en une seule opération)
  const lignes = await gaql(compte, `SELECT campaign.resource_name, campaign_criterion.resource_name, campaign_criterion.proximity.radius,
    campaign_criterion.proximity.geo_point.latitude_in_micro_degrees, campaign_criterion.proximity.geo_point.longitude_in_micro_degrees,
    campaign_criterion.proximity.address.street_address, campaign_criterion.proximity.address.city_name,
    campaign_criterion.proximity.address.postal_code, campaign_criterion.proximity.address.country_code
    FROM campaign_criterion
    WHERE campaign_criterion.type = 'PROXIMITY' AND campaign_criterion.negative = FALSE AND campaign.status != 'REMOVED'${filtre(compte)}`);
  const ops = [];
  for (const l of lignes) {
    const px = l.campaignCriterion.proximity || {};
    const nouvelle = { radius: km, radiusUnits: "KILOMETERS" };
    if (px.geoPoint) nouvelle.geoPoint = px.geoPoint;
    if (px.address) nouvelle.address = px.address;
    ops.push({ remove: l.campaignCriterion.resourceName });
    ops.push({ create: { campaign: l.campaign.resourceName, proximity: nouvelle } });
  }
  const ancienGoogle = Number(lignes[0]?.campaignCriterion?.proximity?.radius) || null;
  if (ancienGoogle) ancienKm = ancienGoogle; // le vrai rayon en ligne fait foi pour les textes
  if (ops.length) await appel(compte, "campaignCriteria:mutate", { operations: ops });
  let annonces = 0;
  if (ancienKm && Number(ancienKm) !== km) {
    const re = new RegExp(`\\b${Number(ancienKm)} km\\b`, "g");
    for (const a of await annoncesActives(compte)) {
      const T = a.titres.map((t) => t.replace(re, `${km} km`)), D = a.descriptions.map((t) => t.replace(re, `${km} km`));
      if (JSON.stringify(T) === JSON.stringify(a.titres) && JSON.stringify(D) === JSON.stringify(a.descriptions)) continue;
      const v = verifierTextesAnnonce(T, D);
      if (v.erreurs.length) continue;
      await modifierAnnonce(compte, a.id, v.titres, v.descriptions); annonces++;
    }
  }
  return { zones: ops.length / 2, annonces };
}

// 17/12/2026 : ajoute des mots-clés (expression ou exacte) au premier groupe d'annonces actif de la campagne
export async function ajouterMotsCles(compte, mots) {
  const liste = (mots || []).map((m) => ({ texte: String(m.texte || m).trim().toLowerCase().slice(0, 80), type: m.type === "EXACT" ? "EXACT" : "PHRASE" })).filter((m) => m.texte);
  if (!liste.length) return 0;
  const groupes = await gaql(compte, `SELECT ad_group.resource_name FROM ad_group WHERE ad_group.status = 'ENABLED' AND campaign.status != 'REMOVED'${filtre(compte)}`);
  const g = groupes[0]?.adGroup?.resourceName;
  if (!g) throw new Error("Aucun groupe d'annonces actif.");
  const operations = liste.map((m) => ({ create: { adGroup: g, status: "ENABLED", keyword: { text: m.texte, matchType: m.type } } }));
  await appel(compte, "adGroupCriteria:mutate", { operations, partialFailure: true });
  return operations.length;
}

// Termes de recherche réellement tapés (30 jours)
export async function termesRecherche(compte) {
  const rows = await gaql(compte, `
    SELECT search_term_view.search_term, metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions
    FROM search_term_view WHERE segments.date DURING LAST_30_DAYS${filtre(compte)}`);
  return rows.map((r) => ({ terme: r.searchTermView?.searchTerm, impressions: Number(r.metrics.impressions || 0), clics: Number(r.metrics.clicks || 0),
    cout: Math.round(Number(r.metrics.costMicros || 0) / 10000) / 100, conversions: Number(r.metrics.conversions || 0) }))
    .sort((a, b) => b.impressions - a.impressions).slice(0, 60);
}

// 17/12/2026 : met en pause des mots-clés (par leur texte) de la campagne de l'artisan
export async function pauserMotsCles(compte, textes) {
  const voulus = new Set((textes || []).map((t) => String(t).trim().toLowerCase()).filter(Boolean));
  if (!voulus.size) return 0;
  const rows = await gaql(compte, `
    SELECT ad_group_criterion.resource_name, ad_group_criterion.keyword.text FROM keyword_view
    WHERE ad_group_criterion.status = 'ENABLED' AND ad_group_criterion.negative = FALSE${filtre(compte)}`);
  const operations = rows.filter((r) => voulus.has(String(r.adGroupCriterion?.keyword?.text || "").toLowerCase()))
    .map((r) => ({ update: { resourceName: r.adGroupCriterion.resourceName, status: "PAUSED" }, updateMask: "status" }));
  if (!operations.length) return 0;
  await appel(compte, "adGroupCriteria:mutate", { operations, partialFailure: true });
  return operations.length;
}

// 17/12/2026 : heures de diffusion (remplace les plages existantes). jours : 1 = lundi … 7 = dimanche
export async function horairesDiffusion(compte, jours, debut, fin) {
  const c = norm(compte);
  if (!c.campagne) throw new Error("Campagne inconnue.");
  const NOMS = ["", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"];
  const existants = await gaql(c, `SELECT campaign_criterion.resource_name FROM campaign_criterion WHERE campaign_criterion.type = 'AD_SCHEDULE' AND campaign.id = ${c.campagne}`);
  const camp = `customers/${c.id}/campaigns/${c.campagne}`;
  const operations = existants.map((r) => ({ remove: r.campaignCriterion.resourceName }));
  for (const j of jours) operations.push({ create: { campaign: camp, adSchedule: { dayOfWeek: NOMS[j], startHour: debut, startMinute: "ZERO", endHour: fin, endMinute: "ZERO" } } });
  await appel(c, "campaignCriteria:mutate", { operations });
  return jours.length;
}

// 21/12/2026 : tri des intentions — recherches tapées (30 j) dans les campagnes EN LIGNE de l'artisan
export async function recherchesPourTri(compte) {
  const rows = await gaql(compte, `
    SELECT search_term_view.search_term, search_term_view.status, metrics.clicks, metrics.cost_micros
    FROM search_term_view WHERE segments.date DURING LAST_30_DAYS AND campaign.status = 'ENABLED'${filtre(compte)}`);
  return rows.map((r) => ({ terme: r.searchTermView?.searchTerm, statut: r.searchTermView?.status,
    clics: Number(r.metrics?.clicks || 0), cout: Math.round(Number(r.metrics?.costMicros || 0) / 10000) / 100 })).filter((t) => t.terme);
}
// Ajoute des mots exclus sans doublon. exacts = recherche entière bloquée ; sinon expression.
export async function completerNegatifs(compte, mots, exacts) {
  const type = exacts ? "EXACT" : "PHRASE", f = filtre(compte);
  const camps = await gaql(compte, `SELECT campaign.resource_name FROM campaign WHERE campaign.status = 'ENABLED'${f}`);
  if (!camps.length) return 0;
  const deja = new Set((await gaql(compte, `SELECT campaign.resource_name, campaign_criterion.keyword.text, campaign_criterion.keyword.match_type
    FROM campaign_criterion WHERE campaign_criterion.type = 'KEYWORD' AND campaign_criterion.negative = TRUE AND campaign.status = 'ENABLED'${f}`))
    .map((r) => `${r.campaign.resourceName}|${r.campaignCriterion.keyword?.matchType}|${String(r.campaignCriterion.keyword?.text || "").toLowerCase()}`));
  const operations = [];
  for (const c of camps) for (const m of new Set(mots.map((x) => String(x).trim().toLowerCase()).filter(Boolean))) {
    if (m.length > 80 || m.split(/\s+/).length > 10) continue; // limites Google
    if (!deja.has(`${c.campaign.resourceName}|${type}|${m}`)) operations.push({ create: { campaign: c.campaign.resourceName, negative: true, keyword: { text: m, matchType: type } } });
  }
  for (let i = 0; i < operations.length; i += 1000) await appel(compte, "campaignCriteria:mutate", { operations: operations.slice(i, i + 1000), partialFailure: true });
  return operations.length;
}
