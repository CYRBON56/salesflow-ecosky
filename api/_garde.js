// api/_garde.js — 23/12/2026
// Réserve une API au tableau de bord : exige la session ouverte par la page de connexion
// (cookie sf_session posé par middleware.js) ou l'ancienne authentification Basic.
// Usage, en première ligne utile du handler : if (refuserSansSession(req, res)) return;
import crypto from "node:crypto";

function egal(a, b) {
  const x = Buffer.from(String(a || "")), y = Buffer.from(String(b || ""));
  return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y);
}

export function sessionOk(req) {
  const user = String(process.env.DASHBOARD_USER || "cyrille").trim().toLowerCase();
  const mdp = String(process.env.DASHBOARD_PASSWORD || "").trim();
  if (!mdp) return false; // mot de passe non configuré : on ferme
  const attendu = crypto.createHash("sha256").update(`${user}:${mdp}:salesflow-session`).digest("hex");
  const cookie = String(req.headers.cookie || "").split(";").map((c) => c.trim()).find((c) => c.startsWith("sf_session="));
  if (cookie && egal(cookie.slice("sf_session=".length), attendu)) return true;
  const auth = String(req.headers.authorization || "");
  if (auth.startsWith("Basic ")) {
    const [u, ...reste] = Buffer.from(auth.slice(6), "base64").toString("utf8").split(":");
    return u.trim().toLowerCase() === user && egal(reste.join(":").trim(), mdp);
  }
  return false;
}

export function refuserSansSession(req, res) {
  res.setHeader("Cache-Control", "no-store");
  // Jamais lisible depuis un autre site
  for (const h of ["Access-Control-Allow-Origin", "Access-Control-Allow-Methods", "Access-Control-Allow-Headers"]) res.removeHeader(h);
  if (sessionOk(req)) return false;
  res.status(401).json({ ok: false, error: "Connexion requise." });
  return true;
}
