// api/cron/suivi-sms.js (23/12/2026) — toutes les 15 min
// Demande à Twilio si les SMS de la campagne Skyeco sont bien arrivés sur les téléphones
// (delivered = reçu, undelivered / failed = non reçu) et range la réponse dans artisans_clients
// (sms_statut, sms_erreur, sms_statut_le). Lecture seule côté Twilio : n'envoie aucun SMS.
import { sb, telInter } from "../_artisan-lib.js";

const JOUR = 86400000, MARGE = 10 * 60000;
const FINAL = new Set(["delivered", "undelivered", "failed", "canceled"]);
const TW = "https://api.twilio.com";

export default async function handler(req, res) {
  if (!process.env.CRON_SECRET || req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) return res.status(401).json({ ok: false });
  const { TWILIO_ACCOUNT_SID: sid, TWILIO_AUTH_TOKEN: jeton, TWILIO_FROM_NUMBER: de } = process.env;
  if (!sid || !jeton || !de) return res.status(500).json({ ok: false, erreur: "Twilio non configuré" });
  try {
    const depuis = new Date(Date.now() - 8 * JOUR).toISOString();
    const lignes = (await sb(`artisans_clients?sms_invitation_le=gte.${depuis}&telephone=not.is.null&select=id,telephone,sms_invitation_le,sms_statut,sms_statut_le&order=sms_invitation_le.asc&limit=1000`) || [])
      .map((a) => ({ ...a, t: new Date(a.sms_invitation_le).getTime() }))
      // à vérifier : pas encore de réponse définitive, ou SMS renvoyé depuis
      .filter((a) => !FINAL.has(a.sms_statut) || !a.sms_statut_le || new Date(a.sms_statut_le).getTime() < a.t - MARGE);
    if (!lignes.length) return res.json({ ok: true, a_verifier: 0 });

    const auth = "Basic " + Buffer.from(`${sid}:${jeton}`).toString("base64");
    const parTel = new Map();
    let suite = `/2010-04-01/Accounts/${sid}/Messages.json?` + new URLSearchParams({ From: de, "DateSent>": new Date(lignes[0].t - JOUR).toISOString().slice(0, 10), PageSize: "1000" });
    for (let p = 0; suite && p < 8; p++) {
      const r = await fetch(TW + suite, { headers: { Authorization: auth } });
      if (!r.ok) throw new Error(`Twilio ${r.status}: ${(await r.text()).slice(0, 200)}`);
      const j = await r.json();
      for (const m of j.messages || []) {
        const le = new Date(m.date_created || m.date_sent).getTime();
        if (!parTel.has(m.to)) parTel.set(m.to, []);
        parTel.get(m.to).push({ le, statut: m.status, erreur: Number(m.error_code) || null });
      }
      suite = j.next_page_uri || null;
    }

    const groupes = new Map(); // une seule mise à jour par résultat identique
    let trouves = 0;
    for (const a of lignes) {
      const m = (parTel.get(telInter(a.telephone)) || []).filter((x) => Math.abs(x.le - a.t) < MARGE).sort((x, y) => Math.abs(x.le - a.t) - Math.abs(y.le - a.t))[0];
      if (!m) continue;
      trouves++;
      const k = `${m.statut}|${m.erreur ?? ""}`;
      if (!groupes.has(k)) groupes.set(k, { ...m, ids: [] });
      groupes.get(k).ids.push(a.id);
    }
    const bilan = {};
    for (const g of groupes.values()) {
      bilan[g.statut] = (bilan[g.statut] || 0) + g.ids.length;
      for (let i = 0; i < g.ids.length; i += 100)
        await sb(`artisans_clients?id=in.(${g.ids.slice(i, i + 100).join(",")})`, { method: "PATCH", prefer: "return=minimal",
          body: JSON.stringify({ sms_statut: g.statut, sms_erreur: g.erreur, sms_statut_le: new Date().toISOString() }) });
    }
    return res.json({ ok: true, a_verifier: lignes.length, trouves, bilan });
  } catch (e) {
    console.error("suivi-sms:", e.message);
    return res.status(500).json({ ok: false });
  }
}
