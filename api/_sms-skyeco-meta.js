// api/_sms-skyeco-meta.js (08/12/2026)
// SMS aux prospects Meta « Skyeco Assistant Pro » (artisans) : vidéo de démo + essai 7 jours.
// Appelé par le cron lanceur-appels (toutes les 2 min) : une seule fois par prospect
// (leads.lien_envoye_at), de 9 h à 19 h 30 heure de Paris, hors dimanche, jamais aux numéros en opposition.
import { sb, envoyerSms, estMobile } from "./_appels-lib.js";
import { dansLaPlage } from "./_rattrapage-sms-video.js";

const texte = (prenom) => `Bonjour${prenom ? " " + prenom : ""}, merci pour votre demande sur Skyeco l'Assistant Pro ! Voyez en 40 s comment il fait vos devis à votre image, signés par SMS : https://www.skyeco.fr/essai-devis/\nEssayez-le 7 jours gratuitement. Cyrille - Skyeco - 06 45 68 83 94`;

export async function smsSkyecoMeta() {
  if (!dansLaPlage()) return { envoyes: 0, raison: "hors horaires" };
  const cibles = (await sb(`leads?select=id,prenom,nom,telephone&source=eq.Formulaire%20Meta%20Skyeco&lien_envoye_at=is.null&telephone=not.is.null&order=created_at.asc&limit=10`)) || [];
  if (!cibles.length) return { envoyes: 0 };
  const opp = new Set(((await sb("appels_opposition?select=telephone")) || []).map((o) => o.telephone));
  let envoyes = 0;
  for (const l of cibles) {
    if (!estMobile(l.telephone) || opp.has(l.telephone)) {
      await sb(`leads?id=eq.${l.id}`, { method: "PATCH", prefer: "return=minimal", body: JSON.stringify({ lien_envoye_at: new Date().toISOString(), lien_sms_statut: "non envoyé (fixe ou opposition)" }) });
      continue;
    }
    const prenom = String(l.prenom || l.nom || "").trim().split(/\s+/)[0];
    const corps = texte(prenom);
    const ok = await envoyerSms(l.telephone, corps);
    await sb(`leads?id=eq.${l.id}`, { method: "PATCH", prefer: "return=minimal", body: JSON.stringify({ lien_envoye_at: new Date().toISOString(), lien_sms_statut: ok ? "envoyé" : "échec" }) });
    if (ok) envoyes++;
  }
  return { envoyes };
}
