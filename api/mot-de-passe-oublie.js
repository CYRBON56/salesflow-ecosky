// api/mot-de-passe-oublie.js
// « Mot de passe oublié » du tableau de bord SalesFlow.
// GET  /api/mot-de-passe-oublie            → envoie un lien de connexion (15 min)
//                                            uniquement à l'adresse du dirigeant.
// GET  /api/mot-de-passe-oublie?t=JETON    → ouvre la session (cookie 1 an).
import crypto from "node:crypto";
import { sb, envoyerMail } from "./_artisan-lib.js";

const DESTINATAIRE = "c.bon@ecosky.fr"; // fixe : personne d'autre ne peut recevoir le lien
const DUREE_MIN = 15;

function page(res, titre, texte, status = 200) {
  res.status(status).setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  return res.send(`<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${titre}</title></head>
<body style="font-family:-apple-system,system-ui,sans-serif;background:#f4f7f4;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0">
<div style="background:#fff;padding:28px 24px;border-radius:16px;max-width:340px;box-shadow:0 4px 24px rgba(0,0,0,.08);text-align:center">
<h1 style="font-size:20px">${titre}</h1><p style="font-size:16px;line-height:1.5">${texte}</p>
<p><a href="/connexion" style="color:#2e7d32">Retour à la connexion</a></p></div></body></html>`);
}

export default async function handler(req, res) {
  const user = String(process.env.DASHBOARD_USER || "cyrille").trim().toLowerCase();
  const password = process.env.DASHBOARD_PASSWORD ? String(process.env.DASHBOARD_PASSWORD).trim() : "";
  const t = String((req.query || {}).t || "");
  const next = typeof req.query?.next === "string" && req.query.next.startsWith("/") && !req.query.next.startsWith("//") ? req.query.next : "/mobile";

  if (!t) {
    const jeton = crypto.randomBytes(24).toString("hex");
    const expire = Date.now() + DUREE_MIN * 60 * 1000;
    await sb("app_secrets?on_conflict=cle", {
      method: "POST",
      headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({ cle: "lien_connexion", valeur: `${jeton}:${expire}:${next}`, updated_at: new Date().toISOString() }),
    });
    const lien = `https://${req.headers.host}/api/mot-de-passe-oublie?t=${jeton}`;
    await envoyerMail({
      to: DESTINATAIRE,
      nomExpediteur: "SalesFlow",
      subject: "Votre lien de connexion SalesFlow",
      html: `<p>Bonjour Cyrille,</p><p>Cliquez ici pour ouvrir votre tableau de bord SalesFlow (lien valable ${DUREE_MIN} minutes, une seule fois) :</p>
<p><a href="${lien}" style="display:inline-block;background:#2e7d32;color:#fff;padding:12px 20px;border-radius:10px;text-decoration:none">Me connecter</a></p>
<p>Votre identifiant est <b>${user}</b>. Si vous n'avez rien demandé, ignorez ce mail.</p>`,
    });
    return page(res, "Lien envoyé 📩", `Un lien de connexion vient d'être envoyé à c.bon@ecosky.fr. Il est valable ${DUREE_MIN} minutes.`);
  }

  const rows = await sb("app_secrets?cle=eq.lien_connexion&select=valeur");
  const [jeton, expire, ...reste] = String(rows?.[0]?.valeur || "").split(":");
  const ok = jeton && jeton.length === t.length && crypto.timingSafeEqual(Buffer.from(jeton), Buffer.from(t)) && Date.now() < Number(expire);
  if (!ok) return page(res, "Lien expiré", "Ce lien n'est plus valable. Redemandez-en un depuis la page de connexion.", 400);
  await sb("app_secrets?cle=eq.lien_connexion", { method: "DELETE" });

  const token = crypto.createHash("sha256").update(`${user}:${password}:salesflow-session`).digest("hex");
  res.setHeader("Set-Cookie", `sf_session=${token}; Path=/; Max-Age=31536000; HttpOnly; Secure; SameSite=Lax`);
  res.setHeader("Location", reste.join(":") || "/mobile");
  return res.status(303).end();
}
