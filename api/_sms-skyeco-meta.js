// api/_sms-skyeco-meta.js (13/12/2026)
// SMS aux prospects Meta « Skyeco Assistant Pro » (artisans) : lien direct
// d'inscription (skyeco.fr/mon-assistant-pro/inscription/) + essai 7 jours.
// Avant le 13/12/2026 le lien pointait vers la page « Comment ça marche »
// (skyeco.fr/decouvrir) — changé sur demande de Cyrille pour aller droit à
// l'inscription, avec ?src=sms-meta pour tracer l'origine.
// Appelé à chaque synchronisation Meta (toutes les 2 min, sync-meta-leads) et par le cron lanceur-appels :
// une seule fois par prospect (leads.lien_envoye_at), À TOUTE HEURE (choix de Cyrille, 10/12/2026 :
// le prospect doit le recevoir pendant qu'il est « chaud »), jamais aux numéros en opposition.
// Seuls les prospects arrivés depuis moins de 2 jours reçoivent le SMS, sauf ceux marqués lien_sms_statut = « à renvoyer »
// (avec lien_envoye_at vidé) pour un envoi manuel en lot.
import { sb, envoyerSms, estMobile } from "./_appels-lib.js";

const texte = (prenom) => `Bonjour${prenom ? " " + prenom : ""}, suite à votre demande après notre publicité Skyeco l'assistant pro : voici le lien d'inscription pour démarrer votre essai gratuit de 7 jours : https://www.skyeco.fr/mon-assistant-pro/inscription/?src=sms-meta\nCyrille - Skyeco - 06 45 68 83 94`;

export async function smsSkyecoMeta() {
  const depuis = new Date(Date.now() - 2 * 86400000).toISOString();
  const cibles = (await sb(`leads?select=id,prenom,nom,telephone&source=eq.Formulaire%20Meta%20Skyeco&lien_envoye_at=is.null&telephone=not.is.null&or=(created_at.gte.${encodeURIComponent(depuis)},lien_sms_statut.eq.${encodeURIComponent("à renvoyer")})&order=created_at.asc&limit=10`)) || [];
  if (!cibles.length) return { envoyes: 0 };
  const opp = new Set(((await sb("appels_opposition?select=telephone")) || []).map((o) => o.telephone));
  let envoyes = 0;
  for (const l of cibles) {
    if (!estMobile(l.telephone) || opp.has(l.telephone)) {
      await sb(`leads?id=eq.${l.id}`, { method: "PATCH", prefer: "return=minimal", body: JSON.stringify({ lien_envoye_at: new Date().toISOString(), lien_sms_statut: "non envoyé (fixe ou opposition)" }) });
      continue;
    }
    // On réserve le prospect avant l'envoi : si deux passages se croisent, un seul SMS part.
    const pris = await sb(`leads?id=eq.${l.id}&lien_envoye_at=is.null`, { method: "PATCH", prefer: "return=representation", body: JSON.stringify({ lien_envoye_at: new Date().toISOString(), lien_sms_statut: "envoi en cours" }) });
    if (!pris || !pris.length) continue;
    const prenom = String(l.prenom || l.nom || "").trim().split(/\s+/)[0];
    const corps = texte(prenom);
    const ok = await envoyerSms(l.telephone, corps);
    await sb(`leads?id=eq.${l.id}`, { method: "PATCH", prefer: "return=minimal", body: JSON.stringify({ lien_envoye_at: new Date().toISOString(), lien_sms_statut: ok ? "envoyé" : "échec" }) });
    if (ok) envoyes++;
  }
  return { envoyes };
}
