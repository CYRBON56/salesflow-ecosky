// api/sms-lea.js (01/12/2026)
// Envoi groupé ponctuel du SMS de suivi après les appels de Léa
// (agent commercial IA Mon Assistant Pro) aux artisans appelés.
// Déclenché manuellement, protégé par SMS_LEA_TOKEN (variable Vercel).
//
// POST JSON : { token, to: ["+336...", ...], body, dry_run }
//  - dry_run: true  → ne rien envoyer, renvoie juste la liste retenue
//  - n'accepte que des portables français (+336 / +337), sans doublon, 150 max
//  - n'envoie que du lundi au vendredi entre 9h et 18h (heure de Paris)
// Chaque SMS est enregistré dans sms_log (visible dans /sms-recus.html).
// Les réponses arrivent sur /api/sms-entrant et sont transmises à Cyrille.
import { sendSms } from "./_sms.js";
import { logSms } from "./_sms-log.js";

const TOKEN = process.env.SMS_LEA_TOKEN;
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

function heureParis() {
  const parts = new Intl.DateTimeFormat("fr-FR", {
    timeZone: "Europe/Paris", weekday: "short", hour: "numeric", hour12: false,
  }).formatToParts(new Date());
  const jour = parts.find((p) => p.type === "weekday").value; // lun., mar., …
  const heure = parseInt(parts.find((p) => p.type === "hour").value, 10);
  return { jour, heure };
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "POST uniquement" });
  const { token, to, body, dry_run } = req.body || {};
  if (!TOKEN || token !== TOKEN) return res.status(401).json({ error: "non autorisé" });
  if (!Array.isArray(to) || !body || typeof body !== "string") {
    return res.status(400).json({ error: "to (liste) et body requis" });
  }

  const numeros = [...new Set(to.map((n) => String(n).replace(/\s/g, "")))]
    .filter((n) => /^\+33[67]\d{8}$/.test(n));
  if (numeros.length > 150) return res.status(400).json({ error: "150 numéros maximum" });

  const { jour, heure } = heureParis();
  const ouvre = !/^(sam|dim)/.test(jour) && heure >= 9 && heure < 18;
  if (dry_run) return res.status(200).json({ dry_run: true, retenus: numeros.length, numeros, envoi_autorise_maintenant: ouvre });
  if (!ouvre) return res.status(400).json({ error: "Envoi seulement en semaine entre 9h et 18h (Paris)" });

  const resultats = [];
  for (const n of numeros) {
    const ok = await sendSms(n, body);
    resultats.push({ numero: n, envoye: ok });
    await logSms({ sms_type: "lea_suivi_appel", destinataire: n, source: "lea-campagne-01-12", message_body: body, twilio_success: ok });
    await pause(400);
  }
  const envoyes = resultats.filter((r) => r.envoye).length;
  return res.status(200).json({ envoyes, echecs: resultats.length - envoyes, resultats });
}
