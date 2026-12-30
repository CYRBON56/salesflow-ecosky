// api/_meta-ads.js (17/12/2026)
// Annonces Meta (Facebook / Instagram) d'un artisan : liste, pause/relance, modification du texte.
// Jeton : META_ADS_TOKEN si présent, sinon META_PAGE_TOKEN (utilisateur système du BM RMS).
const GRAPH = "https://graph.facebook.com/v21.0";
export const META_AD_ACCOUNT = process.env.META_AD_ACCOUNT || "act_1067047571179357";
const jeton = () => process.env.META_ADS_TOKEN || process.env.META_PAGE_TOKEN;

async function graph(chemin, { method = "GET", params = {} } = {}) {
  const u = new URL(`${GRAPH}/${chemin}`);
  const corps = new URLSearchParams({ ...params, access_token: jeton() || "" });
  let r;
  if (method === "GET") { for (const [k, v] of corps) u.searchParams.set(k, v); r = await fetch(u); }
  else r = await fetch(u, { method, body: corps });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(`Meta : ${j.error?.message || r.status}`);
  return j;
}

export async function annoncesMeta(campaignId, periode = "last_30d") {
  const j = await graph(`${campaignId}/ads`, { params: {
    fields: `id,name,status,effective_status,adset_id,adset{start_time,end_time},creative.thumbnail_width(1080).thumbnail_height(1080){id,body,title,link_url,image_url,thumbnail_url,call_to_action_type,object_story_spec},insights.date_preset(${periode}){impressions,inline_link_clicks,spend,actions}`,
    limit: "50" } });
  return (j.data || []).filter((a) => ![a.status, a.effective_status].some((s) => s === "DELETED" || s === "ARCHIVED")).map((a) => {
    // 18/12/2026 : les pubs vidéo ont leur texte dans video_data (et pas link_data)
    const c = a.creative || {}, vd = c.object_story_spec?.video_data || {};
    const ld = c.object_story_spec?.link_data || { message: vd.message, name: vd.title, description: vd.link_description,
      picture: vd.image_url, call_to_action: vd.call_to_action, link: vd.call_to_action?.value?.link };
    const ins = a.insights?.data?.[0] || {};
    // 19/12/2026 : carrousel = pas d'image principale, les photos sont dans les cartes
    // (avant on tombait sur thumbnail_url en 64x64 : image floue dans l'appli)
    const cartes = (Array.isArray(ld.child_attachments) ? ld.child_attachments : [])
      .map((x) => ({ image: x.picture || x.image_url || "", titre: x.name || "", description: x.description || "" }))
      .filter((x) => x.image);
    return {
      id: a.id, nom: a.name, statut: a.status, diffusion: a.effective_status,
      debut: a.adset?.start_time || null, fin: a.adset?.end_time || null, // 30/12/2026 : campagne programmée
      texte: ld.message || c.body || "", titre: ld.name || c.title || cartes[0]?.titre || "", description: ld.description || cartes[0]?.description || "",
      lien: ld.link || c.link_url || "", image: c.image_url || ld.picture || cartes[0]?.image || c.thumbnail_url || "",
      cartes,
      image_hash: ld.image_hash || null, page_id: c.object_story_spec?.page_id || null,
      bouton: ld.call_to_action?.type || c.call_to_action_type || "LEARN_MORE",
      impressions: Number(ins.impressions) || 0, clics: Number(ins.inline_link_clicks) || 0, depense: Number(ins.spend) || 0,
      // 18/12/2026 : prospects des formulaires instantanés (ils ne passent pas par un clic vers le site)
      prospects: Math.max(0, ...(ins.actions || []).filter((x) => /(^|\.)lead(_grouped)?$/.test(x.action_type) || x.action_type === "leadgen_grouped").map((x) => Number(x.value) || 0)),
    };
  });
}

// Vérifie que l'annonce appartient bien à la campagne de l'artisan
export async function annonceDeLaCampagne(adId, campaignId) {
  const a = await graph(`${adId}`, { params: { fields: "campaign_id" } });
  return String(a.campaign_id) === String(campaignId);
}

export async function statutAnnonceMeta(adId, actif) {
  await graph(`${adId}`, { method: "POST", params: { status: actif ? "ACTIVE" : "PAUSED" } });
}

