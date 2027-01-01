// api/lead-artisan.js
// Reçoit une demande de devis venue d'une page de pub RMS, l'enregistre,
// l'envoie par mail à RMS et la renvoie automatiquement à l'artisan (mail + SMS).
import { sb, esc, envoyerMail, telInter, EMAIL_RMS, ipDe, nbEssais, noterEssai } from "./_artisan-lib.js";
import { sendSms } from "./_sms.js";
import { smsQualification } from "./_qualification.js";
import crypto from "node:crypto";

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "POST") return res.status(405).json({ ok: false });

  const b = req.body || {};
  if (b.site_web) return res.status(200).json({ ok: true }); // robot

  const nom = String(b.nom || "").trim();
  const telephone = String(b.telephone || "").trim();
  if (!nom || !telephone) return res.status(400).json({ ok: false, erreur: "Nom et téléphone obligatoires" });
  if (b.consentement !== true && b.consentement !== "on" && b.consentement !== "true") {
    return res.status(400).json({ ok: false, erreur: "Merci d'accepter la transmission de vos coordonnées" });
  }

  try {
    // 17/12/2026 : anti-spam — 5 demandes par adresse IP par heure, 2 par numéro de téléphone par 24 h
    const ip = ipDe(req), telCle = telephone.replace(/\D/g, "").slice(-9);
    const [parIp, parTel] = await Promise.all([nbEssais("lead_ip", ip, 60), nbEssais("lead_tel", telCle, 1440)]);
    if (parIp >= 5 || parTel >= 2) {
      console.warn("lead-artisan bloqué (anti-spam)", ip, telCle);
      return res.status(200).json({ ok: true }); // réponse neutre : on ne renseigne pas le robot
    }
    await Promise.all([noterEssai("lead_ip", ip), noterEssai("lead_tel", telCle)]);
    if (nom.length > 120 || telCle.length < 9) return res.status(400).json({ ok: false, erreur: "Coordonnées invalides" });

    const rows = await sb(
      `artisans_clients?slug=eq.${encodeURIComponent(b.artisan || "")}&actif=eq.true&select=id,entreprise,email,telephone,slug,sms_qualif`
    );
    const artisan = rows && rows[0];

    const contact = {
      jeton: crypto.randomBytes(6).toString("base64url"),
      artisan_id: artisan ? artisan.id : null,
      nom, telephone,
      email: b.email || null,
      commune: b.commune || null,
      travaux: b.travaux || null,
      message: b.message || null,
      consentement: true,
      source: b.source || "page-pub",
    };
    const cree = await sb("artisan_contacts", { method: "POST", body: JSON.stringify(contact) });
    // 01/01/2027 : même SMS de qualification que pour Facebook, une seule fois par numéro et par 24 h
    if (artisan?.sms_qualif && !parTel && cree?.[0]?.id) {
      await smsQualification(artisan, cree[0].id, contact.jeton, nom, telephone).catch((e) => console.error("sms qualif:", e.message));
    }

    const lignes = [
      ["Nom", nom], ["Téléphone", telephone], ["E-mail", b.email], ["Commune", b.commune],
      ["Travaux", b.travaux], ["Projet", b.message],
    ].filter(([, v]) => v);
    const tableau = `<table cellpadding="6" style="border-collapse:collapse;font-family:Arial,sans-serif;font-size:15px">${lignes
      .map(([k, v]) => `<tr><td style="font-weight:bold;vertical-align:top">${k}</td><td>${esc(v).replace(/\n/g, "<br>")}</td></tr>`)
      .join("")}</table>`;
    const sujet = `Nouveau contact : ${b.travaux || "travaux"} – ${b.commune || nom}`;

    // 1) Copie à RMS
    await envoyerMail({
      to: EMAIL_RMS,
      subject: `[${artisan ? artisan.entreprise : "SANS ARTISAN"}] ${sujet}`,
      html: `<p>Contact reçu et ${artisan ? `renvoyé à <b>${esc(artisan.entreprise)}</b>` : "<b>non attribué</b> (artisan inconnu)"}.</p>${tableau}`,
    });

    // 2) Renvoi automatique à l'artisan
    if (artisan) {
      if (artisan.email) {
        await envoyerMail({
          to: artisan.email,
          subject: sujet,
          replyTo: b.email || undefined,
          html: `<div style="font-family:Arial,sans-serif;font-size:15px">
            <h2 style="color:#c98a00;margin:0 0 10px">Nouveau contact pour vous</h2>
            ${tableau}
            <p style="margin-top:16px">Appelez-le vite : les clients contactés dans l'heure signent beaucoup plus souvent.</p>
            <p><a href="https://www.skyeco.fr/artisan.html?a=${encodeURIComponent(artisan.slug)}">Ouvrir mon espace</a></p>
          </div>`,
        });
      }
      if (artisan.telephone) {
        await sendSms(
          telInter(artisan.telephone),
          `Nouveau contact : ${nom}, ${telephone}${b.commune ? ", " + b.commune : ""}${b.travaux ? " – " + b.travaux : ""}. Rappelez-le vite !`
        );
      }
    }
    return res.status(200).json({ ok: true });
  } catch (e) {
    console.error("lead-artisan:", e);
    return res.status(500).json({ ok: false, erreur: "Envoi impossible" });
  }
}
