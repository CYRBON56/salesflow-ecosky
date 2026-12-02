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

// Campagne enregistrée (01/12/2026) : envoyable par GET, lot par lot,
// via /api/sms-lea?token=...&campagne=lea-01-12&lot=1 (&dry=1 pour tester)
const CAMPAGNES = {
  "lea-01-12": {
    body: "Bonjour, c'est Léa de Skyeco, l'assistante IA qui vous a appelé ce matin. Essayez gratuitement 7 jours votre secrétaire au téléphone : rien à brancher, elle prend vos appels manqués et vous envoie un résumé par SMS. Dites-lui votre métier, elle évolue avec vous. Elle peut aussi gérer vos devis, relances, pubs Meta et Google et vos réseaux (Facebook, Instagram, TikTok). Rappelez le 02 19 12 16 95 pour l'essayer. STOP pour ne plus recevoir de SMS.",
    to: ["+33678716046", "+33609564598", "+33635505004", "+33614993261", "+33695524235", "+33615992265", "+33644126122", "+33698186526", "+33760253140", "+33660481419", "+33619142411", "+33651958919", "+33782868668", "+33658022780", "+33786476667", "+33619494505", "+33786393161", "+33662699986", "+33666047712", "+33620731487", "+33665175000", "+33674565337", "+33669594951", "+33687759908", "+33609671498", "+33687311102", "+33617055892", "+33618700384", "+33616663076", "+33768822488", "+33658170073", "+33667023360", "+33652003382", "+33761809030", "+33668276688", "+33777948312", "+33637547666", "+33608273504", "+33689460012", "+33672679825", "+33686499566", "+33642439685", "+33772502961", "+33786842969", "+33762940404", "+33634385002", "+33625828289", "+33658940944", "+33681890336", "+33651070638", "+33681920108", "+33645963600", "+33661655369", "+33695103799", "+33785168998", "+33688220226", "+33603721092", "+33614902567", "+33607511583", "+33674573974", "+33648721293", "+33605427523", "+33664173600", "+33781405597", "+33766522801", "+33618850703", "+33770020298", "+33673169148", "+33627308377", "+33666892608", "+33626333622", "+33658089870", "+33618361404", "+33618143895"],
  },
  // 02/12/2026 : annulation du RDV du 04/12 (Web Genius, pas artisan) — demandé par Cyrille
  "annul-webgenius": {
    body: "Bonjour, Cyrille Bon de Skyeco. Merci pour votre appel. Notre assistante est conçue pour les artisans du bâtiment et votre activité n'entre pas dans notre programme : j'annule donc notre RDV de vendredi 15h. Bonne continuation !",
    to: ["+33651606043"],
  },
};
const TAILLE_LOT = 15;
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
  let token, to, body, dry_run;
  if (req.method === "GET") {
    const q = req.query || {};
    const c = CAMPAGNES[q.campagne];
    if (!c) return res.status(400).json({ error: "campagne inconnue" });
    const lot = Math.max(1, parseInt(q.lot || "1", 10));
    token = q.token; body = c.body; dry_run = q.dry === "1";
    to = c.to.slice((lot - 1) * TAILLE_LOT, lot * TAILLE_LOT);
    if (!to.length) return res.status(200).json({ fin: true, message: "plus aucun numéro dans ce lot" });
  } else if (req.method === "POST") {
    ({ token, to, body, dry_run } = req.body || {});
  } else {
    return res.status(405).json({ error: "GET ou POST" });
  }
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
