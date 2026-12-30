// api/_reseaux.js — 27/12/2026
// Onglet « Mes réseaux » de l'application artisan : l'artisan rattache SON compte
// Instagram / TikTok, puis publie ses photos de chantier. La connexion elle-même
// (retour Meta / TikTok) est gérée sur skyeco.fr (dépôt PUB-SKYECO, api/artisan-reseaux-connect.js).
import crypto from "node:crypto";
import { sb, nbEssais, noterEssai, envoyerMail, esc, EMAIL_RMS } from "./_artisan-lib.js";

// Version test : seuls ces espaces voient l'onglet. Ajouter un identifiant pour l'ouvrir à un artisan.
export const RESEAUX_ARTISANS = ["test-cyrille-demo"];

// Option payante : 39,90 € HT / mois (47,88 € TTC). L'espace de test passe sans payer.
const SANS_PAIEMENT = ["test-cyrille-demo"];
const abonne = (c) => !!c?.abonne_jusquau && new Date(c.abonne_jusquau + "T23:59:59") > new Date();
export async function accesReseaux(artisan) { return !!artisan.offert || SANS_PAIEMENT.includes(artisan.slug) || abonne(await connexion(artisan.id)); }

export async function demanderAbonnement(artisan) {
  const lien = (await sb("app_secrets?cle=eq.lien_abonnement_reseaux&select=valeur"))?.[0]?.valeur || null;
  if (await nbEssais("reseaux_abo", artisan.id, 1440)) return { ok: true, lien }; // une seule alerte par jour
  const envoye = await envoyerMail({ to: EMAIL_RMS, subject: `📱 Mes réseaux demandé : ${artisan.entreprise}`,
    html: `<p><b>${esc(artisan.entreprise)}</b> veut l'option « Mes réseaux » (39,90 € HT / 47,88 € TTC par mois).</p><p>Tél. : ${esc(artisan.telephone || "non renseigné")}<br>Mail : ${esc(artisan.email || "non renseigné")}</p>` });
  if (!envoye) return { ok: false, erreur: "Demande non envoyée. Appelez-nous au 06 45 68 83 94." };
  await noterEssai("reseaux_abo", artisan.id);
  await sb("artisan_reseaux?on_conflict=artisan_id", { method: "POST", prefer: "resolution=merge-duplicates,return=minimal", body: JSON.stringify({ artisan_id: artisan.id, abonnement_demande_le: new Date().toISOString() }) });
  return { ok: true, lien };
}

const IG = "https://graph.instagram.com/v21.0";
const SB = process.env.SUPABASE_URL;
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const connexion = async (id) => (await sb(`artisan_reseaux?artisan_id=eq.${id}&select=*`) || [])[0] || null;
const METIERS = { maconnerie: "Maçonnerie", renovation: "Rénovation", terrassement: "Terrassement", chauffage: "Chauffage", menuiserie: "Menuiserie", isolation: "Isolation", paysage: "Paysagiste", enr: "Énergies renouvelables", assainissement: "Assainissement" };

export function metierVille(artisan) {
  return { ville: String(artisan.zone || "").replace(/\s*\(.*\)/, "").trim(),
    metier: (artisan.metiers || []).slice(0, 2).map((m) => METIERS[m] || m).join(", ") || "Artisan du bâtiment" };
}
export async function rattacheInstagram(artisan) { const c = await connexion(artisan.id); return !!c?.ig_token && (!c.ig_expire_le || new Date(c.ig_expire_le) > new Date()); }

export async function etatReseaux(artisan) {
  const c = await connexion(artisan.id);
  const posts = await sb(`artisan_reseaux_posts?artisan_id=eq.${artisan.id}&erreur=is.null&select=reseau,legende,lien,created_at&order=created_at.desc&limit=5`) || [];
  const { metier: metiers, ville } = metierVille(artisan);
  const pseudo = `${artisan.entreprise} ${ville}`.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, ".").replace(/^\.|\.$/g, "").slice(0, 24).replace(/\.$/, "");
  const actif = (jeton, exp) => !!jeton && (!exp || new Date(exp) > new Date());
  return {
    abonnement: { actif: abonne(c), jusquau: c?.abonne_jusquau || null, test: !!artisan.offert || SANS_PAIEMENT.includes(artisan.slug), demande: !!c?.abonnement_demande_le },
    instagram: c?.ig_user_id ? { nom: c.ig_username || "compte rattaché", valide: actif(c.ig_token, c.ig_expire_le) } : null,
    tiktok: c?.tiktok_open_id ? { nom: c.tiktok_nom || "compte rattaché", valide: true } : null,
    propose: { nom: artisan.entreprise, pseudo, bio: `${metiers}${ville ? " à " + ville : ""} et ${artisan.rayon_km || 30} km autour. Devis gratuit.`.slice(0, 150), lien: `https://www.skyeco.fr/vitrine.html?s=${artisan.slug}` },
    posts,
  };
}

