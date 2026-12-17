// api/coach-pub-run.js — 17/12/2026 : lance le coach pub pour un artisan (admin : jeton de campagne). POST { token, slug }
import crypto from "node:crypto";
import { sb } from "./_artisan-lib.js";
import { auditPub } from "./_coach-pub.js";
const egal = (a, b) => { const x = Buffer.from(String(a || "")), y = Buffer.from(String(b || "")); return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y); };
export default async function handler(req, res) {
  const b = typeof req.body === "object" && req.body ? req.body : {};
  const [s] = await sb("app_secrets?cle=eq.campagne_sms_token&select=valeur") || [];
  if (req.method !== "POST" || !egal(b.token, s?.valeur)) return res.status(401).json({ ok: false });
  const [a] = await sb(`artisans_clients?slug=eq.${encodeURIComponent(String(b.slug || ""))}&select=*`) || [];
  if (!a) return res.status(404).json({ ok: false });
  try {
    const coach = await auditPub(a);
    await sb(`artisans_clients?id=eq.${a.id}`, { method: "PATCH", prefer: "return=minimal", body: JSON.stringify({ coach_pub: coach, coach_pub_maj: coach.date }) });
    return res.json({ ok: true, coach });
  } catch (e) { return res.status(502).json({ ok: false, erreur: e.message }); }
}
