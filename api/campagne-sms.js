// api/campagne-sms.js — 17/12/2026
// Envoie le SMS d'invitation Skyeco à UN artisan de la campagne (brouillon préparé).
// Protégé par un jeton (app_secrets.campagne_sms_token) ou le code maître.
// Paramètres : slug (obligatoire), force=1 pour renvoyer à quelqu'un qui l'a déjà reçu.
import { sansAccentRare } from "./_rappel-artisan.js";
import { sb, telInter, estCodeMaitre, envoyerMail, esc, EMAIL_RMS } from "./_artisan-lib.js";
import { sendSms } from "./_sms.js";
import crypto from "node:crypto";

const BASE = "https://www.skyeco.fr"; // 18/12/2026 : liens sur skyeco.fr (relayés vers SalesFlow) plutôt que vercel.app, jugé « spam »

function egal(a, b) {
  const x = Buffer.from(String(a || "")), y = Buffer.from(String(b || ""));
  return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y);
}

export function texteInvitation(entreprise, token, version, ville) {
  // 23/12/2026 : version « b » du test A/B (plus courte, centrée sur la ville de l'artisan)
  if (version === "b" && ville) return `Bonjour, c'est Cyrille de Skyeco, artisan depuis 20 ans. Combien de demandes de chantier pourriez-vous recevoir autour de ${sansAccentRare(ville)} ? Le calcul est gratuit et prend 2 minutes : ${BASE}/inscription?i=${token} Numéro issu de l'annuaire RGE. Répondez STOP pour arrêter.`;
  // 22/12/2026 (soir) : l'audit gratuit en accroche, à la demande de Cyrille. Estimation, jamais de promesse.
  return `Bonjour, Cyrille Bon, artisan depuis 20 ans et fondateur de Skyeco. Comment trouver des chantiers en 2027 ? Faites l'audit gratuit de ${entreprise} : combien de contacts possibles près de chez vous pour 150 € HT. Résultat tout de suite : ${BASE}/inscription?i=${token} Numéro issu d'un annuaire pro. STOP pour ne plus recevoir de SMS.`;
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ ok: false });
  const p = typeof req.body === "object" && req.body ? req.body : {}; // jeton jamais dans l'URL (journaux)
  const [secret] = await sb("app_secrets?cle=eq.campagne_sms_token&select=valeur") || [];
  const autorise = egal(p.token, secret?.valeur) || (String(p.code || "").trim().length >= 12 && await estCodeMaitre(p.code));
  if (!autorise) return res.status(401).json({ ok: false, erreur: "Non autorisé" });

  const slug = String(p.slug || "").toLowerCase();
  if (!/^[a-z0-9-]{2,60}$/.test(slug)) return res.status(400).json({ ok: false, erreur: "slug manquant" });
  const [a] = await sb(`artisans_clients?slug=eq.${encodeURIComponent(slug)}&select=id,entreprise,telephone,actif,invitation_token,sms_invitation_le,sms_version,zone`) || [];
  if (!a) return res.status(404).json({ ok: false, erreur: "Artisan introuvable" });
  if (a.actif) return res.status(400).json({ ok: false, erreur: "Espace déjà activé" });
  if (!a.invitation_token) return res.status(400).json({ ok: false, erreur: "Pas de lien d'invitation" });
  if (!a.telephone) return res.status(400).json({ ok: false, erreur: "Pas de téléphone" });
  if (a.sms_invitation_le && p.force !== "1" && p.force !== true) return res.status(409).json({ ok: false, erreur: "SMS déjà envoyé le " + a.sms_invitation_le });

  const tel = telInter(a.telephone);
  const fin = tel.replace(/\D/g, "").slice(-9);
  const stop = await sb(`sms_stop?telephone=eq.${encodeURIComponent("+33" + fin)}&select=telephone`) || [];
  if (stop.length) return res.status(400).json({ ok: false, erreur: "Numéro en liste STOP" });

  const texte = texteInvitation(a.entreprise, a.invitation_token, a.sms_version, a.zone);
  const ok = await sendSms(tel, texte);
  if (!ok) return res.status(502).json({ ok: false, erreur: "Envoi Twilio impossible" });
  await sb(`artisans_clients?id=eq.${a.id}`, { method: "PATCH", prefer: "return=minimal", body: JSON.stringify({ sms_invitation_le: new Date().toISOString() }) });
  if (p.recap === "1") await envoyerMail({ to: EMAIL_RMS, subject: `📲 SMS Skyeco envoyé : ${a.entreprise}`, html: `<p>${esc(texte)}</p>` });
  return res.json({ ok: true, telephone: tel, texte, longueur: texte.length });
}