// Cookie court (10 min) exigé par skyeco.fr pour rattacher un compte à CET artisan
export async function ouvrirLien(artisan, res) {
  const jeton = crypto.randomBytes(32).toString("hex");
  await sb(`artisan_reseaux_liens?artisan_id=eq.${artisan.id}`, { method: "DELETE", prefer: "return=minimal" });
  await sb("artisan_reseaux_liens", { method: "POST", prefer: "return=minimal", body: JSON.stringify({
    jeton_hash: crypto.createHash("sha256").update(jeton).digest("hex"), artisan_id: artisan.id, expire_le: new Date(Date.now() + 600000).toISOString() }) });
  res.setHeader("Set-Cookie", `sk_reseaux=${jeton}; Path=/api/; Max-Age=600; HttpOnly; Secure; SameSite=Lax`);
}

export async function detacher(artisan, reseau) {
  const vide = reseau === "instagram" ? { ig_user_id: null, ig_username: null, ig_token: null, ig_expire_le: null }
    : { tiktok_open_id: null, tiktok_nom: null, tiktok_token: null, tiktok_refresh_token: null, tiktok_expire_le: null };
  await sb(`artisan_reseaux?artisan_id=eq.${artisan.id}`, { method: "PATCH", prefer: "return=minimal", body: JSON.stringify(vide) });
}

// Le jeton Instagram dure 60 jours : on le prolonge quand il approche de la fin
async function jetonInstagram(c) {
  if (c.ig_expire_le && new Date(c.ig_expire_le) - Date.now() > 20 * 86400000) return c.ig_token;
  try {
    const j = await (await fetch(`https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token&access_token=${encodeURIComponent(c.ig_token)}`)).json();
    if (j.access_token) {
      await sb(`artisan_reseaux?artisan_id=eq.${c.artisan_id}`, { method: "PATCH", prefer: "return=minimal", body: JSON.stringify({ ig_token: j.access_token, ig_expire_le: new Date(Date.now() + ((j.expires_in || 5184000) - 432000) * 1000).toISOString() }) });
      return j.access_token;
    }
  } catch (e) { console.error("jeton instagram:", e.message); }
  return c.ig_token;
}

async function ig(chemin, jeton, params) {
  const p = new URLSearchParams({ ...params, access_token: jeton });
  const r = await fetch(params ? `${IG}/${chemin}` : `${IG}/${chemin}${chemin.includes("?") ? "&" : "?"}${p}`, params ? { method: "POST", body: p } : {});
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(j.error?.error_user_msg || j.error?.message || `Instagram ${r.status}`);
  return j;
}

