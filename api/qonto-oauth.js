// api/qonto-oauth.js — connexion unique de l'appli à Qonto (page protégée par la connexion au tableau de bord).
// Ouvrir /api/qonto-oauth, accepter chez Qonto : le jeton est enregistré et les paiements en attente sont crédités.
import { refuserSansSession } from "./_garde.js";
import crypto from "crypto";
import { esc } from "./_artisan-lib.js";
import { qontoConfigure, obtenirJeton, REDIRECTION, SCOPES } from "./_qonto.js";
import { crediterPaiements } from "./cron/sync-paiements-qonto.js";

const page = (res, statut, texte) => { res.setHeader("Content-Type", "text/html; charset=utf-8"); return res.status(statut).send(`<meta name="viewport" content="width=device-width"><p style="font-family:sans-serif;font-size:20px;padding:20px">${texte}</p>`); };

export default async function handler(req, res) {
  if (refuserSansSession(req, res)) return;
  res.setHeader("Cache-Control", "no-store");
  if (!qontoConfigure()) return page(res, 500, "Ajoutez d'abord QONTO_CLIENT_ID et QONTO_CLIENT_SECRET dans Vercel, puis redéployez.");
  const { code, error, state } = req.query || {};
  if (error) return page(res, 400, `Connexion refusée par Qonto : ${esc(error)}`);
  if (!code) {
    const etat = crypto.randomBytes(32).toString("hex");
    res.setHeader("Set-Cookie", `qonto_etat=${etat}; Path=/api/qonto-oauth; Max-Age=600; HttpOnly; Secure; SameSite=Lax`);
    const url = new URL("https://oauth.qonto.com/oauth2/auth");
    url.search = new URLSearchParams({ client_id: process.env.QONTO_CLIENT_ID, redirect_uri: REDIRECTION, response_type: "code", scope: SCOPES, state: etat }).toString();
    res.setHeader("Location", url.toString());
    return res.status(302).end();
  }
  const attendu = (String(req.headers.cookie || "").match(/(?:^|;\s*)qonto_etat=([0-9a-f]{64})/) || [])[1];
  if (!attendu || attendu !== String(state || "")) return page(res, 400, "Lien expiré. Ouvrez à nouveau /api/qonto-oauth.");
  try { await obtenirJeton({ grant_type: "authorization_code", code: String(code), redirect_uri: REDIRECTION }); }
  catch (e) { console.error("qonto-oauth:", e.message); return page(res, 400, esc(e.message) + ". Réessayez en ouvrant à nouveau /api/qonto-oauth."); }
  let suite = "";
  try { const r = await crediterPaiements(); suite = r.credites.length ? ` ${r.credites.length} paiement(s) crédité(s).` : " Aucun nouveau paiement à créditer."; }
  catch (e) { console.error("qonto-oauth crédit:", e.message); suite = " La première vérification a échoué, elle sera refaite dans 15 minutes."; }
  return page(res, 200, "✅ Qonto est connecté." + suite);
}
