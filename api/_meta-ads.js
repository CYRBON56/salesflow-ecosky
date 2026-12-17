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

export async function annoncesMeta(campaignId) {
  const j = await graph(`${campaignId}/ads`, { params: {
    fields: "id,name,status,effective_status,adset_id,creative{id,body,title,link_url,image_url,thumbnail_url,call_to_action_type,object_story_spec},insights.date_preset(last_30d){impressions,inline_link_clicks,spend}",
    limit: "50" } });
  return (j.data || []).filter((a) => a.status !== "DELETED" && a.status !== "ARCHIVED").map((a) => {
    const c = a.creative || {}, ld = c.object_story_spec?.link_data || {};
    const ins = a.insights?.data?.[0] || {};
    return {
      id: a.id, nom: a.name, statut: a.status, diffusion: a.effective_status,
      texte: ld.message || c.body || "", titre: ld.name || c.title || "", description: ld.description || "",
      lien: ld.link || c.link_url || "", image: c.image_url || ld.picture || c.thumbnail_url || "",
      image_hash: ld.image_hash || null, page_id: c.object_story_spec?.page_id || null,
      bouton: ld.call_to_action?.type || c.call_to_action_type || "LEARN_MORE",
      impressions: Number(ins.impressions) || 0, clics: Number(ins.inline_link_clicks) || 0,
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
export async function modifierAnnonceMeta(ad, { texte, titre, description }) {
  const linkData = { message: texte, name: titre, description: description || "", link: ad.lien,
    call_to_action: { type: ad.bouton, value: { link: ad.lien } } };
  if (ad.image_hash) linkData.image_hash = ad.image_hash; else if (ad.image) linkData.picture = ad.image;
  const c = await graph(`${META_AD_ACCOUNT}/adcreatives`, { method: "POST", params: {
    name: `${ad.nom} (modifiée ${new Date().toISOString().slice(0, 10)})`,
    object_story_spec: JSON.stringify({ page_id: ad.page_id, link_data: linkData }) } });
  await graph(`${ad.id}`, { method: "POST", params: { creative: JSON.stringify({ creative_id: c.id }) } });
  return c.id;
}

export async function diagMeta(campaignId) {
  const out = {};
  try { out.annonces = (await annoncesMeta(campaignId)).length; } catch (e) { out.lecture = e.message; }
  try { const p = await graph(`me/permissions`); out.permissions = (p.data || []).filter((x) => x.status === "granted").map((x) => x.permission); } catch (e) { out.perm = e.message; }
  try { await graph(`${META_AD_ACCOUNT}`, { params: { fields: "name,account_status" } }).then((a) => { out.compte = a.name; }); } catch (e) { out.compte_err = e.message; }
  return out;
}