export async function publierInstagram(artisan, image, legende) {
  const c = await connexion(artisan.id);
  if (!c?.ig_token) return { ok: false, erreur: "Rattachez d'abord votre compte Instagram." };
  const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(image || ""));
  const octets = m ? Buffer.from(m[1], "base64") : null;
  if (!octets || octets.length < 2000 || octets.length > 2500000) return { ok: false, erreur: "Choisissez une photo." };
  if (await nbEssais("reseaux_pub", artisan.id, 1440) >= 10) return { ok: false, erreur: "10 publications par jour maximum. Réessayez demain." };
  await noterEssai("reseaux_pub", artisan.id);

  const cle = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;
  const H = { apikey: cle, Authorization: `Bearer ${cle}` };
  const chemin = `artisans/${artisan.id}/${crypto.randomUUID()}.jpg`;
  const texte = String(legende || "").trim().slice(0, 2000);
  try {
    const up = await fetch(`${SB}/storage/v1/object/skyeco-pro-media/${chemin}`, { method: "POST", headers: { ...H, "Content-Type": "image/jpeg" }, body: octets });
    if (!up.ok) throw new Error("envoi de la photo impossible");
    const jeton = await jetonInstagram(c);
    const boite = await ig(`${c.ig_user_id}/media`, jeton, { image_url: `${SB}/storage/v1/object/public/skyeco-pro-media/${chemin}`, caption: texte });
    let etat = "";
    for (let i = 0; i < 10 && etat !== "FINISHED"; i++) {
      etat = (await ig(`${boite.id}?fields=status_code`, jeton)).status_code;
      if (etat === "ERROR" || etat === "EXPIRED") throw new Error("Instagram n'a pas accepté la photo");
      if (etat !== "FINISHED") await pause(2000);
    }
    const pub = await ig(`${c.ig_user_id}/media_publish`, jeton, { creation_id: boite.id });
    let lien = null;
    try { lien = (await ig(`${pub.id}?fields=permalink`, jeton)).permalink || null; } catch { /* le lien est facultatif */ }
    await sb("artisan_reseaux_posts", { method: "POST", prefer: "return=minimal", body: JSON.stringify({ artisan_id: artisan.id, reseau: "instagram", legende: texte, media_id: pub.id, lien }) });
    return { ok: true, lien };
  } catch (e) {
    console.error("publier instagram:", artisan.slug, e.message);
    await sb("artisan_reseaux_posts", { method: "POST", prefer: "return=minimal", body: JSON.stringify({ artisan_id: artisan.id, reseau: "instagram", legende: texte, erreur: e.message.slice(0, 500) }) }).catch(() => {});
    return { ok: false, erreur: "Publication impossible : " + e.message };
  } finally {
    // La photo n'est utile que le temps de la publication
    await fetch(`${SB}/storage/v1/object/skyeco-pro-media/${chemin}`, { method: "DELETE", headers: H }).catch(() => {});
  }
}

// Vidéo déjà habillée (lien temporaire) → Reel Instagram. Instagram met parfois plusieurs minutes à la traiter.
export async function publierReel(artisan, url, legende) {
  const c = await connexion(artisan.id);
  if (!c?.ig_token) return { ok: false, erreur: "Rattachez d'abord votre compte Instagram." };
  if (await nbEssais("reseaux_pub", artisan.id, 1440) >= 10) return { ok: false, erreur: "10 publications par jour maximum. Réessayez demain." };
  await noterEssai("reseaux_pub", artisan.id);
  const texte = String(legende || "").trim().slice(0, 2000);
  const noter = (champs) => sb("artisan_reseaux_posts", { method: "POST", prefer: "return=minimal", body: JSON.stringify({ artisan_id: artisan.id, reseau: "instagram", legende: texte, ...champs }) }).catch((e) => console.error("reel historique:", e.message));
  let pub;
  try {
    const jeton = await jetonInstagram(c);
    const boite = await ig(`${c.ig_user_id}/media`, jeton, { media_type: "REELS", video_url: url, caption: texte, share_to_feed: "true" });
    let etat = "";
    for (let i = 0; i < 36 && etat !== "FINISHED"; i++) {
      await pause(4000);
      const e = await ig(`${boite.id}?fields=status_code,status`, jeton); etat = e.status_code;
      if (etat === "ERROR" || etat === "EXPIRED") throw new Error("Instagram n'a pas accepté la vidéo" + (e.status ? ` (${e.status})` : ""));
    }
    if (etat !== "FINISHED") throw new Error("Instagram met trop de temps à traiter la vidéo. Rien n'a été publié, réessayez.");
    pub = await ig(`${c.ig_user_id}/media_publish`, jeton, { creation_id: boite.id });
    let lien = null;
    try { lien = (await ig(`${pub.id}?fields=permalink`, jeton)).permalink || null; } catch { /* le lien est facultatif */ }
    await noter({ media_id: pub.id, lien });
    return { ok: true, lien };
  } catch (e) {
    console.error("publier reel:", artisan.slug, e.message);
    await noter({ erreur: e.message.slice(0, 500) });
    return { ok: false, erreur: "Publication impossible : " + e.message };
  }
}
