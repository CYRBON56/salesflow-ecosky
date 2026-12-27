// api/_reseaux-videos.js — 27/12/2026
// Vidéos de chantier de l'onglet « Mes réseaux » : l'artisan envoie sa vidéo directement au stockage,
// api/artisan-video.js y ajoute le texte (ffmpeg) puis la publie sur Instagram. Une seule vidéo gardée par artisan.
import crypto from "node:crypto";
import { sb, nbEssais, noterEssai } from "./_artisan-lib.js";

const SB = process.env.SUPABASE_URL;
const CLE = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY;
export const H = { apikey: CLE, Authorization: `Bearer ${CLE}` };
export const SEAU = "reseaux-videos";
export const brut = (v) => `${v.artisan_id}/${v.id}-brut`;
export const finale = (v) => `${v.artisan_id}/${v.id}.mp4`;
export const urlObjet = (chemin) => `${SB}/storage/v1/object/${SEAU}/${chemin}`;
const MOTEUR = "https://salesflow-ecosky.vercel.app/api/artisan-video";
const PERIMEE = 7 * 60000; // au-delà, le travail s'est interrompu
const net = (t, n) => String(t || "").replace(/\s+/g, " ").trim().slice(0, n);

const derniere = async (id) => (await sb(`artisan_reseaux_videos?artisan_id=eq.${id}&select=*&order=created_at.desc&limit=1`))?.[0] || null;
export const majVideo = (id, champs, filtre = "") => sb(`artisan_reseaux_videos?id=eq.${id}${filtre}`, { method: "PATCH", body: JSON.stringify({ ...champs, maj_le: new Date().toISOString() }) });

export async function lienSigne(chemin, secondes) {
  const r = await fetch(`${SB}/storage/v1/object/sign/${SEAU}/${chemin}`, { method: "POST", headers: { ...H, "Content-Type": "application/json" }, body: JSON.stringify({ expiresIn: secondes }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.signedURL) throw new Error("lien de la vidéo impossible");
  return `${SB}/storage/v1${j.signedURL}`;
}

async function viderDossier(artisanId) {
  const r = await fetch(`${SB}/storage/v1/object/list/${SEAU}`, { method: "POST", headers: { ...H, "Content-Type": "application/json" }, body: JSON.stringify({ prefix: `${artisanId}/`, limit: 100 }) });
  const l = r.ok ? await r.json() : [];
  if (l.length) await fetch(`${SB}/storage/v1/object/${SEAU}`, { method: "DELETE", headers: { ...H, "Content-Type": "application/json" }, body: JSON.stringify({ prefixes: l.map((o) => `${artisanId}/${o.name}`) }) });
}

const occupee = (v) => v && ["a_creer", "creation", "a_publier", "publication"].includes(v.etat) && Date.now() - new Date(v.maj_le) < PERIMEE;

export async function etatVideo(artisan) {
  let v = await derniere(artisan.id);
  if (!v || v.etat === "envoi") return { ok: true, video: null };
  if (["a_creer", "creation", "a_publier", "publication"].includes(v.etat) && !occupee(v)) {
    const pub = v.etat.includes("publi");
    v = (await majVideo(v.id, pub ? { etat: "prete", erreur: "La publication s'est interrompue. Vérifiez votre Instagram avant de recommencer." } : { etat: "erreur", erreur: "La préparation s'est interrompue. Recommencez avec une vidéo plus courte." }))[0];
  }
  const vue = ["prete", "a_publier", "publication", "publiee"].includes(v.etat);
  let url = null; if (vue) try { url = await lienSigne(finale(v), 3600); } catch { /* aperçu facultatif */ }
  return { ok: true, video: { id: v.id, etat: v.etat, accroche: v.accroche, suite: v.suite, legende: v.legende, erreur: v.erreur, lien: v.lien, url } };
}

export async function debuterVideo(artisan) {
  if (occupee(await derniere(artisan.id))) return { ok: false, erreur: "Une vidéo est déjà en préparation. Patientez un instant." };
  if (await nbEssais("reseaux_video", artisan.id, 1440) >= 15) return { ok: false, erreur: "Limite du jour atteinte. Réessayez demain." };
  await viderDossier(artisan.id);
  const v = (await sb("artisan_reseaux_videos", { method: "POST", body: JSON.stringify({ artisan_id: artisan.id }) }))[0];
  const r = await fetch(`${SB}/storage/v1/object/upload/sign/${SEAU}/${brut(v)}`, { method: "POST", headers: { ...H, "Content-Type": "application/json" }, body: "{}" });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.url) { console.error("video depart:", r.status, JSON.stringify(j).slice(0, 200)); return { ok: false, erreur: "Envoi impossible pour le moment." }; }
  return { ok: true, id: v.id, envoi: `${SB}/storage/v1${j.url}` };
}

// Le jeton à usage unique prouve au moteur que la demande vient d'un artisan connecté
async function lancer(v, etat, champs) {
  const jeton = crypto.randomBytes(24).toString("hex");
  await majVideo(v.id, { ...champs, etat, jeton, erreur: null });
  const r = await fetch(MOTEUR, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: v.id, jeton }) }).catch(() => null);
  if (r?.ok) return { ok: true };
  await majVideo(v.id, { etat: etat === "a_publier" ? "prete" : "erreur", jeton: null, erreur: "Service vidéo indisponible, réessayez." });
  return { ok: false, erreur: "Service vidéo indisponible, réessayez." };
}

export async function creerVideo(artisan, b) {
  const v = await derniere(artisan.id);
  if (!v || v.id !== b.id) return { ok: false, erreur: "Vidéo introuvable : choisissez-la à nouveau." };
  if (occupee(v)) return { ok: false, erreur: "Cette vidéo est déjà en préparation." };
  if (await nbEssais("reseaux_video", artisan.id, 1440) >= 15) return { ok: false, erreur: "Limite du jour atteinte. Réessayez demain." };
  await noterEssai("reseaux_video", artisan.id);
  const description = net(b.description, 300) || v.description;
  if (!description) return { ok: false, erreur: "Dites en quelques mots ce que montre la vidéo." };
  return lancer(v, "a_creer", { description, accroche: net(b.accroche, 60) || null, suite: net(b.suite, 60) || null, auto_publier: b.auto === true,
    ...(b.legende ? { legende: String(b.legende).trim().slice(0, 2000) } : {}) });
}

export async function publierVideo(artisan, b) {
  const v = await derniere(artisan.id);
  if (!v || v.id !== b.id || v.etat !== "prete") return { ok: false, erreur: "Cette vidéo n'est pas prête à être publiée." };
  return lancer(v, "a_publier", { legende: String(b.legende || "").trim().slice(0, 2000) });
}
