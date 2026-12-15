// api/_sms-skyeco-rdv.js (15/12/2026)
// SMS d'invitation à un RDV téléphonique avec Cyrille (page skyeco.fr/rdv/) pour les
// prospects Meta « Skyeco l'assistant pro » qui ne se sont pas inscrits à l'essai.
// N'envoie QU'AUX leads marqués leads.rdv_sms_statut = 'à envoyer' (marquage fait
// à la main, après validation de Cyrille) — jamais d'envoi automatique de masse.
// Appelé à chaque synchro Meta (toutes les 2 min), 10 SMS max par passage,
// seulement de 9h à 19h30 en semaine et le samedi (pas d'invitation la nuit ni le dimanche).
// Jamais aux fixes ni aux numéros en opposition.
import { sb, envoyerSms, estMobile } from "./_appels-lib.js";

const texte = (prenom, id) => `Bonjour${prenom ? " " + prenom : ""}, vous vous étiez intéressé à Skyeco l'assistant pro. Je vous propose un rendez-vous téléphonique gratuit de 20 min pour vous montrer ce qu'il peut faire pour votre entreprise et, si vous le souhaitez, vous aider à le mettre en route. Choisissez votre créneau ici : https://www.skyeco.fr/rdv/?l=${id}\nCyrille - Skyeco - 06 45 68 83 94`;

function heureOk() {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Paris", hourCycle: "h23", weekday: "short", hour: "2-digit", minute: "2-digit" })
    .formatToParts(new Date()).map((x) => [x.type, x.value]));
  const m = +p.hour * 60 + +p.minute;
  return p.weekday !== "Sun" && m >= 9 * 60 && m <= 19 * 60 + 30;
}

export async function smsSkyecoRdv() {
  if (!heureOk()) return { envoyes: 0, attente: "hors horaires" };
  const cibles = (await sb(`leads?select=id,prenom,nom,telephone&rdv_sms_statut=eq.${encodeURIComponent("à envoyer")}&telephone=not.is.null&order=created_at.asc&limit=10`)) || [];
  if (!cibles.length) return { envoyes: 0 };
  const opp = new Set(((await sb("appels_opposition?select=telephone")) || []).map((o) => o.telephone));
  let envoyes = 0;
  for (const l of cibles) {
    if (!estMobile(l.telephone) || opp.has(l.telephone)) {
      await sb(`leads?id=eq.${l.id}`, { method: "PATCH", prefer: "return=minimal", body: JSON.stringify({ rdv_sms_statut: "non envoyé (fixe ou opposition)" }) });
      continue;
    }
    // Réservation avant envoi : un seul SMS même si deux passages se croisent
    const pris = await sb(`leads?id=eq.${l.id}&rdv_sms_statut=eq.${encodeURIComponent("à envoyer")}`, { method: "PATCH", prefer: "return=representation", body: JSON.stringify({ rdv_sms_statut: "envoi en cours" }) });
    if (!pris || !pris.length) continue;
    const prenom = String(l.prenom || l.nom || "").trim().split(/\s+/)[0];
    const ok = await envoyerSms(l.telephone, texte(prenom, l.id));
    await sb(`leads?id=eq.${l.id}`, { method: "PATCH", prefer: "return=minimal", body: JSON.stringify({ rdv_sms_statut: ok ? "invitation envoyée" : "échec", rdv_sms_envoye_at: new Date().toISOString() }) });
    if (ok) envoyes++;
  }
  return { envoyes };
}
