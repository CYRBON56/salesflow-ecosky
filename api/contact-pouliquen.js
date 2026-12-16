// api/contact-pouliquen.js
// Formulaire de la page vitrine POULIQUEN TP (public/pouliquen-tp.html).
// Envoie la demande par mail à Pouliquen TP et à Cyrille (Skyeco), via Resend.

const RESEND_API_KEY = process.env.RESEND_API_KEY;
const RESEND_FROM_EMAIL = process.env.RESEND_FROM_EMAIL || "estimation@ecoskybyrms.fr";

const DESTINATAIRES = ["pouliquen.tp@orange.fr", "c.bon@ecosky.fr"];

function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .slice(0, 2000);
}

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "POST") return res.status(405).json({ ok: false });

  const b = req.body || {};
  // Piège anti-robot : champ caché que les humains ne remplissent pas
  if (b.site_web) return res.status(200).json({ ok: true });

  const nom = (b.nom || "").trim();
  const telephone = (b.telephone || "").trim();
  if (!nom || !telephone) {
    return res.status(400).json({ ok: false, erreur: "Nom et téléphone obligatoires" });
  }
  if (!RESEND_API_KEY) {
    console.error("contact-pouliquen : RESEND_API_KEY manquante");
    return res.status(500).json({ ok: false, erreur: "Envoi indisponible" });
  }

  const lignes = [
    ["Nom", nom],
    ["Téléphone", telephone],
    ["E-mail", b.email],
    ["Commune", b.commune],
    ["Type de travaux", b.travaux],
    ["Message", b.message],
  ];
  const html = `
    <div style="font-family:Arial,sans-serif;font-size:15px;color:#222">
      <h2 style="color:#c98a00;margin:0 0 12px">Nouvelle demande de devis – POULIQUEN TP</h2>
      <table cellpadding="6" style="border-collapse:collapse">
        ${lignes
          .filter(([, v]) => v)
          .map(
            ([k, v]) =>
              `<tr><td style="font-weight:bold;vertical-align:top">${k}</td><td>${esc(v).replace(/\n/g, "<br>")}</td></tr>`
          )
          .join("")}
      </table>
      <p style="color:#777;font-size:12px;margin-top:18px">Demande envoyée depuis la page web POULIQUEN TP (Skyeco).</p>
    </div>`;

  const payload = {
    from: `POULIQUEN TP <${RESEND_FROM_EMAIL}>`,
    to: DESTINATAIRES,
    subject: `Demande de devis : ${b.travaux || "travaux"} – ${nom}`,
    html,
  };
  if (b.email && /.+@.+\..+/.test(b.email)) payload.reply_to = b.email;

  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!r.ok) {
      console.error("contact-pouliquen Resend:", await r.text());
      return res.status(502).json({ ok: false, erreur: "Envoi impossible" });
    }
    return res.status(200).json({ ok: true });
  } catch (e) {
    console.error("contact-pouliquen:", e);
    return res.status(500).json({ ok: false, erreur: "Envoi impossible" });
  }
}
