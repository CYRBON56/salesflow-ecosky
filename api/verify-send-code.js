// api/verify-send-code.js
// Envoie un code de vérification par SMS via Twilio Verify.
// Nécessite les variables d'environnement Vercel :
//   TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_VERIFY_SERVICE_SID
import { ipDe, nbEssais, noterEssai } from "./_artisan-lib.js";
const TWILIO_ACCOUNT_SID = process.env.TWILIO_ACCOUNT_SID;
const TWILIO_AUTH_TOKEN = process.env.TWILIO_AUTH_TOKEN;
const TWILIO_VERIFY_SERVICE_SID = process.env.TWILIO_VERIFY_SERVICE_SID;

function normalizePhone(raw) {
  // Accepte 06xxxxxxxx / 6xxxxxxxx / +336xxxxxxxx, renvoie toujours +33...
  const digits = String(raw || "").replace(/\D/g, "");
  if (digits.startsWith("33") && digits.length === 11) return `+${digits}`;
  if (digits.startsWith("0") && digits.length === 10) return `+33${digits.slice(1)}`;
  if (digits.length === 9) return `+33${digits}`;
  return null;
}

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "POST") return res.status(405).send("Method not allowed");

  try {
    const { telephone } = req.body || {};
    const phone = normalizePhone(telephone);
    if (!phone) {
      return res.status(400).json({ success: false, error: "Numéro de téléphone invalide." });
    }

    // 23/12/2026 : anti-abus (SMS payants) — 3 codes par numéro et 8 par adresse IP en une heure
    const ip = ipDe(req);
    const [parTel, parIp] = await Promise.all([nbEssais("verif_tel", phone, 60), nbEssais("verif_ip", ip, 60)]);
    if (parTel >= 3 || parIp >= 8) return res.status(429).json({ success: false, error: "Trop de demandes. Réessayez dans une heure." });
    await Promise.all([noterEssai("verif_tel", phone), noterEssai("verif_ip", ip)]);

    const url = `https://verify.twilio.com/v2/Services/${TWILIO_VERIFY_SERVICE_SID}/Verifications`;
    const auth = Buffer.from(`${TWILIO_ACCOUNT_SID}:${TWILIO_AUTH_TOKEN}`).toString("base64");

    const params = new URLSearchParams({ To: phone, Channel: "sms" });

    const twilioRes = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Basic ${auth}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: params.toString(),
    });

    const data = await twilioRes.json();

    if (!twilioRes.ok) {
      console.error("verify-send-code Twilio error:", data);
      // Message générique côté client, détail en log serveur uniquement
      return res.status(400).json({ success: false, error: "Impossible d'envoyer le code. Vérifiez le numéro saisi." });
    }

    return res.status(200).json({ success: true, status: data.status, phone });
  } catch (err) {
    console.error("verify-send-code error:", err.message);
    return res.status(500).json({ success: false, error: "Erreur technique, merci de réessayer." });
  }
}
