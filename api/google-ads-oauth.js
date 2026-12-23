// api/google-ads-oauth.js
// Connexion unique de SalesFlow au compte Google Ads (boncyrille56@gmail.com).
// 1) Ouvrir /api/google-ads-oauth (protégé par la connexion au tableau de bord)
// 2) Se connecter à Google et accepter → le jeton est enregistré dans Supabase.
import { refuserSansSession } from "./_garde.js";
import { sb } from "./_artisan-lib.js";

export default async function handler(req, res) {
  if (refuserSansSession(req, res)) return;
  const clientId = process.env.GOOGLE_ADS_CLIENT_ID;
  const secret = process.env.GOOGLE_ADS_CLIENT_SECRET;
  if (!clientId || !secret) {
    return res.status(500).send("Ajoutez d'abord GOOGLE_ADS_CLIENT_ID et GOOGLE_ADS_CLIENT_SECRET dans Vercel.");
  }
  const redirect = `https://${req.headers.host}/api/google-ads-oauth`;
  const { code, error } = req.query || {};

  if (error) return res.status(400).send(`Connexion refusée : ${String(error)}`);

  if (!code) {
    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.search = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirect,
      response_type: "code",
      scope: "https://www.googleapis.com/auth/adwords",
      access_type: "offline",
      prompt: "consent",
    }).toString();
    res.setHeader("Location", url.toString());
    return res.status(302).end();
  }

  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ code: String(code), client_id: clientId, client_secret: secret, redirect_uri: redirect, grant_type: "authorization_code" }),
  });
  const j = await r.json();
  if (!r.ok || !j.refresh_token) {
    console.error("google-ads-oauth:", j);
    return res.status(400).send("Google n'a pas renvoyé de jeton durable. Réessayez en ouvrant à nouveau /api/google-ads-oauth.");
  }
  await sb("app_secrets?on_conflict=cle", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({ cle: "google_ads_refresh_token", valeur: j.refresh_token, updated_at: new Date().toISOString() }),
  });
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  return res.send(`<p style="font-family:sans-serif;font-size:20px">✅ SalesFlow est connecté à Google Ads. Vous pouvez fermer cette page.</p>`);
}