// Une création Meta ne se modifie pas : on en crée une nouvelle et on la met sur l'annonce
// (même annonce, mêmes statistiques ; elle repasse juste en vérification chez Meta).
// 19/12/2026 : on recopie la création d'origine telle quelle (vidéo, image, carrousel, formulaire
// instantané…) et on ne remplace que les textes. Les variantes de texte générées par Meta
// (asset_feed_spec) ne sont pas reprises : sinon l'ancien texte (ex. un ancien prix) reste diffusé.
export async function modifierAnnonceMeta(ad, { texte, titre, description }) {
  const a = await graph(`${ad.id}`, { params: { fields: "name,creative{object_story_spec,url_tags}" } });
  const oss = JSON.parse(JSON.stringify(a.creative?.object_story_spec || {}));
  if (!oss.page_id) throw new Error("Meta : création d'origine introuvable");
  const nettoie = (o) => { if (o && o.image_hash) { delete o.image_url; delete o.picture; } return o; };
  if (oss.video_data) {
    const v = nettoie(oss.video_data);
    if (texte) v.message = texte;
    if (titre) v.title = titre;
    if (description !== undefined && description !== null) v.link_description = description;
  } else if (oss.link_data) {
    const l = nettoie(oss.link_data);
    if (texte) l.message = texte;
    if (Array.isArray(l.child_attachments) && l.child_attachments.length) {
      l.child_attachments.forEach(nettoie); // carrousel : les titres de chaque carte ne changent pas
    } else {
      if (titre) l.name = titre;
      if (description !== undefined && description !== null) l.description = description;
    }
  } else if (oss.photo_data) {
    if (texte) oss.photo_data.caption = texte;
  } else {
    throw new Error("Meta : type d'annonce non modifiable depuis l'appli");
  }
  const params = {
    name: `${a.name || ad.nom} (modifiée ${new Date().toISOString().slice(0, 10)})`,
    object_story_spec: JSON.stringify(oss),
  };
  if (a.creative?.url_tags) params.url_tags = a.creative.url_tags;
  const c = await graph(`${META_AD_ACCOUNT}/adcreatives`, { method: "POST", params });
  await graph(`${ad.id}`, { method: "POST", params: { creative: JSON.stringify({ creative_id: c.id }) } });
  return c.id;
}

// 17/12/2026 : rayon de diffusion Meta (km, 1 à 80) sur tous les ensembles de publicités de la campagne
export async function majRayonMeta(campaignId, km) {
  const r = Math.max(1, Math.min(80, Math.round(Number(km) || 30)));
  const j = await graph(`${campaignId}/adsets`, { params: { fields: "id,targeting", limit: "50" } });
  let n = 0;
  for (const a of j.data || []) {
    const t = a.targeting || {}, g = t.geo_locations || {};
    // 19/12/2026 : les ensembles « formulaire » ciblent une ville + rayon (cities) et pas un point (custom_locations)
    const avecPoint = Array.isArray(g.custom_locations) && g.custom_locations.length;
    const avecVille = Array.isArray(g.cities) && g.cities.length;
    if (!avecPoint && !avecVille) continue;
    if (avecPoint) g.custom_locations = g.custom_locations.map((c) => ({ ...c, radius: r, distance_unit: "kilometer" }));
    if (avecVille) g.cities = g.cities.map((c) => ({ key: c.key, radius: Math.max(17, r), distance_unit: "kilometer" }));
    t.geo_locations = g;
    // Pas d'élargissement automatique de la zone par Meta
    if (t.targeting_automation?.individual_setting) delete t.targeting_automation.individual_setting.geo;
    await graph(a.id, { method: "POST", params: { targeting: JSON.stringify(t) } });
    n++;
  }
  return n;
}

// 21/12/2026 : pause / relance d'une campagne entière (arrêt automatique quand le budget de l'artisan est épuisé)
export async function statutCampagneMeta(campaignId, actif) {
  await graph(`${campaignId}`, { method: "POST", params: { status: actif ? "ACTIVE" : "PAUSED" } });
}
export async function campagneMetaActive(campaignId) {
  const j = await graph(`${campaignId}`, { params: { fields: "status" } });
  return j.status === "ACTIVE";
}
