// api/annonce-valider.js (17/12/2026)
// Validation par RMS d'une modification d'annonce demandée par un artisan (lien reçu par mail).
// GET : page de confirmation (les robots des messageries qui ouvrent les liens ne déclenchent rien).
// POST : applique (ok=1) ou refuse (ok=0) la modification.
import crypto from "node:crypto";
import { sb, esc, telInter } from "./_artisan-lib.js";
import { compteAds, modifierAnnonce } from "./_google-ads.js";
import { annoncesMeta, modifierAnnonceMeta } from "./_meta-ads.js";
import { sendSms } from "./_sms.js";

const page = (titre, corps) => `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(titre)}</title><style>body{font:16px/1.5 system-ui,sans-serif;max-width:520px;margin:40px auto;padding:0 16px}button{font:inherit;padding:12px 18px;border:0;border-radius:8px;color:#fff;cursor:pointer}</style></head>
<body><h1 style="font-size:22px">${esc(titre)}</h1>${corps}</body></html>`;

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  const q = { ...(req.query || {}), ...(typeof req.body === "object" ? req.body : {}) };
  const id = String(q.id || ""), t = String(q.t || "");
  if (!/^[0-9a-f-]{36}$/.test(id) || !/^[0-9a-f]{48}$/.test(t)) return res.status(400).send(page("Lien invalide", ""));
  const [m] = await sb(`annonces_modifs_attente?id=eq.${id}&select=*`) || [];
  const bon = m && m.jeton.length === t.length && crypto.timingSafeEqual(Buffer.from(m.jeton), Buffer.from(t));
  if (!bon) return res.status(404).send(page("Lien invalide", ""));
  if (m.statut !== "en_attente") return res.send(page("Déjà traitée", `<p>Cette demande a déjà été ${m.statut === "validee" ? "validée" : m.statut === "refusee" ? "refusée" : "traitée"}.</p>`));
  const [artisan] = await sb(`artisans_clients?id=eq.${m.artisan_id}&select=*`) || [];
  const ok = String(q.ok) === "1";

  if (req.method !== "POST") {
    const apres = m.apres || {};
    const txt = apres.titres ? apres.titres.map(esc).join("<br>") + "<br><i>" + apres.descriptions.map(esc).join("<br>") + "</i>"
      : `<b>${esc(apres.titre)}</b><br>${esc(apres.texte).replace(/\n/g, "<br>")}<br><i>${esc(apres.description)}</i>`;
    return res.send(page(ok ? "Valider cette modification ?" : "Refuser cette modification ?",
      `<p><b>${esc(artisan?.entreprise || "")}</b> · ${m.plateforme === "meta" ? "Facebook / Instagram" : "Google"} · « ${esc(m.groupe || "")} »</p>
<div style="border:1px solid #ddd;border-radius:8px;padding:12px;margin:12px 0">${txt}</div>
<form method="POST"><input type="hidden" name="id" value="${esc(id)}"><input type="hidden" name="t" value="${esc(t)}"><input type="hidden" name="ok" value="${ok ? 1 : 0}">
<button style="background:${ok ? "#1a7f37" : "#b42318"}">${ok ? "✅ Publier la modification" : "❌ Refuser"}</button></form>`));
  }

  try {
    if (ok) {
      if (m.plateforme === "google") {
        await modifierAnnonce(compteAds(artisan), m.annonce_id, m.apres.titres, m.apres.descriptions);
      } else {
        const ad = (await annoncesMeta(artisan.meta_campaign_id)).find((x) => x.id === m.annonce_id);
        if (!ad) throw new Error("annonce Facebook introuvable");
        await modifierAnnonceMeta(ad, m.apres);
      }
    }
    await sb(`annonces_modifs_attente?id=eq.${id}`, { method: "PATCH", prefer: "return=minimal",
      body: JSON.stringify({ statut: ok ? "validee" : "refusee", traite_le: new Date().toISOString() }) });
    if (artisan?.telephone) {
      await sendSms(telInter(artisan.telephone), ok
        ? `Votre modification d'annonce « ${m.groupe || ""} » est validée et publiée. ${m.plateforme === "meta" ? "Facebook" : "Google"} la revérifie (quelques heures).`
        : `Votre modification d'annonce « ${m.groupe || ""} » n'a pas été publiée. Contactez Skyeco pour en parler.`).catch(() => {});
    }
    return res.send(page(ok ? "Modification publiée ✅" : "Modification refusée", `<p>${ok ? "L'annonce est mise à jour. La plateforme la revérifie (quelques heures)." : "L'artisan a été prévenu par SMS."}</p>`));
  } catch (e) {
    console.error("annonce-valider:", e.message);
    return res.status(502).send(page("Échec", `<p>La plateforme a refusé la modification : ${esc(e.message.slice(0, 300))}</p>`));
  }
}
