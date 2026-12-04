// api/pac-reponse.js (04/12/2026) — lien « Je prends ce client » reçu par l'installateur
// GET  ?t=JETON          → page de confirmation (aucune action : les anti-virus de mail ouvrent les liens)
// POST ?t=JETON          → le PREMIER installateur qui confirme reçoit les coordonnées du client
// GET/POST ?t=JETON&stop=1 → l'installateur ne reçoit plus de propositions
import { sb, envoyerSms, toE164, estMobile, resumeDemande } from "./_pac-lib.js";

const TWILIO_TO_NUMBER = process.env.TWILIO_TO_NUMBER;

function page(titre, corps) {
  return `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Chauffage Morbihan</title>
<style>body{margin:0;background:#f6f3ee;font-family:Inter,system-ui,sans-serif;color:#14232b;line-height:1.5}main{max-width:560px;margin:0 auto;padding:28px 20px}
.carte{background:#fff;border-radius:16px;padding:22px;box-shadow:0 8px 30px rgba(10,40,50,.1)}h1{font-size:22px;margin:0 0 12px}
button{border:0;border-radius:12px;padding:15px 20px;font:600 16px Inter,sans-serif;background:#e8743b;color:#fff;width:100%;cursor:pointer}
.petit{font-size:13px;color:#5b6b73}.bloc{background:#fdeee5;border-radius:10px;padding:12px 14px;margin:12px 0}a{color:#0f4c5c}</style></head>
<body><main><p style="font-weight:700;color:#0f4c5c">Chauffage <span style="color:#e8743b">Morbihan</span></p><div class="carte"><h1>${titre}</h1>${corps}</div></main></body></html>`;
}
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export default async function handler(req, res) {
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  const t = String((req.query && req.query.t) || "").replace(/[^a-f0-9]/g, "");
  const stop = req.query && req.query.stop === "1";
  if (!t) return res.status(400).send(page("Lien incomplet", "<p>Ce lien n'est pas valide.</p>"));
  try {
    const p = (await sb(`pac_propositions?jeton=eq.${t}&select=*,installateur:pac_installateurs(*),demande:pac_demandes(*)`))[0];
    if (!p) return res.status(404).send(page("Lien expiré", "<p>Cette proposition n'existe plus.</p>"));
    const d = p.demande, inst = p.installateur;

    if (stop) {
      if (req.method === "POST") {
        await sb(`pac_installateurs?id=eq.${inst.id}`, { method: "PATCH", prefer: "return=minimal", body: JSON.stringify({ stop: true }) });
        return res.status(200).send(page("C'est noté", "<p>Vous ne recevrez plus de propositions de Chauffage Morbihan. Merci et bonne continuation.</p>"));
      }
      return res.status(200).send(page("Ne plus recevoir de propositions ?", `<form method="post"><button type="submit">Confirmer : je ne veux plus recevoir de clients</button></form>`));
    }

    if (req.method !== "POST") {
      if (d.installateur_id && d.installateur_id !== inst.id) {
        return res.status(200).send(page("Client déjà attribué", "<p>Un autre installateur a confirmé avant vous. Nous vous proposerons les prochains clients de votre secteur.</p>"));
      }
      const offre = p.offert ? "Ce premier client vous est offert." : `Tarif : ${esc(p.prix)} € HT, facturé par Chauffage Morbihan (RMS – Résine Marbre Sol).`;
      return res.status(200).send(page("Un client pour vous", `<div class="bloc">${esc(resumeDemande(d))}.</div>
<p>En confirmant, vous recevez tout de suite ses coordonnées et ses disponibilités. Merci de l'appeler sous 48 heures : nous le lui avons promis.</p>
<p>${offre}</p>
<form method="post"><button type="submit">Je prends ce client</button></form>
<p class="petit">Premier arrivé, premier servi : la demande a été proposée à 3 installateurs du secteur.</p>`));
    }

    // POST : attribution au premier qui confirme (mise à jour conditionnelle = pas de doublon)
    if (d.installateur_id !== inst.id) {
      const pris = await sb(`pac_demandes?id=eq.${d.id}&installateur_id=is.null`, {
        method: "PATCH", body: JSON.stringify({ installateur_id: inst.id, statut: "attribue", updated_at: new Date().toISOString() }),
      });
      if (!pris || !pris.length) {
        await sb(`pac_propositions?id=eq.${p.id}`, { method: "PATCH", prefer: "return=minimal", body: JSON.stringify({ reponse: "trop_tard", reponse_at: new Date().toISOString() }) });
        return res.status(200).send(page("Trop tard, désolé", "<p>Un autre installateur a confirmé juste avant vous. Nous vous proposerons les prochains clients de votre secteur.</p>"));
      }
      await sb(`pac_propositions?id=eq.${p.id}`, { method: "PATCH", prefer: "return=minimal", body: JSON.stringify({ reponse: "oui", reponse_at: new Date().toISOString(), attribue: true }) });
      await sb(`pac_installateurs?id=eq.${inst.id}`, { method: "PATCH", prefer: "return=minimal", body: JSON.stringify({ nb_acceptes: (inst.nb_acceptes || 0) + 1 }) });
      const client = [d.prenom, d.nom].filter(Boolean).join(" ") || "le client";
      const telInst = toE164(inst.telephone);
      if (estMobile(d.telephone)) {
        await envoyerSms(d.telephone, `Chauffage Morbihan : bonne nouvelle${d.prenom ? " " + d.prenom : ""} ! L'entreprise ${inst.nom}${inst.commune ? " (" + inst.commune + ")" : ""}, installateur certifié RGE, va vous appeler sous 48 h pour votre pompe à chaleur${inst.telephone ? ". Son numéro : " + inst.telephone : ""}. STOP pour ne plus recevoir de SMS.`);
      }
      await envoyerSms(TWILIO_TO_NUMBER, `CHAUFFAGE MORBIHAN – CLIENT PRIS : ${client} (${d.commune || ""}) par ${inst.nom}${inst.telephone ? " – " + inst.telephone : ""}. ${p.offert ? "Offert (1er client)." : "À facturer : " + p.prix + " € HT."}`);
    }

    const f = d.fiche || {};
    return res.status(200).send(page("Le client est à vous", `<div class="bloc">
<b>${esc([d.prenom, d.nom].filter(Boolean).join(" ") || "Client")}</b><br>
Tél : <a href="tel:${esc(d.telephone)}">${esc(d.telephone)}</a>${d.email ? `<br>Mail : ${esc(d.email)}` : ""}<br>
${esc(d.commune || "")} ${esc(d.code_postal || "")}</div>
<p>${esc(resumeDemande(d))}.</p>
${f.disponibilites ? `<p><b>Disponibilités pour la visite :</b> ${esc(f.disponibilites)}</p>` : ""}
${f.devis_concurrents ? `<p><b>Autres devis :</b> ${esc(f.devis_concurrents)}</p>` : ""}
${f.notes ? `<p><b>Notes de l'appel :</b> ${esc(f.notes)}</p>` : ""}
<p>Merci de l'appeler sous 48 heures : nous le lui avons promis. Gardez cette page, elle reste accessible avec ce lien.</p>`));
  } catch (e) {
    console.error("pac-reponse:", e.message);
    return res.status(500).send(page("Petit souci technique", "<p>Merci de réessayer dans un instant.</p>"));
  }
}
