// api/cron/voeux-2027.js — 01/01/2027 : SMS de bonne année, validé par Cyrille, le samedi 2 janvier 2027 à 10 h.
// Seulement aux personnes qui ont laissé leur numéro dans un formulaire Skyeco (artisans_clients.sms_version = « voeux2027 »).
// Un seul SMS par personne, jamais aux numéros en STOP ou en opposition. Ne fait rien un autre jour (le cron revient chaque année).
import { sb, telInter, envoyerMail, esc, EMAIL_RMS } from "../_artisan-lib.js";
import { sendSms } from "../_sms.js";
import { logSms } from "../_sms-log.js";

// Mettre true pour tout arrêter. 01/01/2027 : nouvelle vidéo en ligne, envoi et texte validés par Cyrille.
const SUSPENDU = false;
const MAX = 23;
export const texteVoeux = (jeton) => `Bonne année 2027 ! C'est Cyrille, artisan depuis 20 ans et créateur de Skyeco. En vidéo, comment l'application suit vos futurs clients à votre place. Si vous le souhaitez, je vous appelle en janvier pour vous expliquer. Vidéo et audit gratuit : https://www.skyeco.fr/inscription?v=voeux&i=${jeton} STOP pour ne plus recevoir de SMS.`;

export default async function handler(req, res) {
  if (!process.env.CRON_SECRET || req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) return res.status(401).json({ ok: false });
  if (SUSPENDU) return res.json({ ok: true, rien: "envoi suspendu" });
  const jour = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(new Date());
  if (jour !== "2027-01-02") return res.json({ ok: true, rien: "pas le bon jour" });
  const cibles = await sb(`artisans_clients?sms_version=eq.voeux2027&prospect=eq.true&actif=eq.false&archive_le=is.null&sms_invitation_le=is.null&select=id,entreprise,telephone,invitation_token&order=entreprise.asc&limit=${MAX}`) || [];
  const fin = (t) => String(t || "").replace(/\D/g, "").slice(-9);
  const [stop, opp] = await Promise.all([sb("sms_stop?select=telephone&limit=10000"), sb("appels_opposition?select=telephone&limit=10000")]);
  const exclus = new Set([...(stop || []), ...(opp || [])].map((x) => fin(x.telephone)));
  const lignes = [];
  let envoyes = 0;
  for (const a of cibles) {
    const tel = telInter(a.telephone);
    if (!/^\+33[67]\d{8}$/.test(tel) || !a.invitation_token || exclus.has(fin(tel))) { lignes.push(`${a.entreprise} : non envoyé (STOP ou numéro non valable)`); continue; }
    // Réservé avant l'envoi : un second passage ne renvoie jamais le SMS
    const pris = await sb(`artisans_clients?id=eq.${a.id}&sms_invitation_le=is.null`, { method: "PATCH", body: JSON.stringify({ sms_invitation_le: new Date().toISOString() }) });
    if (!pris?.length) continue;
    const texte = texteVoeux(a.invitation_token);
    const ok = await sendSms(tel, texte);
    await logSms({ sms_type: "voeux_2027", destinataire: tel, source: "voeux-2027", message_body: texte, twilio_success: ok });
    if (ok) envoyes++;
    lignes.push(`${a.entreprise} : ${ok ? "envoyé" : "échec"}`);
  }
  if (lignes.length) await envoyerMail({ to: EMAIL_RMS, subject: `📲 Vœux 2027 : ${envoyes} SMS envoyés`,
    html: `<p>${envoyes} SMS sur ${cibles.length}.</p><ul>${lignes.map((l) => `<li>${esc(l)}</li>`).join("")}</ul><p>Texte : ${esc(texteVoeux("…"))}</p>` });
  return res.json({ ok: true, cibles: cibles.length, envoyes });
}
