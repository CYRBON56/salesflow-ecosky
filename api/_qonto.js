// api/_qonto.js — 22/12/2026 : lecture des paiements reçus par lien Qonto (lecture seule, aucun virement possible).
import { sb } from "./_artisan-lib.js";

export const SCOPES = "offline_access payment_link.read";
export const REDIRECTION = process.env.QONTO_REDIRECT_URI || "https://salesflow-ecosky.vercel.app/api/qonto-oauth";
export const qontoConfigure = () => !!(process.env.QONTO_CLIENT_ID && process.env.QONTO_CLIENT_SECRET);
const AGENT = "SalesFlow-Skyeco/1.0";

const lire = async (cle) => (await sb(`app_secrets?cle=eq.${cle}&select=valeur`))?.[0]?.valeur || null;
const ecrire = (cle, valeur) => sb("app_secrets?on_conflict=cle", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
  body: JSON.stringify({ cle, valeur, updated_at: new Date().toISOString() }) });
export const qontoConnecte = async () => !!(await lire("qonto_refresh_token"));

// Échange un code ou un jeton de renouvellement. Celui-ci ne sert qu'une fois : le nouveau est enregistré aussitôt.
export async function obtenirJeton(params) {
  const r = await fetch("https://oauth.qonto.com/oauth2/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": AGENT },
    body: new URLSearchParams({ client_id: process.env.QONTO_CLIENT_ID, client_secret: process.env.QONTO_CLIENT_SECRET, ...params }).toString(),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error(`Connexion Qonto refusée (${r.status} ${String(j.error || "").slice(0, 60)})`);
  if (j.refresh_token) await ecrire("qonto_refresh_token", j.refresh_token);
  else if (params.grant_type === "authorization_code") throw new Error("Qonto n'a pas renvoyé de jeton durable");
  await ecrire("qonto_acces", JSON.stringify({ jeton: j.access_token, fin: Date.now() + (Number(j.expires_in || 3600) - 300) * 1000 }));
  return j.access_token;
}
async function jetonValide() {
  try { const a = JSON.parse((await lire("qonto_acces")) || "null"); if (a?.jeton && a.fin > Date.now()) return a.jeton; } catch { /* on renouvelle */ }
  const refresh = await lire("qonto_refresh_token");
  if (!refresh) throw new Error("Qonto n'est pas connecté");
  return obtenirJeton({ grant_type: "refresh_token", refresh_token: refresh });
}

export const idLien = (url) => (String(url || "").match(/\/payment-links\/([0-9a-f-]{36})/i) || [])[1]?.toLowerCase() || null;

export async function paiementsDuLien(id) {
  const jeton = await jetonValide(), liste = [];
  for (let page = 1; page && page <= 20;) {
    const r = await fetch(`https://thirdparty.qonto.com/v2/payment_links/${id}/payments?page=${page}&per_page=100`, { headers: { Authorization: `Bearer ${jeton}`, "User-Agent": AGENT } });
    if (!r.ok) throw new Error(`Lecture des paiements Qonto impossible (${r.status})`);
    const j = await r.json();
    liste.push(...(j.payments || []));
    const suite = Number(j.meta?.next_page) || 0;
    page = suite > page ? suite : 0;
  }
  return liste;
}
